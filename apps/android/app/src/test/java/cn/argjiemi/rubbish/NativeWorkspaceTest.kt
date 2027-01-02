package cn.argjiemi.rubbish

import java.io.File
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

class NativeWorkspaceTest {
    private lateinit var server: MockWebServer
    private val session = Session(37, "author", "local-access", "local-refresh")
    private val catalog by lazy {
        val file =
            listOf(
                    File("src/main/assets/native-workspace.json"),
                    File("app/src/main/assets/native-workspace.json"),
                )
                .first { it.isFile }
        SiteCatalog.parse(file.readText())
    }
    private val api by lazy {
        val store =
            object : SessionStore {
                var value: Session? = session

                override fun read() = value

                override fun write(session: Session?) {
                    value = session
                }
            }
        JournalApi(
            store,
            server.url("/api/"),
            OkHttpClient.Builder().retryOnConnectionFailure(false).build(),
        )
    }

    private fun reply(body: String = "{}", status: Int = 200) {
        server.enqueue(MockResponse().setResponseCode(status).setBody(body))
    }

    private fun action(method: String, path: String) = requireNotNull(catalog.find(method, path))

    @Before
    fun start() {
        server = MockWebServer()
        server.start()
    }

    @After
    fun stop() {
        server.shutdown()
    }

    @Test
    fun catalogueEncodesEveryOperationAndItsOptionalArguments() {
        assertEquals(catalog.modules.sumOf { it.actions.size }, catalog.actions.size)
        for (action in catalog.actions.values) {
            val params = JSONObject()
            action.pathKeys.forEach { params.put(it, "17") }
            assertFalse(action.parts(params).any { it.contains('{') })
            assertEquals(emptyList<Pair<String, String>>(), action.query(JSONObject()))
            assertTrue(action.title.isNotBlank())
            assertTrue(SiteIdentity(1, admin = true).allows(action.role))
        }
        val list = action("GET", "catalog")
        val values = JSONObject().put("q", "曲率 与质量").put("year", 2026).put("unused", "x")
        assertEquals(setOf("q" to "曲率 与质量", "year" to "2026"), list.query(values).toSet())
        assertEquals(
            listOf("users", "甲/乙", "public"),
            action("GET", "users/{username}/public").parts(JSONObject().put("username", "甲/乙")),
        )
        val submission = JSONObject().put("id", 91).put("title", "初审稿")
        assertEquals(
            91L,
            rowContext(action("GET", "submissions/triage"), submission, JSONObject())
                .getLong("submission_id"),
        )
        assertEquals(
            53L,
            rowContext(
                    action("GET", "admin/users"),
                    JSONObject().put("id", 53).put("username", "甲"),
                    JSONObject(),
                )
                .getLong("user_id"),
        )
    }

    @Test
    fun memberReviewerEditorChiefAndAdminSeeTheirOwnWork() {
        val guest = SiteIdentity(null)
        val member = SiteIdentity(1)
        val reviewer = SiteIdentity(2, setOf("reviewer"))
        val editor = SiteIdentity(3, setOf("section_editor"))
        val chief = SiteIdentity(4, setOf("chief_editor"))
        val admin = SiteIdentity(5, admin = true)
        assertTrue(guest.allows("public"))
        assertFalse(guest.allows("member"))
        assertFalse(member.allows("editor"))
        assertTrue(reviewer.allows("reviewer"))
        assertFalse(reviewer.allows("editor"))
        val assign = action("POST", "submissions/{submission_id}/assignments")
        val decide = action("PATCH", "submissions/{submission_id}/decision")
        val publish = action("POST", "admin/releases/publish")
        assertTrue(editor.allows(assign.role))
        assertFalse(editor.allows(decide.role))
        assertTrue(chief.allows(decide.role))
        assertFalse(chief.allows(publish.role))
        assertTrue(admin.allows(publish.role))
    }

