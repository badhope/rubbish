package cn.argjiemi.rubbish

import android.content.ContentResolver
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import java.time.LocalDate
import org.json.JSONArray
import org.json.JSONObject

internal val revisionStatuses = setOf("major_revision", "minor_revision", "rework_requested")
internal val editableStatuses = revisionStatuses + "pending"

internal data class FilePolicy(val max: Long, val extensions: Set<String>) {
    fun check(doc: PickedDocument) {
        require(doc.size == null || doc.size in 1..max) { "文件为空或超过 ${max/1048576} MB 上限。" }
        require(
            extensions.isEmpty() || extensions.any { doc.name.endsWith(it, ignoreCase = true) }
        ) {
            "不支持的文件类型。支持 ${extensions.joinToString("、")}"
        }
    }

    companion object {
        fun from(j: JSONObject): FilePolicy {
            val ext = j.getJSONArray("upload_extensions")
            return FilePolicy(
                j.getLong("upload_max_bytes"),
                (0 until ext.length()).map { ext.getString(it) }.toSet(),
            )
        }
    }
}

private val extraFields =
    linkedMapOf(
        "subdiscipline" to "细分学科",
        "article_section" to "文章分区",
        "issue_part" to "合集分部",
        "preview" to "列表导语",
        "keywords" to "关键词",
        "jel_codes" to "分类号",
        "author_affiliations" to "作者单位",
        "corresponding_author_email" to "通讯邮箱",
        "venue" to "来源",
        "doi" to "DOI",
        "download_url" to "下载链接",
        "external_url" to "外部链接",
        "license" to "许可协议",
        "funding" to "资助情况",
        "author_contributions" to "作者贡献",
        "coi_statement" to "利益冲突声明",
        "data_availability" to "数据可用性",
        "publish_at" to "预约公开时间（含时区）",
    )
private val listFields = setOf("authors", "author_affiliations", "jel_codes", "keywords")
private val cloudKeys =
    mapOf(
        "track" to "paperKind",
        "author_affiliations" to "affiliations",
        "article_section" to "articleSection",
        "issue_part" to "issuePart",
        "jel_codes" to "clc",
        "corresponding_author_email" to "correspondingAuthorEmail",
        "download_url" to "downloadUrl",
        "external_url" to "externalUrl",
        "author_contributions" to "authorContributions",
        "coi_statement" to "coiStatement",
        "data_availability" to "dataAvailability",
        "publish_at" to "publishAt",
    )
private val declarationText =
    linkedMapOf(
        "declOriginal" to "本作品由我独立完成，引用他人内容已标注来源。",
        "declConfidential" to "作品不涉及未公开的涉密数据、他人隐私数据或侵权内容。",
        "declCopyright" to "同意本站按所选许可协议公开展示作品，并做基础校对与导出。",
        "declRules" to "我已阅读并同意《写作与发布规范》。",
    )

private fun words(s: String) =
    s.split(Regex("[,，;；、\\n]+")).map(String::trim).filter(String::isNotEmpty)

private fun initialManuscript() =
    JSONObject()
        .put("year", LocalDate.now().year.toString())
        .put("type", "paper")
        .put("track", "serious")

private val placeholder = Regex("TODO|TBD|待补|待填|XXX|Lorem ipsum|占位", RegexOption.IGNORE_CASE)

