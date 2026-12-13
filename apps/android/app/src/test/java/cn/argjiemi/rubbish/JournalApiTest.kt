package cn.argjiemi.rubbish

import java.util.Collections
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.*
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

class JournalApiTest {
    private lateinit var server: MockWebServer
    private lateinit var api: JournalApi
    private val timeouts = Collections.synchronizedList(mutableListOf<Long>())
    private var stored: Session? = null
    private val old = Session(17, "reader", "example-access", "example-refresh")
    private val fresh = old.copy(access="next-access", refresh="next-refresh")
    private val profile = """{"username":"reader","permission_label":"作者","activity":{"level":4},"work_stats":{"published":2}}"""
    private val paper = """{"id":7,"title":"深海","authors":["甲","乙"],"discipline":"生态","year":2026,"abstract":"假说","content_track":"paper","track":"serious","site_id":null}"""
    private fun makeApi(): JournalApi {
        val store = object : SessionStore {
            override fun read() = stored
            override fun write(session: Session?) { stored=session }
        }
        val client = OkHttpClient.Builder().retryOnConnectionFailure(false).followRedirects(false)
            .addInterceptor { chain ->
                timeouts.add(TimeUnit.NANOSECONDS.toSeconds(chain.call().timeout().timeoutNanos()))
                chain.proceed(chain.request())
            }.build()
        return JournalApi(store, server.url("/api/"), client)
    }
    @Before fun setup() { server=MockWebServer(); server.start(); api=makeApi() }
    @After fun close() { server.shutdown() }

    @Test fun unverifiedAndroidNetworkCanStillReachTheJournal() {
        assertTrue(canReachJournal(internet = true, portal = false, validated = false, answered = null))
        assertTrue(canReachJournal(true, false, false, true))
        assertFalse(canReachJournal(true, false, false, false))
        assertFalse(canReachJournal(false, false, false, true))
        assertFalse(canReachJournal(true, true, false, true))
        assertTrue(canReachJournal(true, false, true, false))
    }

    @Test fun xpFeedbackRequiresAnActualAward() {
        for ((path, action) in mapOf(
            "reader/history/1" to XpAction.Read, "comments" to XpAction.Comment,
            "gamification/wallet/checkin" to XpAction.CheckIn, "forum/topics" to XpAction.Topic,
            "forum/topics/2/replies" to XpAction.Reply, "submissions" to XpAction.Submit,
            "review/assignments/8/submit" to XpAction.Review,
        )) assertEquals(XpReceipt(17, 2, action), XpReceipt.parse(17, path, """{"xp_awarded":2}"""))
        for (value in listOf("0", "-1", "2.5", "null", "true", "\"2\""))
            assertNull(XpReceipt.parse(17, "comments", """{"xp_awarded":$value}"""))
        assertNull(XpReceipt.parse(17, "comments", ""))
        assertNull(XpReceipt.parse(17, "comments", """{"xp":75}"""))
        assertNull(XpReceipt.parse(17, "reader/history/1/progress", """{"xp_awarded":2}"""))
        assertTrue(XpAction.entries.all { it.label.contains("谢") && it.english.startsWith("Thanks") })
        val next = XpReceipt(17, 2, XpAction.Reply)
        assertEquals(next.copy(xp = 4), next.combine(next))
        assertEquals(next, next.combine(next.copy(owner = 9)))
    }

    @Test fun xpFeedbackIsLiveOnceAndOnlyForTheSignedInOwner() = runBlocking {
        stored = old
        api = makeApi()
        val event = async(start = CoroutineStart.UNDISPATCHED) { api.xpReceipts.first() }
        for (method in listOf("GET", "POST")) {
            server.enqueue(MockResponse().setBody("""{"xp_awarded":2}"""))
            api.jsonOperation("reader/history/1", 17, method)
            if (method == "GET") assertFalse(event.isCompleted)
        }
        assertEquals(XpReceipt(17, 2, XpAction.Read), withTimeout(2000) { event.await() })
        assertTrue(api.xpReceipts.replayCache.isEmpty())
        val reply = async(start = CoroutineStart.UNDISPATCHED) { api.xpReceipts.first() }
        server.enqueue(MockResponse().setBody("""{"id":17}"""))
        server.enqueue(MockResponse().setBody("""{"xp_awarded":3}"""))
        api.forumPost("forum/topics/4/replies", JSONObject(), 17)
        assertEquals(XpReceipt(17, 3, XpAction.Reply), withTimeout(2000) { reply.await() })
    }

