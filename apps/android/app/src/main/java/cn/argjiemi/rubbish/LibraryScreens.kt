package cn.argjiemi.rubbish

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

sealed interface ResultState<out T> {
    data object Busy : ResultState<Nothing>
    data class Ready<T>(val value: T) : ResultState<T>
    data class Failed(val error: Exception) : ResultState<Nothing>
}

@Composable
fun <T> readResult(firstKey: Any?, secondKey: Any?, fetch: suspend () -> T): ResultState<T> {
    return key(firstKey, secondKey) {
        val state by produceState<ResultState<T>>(ResultState.Busy) {
            value = try { ResultState.Ready(fetch()) }
            catch (e: CancellationException) { throw e }
            catch (e: Throwable) {
                // A malformed response or native parser failure must show a
                // readable error page instead of taking the whole app down.
                ResultState.Failed(e as? Exception ?: IllegalStateException("页面加载失败，请重试。", e))
            }
        }
        state
    }
}

@Composable
fun Failure(error: Exception, signIn: () -> Unit, retry: () -> Unit) {
    if ((error as? ServiceError)?.signInNeeded == true) Notice(error.readerMessage(), "登录", signIn)
    else Notice(error.readerMessage(), "重试", retry)
}

class CatalogState(private val api: JournalApi) {
    var papers by mutableStateOf(emptyList<Paper>()); private set
    var total by mutableStateOf<Int?>(null); private set
    var more by mutableStateOf(true); private set
    var busy by mutableStateOf(true); private set
    var failure by mutableStateOf<Exception?>(null); private set
    private var page = 0
    private var generation = 0
    private var query = ""
    private var section = Section.All

