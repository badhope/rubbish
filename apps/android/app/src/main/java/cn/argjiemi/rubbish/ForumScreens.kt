package cn.argjiemi.rubbish

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.launch

private val visibleTopics = setOf("published", "approved", "auto_approved")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ForumScreen(api: JournalApi, account: Account?, open: (Long) -> Unit, login: () -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    var draft by rememberSaveable { mutableStateOf("") }
    var sort by rememberSaveable { mutableStateOf("latest") }
    var page by rememberSaveable { mutableIntStateOf(1) }
    var revision by remember { mutableIntStateOf(0) }
    var composing by rememberSaveable { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    val context = LocalContext.current
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    fun top() { scope.launch { list.scrollToItem(0) } }
    fun search() { focus.clearFocus(); query = draft.trim(); page = 1; revision++; top() }
    val result = readResult(Triple(query, sort, page), revision) { api.topics(query, sort, page) }
    PullToRefreshBox(isRefreshing = revision > 0 && result == ResultState.Busy,
        onRefresh = { revision++ }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(state = list, modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item { Masthead("论坛", "RUBBISH  /  讨论") }
            item {
                OutlinedTextField(draft, { draft = it.take(80) }, label = { Tr("搜索主题") },
                    singleLine = true, modifier = Modifier.fillMaxWidth(),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { search() }),
                    trailingIcon = { TextButton(onClick = { search() }) { Tr("搜索") } })
            }
            item {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("latest" to "最近讨论", "hot" to "热门", "unanswered" to "待回答").forEach { (value, label) ->
                        FilterChip(selected = sort == value, onClick = { sort = value; page = 1; top() }, label = { Tr(label) })
                    }
                }
            }
            item {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    val found = (result as? ResultState.Ready)?.value?.total
                    Tr(found?.let { "$it 个主题" }.orEmpty(), style = MaterialTheme.typography.labelMedium)
                    FilledTonalButton(onClick = { composing = true }) { Tr("发起讨论") }
                }
            }
            when (result) {
                ResultState.Busy -> item { Loading("正在读取主题…") }
                is ResultState.Failed -> item { Failure(result.error, login) { revision++ } }
                is ResultState.Ready -> {
                    val data = result.value
                    if (data.items.isEmpty()) item { Notice("没有找到主题。") }
                    items(data.items, key = { it.id }) { topic ->
                        Column(Modifier.fillMaxWidth().clickable { focus.clearFocus(); open(topic.id) }.padding(vertical = 10.dp),
                            verticalArrangement = Arrangement.spacedBy(5.dp)) {
                            Tr(topic.board.ifEmpty { if (topic.question) "提问" else "讨论" },
                                color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelMedium)
                            Tr(topic.title, style = MaterialTheme.typography.titleMedium, maxLines = 3, overflow = TextOverflow.Ellipsis)
                            Tr("${topic.author}  ·  ${topic.replies} 条回复", style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        HorizontalDivider()
                    }
                    item { PageButtons(page, data.pages) { page = it; top() } }
                }
            }
        }
    }
    if (composing) MessageEditor(api, account, newTopic = true, draftKey = "new-topic", close = { composing = false }) { title, body, question ->
        val created = api.publishTopic(title, body, question, account?.uid)
        composing = false
        revision++
        if (created.status in visibleTopics) open(created.id)
        else Toast.makeText(context, "已提交，主题等待审核。", Toast.LENGTH_LONG).show()
    }
}


@Composable
private fun ForumBlock(api: JournalApi, block: ReadingBlock, owner: Long?) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        BlockText(block)
        for (image in block.text.getStringAnnotations("media-image", 0, block.text.length)) {
            val name = image.item.substringAfterLast('/')
            if (Regex("[0-9a-f]{32}\\.(?:png|jpg|jpeg|gif|webp)").matches(name)) {
                PageImage(api, listOf("media", "images", name), owner, "论坛图片", true)
            }
        }
    }
}