    @Test fun catalogUsesServerFiltersAndPagination() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"data":[$paper],"meta":{"page":2,"total":45,"total_pages":3}}"""))
        val page = api.catalog("  A&B / 理论 ", Section.Research, 2)
        val u = server.takeRequest().requestUrl!!
        assertEquals("/api/catalog", u.encodedPath)
        assertEquals("A&B / 理论", u.queryParameter("q"))
        assertEquals("paper", u.queryParameter("track"))
        assertEquals("serious", u.queryParameter("paper_kind"))
        assertEquals("2", u.queryParameter("page"))
        assertEquals(3, page.pages)
        assertEquals(45, page.total)
        assertEquals(listOf("甲","乙"), page.papers.single().authors)
        assertEquals("", page.papers.single().siteId)
    }

    @Test fun guestGateIsReturnedWithoutRetry() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"detail":"authentication_required"}"""))
        val failure = runCatching { api.manuscript(7) }.exceptionOrNull() as ServiceError
        assertTrue(failure.signInNeeded)
        assertEquals(1, server.requestCount)
        assertNull(server.takeRequest().getHeader("Authorization"))
    }

    @Test fun regionalLoginGateOffersSignInAndDoesNotReplayAsGuest() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(403).setBody("""{"detail":"region_restricted"}"""))
        val e = runCatching { api.catalog("", Section.All, 1) }.exceptionOrNull() as ServiceError
        assertTrue(e.signInNeeded)
        assertEquals(1, server.requestCount)
    }

    @Test fun logoutWithExpiredAccessRevokesTheRotatedToken() = runBlocking {
        stored=old; api=makeApi()
        server.enqueue(MockResponse().setResponseCode(401))
        server.enqueue(MockResponse().setBody(fresh.toJson().toString()))
        server.enqueue(MockResponse().setResponseCode(204))
        api.logout()
        assertEquals("/api/auth/logout", server.takeRequest().path)
        assertEquals("/api/auth/refresh", server.takeRequest().path)
        assertEquals("rubbish_refresh=next-refresh", server.takeRequest().getHeader("Cookie"))
        assertNull(stored)
    }

    @Test fun twoFactorIsOnlyStoredAfterSuccessfulChallenge() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"two_factor_required":true,"pending_token":"sample-challenge"}"""))
        val challenge = api.login(" reader ", "example-password") as LoginResult.Challenge
        assertNull(stored)
        assertEquals("reader", JSONObject(server.takeRequest().body.readUtf8()).getString("username"))
        server.enqueue(MockResponse().setBody(old.toJson().toString()))
        api.secondFactor(challenge.pending, " 123456 ")
        val req=server.takeRequest()
        assertEquals("/api/auth/login/2fa", req.path)
        assertEquals("123456", JSONObject(req.body.readUtf8()).getString("code"))
        assertEquals("reader", api.account.value?.name)
        assertEquals(old, stored)
    }

    @Test fun concurrentExpiredReadsShareOneRotatingRefresh() = runBlocking {
        stored=old; api=makeApi()
        server.dispatcher=object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse = when {
                request.path == "/api/auth/refresh" -> MockResponse().setBody(fresh.toJson().toString())
                request.getHeader("Authorization") == "Bearer next-access" -> MockResponse().setBody(paper)
                else -> MockResponse().setResponseCode(401)
            }
        }
        coroutineScope { listOf(async { api.paper(7) }, async { api.paper(7) }).awaitAll() }
        val requests=(0 until server.requestCount).map { server.takeRequest() }
        val refresh=requests.single { it.path == "/api/auth/refresh" }
        assertEquals(old.refresh, JSONObject(refresh.body.readUtf8()).getString("refresh_token"))
        assertEquals(fresh, stored)
    }

    @Test fun invalidRefreshClearsLocalSession() = runBlocking {
        stored=old; api=makeApi()
        repeat(2) { server.enqueue(MockResponse().setResponseCode(401)) }
        assertTrue(runCatching { api.paper(7) }.exceptionOrNull() is ServiceError)
        assertNull(api.account.value)
        assertNull(stored)
    }

    @Test fun profileSendsAtMostThreeSequentialGets() = runBlocking {
        stored=old; api=makeApi()
        repeat(2) { server.enqueue(MockResponse().setResponseCode(503)) }
        server.enqueue(MockResponse().setBody(profile))
        val result=api.profile()
        assertEquals(4, result.level)
        assertEquals(2, result.published)
        assertEquals(listOf(20L,40L,60L), timeouts.toList())
        assertEquals(3, server.requestCount)
    }

    @Test fun profileRateLimitDoesNotTriggerAReplay() = runBlocking {
        stored=old; api=makeApi()
        server.enqueue(MockResponse().setResponseCode(429))
        assertEquals(429, (runCatching { api.profile() }.exceptionOrNull() as ServiceError).status)
        assertEquals(1, server.requestCount)
    }

    @Test fun logoutRevokesTheRefreshCookieAndForgetsItLocally() = runBlocking {
        stored=old; api=makeApi()
        server.enqueue(MockResponse().setResponseCode(204))
        api.logout()
        val req=server.takeRequest()
        assertEquals("Bearer example-access", req.getHeader("Authorization"))
        assertEquals("rubbish_refresh=example-refresh", req.getHeader("Cookie"))
        assertNull(stored)
    }
}