/** 在线稿落盘后会带 `# 标题 / ## 摘要 / ## 关键词` 刊头；编辑时题录字段已单独回填，正文编辑器只留作者正文。 */
internal fun editableManuscriptMarkdown(body: String, title: String): String {
    val lines = body.replace("\r\n", "\n").split("\n")
    fun nextNonEmpty(from: Int): Int {
        var j = from
        while (j < lines.size && lines[j].isBlank()) j += 1
        return j
    }
    var i = nextNonEmpty(0)
    val titleMatch = Regex("^#\\s+(.+)$").find(lines.getOrNull(i)?.trim().orEmpty())
    if (titleMatch != null) {
        val plain = titleMatch.groupValues[1].replace(Regex("[*_`]"), "").trim()
        val next = nextNonEmpty(i + 1)
        val nextLine = lines.getOrNull(next)?.trim().orEmpty()
        val nextIsFront =
            Regex(
                "^#{2,6}\\s*(摘\\s*要|abstract|关键词|关键字|keywords?)(?:$|\\s*[:：])",
                RegexOption.IGNORE_CASE,
            ).containsMatchIn(nextLine)
        if (plain == title.trim() || nextIsFront) i = next
    }
    val frontHeading =
        Regex(
            "^#{2,6}\\s*(摘\\s*要|abstract|关键词|关键字|keywords?)(?:$|\\s*[:：])",
            RegexOption.IGNORE_CASE,
        )
    val anyHeading = Regex("^#{1,6}\\s+")
    while (i < lines.size) {
        val line = lines[i].trim()
        if (line.isEmpty()) {
            i += 1
            continue
        }
        if (!frontHeading.containsMatchIn(line)) break
        i += 1
        while (i < lines.size && !anyHeading.containsMatchIn(lines[i].trim())) i += 1
    }
    return lines.subList(i, lines.size).joinToString("\n").trimStart('\n')
}

internal fun submissionMeta(form: JSONObject): JSONObject {
    for (k in listOf("title", "discipline", "abstract")) require(form.string(k).isNotBlank()) {
        "请填写" + siteLabel(k)
    }
    require(words(form.string("authors")).isNotEmpty()) { "请填写作者署名。" }
    val year = form.string("year").toIntOrNull()
    require(year != null && year in -3000..2100) { "请填写有效年份。" }
    require(declarationText.keys.all { form.optBoolean(it) }) { "请逐项阅读并确认四项投稿声明。" }
    val text = form.string("manuscript")
    require(text.isNotBlank()) { "请填写正文，或先从所选文件识别正文。" }
    val bad = text.lineSequence().indexOfFirst { placeholder.containsMatchIn(it) }
    require(bad < 0) { "正文第 ${bad+1} 行还有未完成标记，请检查后再提交。" }
    val meta =
        JSONObject()
            .put("year", year)
            .put("type", form.getString("type"))
            .put("track", form.string("track").ifBlank { "serious" })
    for (k in (listOf("title", "discipline", "abstract", "authors") + extraFields.keys)) {
        val value = form.string(k)
        if (k in listFields) meta.put(k, JSONArray(words(value))) else meta.setText(k, value)
    }
    return meta
}

internal class AuthorProgress {
    var id: Long? = null
    var acknowledged = false
    var metadata: String? = null
    var uploaded: PickedDocument? = null
    var manuscript: String? = null
    var uncertain = false
}

internal suspend fun JournalApi.sendManuscript(
    owner: Long,
    existing: Long?,
    form: JSONObject,
    doc: PickedDocument?,
    resolver: ContentResolver?,
    policy: FilePolicy,
    progress: AuthorProgress,
): Long {
    val meta = submissionMeta(form)
    doc?.let(policy::check)
    require(!progress.uncertain) { "上次创建请求的结果尚未确认，请先到我的投稿核对。" }
    if (existing == null && !progress.acknowledged) {
        jsonOperation("gamification/rules/ack", owner, "POST")
        progress.acknowledged = true
    }
    val body = form.getString("manuscript")
    var id = progress.id ?: existing
    if (id == null) {
        val response =
            try {
                // Review can start as soon as this POST commits. Include the final
                // text in the first version before attaching the optional original.
                val payload = JSONObject(meta.toString()).put("body_markdown", body)
                jsonOperation("submissions", owner, "POST", payload)
            } catch (e: Exception) {
                if (e !is ServiceError || e.status >= 500) progress.uncertain = true
                throw e
            }
        id = response.getLong("id")
        progress.id = id
        progress.metadata = meta.toString()
        progress.manuscript = body
    } else if (progress.metadata != meta.toString()) {
        jsonOperation("submissions/$id", owner, "PATCH", meta)
        progress.metadata = meta.toString()
    }
    if (doc != null && progress.uploaded != doc) {
        if (existing == null) {
            require(progress.manuscript == body) { "正文已提交，请先到我的投稿核对原稿。" }
            uploadDocument(
                "submissions/$id/versions/1/file",
                owner,
                requireNotNull(resolver),
                doc,
                policy.max,
                method = "PUT",
            )
        } else {
            uploadDocument("submissions/$id/files", owner, requireNotNull(resolver), doc, policy.max)
            progress.manuscript = null
        }
        progress.uploaded = doc
    }
    if (progress.manuscript != body) {
        jsonOperation("submissions/$id/markdown", owner, "PUT", JSONObject().put("content", body))
        progress.manuscript = body
    }
    return id
}

