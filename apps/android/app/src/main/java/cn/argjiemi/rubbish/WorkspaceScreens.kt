package cn.argjiemi.rubbish

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import java.io.File
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

internal open class TaskState : ViewModel() {
    var params by mutableStateOf(JSONObject())
    var body by mutableStateOf(JSONObject())
    val files = mutableStateMapOf<String, PickedDocument>()
    var result by mutableStateOf<Any?>(null)
    var checking by mutableStateOf<String?>(null)
    var working by mutableStateOf(false)
    var message by mutableStateOf("")
    var completed by mutableStateOf(false)
    var started = false
    var download by mutableStateOf<File?>(null)
    var mime by mutableStateOf("application/octet-stream")

    fun launchTask(action: suspend () -> Unit) {
        if (working) return
        working = true
        message = ""
        viewModelScope.launch {
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                message =
                    if (e is IllegalArgumentException) e.message.orEmpty() else e.actionMessage()
            } finally {
                working = false
            }
        }
    }

    fun clearFile() {
        download?.delete()
        download = null
    }

    override fun onCleared() {
        clearFile()
    }
}

@Composable
internal fun SiteArea(
    api: JournalApi,
    account: Account?,
    route: String,
    catalog: SiteCatalog,
    login: () -> Unit,
    open: (String) -> Unit,
    mailToken: String? = null,
) {
    var retry by remember { mutableIntStateOf(0) }
    val identity = readResult(account?.uid, retry) { api.siteIdentity(account?.uid) }
    LoadResult(identity, "正在读取功能权限…", { retry++ }, login) { who ->
        val parts = route.split('/', limit = 3)
        when (parts.first()) {
            "editor",
            "manage" -> {
                if (who.uid == null) Notice("登录后可进入工作台。", "登录", login)
                else if (parts.first() == "editor" && who.allows("editor"))
                    EditorialDesk(api, who, catalog, parts.getOrNull(1)?.toLongOrNull(), open)
                else if (
                    parts.first() == "manage" && (who.allows("editor") || who.allows("economy"))
                )
                    ManagementDesk(who, catalog, open)
                else Notice("当前账号没有此项权限。")
            }
            "task" -> {
                val action = catalog.actions[parts.getOrNull(1)]
                if (action == null) Notice("这项操作已更新，请返回功能目录。")
                else if (!who.allows(action.role)) {
                    if (who.uid == null) Notice("登录后可查看这项功能。", "登录", login)
                    else Notice("当前账号没有此项权限。")
                } else {
                    val seed =
                        remember(route) {
                            runCatching { JSONObject(Uri.decode(parts.getOrNull(2).orEmpty())) }
                                .getOrDefault(JSONObject())
                        }
                    if (action.method == "GET" && action.path == "toolbox")
                        ToolLibrary(api, who.uid, null, login, open)
                    else if (
                        action.method == "GET" &&
                            action.path == "toolbox/{slug}" &&
                            seed.string("slug").isNotBlank()
                    )
                        ToolLibrary(api, who.uid, seed.string("slug"), login, open)
                    else SiteTask(api, who, catalog, action, seed, open, mailToken)
                }
            }
            else -> {
                val selected = catalog.modules.find { it.key == parts.getOrNull(1) }
                var search by rememberSaveable { mutableStateOf("") }
                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(20.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    item {
                        Masthead(selected?.title ?: "全站功能", "RUBBISH  /  工作区")
                        Spacer(Modifier.height(10.dp))
                        NativeText("查找功能", search) { search = it }
                    }
                    if (selected == null && who.uid == null)
                        item { TextButton(login) { Tr("登录查看我的功能") } }
                    if (selected?.key == "account")
                        item { OutlinedButton({ open("passkey") }) { Tr("添加通行密钥") } }
                    if (selected == null && search.isBlank())
                        item {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                FilledTonalButton({ open("workbench") }) { Tr("创作工作台") }
                                OutlinedButton({ open("guide") }) { Tr("使用指南") }
                            }
                            if (who.allows("editor"))
                                OutlinedButton({ open("editor") }) { Tr("编辑工作台") }
                            if (who.allows("editor") || who.allows("economy"))
                                OutlinedButton({ open("manage") }) { Tr("管理后台") }
                        }
                    for (m in
                        catalog.modules.filter { selected == null || it.key == selected.key }) {
                        val allowed = m.actions.filter { who.allows(it.role) }
                        if (allowed.isEmpty()) continue
                        if (selected == null && search.isBlank())
                            item(key = m.key) {
                                ListItem(
                                    headlineContent = { Tr(m.title) },
                                    modifier = Modifier.clickable { open("space/" + m.key) },
                                )
                                HorizontalDivider()
                            }
                        else {
                            val matches =
                                allowed.filter {
                                    search.isBlank() ||
                                        it.title.contains(search, true) ||
                                        m.title.contains(search, true)
                                }
                            if (matches.isNotEmpty() && selected == null)
                                item { Tr(m.title, style = MaterialTheme.typography.titleMedium) }
                            items(matches, key = { it.key }) { action ->
                                val sourceId = parts.getOrNull(2)?.toLongOrNull()
                                val ref =
                                    when (selected?.key) {
                                        "community" -> "topic_id"
                                        "paper",
                                        "lists" -> "resource_id"
                                        "creator" -> "submission_id"
                                        else -> null
                                    }
                                val context =
                                    JSONObject().apply {
                                        if (sourceId != null && ref != null) put(ref, sourceId)
                                    }
                                ListItem(
                                    headlineContent = { Tr(action.title) },
                                    modifier = Modifier.clickable { open(action.route(context)) },
                                )
                                HorizontalDivider()
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SiteTask(
    api: JournalApi,
    who: SiteIdentity,
    catalog: SiteCatalog,
    action: SiteAction,
    seed: JSONObject,
    open: (String) -> Unit,
    mailToken: String?,
) {
    val app = LocalContext.current.applicationContext
    val state: TaskState = viewModel(key = "site-${who.uid}-${action.key}-$seed")
    val owner = who.uid
    LaunchedEffect(mailToken) {
        if (mailToken != null && action.path in setOf("auth/verify-email", "users/me/restore")) {
            state.body = state.body.withValue("token", mailToken)
            state.completed = false
        }
    }
    val fileFields =
        action.body
            ?.fields()
            ?.filter {
                it.string("format") == "binary" ||
                    it.optJSONObject("items")?.string("format") == "binary"
            }
            .orEmpty()
    val visibleBody =
        action.body?.let { s ->
            JSONObject(s.toString()).apply {
                put(
                    "fields",
                    JSONArray(
                        s.fields().filterNot { f ->
                            f in fileFields ||
                                f.string("format") == "binary" ||
                                f.optJSONObject("items")?.string("format") == "binary"
                        }
                    ),
                )
            }
        }
    suspend fun execute() {
        require(api.account.value?.uid == owner) { "账号已变更，请重新打开。" }
        val args = state.params
        val body =
            action.bodyFor(
                state.body,
                state.files,
                app.contentResolver,
                if (state.files.isEmpty()) 0L
                else api.jsonOperation("capabilities", owner).getLong("upload_max_bytes"),
            )
        if (action.downloads) {
            val tmp =
                withContext(Dispatchers.IO) {
                    File.createTempFile("rubbish-document-", ".download", app.cacheDir)
                }
            try {
                val mime =
                    api.download(
                        action.parts(args),
                        owner,
                        action.query(args),
                        tmp,
                        action.method,
                        body,
                        allowFileRedirect = true,
                    )
                state.clearFile()
                state.download = tmp
                state.mime = mime
            } catch (e: Exception) {
                tmp.delete()
                throw e
            }
        } else {
            val raw =
                api.operation(action.parts(args), owner, action.method, action.query(args), body)
                    .body
            state.result = withContext(Dispatchers.Default) { parseSiteResult(raw) }
        }
        state.completed = true
        if (action.changes)
            for (k in state.body.keys().asSequence().toList()) if (isSecretField(k))
                state.body = state.body.withValue(k, null)
    }
    fun validate() {
        for (p in action.params) {
            val k = p.getString("key")
            invalidField(p, state.params.opt(k), siteLabel(k))?.let {
                throw IllegalArgumentException(it)
            }
        }
        visibleBody?.let {
            invalidField(it, state.body, action.title)?.let { issue ->
                throw IllegalArgumentException(issue)
            }
        }
        for (f in fileFields) require(
            !f.optBoolean("required") || state.files.containsKey(f.getString("key"))
        ) {
            "请选择文件"
        }
    }
    fun start() {
        state.launchTask {
            validate()
            if (action.changes && !action.downloads)
                state.checking = api.checkSiteChange(action, owner, state.params, state.body)
            else execute()
        }
    }
    LaunchedEffect(state) {
        if (!state.started) {
            state.started = true
            for (k in seed.keys()) if (action.params.any { it.string("key") == k })
                state.params = state.params.withValue(k, seed.opt(k))
            for (k in seed.keys()) if (action.body?.fields()?.any { it.string("key") == k } == true)
                state.body = state.body.withValue(k, seed.opt(k))
            if (
                seed.has("reviewer_id") &&
                    action.body?.fields()?.any { it.string("key") == "reviewer_ids" } == true
            )
                state.body =
                    state.body.withValue("reviewer_ids", JSONArray().put(seed.get("reviewer_id")))
            if (
                !action.changes &&
                    !action.downloads &&
                    action.params.none {
                        it.optBoolean("required") && state.params.isNull(it.getString("key"))
                    }
            )
                start()
        }
    }
    val downloadLauncher =
        rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument(state.mime)) { uri
            ->
            if (uri != null)
                state.launchTask {
                    val file = state.download ?: error("请重新生成文件。")
                    withContext(Dispatchers.IO) {
                        app.contentResolver.openOutputStream(uri, "wt")?.use { out ->
                            file.inputStream().use { it.copyTo(out) }
                        } ?: error("无法写入所选位置。")
                    }
                    state.message = "已保存到所选位置。"
                }
        }
    val privateHeads = setOf("account", "ai", "verification")
    val activity = androidx.activity.compose.LocalActivity.current
    val secretScreen =
        action.module in privateHeads ||
            action.body?.fields()?.any { isSecretField(it.string("key")) } == true
    DisposableEffect(activity, secretScreen) {
        val window = activity?.window
        val flag = android.view.WindowManager.LayoutParams.FLAG_SECURE
        val alreadyProtected = window?.attributes?.flags?.and(flag) == flag
        if (secretScreen && !alreadyProtected) window?.addFlags(flag)
        onDispose { if (secretScreen && !alreadyProtected) window?.clearFlags(flag) }
    }
    val scroll = rememberScrollState()
    Column(
        Modifier.fillMaxSize().verticalScroll(scroll).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Tr(
            action.title,
            Modifier.semantics { heading() },
            style = MaterialTheme.typography.headlineSmall,
        )
        var showFilters by rememberSaveable {
            mutableStateOf(action.changes || action.params.any { it.optBoolean("required") })
        }
        if (action.params.isNotEmpty()) {
            TextButton({ showFilters = !showFilters }) { Tr(if (showFilters) "收起条件" else "筛选条件") }
            if (showFilters)
                for (p in action.params) key(p.string("key")) {
                    val k = p.getString("key")
                    NativeField(p, siteLabel(k), state.params.opt(k), !state.working) {
                        state.params = state.params.withValue(k, it)
                        state.completed = false
                    }
                }
        }
        if (visibleBody != null)
            NativeFields(visibleBody, state.body, !state.working) {
                state.body = it
                state.completed = false
            }
        for (f in fileFields) {
            val k = f.getString("key")
            DocumentPicker("选择" + siteLabel(k), state.files[k], !state.working) {
                if (it == null) state.files.remove(k) else state.files[k] = it
                state.completed = false
            }
        }
        Button(
            onClick = ::start,
            enabled = !state.working && !(state.completed && action.changes && !action.downloads),
        ) {
            Tr(
                if (state.working) "正在处理…"
                else if (action.downloads) "准备下载" else if (action.changes) "核对并继续" else "查看结果"
            )
        }
        if (state.completed && action.changes && !action.downloads)
            Tr("已完成", color = MaterialTheme.colorScheme.primary)
        FormError(state.message)
        if (state.download != null)
            OutlinedButton({
                val suffix =
                    when (state.mime) {
                        "application/pdf" -> ".pdf"
                        "application/zip" -> ".zip"
                        "text/csv" -> ".csv"
                        "application/json" -> ".json"
                        "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ->
                            ".docx"
                        "text/markdown" -> ".md"
                        else ->
                            state.params
                                .string("format")
                                .takeIf {
                                    it in setOf("docx", "pdf", "md", "bib", "ris", "csv", "json")
                                }
                                ?.let { "." + it }
                                .orEmpty()
                    }
                downloadLauncher.launch(
                    state.params.string("filename").ifBlank { action.title + suffix }
                )
            }) {
                Tr("保存到设备")
            }
        state.result?.let { result ->
            HorizontalDivider()
            val related = catalog.actions.values.filter { who.allows(it.role) }
            SiteResult(result, action, rowContext(action, state.params, seed), related, open)
        }
    }
    if (state.checking != null) {
        val identifiers =
            action.pathKeys.joinToString(" · ") { siteLabel(it) + " " + state.params.opt(it) }
        val changes =
            (state.params.keys().asSequence() + state.body.keys().asSequence())
                .distinct()
                .filterNot(::isSecretField)
                .take(8)
                .joinToString("\n") { k ->
                    siteLabel(k) +
                        "  " +
                        (state.body.opt(k) ?: state.params.opt(k)).toString().take(105)
                }
        AlertDialog(
            onDismissRequest = { state.checking = null },
            title = { Tr("确认" + action.title) },
            text = {
                Column(
                    Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (identifiers.isNotEmpty()) Tr(identifiers)
                    if (changes.isNotEmpty()) Tr(changes)
                    if (!state.checking.isNullOrEmpty()) Tr(state.checking!!)
                }
            },
            confirmButton = {
                TextButton({
                    state.checking = null
                    state.launchTask { execute() }
                }) {
                    Tr("确认" + action.title)
                }
            },
            dismissButton = { TextButton({ state.checking = null }) { Tr("返回修改") } },
        )
    }
}

private fun recordTitle(o: JSONObject): String =
    listOf(
            "title",
            "submission_title",
            "name",
            "display_name",
            "username",
            "subject",
            "label",
            "message",
            "summary",
            "description",
            "body",
            "slug",
            "id",
        )
        .firstNotNullOfOrNull { k ->
            (o.opt(k) as? String)?.takeIf(String::isNotBlank)
                ?: (o.opt(k) as? Number)?.let { "编号 $it" }
        }
        .orEmpty()
        .take(140)

@Composable
private fun SiteResult(
    value: Any?,
    origin: SiteAction,
    seed: JSONObject,
    actions: List<SiteAction>,
    open: (String) -> Unit,
    depth: Int = 0,
    name: String = "",
) {
    when (value) {
        is JSONObject -> {
            if (value.length() == 0) {
                Tr("没有更多记录。")
                return
            }
            val dataKeys =
                value
                    .keys()
                    .asSequence()
                    .filterNot {
                        value.isNull(it) ||
                            it in setOf("file_path", "markdown_path", "storage_path")
                    }
                    .toList()
            val refs = rowContext(origin, value, seed)
            val siblings =
                if (depth > 0 && refs.length() > 0)
                    actions.filter {
                        it.module == origin.module &&
                            it.key != origin.key &&
                            it.pathKeys.isNotEmpty() &&
                            it.pathKeys.all { k -> !refs.isNull(k) }
                    }
                else emptyList()
            val primary =
                when {
                    refs.has("assignment_id") && origin.module == "reviewer" ->
                        "assignment/" + refs.optLong("assignment_id")
                    refs.has("submission_id") && origin.module == "editor" ->
                        "editor/" + refs.optLong("submission_id")
                    refs.has("submission_id") && origin.module == "creator" ->
                        "submission/" + refs.optLong("submission_id")
                    refs.has("resource_id") -> "paper/" + refs.optLong("resource_id")
                    refs.has("topic_id") -> "topic/" + refs.optLong("topic_id")
                    else -> null
                }
            if (primary != null) TextButton({ open(primary) }) { Tr("打开对应内容") }
            if (siblings.isNotEmpty()) {
                var menu by remember { mutableStateOf(false) }
                Box {
                    OutlinedButton({ menu = true }) { Tr("处理这条记录") }
                    DropdownMenu(
                        menu,
                        { menu = false },
                        modifier = Modifier.heightIn(max = 400.dp),
                    ) {
                        for (next in siblings) DropdownMenuItem(
                            text = { Tr(next.title) },
                            onClick = {
                                menu = false
                                open(next.route(refs))
                            },
                        )
                    }
                }
            }
            for (k in dataKeys) key(k) {
                val v = value.get(k)
                val complex = v is JSONObject || v is JSONArray
                if (complex || isSecretField(k)) {
                    var expanded by remember {
                        mutableStateOf(
                            depth == 0 &&
                                (k in setOf("data", "items", "results") || dataKeys.size == 1) &&
                                !isSecretField(k)
                        )
                    }
                    val count = if (v is JSONArray) "（${v.length()}）" else ""
                    TextButton({ expanded = !expanded }) {
                        Tr(siteLabel(k) + count + if (expanded) "  ▴" else "  ▾")
                    }
                    if (expanded)
                        Column(
                            Modifier.padding(start = 8.dp),
                            verticalArrangement = Arrangement.spacedBy(5.dp),
                        ) {
                            SiteResult(v, origin, refs, actions, open, depth + 1, k)
                        }
                } else if (v.toString().isNotBlank()) {
                    Tr(
                        siteLabel(k),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.primary,
                    )
                    SelectionContainer {
                        Tr(choiceLabel(v.toString()), style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }
        is JSONArray -> {
            if (value.length() == 0) Tr("暂无记录。")
            var limit by remember(value) { mutableIntStateOf(12) }
            for (i in 0 until minOf(value.length(), limit)) key(i) {
                val row = value.opt(i)
                if (row is JSONObject) {
                    var expanded by remember(row) { mutableStateOf(false) }
                    ListItem(
                        headlineContent = { Tr(recordTitle(row).ifBlank { "记录 ${i+1}" }) },
                        supportingContent = {
                            row.string("status").takeIf(String::isNotBlank)?.let {
                                Tr(workflowStatus(it))
                            }
                        },
                        modifier = Modifier.clickable { expanded = !expanded },
                    )
                    if (expanded) SiteResult(row, origin, seed, actions, open, depth + 1)
                    HorizontalDivider()
                } else SiteResult(row, origin, seed, actions, open, depth + 1, name)
            }
            if (value.length() > limit) TextButton({ limit += 24 }) { Tr("显示更多") }
        }
        null,
        JSONObject.NULL -> Unit
        else -> SelectionContainer { Tr(choiceLabel(value.toString())) }
    }
}
