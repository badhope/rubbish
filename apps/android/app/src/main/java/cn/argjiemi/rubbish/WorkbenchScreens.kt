package cn.argjiemi.rubbish

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

@Composable
internal fun WorkbenchScreen(api: JournalApi, account: Account?, login: () -> Unit, open: (String) -> Unit, startReview:Boolean=false) {
    if (account == null) {
        Column(Modifier.fillMaxSize().padding(20.dp)) { Notice("登录后查看自己的投稿和审稿任务。", "登录", login) }
        return
    }
    var review by rememberSaveable(account.uid,startReview) { mutableStateOf(startReview) }
    var page by rememberSaveable(account.uid) { mutableIntStateOf(1) }
    var revision by remember { mutableIntStateOf(0) }
    val roles = readResult(account.uid, revision) { api.siteIdentity(account.uid) }
    val who = (roles as? ResultState.Ready)?.value
    val reviewer = who?.allows("reviewer")==true
    val list = if (!review || !reviewer) readResult(page, revision) { api.mySubmissions(page) } else null
    val desk = if (review && reviewer) readResult(account.uid, revision) { api.reviewDesk() } else null
    val listState = key(review, page) { rememberLazyListState() }
    LazyColumn(state = listState, modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(!review || !reviewer, { review = false }, { Tr("我的稿件") })
                if (reviewer) FilterChip(review, { review = true }, { Tr("我的互评") })
                Spacer(Modifier.weight(1f))
                TextButton(onClick = { revision++ }) { Tr("刷新") }
            }
            if (roles is ResultState.Failed) Notice("暂时无法读取审稿权限。", "重试", { revision++ })
            if (who!=null && (who.allows("editor") || who.allows("economy"))) Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                if (who.allows("editor")) OutlinedButton({open("editor")}) {Tr("编辑工作台")}
                OutlinedButton({open("manage")}) {Tr("管理后台")}
            }
        }
        if (list != null) {
            item { OutlinedButton(onClick = { open("studio/new") }) { Tr("写作品") } }
            if (list is ResultState.Ready) {
                val data = list.value
                if (data.items.isEmpty()) item { Notice("还没有投稿记录。") }
                items(data.items, key = { "submission-${it.id}" }) { item ->
                    Column(Modifier.fillMaxWidth().clickable { open("submission/${item.id}") }.padding(vertical = 10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Tr(workflowStatus(item.status), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                        Tr(item.title, style = MaterialTheme.typography.titleMedium)
                        if (item.updated.isNotEmpty()) Tr(item.updated, style = MaterialTheme.typography.bodySmall)
                    }
                    HorizontalDivider()
                }
                item { PageButtons(page, data.pages) { page = it } }
            } else item { LoadResult(list, "正在读取投稿…", { revision++ }, login) {} }
        }
        if (desk != null) {
            item { OutlinedButton(onClick = { open("space/reviewer") }) { Tr("互评中心") } }
            if (desk is ResultState.Ready) {
                listOf("待审" to desk.value.pending, "已审" to desk.value.completed).forEach { (label, tasks) ->
                    item { Tr("$label（${tasks.size}）", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge) }
                    items(tasks, key = { "review-${it.id}" }) { task ->
                        Tr(task.title, Modifier.fillMaxWidth().clickable { open("assignment/${task.id}") }.padding(vertical=10.dp),
                            style = MaterialTheme.typography.titleMedium)
                        Tr(listOf(workflowStatus(task.status), task.due).filter(String::isNotBlank).joinToString(" · "),
                            style = MaterialTheme.typography.bodySmall)
                        HorizontalDivider()
                    }
                }
            } else item { LoadResult(desk, "正在读取审稿任务…", { revision++ }, login) {} }
        }
    }
}

@Composable
internal fun SubmissionScreen(api: JournalApi, id: Long, account: Account?, login: () -> Unit, open: (String) -> Unit) {
    var revision by remember { mutableIntStateOf(0) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (account == null) Notice("登录后查看稿件。", "登录", login)
        else LoadResult(readResult(id, revision) { api.submission(id) }, "正在读取稿件…", { revision++ }, login) { item ->
            Tr(workflowStatus(item.status), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge)
            Tr(item.title, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineSmall)
            if (item.updated.isNotBlank()) Tr(item.updated, style = MaterialTheme.typography.bodySmall)
            if (item.abstract.isNotBlank()) {
                Tr("摘要", style = MaterialTheme.typography.titleMedium)
                remember(item.abstract) { NativeMarkdown.blocks(item.abstract) }.forEach { BlockText(it) }
            }
            if (item.status in editableStatuses) OutlinedButton(onClick = { open("studio/$id") }) { Tr("编辑稿件") }
            if (item.status in revisionStatuses) Button(onClick = { open("revision/$id") }) { Tr("提交修改稿") }
            ManuscriptDownloadButtons(id,open,source=true)
            OutlinedButton(onClick = { open("space/creator/$id") }) { Tr("版本、附件与评审回应") }
        }
    }
}

@Composable
internal fun ManuscriptDownloadButtons(submission:Long,open:(String)->Unit,source:Boolean=false) {
    Row(horizontalArrangement=Arrangement.spacedBy(6.dp)) {
        for(format in if(source) listOf("pdf","docx","md") else listOf("pdf","docx")) {
            TextButton({open(siteRoute("GET","submissions/{submission_id}/files",
                org.json.JSONObject().put("submission_id",submission).put("format",format)))}) {Tr("保存 "+format.uppercase())}
        }
    }
}