internal class AuthorState : TaskState() {
    var progress = AuthorProgress()
    var policy: FilePolicy? by mutableStateOf(null)
    var initialized by mutableStateOf(false)
    var confirmation by mutableStateOf(false)
    var success: Long? by mutableStateOf(null)
}

@Composable
internal fun Tick(
    label: String,
    checked: Boolean,
    enabled: Boolean = true,
    change: (Boolean) -> Unit,
) {
    Row(
        Modifier.fillMaxWidth()
            .toggleable(
                checked,
                enabled = enabled,
                role = androidx.compose.ui.semantics.Role.Checkbox,
                onValueChange = change,
            )
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(checked, null, enabled = enabled)
        Spacer(Modifier.width(10.dp))
        Tr(label)
    }
}

@Composable
internal fun ManuscriptStudio(api: JournalApi, owner: Long, id: Long?, open: (String) -> Unit) {
    val state: AuthorState = viewModel(key = "author-$owner-$id")
    val resolver = LocalContext.current.contentResolver
    var step by rememberSaveable { mutableIntStateOf(0) }
    var more by rememberSaveable { mutableStateOf(false) }
    fun initialize() =
        state.launchTask {
            state.policy = FilePolicy.from(api.jsonOperation("capabilities", owner))
            val data = initialManuscript()
            if (id != null) {
                val orig = api.jsonOperation("submissions/$id", owner)
                require(
                    orig.getLong("submitted_by") == owner &&
                        orig.string("status") in editableStatuses
                ) {
                    "当前稿件状态不可编辑。"
                }
                for (k in
                    listOf("title", "authors", "year", "type", "track", "discipline", "abstract") +
                        extraFields.keys) {
                    val v = orig.opt(k)
                    if (v is JSONArray)
                        data.put(k, (0 until v.length()).joinToString("、") { v.getString(it) })
                    else if (v != null && v != JSONObject.NULL) data.put(k, v.toString())
                }
                for (k in declarationText.keys) data.put(k, true)
                val markdown = api.jsonOperation("submissions/$id/markdown", owner).string("content")
                data.put(
                    "manuscript",
                    editableManuscriptMarkdown(markdown, orig.string("title")),
                )
            }
            state.body = data
            state.initialized = true
        }
    LaunchedEffect(state) { if (!state.initialized && !state.working) initialize() }
    val f = state.body
    fun set(k: String, v: Any?) {
        state.body = f.withValue(k, v)
    }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (!state.initialized) {
            if (state.working) Loading("正在打开编辑器…") else Notice(state.message, "重试", ::initialize)
            return@Column
        }
        state.success?.let { saved ->
            Tr("稿件已保存", style = MaterialTheme.typography.headlineSmall)
            Button({ open("submission/$saved") }) { Tr("查看稿件进度") }
            if (id == null)
                TextButton({
                    state.body = initialManuscript()
                    state.files.clear()
                    state.progress = AuthorProgress()
                    state.success = null
                    step = 0
                }) {
                    Tr("另写一篇")
                }
            return@Column
        }
        val enabled = !state.working
        NativeChoice(
            "投稿步骤",
            step.toString(),
            listOf("0" to "撰写正文", "1" to "署名与资料", "2" to "核对提交"),
            enabled,
        ) {
            step = it.toInt()
        }
        when (step) {
            0 -> {
                NativeText("标题", f.string("title"), enabled) { set("title", it) }
                DocumentPicker("选择原稿文件", state.files["file"], enabled) {
                    if (it == null) state.files.remove("file") else state.files["file"] = it
                }
                state.files["file"]?.let { file ->
                    TextButton(
                        {
                            state.launchTask {
                                state.policy!!.check(file)
                                val converted =
                                    api.uploadDocument(
                                        "submissions/convert-preview",
                                        owner,
                                        resolver,
                                        file,
                                        state.policy!!.max,
                                    )
                                val text = converted.string("markdown")
                                require(text.isNotBlank()) { "未识别到正文，请手动填写。" }
                                state.params = state.params.withValue("converted", text)
                            }
                        },
                        enabled = enabled,
                    ) {
                        Tr("从所选文件识别正文")
                    }
                }
                if (state.params.has("converted"))
                    OutlinedButton({
                        set("manuscript", state.params.getString("converted"))
                        state.params = state.params.withValue("converted", null)
                    }) {
                        Tr("使用识别结果替换正文")
                    }
                NativeText("正文（Markdown）", f.string("manuscript"), enabled, 7) {
                    set("manuscript", it)
                }
            }
            1 -> {
                NativeChoice(
                    "作品类型",
                    f.string("type"),
                    listOf("paper", "book", "dataset", "tutorial").map { it to choiceLabel(it) },
                    enabled,
                ) {
                    set("type", it)
                }
                if (f.string("type") == "paper")
                    NativeChoice(
                        "论文类别",
                        f.string("track"),
                        listOf("serious" to "实证研究", "absurd" to "荒诞写作"),
                        enabled,
                    ) {
                        set("track", it)
                    }
                for ((k, label) in
                    listOf(
                        "authors" to "作者（多位用顿号分隔）",
                        "year" to "年份",
                        "discipline" to "学科或话题",
                        "abstract" to "摘要或开头",
                    )) NativeText(
                    label,
                    f.string(k),
                    enabled,
                    if (k == "abstract") 3 else 1,
                    number = k == "year",
                ) {
                    set(k, it)
                }
                TextButton({ more = !more }) { Tr(if (more) "收起选填资料" else "填写来源、许可和其他资料") }
                if (more)
                    for ((k, l) in extraFields) NativeText(l, f.string(k), enabled) { set(k, it) }
            }
            else -> {
                Tr(
                    f.string("title").ifBlank { "尚未填写标题" },
                    style = MaterialTheme.typography.headlineSmall,
                )
                Tr(
                    listOf(f.string("authors"), f.string("discipline"), f.string("year"))
                        .filter(String::isNotEmpty)
                        .joinToString(" · ")
                )
                Tr(f.string("abstract"))
                Tr("正文 ${f.string("manuscript").length} 字")
                TextButton({ open("guide/policies") }) { Tr("阅读写作与发布规范") }
                for ((k, l) in declarationText) Tick(l, f.optBoolean(k), enabled) { set(k, it) }
                Button(
                    {
                        state.launchTask {
                            submissionMeta(state.body)
                            state.files["file"]?.let(state.policy!!::check)
                            state.confirmation = true
                        }
                    },
                    enabled = enabled && !state.progress.uncertain,
                ) {
                    Tr(if (id == null) "核对并提交新稿" else "核对并保存修改")
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (step > 0) TextButton({ step-- }, enabled = enabled) { Tr("上一步") }
            if (step < 2) Button({ step++ }, enabled = enabled) { Tr("下一步") }
        }
        if (id == null) {
            TextButton(
                {
                    state.launchTask {
                        val draft = JSONObject()
                        for (k in f.keys()) if (k != "manuscript")
                            draft.put(cloudKeys[k] ?: k, f.get(k))
                        api.jsonOperation(
                            "submissions/draft",
                            owner,
                            "PUT",
                            JSONObject().put("payload", draft).put("body", f.string("manuscript")),
                        )
                        state.message = "草稿已保存，网页端也可继续编辑。"
                    }
                },
                enabled = enabled,
            ) {
                Tr("保存云草稿")
            }
            TextButton(
                {
                    state.launchTask {
                        val cloud =
                            api.jsonOperation("submissions/draft", owner).optJSONObject("draft")
                                ?: error("没有云草稿。")
                        val p = cloud.getJSONObject("payload")
                        val restored = initialManuscript()
                        for (k in p.keys()) restored.put(
                            cloudKeys.entries.firstOrNull { it.value == k }?.key ?: k,
                            p.get(k),
                        )
                        restored.put("manuscript", cloud.string("body"))
                        state.params = state.params.withValue("cloud", restored)
                    }
                },
                enabled = enabled,
            ) {
                Tr("读取云草稿")
            }
            if (state.params.has("cloud"))
                OutlinedButton({
                    state.body = state.params.getJSONObject("cloud")
                    state.files.clear()
                    state.params = state.params.withValue("cloud", null)
                }) {
                    Tr("用云草稿替换当前文字")
                }
        }
        if (state.progress.id != null || state.progress.uncertain)
            TextButton({ open("workbench") }) { Tr("到我的投稿核对结果") }
        FormError(state.message)
    }
    if (state.confirmation)
        AlertDialog(
            onDismissRequest = { state.confirmation = false },
            title = { Tr(if (id == null) "提交这份稿件？" else "保存本次修改？") },
            text = { Tr(f.string("title")) },
            confirmButton = {
                TextButton({
                    state.confirmation = false
                    state.launchTask {
                        state.success =
                            api.sendManuscript(
                                owner,
                                id,
                                state.body,
                                state.files["file"],
                                resolver,
                                state.policy!!,
                                state.progress,
                            )
                    }
                }) {
                    Tr("确认")
                }
            },
            dismissButton = { TextButton({ state.confirmation = false }) { Tr("继续编辑") } },
        )
}

@Composable
internal fun RevisionStudio(api: JournalApi, owner: Long, id: Long, open: (String) -> Unit) {
    val state: TaskState = viewModel(key = "revision-$owner-$id")
    var revision by remember { mutableIntStateOf(0) }
    val resolver = LocalContext.current.contentResolver
    val info =
        readResult(id, revision) {
            api.jsonOperation("submissions/$id", owner) to
                FilePolicy.from(api.jsonOperation("capabilities", owner))
        }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        LoadResult(info, "正在读取稿件…", { revision++ }) { (record, policy) ->
            if (state.completed) {
                Notice("修改稿已提交。", "查看稿件", { open("submission/$id") })
                return@LoadResult
            }
            if (
                record.optLong("submitted_by") != owner ||
                    record.string("status") !in revisionStatuses
            ) {
                Notice("这份稿件当前无需重投。")
                return@LoadResult
            }
            Tr(record.string("title"), style = MaterialTheme.typography.headlineSmall)
            listOf("triage_note", "editor_note", "rework_note").forEach { k ->
                if (record.string(k).isNotBlank()) Tr(record.string(k))
            }
            TextButton({ open("studio/$id") }) { Tr("编辑稿件正文") }
            DocumentPicker("选择本轮修改稿", state.files["file"], !state.working) {
                if (it == null) state.files.remove("file") else state.files["file"] = it
                state.body = state.body.withValue("reuse", false)
            }
            val reusable =
                record.string("file_path").isNotBlank() ||
                    record.string("markdown_path").isNotBlank()
            if (reusable && state.files.isEmpty())
                Tick("沿用已保存的稿件", state.body.optBoolean("reuse"), !state.working) {
                    state.body = state.body.withValue("reuse", it)
                }
            NativeText("本轮修改说明", state.body.string("note"), !state.working, 3) {
                state.body = state.body.withValue("note", it)
            }
            Button(
                { state.checking = "确认重投本轮修改稿？" },
                enabled =
                    !state.working &&
                        (state.files.isNotEmpty() || reusable && state.body.optBoolean("reuse")),
            ) {
                Tr("重投修改稿")
            }
            FormError(state.message)
            if (state.checking != null)
                AlertDialog(
                    onDismissRequest = { state.checking = null },
                    title = { Tr(state.checking!!) },
                    text = { Tr(record.string("title")) },
                    confirmButton = {
                        TextButton({
                            state.checking = null
                            state.launchTask {
                                val file = state.files["file"]
                                val note = state.body.string("note")
                                if (file != null) {
                                    policy.check(file)
                                    api.uploadDocument(
                                        "submissions/$id/resubmit-with-file",
                                        owner,
                                        resolver,
                                        file,
                                        policy.max,
                                        note = note,
                                    )
                                } else
                                    api.jsonOperation(
                                        "submissions/$id/resubmit",
                                        owner,
                                        "POST",
                                        JSONObject().apply { setText("note", note) },
                                    )
                                state.completed = true
                            }
                        }) {
                            Tr("确认重投")
                        }
                    },
                    dismissButton = { TextButton({ state.checking = null }) { Tr("返回") } },
                )
        }
    }
}