@Composable
internal fun TopicScreen(api: JournalApi, id: Long, account: Account?, login: () -> Unit, openPaper: (Long) -> Unit, focus:Long?=null, open:(String)->Unit={}) {
    var revision by remember { mutableIntStateOf(0) }
    val result = readResult(id, revision) { api.topic(id) }
    Column(Modifier.fillMaxSize().padding(horizontal = 20.dp)) {
        LoadResult(result, "正在读取主题…", { revision++ }, login) { topic ->
            TopicThread(api, topic, account, login, openPaper,focus,open)
        }
    }
}

@Composable
private fun TopicThread(api: JournalApi, topic: Topic, account: Account?, login: () -> Unit, openPaper: (Long) -> Unit, focus:Long?, open:(String)->Unit) {
    val context = LocalContext.current
    var revision by remember { mutableIntStateOf(0) }
    var receipt by remember(topic.id, account?.uid) { mutableStateOf<ForumReply?>(null) }
    LaunchedEffect(receipt?.id) {
        if (receipt != null) {
            kotlinx.coroutines.delay(4200)
            receipt = null
        }
    }
    var focused by rememberSaveable(topic.id,focus) {mutableStateOf(focus)}
    val result = readResult(focused, revision) { api.replies(topic.id,focus=focused) }
    var replying by rememberSaveable { mutableStateOf(false) }
    var parent by rememberSaveable { mutableStateOf<Long?>(null) }
    val canReply = !topic.locked && topic.status in visibleTopics
    val body = remember(topic.body) { NativeMarkdown.blocks(topic.body) }
    val list = rememberLazyListState()
    val more = rememberFormAction()
    var extra by remember(result) { mutableStateOf(emptyList<ForumReply>()) }
    val first = (result as? ResultState.Ready)?.value
    var cursor by remember(result) { mutableStateOf(first?.next) }
    LaunchedEffect(first,focused) {
        val index=first?.items?.indexOfFirst {it.id==focused} ?: -1
        if(index>=0) list.scrollToItem(3+body.size+(if(topic.hasPassage) 1 else 0)+1+index)
    }
    LazyColumn(state = list, modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Tr(listOf(topic.board, topic.author).filter { it.isNotEmpty() }.joinToString("  ·  "),
                style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
            Tr(topic.title, Modifier.semantics { heading() }.padding(top = 6.dp), style = MaterialTheme.typography.headlineSmall)
        }
        if (topic.hasPassage) item {
            Surface(color = MaterialTheme.colorScheme.surfaceContainer, shape = MaterialTheme.shapes.medium) {
                Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Tr("作品引文", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                    if (topic.quote.isNotBlank()) androidx.compose.foundation.text.selection.SelectionContainer {
                        Tr(topic.quote, style = MaterialTheme.typography.bodyLarge)
                    } else Tr("请打开关联作品查看原文。", style = MaterialTheme.typography.bodyMedium)
                    topic.paper?.let { paper -> TextButton({open("margins/$paper/${topic.id}")}) {Tr("在原文里读")} }
                }
            }
        }
        items(body) { ForumBlock(api, it, account?.uid) }
        item {
            Row(Modifier.horizontalScroll(rememberScrollState())) {
                TextButton({open("space/community/"+topic.id)}) {Tr("主题操作")}
                if (topic.status in visibleTopics) TextButton(onClick = { shareLink(context, topic.title, "$SITE/forum/${topic.id}") }) { Tr("分享主题") }
                topic.paper?.let { paper -> TextButton(onClick = { openPaper(paper) }) { Tr("查看关联作品") } }
            }
            HorizontalDivider()
        }
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                Tr(if (topic.question) "回答与回复" else "回复", style = MaterialTheme.typography.titleLarge)
                if (canReply) Button(onClick = { parent = null; replying = true }) { Tr("写回复") }
                else if (topic.locked) Tr("已锁帖", style = MaterialTheme.typography.labelMedium)
            }
        }
        if (first == null) item { LoadResult(result, "正在读取回复…", { revision++ }, login) {} }
        else {
            if(focused!=null) item {TextButton({focused=null}) { Tr("查看全部回复") } }
            val replies = if (topic.question) first.items + extra else extra + first.items
            if (replies.isEmpty()) item { Notice("还没有回复。") }
            val loadNext: () -> Unit = {
                val next = cursor
                if (next != null) more.run {
                    val batch = api.replies(topic.id, next)
                    extra = (if (topic.question) extra + batch.items else batch.items + extra)
                        .filterNot { row -> first.items.any { it.id == row.id } }.distinctBy { it.id }
                    cursor = batch.next
                }
            }
            if (cursor != null && !topic.question) item { TextButton(onClick = loadNext, enabled = !more.busy) { Tr("加载更早的回复") } }
            items(replies, key = { "reply-${it.id}" }) { reply ->
                Column(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Tr(reply.author, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                    receipt?.takeIf { it.id == reply.id && it.xpAwarded > 0 }?.let {
                        Tr("+${it.xpAwarded} 经验 · 感谢你认真回应。", style = MaterialTheme.typography.labelMedium)
                    }
                    if (reply.parentExcerpt.isNotBlank()) Tr("回复「${reply.parentExcerpt}」",
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    remember(reply.body) { NativeMarkdown.blocks(reply.body) }.forEach {
                        ForumBlock(api, it, account?.uid)
                    }
                    if (canReply) TextButton(onClick = { parent = reply.id; replying = true }) { Tr("回复这条") }
                }
                HorizontalDivider()
            }
            if (cursor != null && topic.question) item { TextButton(onClick = loadNext, enabled = !more.busy) { Tr("加载更多回答") } }
            item { FormError(more.error) }
        }
    }
    if (replying) MessageEditor(api, account, newTopic = false, draftKey = "topic-${topic.id}-${parent ?: "root"}", close = { replying = false }) { _, text, _ ->
        receipt = api.publishReply(topic.id, text, account?.uid, parent)
        replying = false
        revision++
    }
}

