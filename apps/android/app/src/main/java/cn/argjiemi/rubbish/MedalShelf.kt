package cn.argjiemi.rubbish

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

private fun JSONObject.keysFor(field: String): List<String> {
    val list = optJSONArray(field) ?: return emptyList()
    return List(list.length()) { list.getString(it) }
}

@Composable
internal fun MedalShelf(api: JournalApi, owner: Long, onSignIn: () -> Unit) {
    var expanded by remember(owner) { mutableStateOf(false) }
    var attempt by remember { mutableIntStateOf(0) }
    OutlinedButton(onClick = { expanded = !expanded }) {
        Tr(if (expanded) "收起勋章展示" else "我的勋章展示柜")
    }
    if (!expanded) return
    when (val data = readResult(owner, attempt) {
        api.jsonOperation("gamification/me", owner, params = listOf("full" to "1"))
    }) {
        ResultState.Busy -> Loading("正在读取勋章…")
        is ResultState.Failed -> Failure(data.error, onSignIn) { attempt++ }
        is ResultState.Ready -> MedalEditor(api, owner, data.value)
    }
}

@Composable
private fun MedalEditor(api: JournalApi, owner: Long, profile: JSONObject) {
    val activity = profile.optJSONObject("level")?.optJSONObject("activity")
    val gap = activity?.optInt("to_next") ?: 0
    Tr("累计经验 ${profile.optInt("xp")}  ·  " + if (gap > 0) "升级还差 $gap" else "已达最高等级")
    val settings = profile.optJSONObject("showcase")
    if (settings == null) {
        Tr("当前服务还未开启勋章展示设置。")
        return
    }
    var visible by remember(profile) { mutableStateOf(settings.optBoolean("visible", true)) }
    var selected by remember(profile) { mutableStateOf(settings.keysFor("featured")) }
    var hidden by remember(profile) { mutableStateOf(settings.keysFor("hidden")) }
    var primary by remember(profile) { mutableStateOf(settings.string("primary")) }
    val medals = remember(profile) {
        profile.getJSONArray("badges").rows { it }.filter { it.optBoolean("unlocked") }
    }
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
        Tr("公开勋章  ·  精选 ${selected.size}/5")
        Switch(checked = visible, enabled = !busy, onCheckedChange = { visible = it; status = "" })
    }
    Tr("私密主页和匿名发言不展示勋章。精选中的一枚可佩戴在昵称旁。", style = MaterialTheme.typography.bodySmall)
    if (medals.isEmpty()) Tr("获得第一枚勋章后就可以在这里查看了。")
    medals.sortedBy { selected.indexOf(it.string("key")).takeIf { i -> i >= 0 } ?: 6 }.forEach { medal ->
        val id = medal.string("key")
        val i = selected.indexOf(id)
        key(id) {
            Surface(color = MaterialTheme.colorScheme.surfaceContainer, shape = MaterialTheme.shapes.medium) {
                Column(Modifier.fillMaxWidth().padding(12.dp)) {
                    Tr((if (i >= 0) "${i + 1}  " else "") + medal.string("name") +
                        (if (primary == id) "  ★ 主勋章" else if (id in hidden) "  仅自己可见" else ""),
                        style = MaterialTheme.typography.titleSmall)
                    Tr(medal.string("description") + "  " + medal.string("unlocked_at").take(10),
                        style = MaterialTheme.typography.bodySmall)
                    if (!medal.optBoolean("secret")) {
                        Row {
                            TextButton(enabled = !busy && (i >= 0 || (selected.size < 5 && id !in hidden)), onClick = {
                                if (primary == id) primary = ""
                                selected = if (i >= 0) selected - id else selected + id
                                status = ""
                            }) { Tr(if (i >= 0) "移出" else "精选") }
                            if (i >= 0) TextButton(enabled = !busy, onClick = {
                                primary = if (primary == id) "" else id
                                status = ""
                            }) { Tr(if (primary == id) "摘下" else "佩戴") }
                            TextButton(enabled = !busy, onClick = {
                                if (primary == id) primary = ""
                                selected = selected - id
                                hidden = if (id in hidden) hidden - id else hidden + id
                                status = ""
                            }) { Tr(if (id in hidden) "取消隐藏" else "隐藏") }
                        }
                        if (selected.size > 1 && i >= 0) Row {
                            for (delta in listOf(-1, 1)) {
                                TextButton(enabled = !busy && i + delta in selected.indices, onClick = {
                                    selected = selected.toMutableList().apply { add(i + delta, removeAt(i)) }
                                    status = ""
                                }) { Tr(if (delta < 0) "前移" else "后移") }
                            }
                        }
                    }
                }
            }
        }
    }
    Button(enabled = !busy, onClick = {
        busy = true
        status = ""
        scope.launch {
            try {
                val value = JSONObject().put("visible", visible).put("featured", JSONArray(selected))
                    .put("hidden", JSONArray(hidden)).put("primary", if (primary.isBlank()) JSONObject.NULL else primary)
                api.jsonOperation("gamification/showcase", owner, "PUT", value)
                status = "勋章展示已同步。"
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                status = "保存未确认，请检查网络后重试。"
            } finally { busy = false }
        }
    }) { Tr(if (busy) "正在保存…" else "保存勋章展示") }
    if (status.isNotEmpty()) Tr(status)
}