    private fun form() =
        JSONObject().apply {
            put("title", "观测日志")
            put("type", "paper")
            put("track", "serious")
            put("year", "2026")
            put("authors", "甲、乙")
            put("discipline", "物理")
            put("abstract", "作者撰写的摘要。")
            put("manuscript", "完整正文。")
            for (k in listOf("declOriginal", "declConfidential", "declCopyright", "declRules")) put(
                k,
                true,
            )
        }

    @Test
    fun newSubmissionIncludesTextBeforeReviewAndReusesReceipt() = runBlocking {
        val f = form()
        val progress = AuthorProgress()
        val policy = FilePolicy(1024, emptySet())
        reply()
        reply("""{"id":53,"status":"under_review"}""", 201)
        repeat(2) {
            assertEquals(53L, api.sendManuscript(37, null, f, null, null, policy, progress))
        }
        assertEquals(2, server.requestCount)
        assertEquals("/api/gamification/rules/ack", server.takeRequest().path)
        val created = server.takeRequest()
        assertEquals("/api/submissions", created.path)
        assertEquals("POST", created.method)
        val payload = JSONObject(created.body.readUtf8())
        assertEquals("完整正文。", payload.getString("body_markdown"))
        assertEquals(2, payload.getJSONArray("authors").length())
        assertEquals("Bearer local-access", created.getHeader("Authorization"))
    }

    @Test
    fun interruptedBodyEditResumesWithoutRecreatingTheManuscript() = runBlocking {
        val f = form()
        val progress = AuthorProgress()
        val policy = FilePolicy(1024, emptySet())
        reply()
        reply("""{"detail":"temporarily unavailable"}""", 503)
        try {
            api.sendManuscript(37, 53, f, null, null, policy, progress)
            fail()
        } catch (e: ServiceError) {
            assertEquals(503, e.status)
        }
        reply()
        assertEquals(53L, api.sendManuscript(37, 53, f, null, null, policy, progress))
        val requests = (1..3).map { server.takeRequest() }
        assertEquals(
            listOf(
                "/api/submissions/53",
                "/api/submissions/53/markdown",
                "/api/submissions/53/markdown",
            ),
            requests.map { it.path },
        )
        assertEquals(2, JSONObject(requests[0].body.readUtf8()).getJSONArray("authors").length())
        assertTrue(requests.all { it.getHeader("Authorization") == "Bearer local-access" })
    }

    @Test
    fun rulesAndBodyMustBeCompleteBeforeAuthoringWritesAnything() = runBlocking {
        val f = form().put("declRules", false)
        try {
            api.sendManuscript(
                37,
                null,
                f,
                null,
                null,
                FilePolicy(12, emptySet()),
                AuthorProgress(),
            )
            fail()
        } catch (_: IllegalArgumentException) {}
        f.put("declRules", true).put("manuscript", "第一段\nTODO")
        assertTrue(
            runCatching { submissionMeta(f) }.exceptionOrNull()?.message.orEmpty().contains("2")
        )
        assertEquals(0, server.requestCount)
    }

    @Test
    fun editingStripsPlatformFrontMatterAndKeepsBody() {
        val body = "# 旧标题\n\n## 摘要\n\n题录摘要\n\n## 关键词\n\nRubbish\n\n## 引言\n\n作者正文。"
        assertEquals("## 引言\n\n作者正文。", editableManuscriptMarkdown(body, "新标题"))
    }

    @Test
    fun editsDoNotCreateOrAcknowledgeANewPaper() = runBlocking {
        reply()
        reply()
        assertEquals(
            53L,
            api.sendManuscript(
                37,
                53,
                form(),
                null,
                null,
                FilePolicy(1024, emptySet()),
                AuthorProgress(),
            ),
        )
        assertEquals("PATCH", server.takeRequest().method)
        assertEquals("PUT", server.takeRequest().method)
    }

