package cn.argjiemi.rubbish

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

private val guideNames =
    linkedMapOf(
        "authors" to "写作指南",
        "policies" to "写作与发布规范",
        "help" to "讨论问答使用指南",
        "about" to "关于 Rubbish",
        "accessibility" to "无障碍使用",
        "agreement" to "隐私政策及用户协议",
    )

@Composable
internal fun NativeGuide(page: String, open: (String) -> Unit) {
    val context = LocalContext.current.applicationContext
    var version by remember { mutableIntStateOf(0) }
    var english by rememberSaveable { mutableStateOf(false) }
    val guides =
        readResult(context, version) {
            withContext(Dispatchers.IO) {
                context.assets.open("journal-guides.json").bufferedReader().use {
                    JSONObject(it.readText())
                }
            }
        }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { Masthead(guideNames[page] ?: "使用指南", "RUBBISH") }
        when (page) {
            "authors",
            "policies",
            "help" ->
                item {
                    TextButton({ english = !english }) { Tr(if (english) "中文" else "English") }
                    LoadResult(guides, "正在打开…", { version++ }) { catalog ->
                        val sections =
                            catalog.getJSONObject(page).getJSONArray(if (english) "en" else "zh")
                        for (i in 0 until sections.length()) {
                            val section = sections.getJSONArray(i)
                            Tr(
                                section.getString(0),
                                style = MaterialTheme.typography.titleMedium,
                                modifier = Modifier.padding(vertical = 8.dp),
                            )
                            for (j in 1 until section.length()) Tr(
                                section.getString(j),
                                modifier = Modifier.padding(bottom = 6.dp),
                            )
                            HorizontalDivider()
                        }
                    }
                }
            "about" ->
                item {
                    Tr("Rubbish 是一个以学术与知识氛围为主的高质量内容社区：提问、回答、讨论与关注是主体，作品是沉淀下来的内容模块。")
                    TextButton({ open("guide/policies") }) { Tr("社区边界与处理") }
                    TextButton({ open("space/status") }) { Tr("站点状态") }
                }
            "accessibility" ->
                item {
                    Tr("手机的系统字号适用于原生页面。TalkBack 可以读出表单标签、按钮和评审条目。")
                    TextButton({ open("space/paper") }) { Tr("作品反馈") }
                }
            else ->
                for ((key, title) in guideNames) item {
                    OutlinedButton({
                        open(if (key == "agreement") "agreement" else "guide/$key")
                    }) {
                        Tr(title)
                    }
                }
        }
    }
}