@Composable
private fun MessageEditor(api: JournalApi, account: Account?, newTopic: Boolean, draftKey: String, close: () -> Unit,
                          send: suspend (String, String, Boolean) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val owner = account?.uid
    val drafts = remember { DraftStore(context) }
    val saved = remember(owner, draftKey) { drafts.load(owner, draftKey) }
    var sent by remember { mutableStateOf(false) }
    var recovered by rememberSaveable(draftKey) { mutableStateOf(saved != null) }
    var imageBusy by remember { mutableStateOf(false) }
    var imageError by remember { mutableStateOf("") }
    var emojiOpen by rememberSaveable { mutableStateOf(false) }
    var body by rememberSaveable(draftKey) { mutableStateOf(saved?.body ?: "") }
    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null && owner != null) {
            scope.launch {
                imageBusy = true; imageError = ""
                try {
                    val doc = withContext(Dispatchers.IO) {
                        PickedDocument.from(context.contentResolver, uri)
                    }
                    val url = api.uploadForumImage(owner, context.contentResolver, doc)
                    body = (body.trimEnd() + "\n\n![图片](" + url + ")\n").trimStart()
                } catch (e: Exception) {
                    imageError = e.actionMessage()
                } finally { imageBusy = false }
            }
        }
    }
    var title by rememberSaveable(draftKey) { mutableStateOf(saved?.title ?: "") }
    var question by rememberSaveable(draftKey) { mutableStateOf(saved?.question ?: false) }
    var discard by rememberSaveable { mutableStateOf(false) }
    val action = rememberFormAction()
    LaunchedEffect(owner, draftKey, title, body, question, action.busy) {
        if (action.busy || sent) return@LaunchedEffect
        delay(450)
        if (!sent) drafts.save(owner, draftKey, title, body, question)
    }
    fun leave() {
        if (!action.busy) {
            if (title.isBlank() && body.isBlank()) {
                drafts.clear(owner, draftKey)
                close()
            } else discard = true
        }
    }
    Dialog(onDismissRequest = ::leave, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding().verticalScroll(rememberScrollState()).padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    TextButton(onClick = ::leave, enabled = !action.busy) { Tr("取消") }
                    Tr(if (newTopic) "发起讨论" else "写回复", style = MaterialTheme.typography.titleMedium)
                    Button(enabled = !action.busy && body.trim().length >= (if (newTopic) 2 else 1) &&
                        (!newTopic || title.trim().length >= 2), onClick = {
                        action.run(onError = { e ->
                            if (e is java.io.IOException && e !is ServiceError)
                                "未收到发送确认，请先查看论坛再决定是否重发。"
                            else e.actionMessage()
                        }) {
                            send(title, body, question)
                            sent = true
                            drafts.clear(owner, draftKey)
                        }
                    }) { Tr(if (action.busy) "发送中…" else "发布") }
                }
                Tr(account?.let { "署名发布 · ${it.name}" } ?: "将以匿名身份发布",
                    style = MaterialTheme.typography.labelMedium)
                if (recovered) {
                    Surface(
                        color = MaterialTheme.colorScheme.secondaryContainer,
                        shape = MaterialTheme.shapes.small,
                    ) {
                        Row(
                            Modifier.fillMaxWidth().padding(start = 12.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Tr(
                                "已恢复上次未发送的草稿。",
                                modifier = Modifier.weight(1f),
                                style = MaterialTheme.typography.bodySmall,
                            )
                            TextButton(
                                onClick = {
                                    title = ""
                                    body = ""
                                    question = false
                                    recovered = false
                                    drafts.clear(owner, draftKey)
                                },
                            ) { Tr("丢弃草稿") }
                        }
                    }
                }
                if (newTopic) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(!question, { question = false }, { Tr("讨论") }, enabled = !action.busy)
                        FilterChip(question, { question = true }, { Tr("提问") }, enabled = !action.busy)
                    }
                    OutlinedTextField(title, { title = it.take(200) }, enabled = !action.busy, singleLine = true,
                        label = { Tr("标题") }, modifier = Modifier.fillMaxWidth())
                }
                OutlinedTextField(body, { body = it.take(if (newTopic) 20000 else 10000) }, enabled = !action.busy,
                    minLines = 6, label = { Tr(if (newTopic) "讨论内容" else "回复内容") }, modifier = Modifier.fillMaxWidth())
                Row(Modifier.fillMaxWidth(), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    TextButton(onClick = { emojiOpen = !emojiOpen }, enabled = !action.busy) { Tr("表情") }
                    TextButton(onClick = { imagePicker.launch("image/*") },
                        enabled = !action.busy && !imageBusy && owner != null) {
                        Tr(if (imageBusy) "上传中…" else "图片")
                    }
                    if (owner == null) Tr("登录后可使用图片与表情。",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (emojiOpen) Row(Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    listOf("🙂","😂","🤔","👍","❤️","🎉","🔥","👀","🌱","📎").forEach { emoji ->
                        TextButton(onClick = { body = body + emoji }, enabled = !action.busy) { Tr(emoji) }
                    }
                }
                if (imageError.isNotBlank()) Text(imageError, color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall)
                FormError(action.error)
            }
        }
    }
    if (discard) AlertDialog(onDismissRequest = { discard = false }, title = { Tr("放弃这段未发布的文字？") },
        confirmButton = {
            TextButton(onClick = {
                drafts.clear(owner, draftKey)
                close()
            }) { Tr("放弃") }
        },
        dismissButton = { TextButton(onClick = { discard = false }) { Tr("继续编辑") } })
}