    private fun review(track: String, score: Int = 92): JSONObject {
        val dims = JSONObject()
        for (c in rubrics.getValue(track)) dims.put(
            c.key,
            JSONObject().put("score", score).put("suggestion", "补充出处"),
        )
        return JSONObject()
            .put("track", track)
            .put("recommendation", "minor_revision")
            .put("dimensions", dims)
    }

    @Test
    fun bothRubricsRespectIncompleteGradesAndVeto() {
        val academic = review("academic")
        val normal = reviewPayload(academic)
        assertEquals("T1", normal.getJSONObject("scores").getString("grade"))
        assertTrue(normal.getBoolean("is_anonymous"))
        academic.getJSONObject("dimensions").getJSONObject("method").put("score", 55)
        assertEquals(79, reviewPayload(academic).getJSONObject("scores").getInt("score"))
        academic.getJSONObject("dimensions").getJSONObject("integrity").put("score", 0)
        val veto = reviewPayload(academic).getJSONObject("scores")
        assertEquals("NA", veto.getString("grade"))
        assertEquals(0, veto.getInt("score"))
        val absurd = review("absurd", 82)
        absurd.getJSONObject("dimensions").getJSONObject("voice").put("score", 40)
        val incomplete = reviewPayload(absurd).getJSONObject("scores")
        assertEquals("NA", incomplete.getString("grade"))
        assertEquals(77.8, incomplete.getDouble("score"), 0.001)
        assertEquals(
            "补充出处",
            incomplete.getJSONObject("dimensions").getJSONObject("voice").getString("suggestion"),
        )
        assertTrue(runCatching { reviewPayload(absurd.put("special_issue", true)) }.isFailure)
    }

    @Test
    fun failedAdminPreflightNeverSubmitsTheChange() = runBlocking {
        val target = action("PATCH", "admin/users/{user_id}/active")
        reply("""{"status":"fail","summary":"账号受保护","items":[]}""")
        assertTrue(
            runCatching {
                    api.checkSiteChange(
                        target,
                        37,
                        JSONObject().put("user_id", 52).put("is_active", false),
                        JSONObject(),
                    )
                }
                .isFailure
        )
        assertEquals(1, server.requestCount)
        val r = server.takeRequest()
        assertEquals("/api/admin/actions/preflight", r.path)
        val body = JSONObject(r.body.readUtf8())
        assertEquals("member_active", body.getString("kind"))
        assertFalse(body.getJSONObject("payload").getBoolean("is_active"))
    }

    @Test
    fun credentialsAreExcludedFromMemberPreflightAndClaimChoiceIsPreserved() = runBlocking {
        val pass = """{"status":"ok","summary":"可提交","items":[]}"""
        reply(pass)
        reply(pass)
        api.checkSiteChange(
            action("POST", "admin/users"),
            37,
            JSONObject(),
            JSONObject()
                .put("email", "a@example.invalid")
                .put("username", "test")
                .put("password", "fixture-only"),
        )
        val create = JSONObject(server.takeRequest().body.readUtf8()).getJSONObject("payload")
        assertFalse(create.has("password"))
        assertEquals("a@example.invalid", create.getString("email"))
        api.checkSiteChange(
            action("POST", "admin/claims/{claim_id}/decision"),
            37,
            JSONObject().put("claim_id", 7),
            JSONObject().put("action", "approve"),
        )
        assertEquals(
            "approve",
            JSONObject(server.takeRequest().body.readUtf8())
                .getJSONObject("payload")
                .getString("action"),
        )
    }

