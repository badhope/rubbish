package cn.argjiemi.rubbish

import android.util.Base64
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.security.KeyStore
import java.security.cert.CertificateFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager
import kotlinx.coroutines.runBlocking
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Run through sync/device_site_test.py against the repository backend and an isolated SQLite
 * database.
 */
@RunWith(AndroidJUnit4::class)
class SiteBackendDeviceTest {
    @Test
    fun fourRolesUseOneRealServer() {
        val args = InstrumentationRegistry.getArguments()
        val port = args.getString("journalFixturePort")?.toIntOrNull()
        assumeTrue("Local website fixture not requested", port != null)
        require(port in 1024..65535)
        val publicCert =
            Base64.decode(requireNotNull(args.getString("journalFixtureCert")), Base64.DEFAULT)
        val cert =
            CertificateFactory.getInstance("X.509").generateCertificate(publicCert.inputStream())
        val keys =
            KeyStore.getInstance(KeyStore.getDefaultType()).apply {
                load(null)
                setCertificateEntry("fixture", cert)
            }
        val tm =
            TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
                .apply { init(keys) }
                .trustManagers
                .single() as X509TrustManager
        val tls = SSLContext.getInstance("TLS").apply { init(null, arrayOf(tm), null) }
        val http =
            OkHttpClient.Builder()
                .sslSocketFactory(tls.socketFactory, tm)
                .followRedirects(false)
                .retryOnConnectionFailure(false)
                .build()
        val base = "https://localhost:$port/api/".toHttpUrl()
        val password = requireNotNull(args.getString("journalFixturePassword"))
        suspend fun connect(role: String): JournalApi {
            val local =
                object : SessionStore {
                    var saved: Session? = null

                    override fun read() = saved

                    override fun write(session: Session?) {
                        saved = session
                    }
                }
            return JournalApi(local, base, http).also {
                assertEquals(LoginResult.SignedIn, it.login("mobile_" + role, password))
            }
        }
        runBlocking {
            val author = connect("author")
            val reviewer = connect("reviewer")
            val editor = connect("editor")
            val admin = connect("admin")
            val au = requireNotNull(author.account.value).uid
            val rv = requireNotNull(reviewer.account.value).uid
            val ed = requireNotNull(editor.account.value).uid
            val ad = requireNotNull(admin.account.value).uid
            assertFalse(author.siteIdentity(au).allows("editor"))
            assertTrue(editor.siteIdentity(ed).allows("editor"))
            assertTrue(admin.siteIdentity(ad).admin)
            val form =
                JSONObject()
                    .put("title", "手机联调观测札记")
                    .put("authors", "测试作者")
                    .put("type", "paper")
                    .put("track", "serious")
                    .put("year", "2026")
                    .put("abstract", "观测记录的摘要。")
                    .put("discipline", "地理")
                    .put("manuscript", "仅用于隔离验证的测站记录。")
            for (key in
                listOf("declOriginal", "declConfidential", "declCopyright", "declRules")) form.put(
                key,
                true,
            )
            val policy = FilePolicy.from(author.jsonOperation("capabilities", au))
            val submission =
                author.sendManuscript(au, null, form, null, null, policy, AuthorProgress())
            assertTrue(author.mySubmissions(1).items.any { it.id == submission })
            val entry = editor.jsonOperation("submissions/$submission", ed)
            assertEquals(form.getString("title"), entry.getString("title"))
            assertEquals("under_review", entry.getString("status"))
            val invitation =
                reviewer
                    .jsonOperation("review/assignments/me", rv)
                    .getJSONArray("data")
                    .rows { it }
                    .single { it.getLong("submission_id") == submission }
            assertEquals("pending", invitation.getString("status"))
            assertEquals(rv, invitation.getLong("reviewer_id"))
            val path = "review/assignments/" + invitation.getLong("id")
            val blind = reviewer.jsonOperation("$path/submission", rv)
            assertTrue(blind.string("manuscript_body").contains("测站记录"))
            assertFalse(blind.getJSONArray("authors").toString().contains("测试作者"))
            reviewer.jsonOperation("$path/accept", rv, "POST")
            val dims = JSONObject()
            for (c in rubrics.getValue("academic")) dims.put(
                c.key,
                JSONObject().put("score", 93).put("reason", "材料充分"),
            )
            val draft =
                JSONObject()
                    .put("track", "academic")
                    .put("dimensions", dims)
                    .put("recommendation", "accept")
            reviewer.jsonOperation("$path/draft", rv, "PUT", JSONObject().put("payload", draft))
            assertEquals(
                "academic",
                reviewer
                    .jsonOperation("$path/draft", rv)
                    .getJSONObject("payload")
                    .getString("track"),
            )
            reviewer.jsonOperation("$path/submit", rv, "POST", reviewPayload(draft))
            assertEquals("completed", reviewer.jsonOperation(path, rv).getString("status"))
            val matrix = editor.jsonOperation("review/submissions/$submission/matrix", ed)
            assertEquals(1, matrix.getInt("reports_completed"))
            val contract =
                SiteCatalog.load(InstrumentationRegistry.getInstrumentation().targetContext)
            val active = requireNotNull(contract.find("PATCH", "admin/users/{user_id}/active"))
            assertTrue(
                admin
                    .checkSiteChange(
                        active,
                        ad,
                        JSONObject().put("user_id", au).put("is_active", false),
                        JSONObject(),
                    )
                    .isNotBlank()
            )
            val members = org.json.JSONArray(admin.operation(listOf("admin", "users"), ad).body)
            assertTrue(members.rows { it.string("username") }.contains("mobile_author"))
        }
    }
}