    suspend fun find(text: String, group: Section) {
        generation++
        query=text; section=group; page=0
        papers=emptyList(); total=null; more=true; busy=false
        next()
    }
    suspend fun next() {
        if (busy || !more) return
        val g = generation
        busy=true; failure=null
        try {
            val response = api.catalog(query, section, page + 1)
            if (g == generation) {
                papers=(papers + response.papers).distinctBy(Paper::id)
                total=response.total; page=response.page
                more=page < response.pages && response.papers.isNotEmpty()
            }
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { if (g == generation) failure=e }
        finally { if (g == generation) busy=false }
    }
}

@Composable
fun CatalogScreen(state: CatalogState, scroll: LazyListState, query: String, section: Section,
                  onQuery: (String) -> Unit, onSection: (Section) -> Unit, open: (Long) -> Unit, signIn: () -> Unit) {
    var draft by rememberSaveable(query) { mutableStateOf(query) }
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    fun finishTyping() {
        focus.clearFocus(force=true)
        keyboard?.hide()
    }
    fun search() {
        finishTyping()
        onQuery(draft.trim())
    }
    LazyColumn(state=scroll, contentPadding=PaddingValues(horizontal=20.dp, vertical=14.dp),
        modifier=Modifier.fillMaxSize()) {
        item {
            Masthead("作品文库", "RUBBISH  /  学术底刊")
            Spacer(Modifier.height(16.dp))
            OutlinedTextField(draft, { draft=it }, singleLine=true, modifier=Modifier.fillMaxWidth(),
                label={ Tr("搜索作品") }, placeholder={ Tr("标题、作者、摘要") },
                keyboardOptions=KeyboardOptions(imeAction=ImeAction.Search),
                keyboardActions=KeyboardActions(onSearch={ search() }),
                trailingIcon={ IconButton(onClick={ search() }) { Icon(Icons.Default.Search, "提交搜索") } })
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(vertical=8.dp),
                horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                Section.entries.forEach { FilterChip(selected=it==section, onClick={ finishTyping(); onSection(it) }, label={ Tr(it.label) }) }
            }
            state.total?.let { total ->
                Tr(if (query.isEmpty()) "共 $total 篇作品" else "找到 $total 篇作品",
                    style=MaterialTheme.typography.labelMedium, color=MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(6.dp))
            }
        }
        items(state.papers, key=Paper::id) { p ->
            Column(Modifier.fillMaxWidth().clickable { finishTyping(); open(p.id) }.padding(vertical=15.dp),
                verticalArrangement=Arrangement.spacedBy(6.dp)) {
                Tr(listOf(p.section, p.discipline, p.year).filter(String::isNotEmpty).joinToString("  ·  "),
                    style=MaterialTheme.typography.labelMedium, color=MaterialTheme.colorScheme.primary)
                Tr(p.title, style=MaterialTheme.typography.titleLarge, fontWeight=FontWeight.SemiBold)
                if (p.authors.isNotEmpty()) Tr(p.authors.joinToString("、"), maxLines=2, overflow=TextOverflow.Ellipsis,
                    style=MaterialTheme.typography.labelLarge, color=MaterialTheme.colorScheme.onSurfaceVariant)
                if (p.abstract.isNotBlank()) Tr(summaryText(p.abstract), maxLines=2, overflow=TextOverflow.Ellipsis,
                    style=MaterialTheme.typography.bodyMedium, color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
            HorizontalDivider()
        }
        item {
            val error = state.failure
            when {
                state.busy -> Loading("正在读取作品…")
                error != null -> Failure(error, signIn) { scope.launch { state.next() } }
                state.papers.isEmpty() -> Notice("没有找到作品，可以换个词或切换分类。")
                state.more -> TextButton(onClick={ scope.launch { state.next() } }, modifier=Modifier.fillMaxWidth()) { Tr("加载更多作品") }
            }
        }
    }
}

fun summaryText(raw: String) = raw.replace(Regex("""\*\*([^*]+)\*\*"""), "$1").trim()

@Composable
fun DetailScreen(api: JournalApi, id: Long, account: Account?, saved: Boolean,
                 onRead: () -> Unit, onSignIn: () -> Unit, onBookmark: (Paper) -> Unit, open:(String)->Unit={}) {
    var retry by remember { mutableIntStateOf(0) }
    val data = readResult(id, retry) { api.paper(id) }
    val context = LocalContext.current
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(22.dp),
        verticalArrangement=Arrangement.spacedBy(14.dp)) {
        when (data) {
            ResultState.Busy -> Loading("正在读取作品资料…")
            is ResultState.Failed -> Failure(data.error, onSignIn) { retry++ }
            is ResultState.Ready -> {
                val p = data.value
                RecordPaperView(api,id,account?.uid)
                Tr(listOf(p.section, p.discipline, p.year).filter(String::isNotEmpty).joinToString("  ·  "),
                    style=MaterialTheme.typography.labelLarge, color=MaterialTheme.colorScheme.primary)
                Tr(p.title, style=MaterialTheme.typography.headlineMedium, fontWeight=FontWeight.Bold,
                    modifier=Modifier.semantics { heading() })
                if (p.authors.isNotEmpty()) Tr(p.authors.joinToString("、"), style=MaterialTheme.typography.titleMedium)
                if (p.siteId.isNotEmpty()) Tr(p.siteId, color=MaterialTheme.colorScheme.onSurfaceVariant,
                    style=MaterialTheme.typography.labelSmall)
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                    Button(onClick=onRead) { Tr("阅读正文") }
                    OutlinedButton(onClick={ if (account == null) onSignIn() else onBookmark(p) }) {
                        Tr(if (saved) "移出本机书架" else "加入本机书架")
                    }
                }
                if (account != null) CloudLibrary(api,id,account.uid,open)
                if (p.section==Section.Essays.label) TextButton({open("margins/$id")}) {Tr("作品页边讨论")}
                if (p.abstract.isNotBlank()) {
                    HorizontalDivider()
                    Tr("作者摘要", style=MaterialTheme.typography.titleMedium, modifier=Modifier.semantics { heading() })
                    Tr(summaryText(p.abstract), style=MaterialTheme.typography.bodyLarge)
                }
                TextButton(onClick={ shareLink(context, p.title, "$SITE/catalog/$id") }) { Tr("分享作品") }
                TextButton(onClick={ open("space/paper/$id") }) { Tr("评论、引用与作品记录") }
                TextButton(onClick={ open("space/lists/$id") }) { Tr("书单与连载") }
            }
        }
    }
}

@Composable
fun ShelfScreen(account: Account?, books: List<Bookmark>, open: (Long) -> Unit, signIn: () -> Unit, navigate:(String)->Unit) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding=PaddingValues(20.dp)) {
        item { Masthead("我的书架", "RUBBISH  /  收藏") }
        if(account!=null) item {
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                TextButton({navigate(siteRoute("GET","reading-lists"))}) {Tr("我的云书单")}
                TextButton({navigate(siteRoute("GET","reader/history"))}) {Tr("最近阅读")}
            }
        }
        when {
            account == null -> item { Notice("登录后，可以把打算细读的作品收入本机书架。", "登录", signIn) }
            books.isEmpty() -> item { Notice("本机书架还是空的。在作品详情中点「加入本机书架」，就能从这里继续读。") }
            else -> {
                item { Tr("本机已收藏 ${books.size} 篇", Modifier.padding(vertical=14.dp), style=MaterialTheme.typography.labelMedium) }
                items(books, key=Bookmark::id) { book ->
                    ListItem(headlineContent={ Tr(book.title, fontWeight=FontWeight.SemiBold) },
                        supportingContent={ Tr(book.byline) }, modifier=Modifier.clickable { open(book.id) })
                    HorizontalDivider()
                }
            }
        }
    }
}
