package cn.argjiemi.rubbish

import android.content.ContentValues
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.provider.MediaStore
import androidx.activity.ComponentActivity
import androidx.compose.runtime.*
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import io.ratex.RaTeXSpan
import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NativeRoleFlowsTest {
    @get:Rule val ui = createAndroidComposeRule<ComponentActivity>()

    private data class Call(val method: String, val path: String, val body: String)

    private val calls = CopyOnWriteArrayList<Call>()
    private val capabilities = """{"upload_max_bytes":1048576,"upload_extensions":[".md",".pdf"]}"""

    private fun fixture(guest: Boolean = false, respond: (Call) -> String): JournalApi {
        val store =
            object : SessionStore {
                private var session: Session? =
                    if (guest) null else Session(37, "fixture", "local-token", "local-refresh")

                override fun read() = session

                override fun write(session: Session?) {
                    this.session = session
                }
            }
        val client =
            OkHttpClient.Builder()
                .addInterceptor { chain ->
                    val req = chain.request()
                    check(req.url.host == "localhost")
                    val buffer = Buffer()
                    req.body?.writeTo(buffer)
                    val call =
                        Call(
                            req.method,
                            req.url.encodedPath.removePrefix("/api/"),
                            buffer.readUtf8(),
                        )
                    calls += call
                    val json =
                        when (call.path) {
                            "capabilities" -> capabilities
                            else -> respond(call)
                        }
                    Response.Builder()
                        .request(req)
                        .protocol(Protocol.HTTP_1_1)
                        .code(200)
                        .message("OK")
                        .body(json.toResponseBody("application/json".toMediaType()))
                        .build()
                }
                .build()
        return JournalApi(
            store,
            okhttp3.HttpUrl.Builder()
                .scheme("https")
                .host("localhost")
                .addPathSegment("api")
                .addPathSegment("")
                .build(),
            client,
        )
    }

    private fun waitFor(label: String) {
        ui.waitUntil(15000) { ui.onAllNodesWithText(label).fetchSemanticsNodes().isNotEmpty() }
    }

    private fun tap(label: String) {
        ui.onNodeWithText(label).performScrollTo().performClick()
    }

    private fun field(label: String, value: String) {
        ui.onNode(hasSetTextAction() and hasText(label))
            .performScrollTo()
            .performTextReplacement(value)
    }

    private fun render(content: @Composable () -> Unit) {
        ui.setContent { JournalTheme("松绿", content) }
    }

    @Test
    fun xpBubbleSurvivesNavigationAndCombinesConfirmedReceipts() {
        val api = fixture { call ->
            when (call.path) {
                "catalog" -> """{"data":[{"id":42,"title":"两座城的距离","authors":["林初"],"discipline":"文学","year":2026,"abstract":"从一座城市抵达另一座城市，只需要四十三分钟。","content_track":"essay"}],"meta":{"page":1,"total_pages":1,"total":1}}"""
                "reader/history/42", "comments" -> """{"xp_awarded":2}"""
                else -> "{}"
            }
        }
        val library = LibraryStore(ui.activity)
        render { JournalNavigation(api, library, "松绿") }
        waitFor("两座城的距离")
        ui.onNodeWithText("+2").assertDoesNotExist()
        runBlocking { api.jsonOperation("reader/history/42", 37, "POST") }
        waitFor("+2")
        ui.onNodeWithText("+2").assertIsDisplayed()
        ui.onNodeWithText("书架").performClick()
        runBlocking { api.jsonOperation("comments", 37, "POST") }
        waitFor("+4")
        ui.onAllNodesWithText("+4").assertCountEquals(1)
        ui.onNodeWithText("+2").assertDoesNotExist()
        ui.waitUntil(10000) { ui.onAllNodesWithText("+4").fetchSemanticsNodes().isEmpty() }
    }

    @Test
    fun authorSavesDraftAndConfirmsOneNewManuscript() {
        val api = fixture { call ->
            when (call.path) {
                "submissions/draft",
                "gamification/rules/ack" -> "{}"
                "submissions" -> """{"id":72}"""
                else -> throw IOException("Unexpected request " + call.path)
            }
        }
        render { ManuscriptStudio(api, 37, null) {} }
        waitFor("标题")
        field("标题", "观测笔记")
        field("正文（Markdown）", "这是一份仅在测试设备中保存的观测记录。")
        tap("保存云草稿")
        waitFor("草稿已保存，网页端也可继续编辑。")
        tap("下一步")
        field("作者（多位用顿号分隔）", "甲、乙")
        field("学科或话题", "地理")
        field("摘要或开头", "记录观测点之间的差异。")
        tap("下一步")
        tap("本作品由我独立完成，引用他人内容已标注来源。")
        tap("作品不涉及未公开的涉密数据、他人隐私数据或侵权内容。")
        tap("同意本站按所选许可协议公开展示作品，并做基础校对与导出。")
        tap("我已阅读并同意《写作与发布规范》。")
        tap("核对并提交新稿")
        ui.onNodeWithText("继续编辑").performClick()
        assertFalse(calls.any { it.path == "submissions" })
        tap("核对并提交新稿")
        ui.onNodeWithText("确认").performClick()
        waitFor("稿件已保存")
        assertEquals(1, calls.count { it.path == "submissions" })
        assertEquals(
            2,
            JSONObject(calls.single { it.path == "submissions" }.body)
                .getJSONArray("authors")
                .length(),
        )
        val created = calls.single { it.path == "submissions" }
        assertEquals("POST", created.method)
        assertEquals(
            "这是一份仅在测试设备中保存的观测记录。",
            JSONObject(created.body).getString("body_markdown"),
        )
        assertFalse(calls.any { it.path == "submissions/72/markdown" })
    }

    @Test
    fun revisionUsesTheOwnedExistingManuscript() {
        val api = fixture { c ->
            when (c.path) {
                "submissions/72" ->
                    """{"id":72,"submitted_by":37,"status":"minor_revision","title":"测试修改稿","markdown_path":"example.md"}"""
                "submissions/72/resubmit" -> "{}"
                else -> throw IOException("Unexpected request " + c.path)
            }
        }
        render { RevisionStudio(api, 37, 72) {} }
        waitFor("沿用已保存的稿件")
        ui.onNodeWithText("重投修改稿").assertIsNotEnabled()
        tap("沿用已保存的稿件")
        field("本轮修改说明", "已根据评审修正注释")
        tap("重投修改稿")
        ui.onNodeWithText("确认重投").performClick()
        waitFor("修改稿已提交。")
        assertEquals(
            "已根据评审修正注释",
            JSONObject(calls.single { it.method == "POST" }.body).getString("note"),
        )
    }

    @Test
    fun reviewerReadsBlindedTextAndSubmitsAfterAccepting() {
        var state = "pending"
        val api = fixture { c ->
            when (c.path) {
                "review/assignments/14" ->
                    JSONObject()
                        .put("reviewer_id", 37)
                        .put("submission_title", "匿名测试稿")
                        .put("status", state)
                        .apply { if (state == "completed") put("report_id", 81) }
                        .toString()
                "review/assignments/14/submission" ->
                    """{"abstract":"匿名摘要","manuscript_body":"双盲正文","track":"serious"}"""
                "review/assignments/14/accept" -> {
                    state = "accepted"
                    "{}"
                }
                "review/assignments/14/draft" -> "{}"
                "review/assignments/14/submit" -> {
                    state = "completed"
                    "{}"
                }
                else -> throw IOException("Unexpected request " + c.path)
            }
        }
        render { ReviewStudio(api, 37, 14) {} }
        waitFor("双盲正文")
        tap("接受邀请")
        ui.onNodeWithText("确认接受邀请").performClick()
        waitFor("填写评审")
        tap("填写评审")
        for (c in rubrics.getValue("academic")) field(c.label + "评分", "91")
        tap("评审建议  ·  请选择")
        ui.onNodeWithText("小改").performClick()
        tap("保存评审草稿")
        waitFor("评审草稿已保存。")
        tap("核对并提交评审")
        ui.onNodeWithText("确认提交正式评审").performClick()
        waitFor("已提交评审 · 报告 81")
        ui.onNodeWithText("选择评审批注或附件").assertExists()
        val report = JSONObject(calls.single { it.path.endsWith("/submit") }.body)
        assertTrue(report.getBoolean("is_anonymous"))
        assertEquals(5, report.getJSONObject("scores").getJSONObject("dimensions").length())
        assertTrue(calls.none { it.path.startsWith("submissions/") })
    }

    @Test
    fun sectionEditorCanOpenQueueAndLacksChiefDecision() {
        val api = fixture { c ->
            when (c.path) {
                "editor/workbench" ->
                    """{"columns":{"to_assign":{"count":1,"items":[{"submission_id":72,"title":"待指派测试稿","status":"pending"}]}}}"""
                "submissions/72" ->
                    """{"id":72,"title":"待指派测试稿","abstract":"等待编辑指派","status":"pending"}"""
                else -> throw IOException("Unexpected request " + c.path)
            }
        }
        val site = SiteCatalog.load(ui.activity)
        val assign = requireNotNull(site.find("POST", "submissions/{submission_id}/assignments"))
        val decision = requireNotNull(site.find("PATCH", "submissions/{submission_id}/decision"))
        render {
            var record by remember { mutableStateOf<Long?>(null) }
            EditorialDesk(api, SiteIdentity(37, setOf("section_editor")), site, record) { route ->
                record = route.substringAfter("/").toLong()
            }
        }
        waitFor("待指派测试稿")
        ui.onNodeWithText("待指派测试稿").performClick()
        waitFor("等待编辑指派")
        ui.onNode(hasScrollAction()).performScrollToNode(hasText(assign.title))
        ui.onNodeWithText(assign.title).assertIsDisplayed()
        ui.onNodeWithText(decision.title).assertDoesNotExist()
        assertTrue(calls.all { it.method == "GET" })
    }

    @Test
    fun adminCanCancelThenConfirmOnlyAfterSuccessfulPreflight() {
        var pass = false
        val api = fixture { c ->
            when (c.path) {
                "auth/me" -> """{"id":37,"is_admin":true,"roles":[]}"""
                "admin/actions/preflight" ->
                    if (pass) """{"status":"ok","summary":"检查通过","items":[]}"""
                    else """{"status":"fail","summary":"账号受保护","items":[]}"""
                "admin/users/52/active" -> "{}"
                else -> throw IOException("Unexpected request " + c.path)
            }
        }
        val catalog = SiteCatalog.load(ui.activity)
        val action = requireNotNull(catalog.find("PATCH", "admin/users/{user_id}/active"))
        val account = requireNotNull(api.account.value)
        val route = action.route(JSONObject().put("user_id", 52).put("is_active", false))
        render { SiteArea(api, account, route, catalog, {}, {}) }
        waitFor("核对并继续")
        tap("核对并继续")
        waitFor("账号受保护")
        assertFalse(calls.any { it.method == "PATCH" })
        pass = true
        tap("核对并继续")
        waitFor("返回修改")
        ui.onNodeWithText("返回修改").performClick()
        assertFalse(calls.any { it.method == "PATCH" })
        tap("核对并继续")
        waitFor("返回修改")
        ui.onNode(hasText("确认" + action.title) and hasClickAction()).performClick()
        waitFor("已完成")
        assertEquals(1, calls.count { it.method == "PATCH" })
    }

    @Test
    fun cloudBookmarkAndProgressRoundTripOnTheDevice() {
        var saved = false
        val api = fixture { c ->
            when (c.path) {
                "reading-lists" ->
                    """{"data":[{"id":4,"name":"想细读的论文"}],"meta":{"total_pages":1}}"""
                "reading-lists/4" ->
                    """{"name":"想细读的论文","is_owner":true,"items":${if(saved) """[{"resource_id":72}]""" else "[]"}}"""
                "reading-lists/4/items" -> {
                    saved = true
                    "{}"
                }
                "reader/history/72/progress" -> """{"page":3,"progress_percent":60}"""
                else -> throw IOException("Unexpected request " + c.path)
            }
        }
        render { CloudLibrary(api, 72, 37) {} }
        ui.onNodeWithText("收藏到云书单").performClick()
        waitFor("想细读的论文")
        ui.onNodeWithText("想细读的论文").performClick()
        waitFor("加入这份书单")
        tap("加入这份书单")
        waitFor("这篇作品已加入这份书单。")
        assertEquals(
            72,
            JSONObject(calls.single { it.method == "POST" }.body).getInt("resource_id"),
        )
        ui.onNodeWithText("关闭").performClick()
        ui.onNodeWithText("阅读进度").performClick()
        waitFor("已读 60%")
        field("页码", "5")
        tap("保存进度")
        ui.waitUntil(10000) { calls.any { it.method == "PUT" } }
        assertEquals(5, JSONObject(calls.single { it.method == "PUT" }.body).getInt("page"))
    }

    @Test
    fun guestCanMarkAToolUsedAndReadItsUpdatedCount() {
        var used = false
        val api =
            fixture(guest = true) { call ->
                when (call.path) {
                    "toolbox/demo" ->
                        JSONObject()
                            .put(
                                "item",
                                JSONObject()
                                    .put("id", 4)
                                    .put("name", "检索目录")
                                    .put("used_by_me", used)
                                    .put("used_count", if (used) 1 else 0),
                            )
                            .toString()
                    "toolbox/items/4/used" -> {
                        assertEquals("POST", call.method)
                        used = true
                        """{"used_count":1,"already":false}"""
                    }
                    else -> throw IOException("Unexpected request " + call.path)
                }
            }
        render {
            ToolLibrary(api, null, "demo", { error("Guest usage does not require sign-in") }) {}
        }
        waitFor("我用过")
        tap("我用过")
        waitFor("已标记用过")
        ui.onNodeWithText("已标记用过").assertIsNotEnabled()
        ui.onNodeWithText("1 人用过").assertExists()
        assertEquals(1, calls.count { it.method == "POST" })
    }

    @Test
    fun recommendationsKeepWebsiteOrderAndOpenInsideAndroid() {
        val api = fixture { c ->
            when (c.path) {
                "toolbox/demo" ->
                    """{"item":{"id":4,"slug":"demo","name":"检索目录","summary":"本地样例","url":"https://example.invalid"},"related":[{"slug":"patents","name":"专利检索","summary":"主标签一致"},{"slug":"general","name":"通用检索","summary":"其他相关项"}]}"""
                "toolbox/patents" ->
                    """{"item":{"id":5,"slug":"patents","name":"专利检索详情","summary":"专利资料","url":"https://example.invalid"}}"""
                else -> throw IOException("Unexpected request " + c.path)
            }
        }
        render {
            var slug by remember { mutableStateOf("demo") }
            ToolLibrary(api, 37, slug, {}) { route ->
                slug =
                    JSONObject(android.net.Uri.decode(route.substringAfterLast('/')))
                        .getString("slug")
            }
        }
        waitFor("检索目录")
        ui.onNode(hasScrollAction()).performScrollToNode(hasText("专利检索"))
        ui.onNodeWithText("专利检索").performClick()
        waitFor("专利检索详情")
        assertEquals(listOf("toolbox/demo", "toolbox/patents"), calls.map { it.path })
    }

    @androidx.test.filters.SdkSuppress(minSdkVersion = 29)
    @Test
    fun selectedDocumentStreamsIntoMultipartAndNativeMathDrawsPixels() {
        val api = fixture { "{}" }
        val resolver = ui.activity.contentResolver
        val uri =
            requireNotNull(
                resolver.insert(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    ContentValues().apply {
                        put(
                            MediaStore.Downloads.DISPLAY_NAME,
                            "rubbish-test-" + System.nanoTime() + ".md",
                        )
                        put(MediaStore.Downloads.MIME_TYPE, "text/markdown")
                    },
                )
            )
        try {
            resolver.openOutputStream(uri)!!.bufferedWriter().use { it.write("# 隔离测试文件") }
            val file = PickedDocument.from(resolver, uri)
            runBlocking {
                api.uploadDocument(
                    "submissions/72/resubmit-with-file",
                    37,
                    resolver,
                    file,
                    1024,
                    note = "仅此轮",
                )
            }
            val upload = calls.single()
            assertTrue(upload.body.contains("# 隔离测试文件"))
            assertTrue(upload.body.contains("仅此轮"))
            assertTrue(upload.body.contains(file.name))
            val catalog = SiteCatalog.load(ui.activity)
            val fileActions = catalog.actions.values.filter { it.media == "multipart/form-data" }
            assertTrue(fileActions.size >= 6)
            for (action in fileActions) {
                val field =
                    requireNotNull(action.body).fields().single { it.string("format") == "binary" }
                val body =
                    action.bodyFor(
                        JSONObject(),
                        mapOf(field.getString("key") to file),
                        resolver,
                        1024,
                    )!!
                val serialized = Buffer().also { body.writeTo(it) }.readUtf8()
                assertTrue(
                    action.path,
                    serialized.contains("name=\"file\"") && serialized.contains("# 隔离测试文件"),
                )
            }
        } finally {
            resolver.delete(uri, null, null)
        }
        val formula = runBlocking {
            RaTeXSpan.create(ui.activity, "\\frac{1}{2}", 22f, Color.BLACK, false)
        }
        val bitmap = Bitmap.createBitmap(160, 120, Bitmap.Config.ARGB_8888)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 22f }
        assertTrue(formula.getSize(paint, "x", 0, 1, null) > 0)
        formula.draw(Canvas(bitmap), "x", 0, 1, 8f, 0, 65, 110, paint)
        val pixels = IntArray(bitmap.width * bitmap.height)
        bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
        assertTrue(pixels.any { Color.alpha(it) > 0 })
        bitmap.recycle()
    }
}
