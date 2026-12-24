package cn.argjiemi.rubbish

import android.app.Application
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import androidx.core.net.toUri
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

class MainActivity : ComponentActivity() {
    private var openedLink by mutableStateOf<String?>(null)
    private fun receive(linkIntent: Intent?): Boolean {
        if (linkIntent?.action != Intent.ACTION_VIEW) return false
        val address = linkIntent.dataString ?: return false
        if (address.length > 4096 || nativeLink(address) == null) return false
        openedLink = address
        // The link is consumed in memory. Keep the launch intent's task and lifecycle metadata.
        setIntent(Intent(linkIntent).apply { data = null })
        return true
    }
    private fun openUnsupported(linkIntent: Intent?) {
        if (linkIntent?.action != Intent.ACTION_VIEW) return
        val address = linkIntent.dataString ?: return
        val url = address.toHttpUrlOrNull() ?: return
        if (url.isHttps && url.host == "rubbish.argjiemi.cn" && address.length <= 4096)
            openBrowser(this, address)
    }
    override fun onNewIntent(intent:Intent) {
        super.onNewIntent(intent)
        if (!receive(intent)) openUnsupported(intent)
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        I18n.init(applicationContext)
        BackgroundNotifications.ensureScheduled(applicationContext)
        enableEdgeToEdge()
        if (!receive(intent) && intent?.action == Intent.ACTION_VIEW) {
            openUnsupported(intent)
            finish()
            return
        }
        setContent { JournalApp(incoming=openedLink,consumed={openedLink=null}) }
    }
}

class ReaderModel(app: Application) : AndroidViewModel(app) {
    val library = LibraryStore(app)
    var api by mutableStateOf<JournalApi?>(null)
        private set
    var startupError by mutableStateOf(false)
        private set
    init { start() }
    fun start() {
        startupError = false
        viewModelScope.launch {
            try { api = withContext(Dispatchers.IO) { JournalApi(SecureStore(getApplication())) } }
            catch (e: CancellationException) { throw e }
            catch (_: Exception) { startupError = true }
        }
    }
}

fun openBrowser(context: Context, url: String) {
    val uri = url.toUri()
    if (uri.scheme != "https" || uri.host.isNullOrEmpty() || uri.userInfo != null) return
    try { context.startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)) }
    catch (_: ActivityNotFoundException) { Toast.makeText(context, "设备上没有可打开链接的浏览器", Toast.LENGTH_LONG).show() }
}

@Composable
fun JournalApp(model: ReaderModel = viewModel(),incoming:String?=null,consumed:()->Unit={}) {
    val context = LocalContext.current
    var palette by remember { mutableStateOf(model.library.palette()) }
    var language by remember { mutableStateOf(I18n.tag) }
    CompositionLocalProvider(LocalLanguage provides language) {
        JournalTheme(palette) {
            val api = model.api
            if (api == null) {
                Surface(Modifier.fillMaxSize()) {
                    Box(Modifier.safeDrawingPadding().padding(24.dp), contentAlignment=Alignment.Center) {
                        if (model.startupError) Notice("无法打开本机的加密账号存储。", "重试", model::start)
                        else Loading("正在打开期刊…")
                    }
                }
            } else {
                JournalNavigation(api, model.library, palette, incoming, consumed,
                    changePalette = { value -> palette = value; model.library.setPalette(value) },
                    changeLanguage = { value -> I18n.persist(context, value); language = value })
            }
        }
    }
}
