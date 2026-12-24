package cn.argjiemi.rubbish

import okio.Buffer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class WebRouteParityTest {
    @Test
    fun firstPartyPagesResolveIntoExistingNativeScreens() {
        val catalogue =
            SiteCatalog.parse(
                requireNotNull(
                        listOf(
                                java.io.File("src/main/assets/native-workspace.json"),
                                java.io.File("app/src/main/assets/native-workspace.json"),
                            )
                            .find { it.exists() }
                    )
                    .readText()
            )
        val routes =
            requireNotNull(javaClass.getResourceAsStream("/site-routes.txt")).bufferedReader().use {
                it.readLines()
            }
        assertTrue(
            routes.containsAll(
                listOf(
                    "/admin/people",
                    "/studio/review",
                    "/studio/editorial",
                    "/write",
                    "/submissions/revise",
                )
            )
        )
        // These website surfaces have no native counterpart yet and intentionally open in the browser.
        val browserOnly =
            setOf(
                "/appeals",
                "/auth/oidc/callback",
                "/books",
                "/books/\$slug",
                "/clients",
                "/ops-print",
                "/practice",
                "/practice/\$",
                "/thoughts",
                "/toolbox/academic",
            )
        for (route in routes) {
            val sample = route.split('/').joinToString("/") { if (it.startsWith('$')) "14" else it }
            if (route in browserOnly) {
                assertNull(route, nativeLink(SITE + sample))
                continue
            }
            val native = requireNotNull(nativeLink(SITE + sample)) { "No native screen for $route" }
            if (native.startsWith("task/")) {
                assertTrue(route, catalogue.actions.containsKey(native.split('/')[1]))
            } else if (native.startsWith("space/")) {
                assertTrue(route, catalogue.modules.any { it.key == native.substringAfter('/') })
            }
        }
    }

    @Test
    fun ambiguousPassageUsesSurroundingTextAndArchivedAnchorsStayDistinct() {
        val blocks = NativeMarkdown.blocks("在北面的测站，出现同一结果，样本量较小。\n\n在南面的测站，出现同一结果，样本量较大。")
        assertEquals(1, matchQuotedParagraph(blocks, "出现同一结果", "在南面的测站，", "，样本量较大。"))
        assertNull(matchQuotedParagraph(blocks, "后来更改的句子", "", ""))
        val selection = passageSelection(blocks[1].text.text, "出现同一结果")
        assertEquals("在南面的测站，", selection.getString("prefix"))
        assertEquals("，样本量较大。", selection.getString("suffix"))
        assertTrue(runCatching { passageSelection(blocks[1].text.text, "自行改写的句子") }.isFailure)
        assertEquals("margins/31/82", nativeLink("$SITE/catalog/31?passage=82"))
        assertEquals("reader/31/1.abc123", nativeLink("$SITE/catalog/31?p=1.abc123"))
    }

    @Test
    fun everyNativeOperationSerializesItsDeclaredInput() {
        val asset =
            listOf(
                    java.io.File("src/main/assets/native-workspace.json"),
                    java.io.File("app/src/main/assets/native-workspace.json"),
                )
                .first { it.isFile }
        val actions = SiteCatalog.parse(asset.readText()).actions.values
        fun example(s: JSONObject): Any {
            s.optJSONArray("enum")?.let {
                return it.get(0)
            }
            return when (s.string("type")) {
                "object" ->
                    JSONObject().apply { for (f in s.fields()) put(f.getString("key"), example(f)) }
                "array" ->
                    JSONArray().apply {
                        repeat(maxOf(1, s.optInt("minItems"))) {
                            put(example(s.getJSONObject("items")))
                        }
                    }
                "integer" -> s.optLong("minimum", 1)
                "number" -> s.optDouble("minimum", 1.0)
                "boolean" -> true
                else -> "x".repeat(maxOf(1, s.optInt("minLength")))
            }
        }
        for (action in actions) {
            val params = JSONObject()
            for (p in action.params) params.put(p.getString("key"), example(p))
            assertTrue(action.title, action.parts(params).none { it.isBlank() || '{' in it })
            assertEquals(
                action.title,
                action.params
                    .filter { it.string("where") == "query" }
                    .map { it.string("key") }
                    .toSet(),
                action.query(params).map { it.first }.toSet(),
            )
            val form = action.body
            if (action.media == "multipart/form-data") {
                assertTrue(
                    action.path,
                    requireNotNull(form).fields().any { it.string("format") == "binary" },
                )
            } else if (form != null) {
                val values = example(form) as JSONObject
                assertNull(action.title, invalidField(form, values, action.title))
                val raw =
                    Buffer()
                        .also {
                            requireNotNull(action.bodyFor(values, emptyMap(), null, 0)).writeTo(it)
                        }
                        .readUtf8()
                assertEquals(action.path, values.toString(), raw)
            } else if (action.method == "GET")
                assertNull(action.bodyFor(JSONObject(), emptyMap(), null, 0))
        }
    }
}