    @Test
    fun officialMailAndVerifiedPassagesOpenNativeDestinations() {
        assertEquals("assignment/91", nativeLink("$SITE/studio/review?assignment=91"))
        assertEquals("workbench/review", nativeLink("$SITE/studio/review"))
        assertEquals("workbench", nativeLink("$SITE/studio"))
        assertEquals("workbench", nativeLink("$SITE/studio/works"))
        assertEquals("editor", nativeLink("$SITE/studio/editorial"))
        assertEquals("reader/87/2.4hd92q", nativeLink("$SITE/catalog/87?p=2.4hd92q"))
        assertEquals("space/people", nativeLink("$SITE/admin/people"))
        assertEquals("studio/8", nativeLink("$SITE/write?edit=8"))
        assertEquals("studio/new", nativeLink("$SITE/write"))
        assertEquals("revision/8", nativeLink("$SITE/submissions/revise?id=8"))
        assertEquals("workbench", nativeLink("$SITE/submissions/revise"))
        assertEquals("recover", nativeLink("$SITE/reset-password?token=fixture-private"))
        assertEquals(passageFingerprint("a  b  🧪"), passageFingerprint("a b 🧪"))
        assertFalse(
            nativeLink("$SITE/verify-email?token=fixture-private")
                .orEmpty()
                .contains("fixture-private")
        )
    }

    @Test
    fun retiredWebsiteRoutesNoLongerOpenNativeScreens() {
        listOf(
            "/invite",
            "/library/2",
            "/levels",
            "/hot",
            "/more",
            "/review",
            "/review/assignments",
            "/workbench",
            "/moderation",
            "/submissions",
            "/submissions/new?edit=8",
            "/submissions/pending",
            "/editor/calibration",
            "/editor/issue-plan",
        ).forEach { assertNull(it, nativeLink(SITE + it)) }
    }

    @Test
    fun emailSignInHonorsTwoFactor() = runBlocking {
        reply("""{"two_factor_required":true,"pending_token":"fixture-pending"}""")
        val challenge = api.verifyEmailCode("reader@example.invalid", "123456")
        assertTrue(challenge is LoginResult.Challenge)
        assertEquals("/api/auth/email-code/verify", server.takeRequest().path)
        assertEquals(1, server.requestCount)
    }

    @Test
    fun formsValidateChoicesDatesAndTypedNestedLists() {
        val schema =
            JSONObject(
                """{"type":"array","minItems":2,"items":{"type":"integer","minimum":1},"required":true}"""
            )
        assertNotNull(invalidField(schema, JSONArray().put(0).put(2), "编号"))
        assertNull(invalidField(schema, JSONArray().put(1).put(2), "编号"))
        assertNotNull(invalidField(schema, "1", "编号"))
        assertNotNull(
            invalidField(
                JSONObject("""{"type":"string","enum":["accept","reject"]}"""),
                "missing",
                "决定",
            )
        )
    }

    @Test
    fun fileStoreGetsOnlyItsSignedAddressAndTheTransferredBytes() = runBlocking {
        val sent = mutableListOf<okhttp3.Request>()
        val transport =
            OkHttpClient.Builder()
                .addInterceptor { chain ->
                    val req = chain.request()
                    sent += req
                    val builder = Response.Builder().request(req).protocol(Protocol.HTTP_1_1)
                    if (req.url.host == "storage.example.test")
                        builder
                            .code(200)
                            .message("OK")
                            .body("test manuscript".toResponseBody("text/markdown".toMediaType()))
                            .build()
                    else
                        builder
                            .code(302)
                            .message("Found")
                            .header("Location", "https://storage.example.test/object?signed=sample")
                            .body("".toResponseBody())
                            .build()
                }
                .build()
        val store =
            object : SessionStore {
                override fun read() = session

                override fun write(session: Session?) = Unit
            }
        val mobile = JournalApi(store, server.url("/api/"), transport)
        val target = File.createTempFile("journal-export", ".md")
        try {
            assertEquals(
                "text/markdown",
                mobile.download(
                    listOf("submissions", "28", "files"),
                    37,
                    listOf("format" to "md"),
                    target,
                    allowFileRedirect = true,
                ),
            )
            assertEquals("test manuscript", target.readText())
            assertEquals("Bearer local-access", sent.first().header("Authorization"))
            assertNull(sent.last().header("Authorization"))
            assertNull(sent.last().header("Cookie"))
            assertEquals("signed=sample", sent.last().url.encodedQuery)
        } finally {
            target.delete()
        }
        Unit
    }
}
