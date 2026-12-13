package cn.argjiemi.rubbish

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

// Some networks can reach the journal but block Android's validation probe.
// An unverified network is inconclusive until a request fails. Never add a probe of our own.
internal fun canReachJournal(internet: Boolean, portal: Boolean, validated: Boolean, answered: Boolean?): Boolean =
    internet && !portal && (validated || answered != false)

@Composable
internal fun rememberNetworkOnline(api: JournalApi): Boolean {
    val context = LocalContext.current.applicationContext
    val cm = remember(context) { context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager }
    val main = remember { Handler(Looper.getMainLooper()) }
    var active by remember(cm) { mutableStateOf(cm.activeNetwork) }
    var capabilities by remember(cm) { mutableStateOf(cm.getNetworkCapabilities(active)) }
    var answered by remember(api, active) { mutableStateOf<Boolean?>(null) }
    LaunchedEffect(api, active) { api.siteResponses.collect { answered = it } }

    DisposableEffect(cm) {
        val callback = object : ConnectivityManager.NetworkCallback() {
            private fun publish() {
                main.post {
                    active = cm.activeNetwork
                    capabilities = cm.getNetworkCapabilities(active)
                }
            }
            override fun onAvailable(network: Network) = publish()
            override fun onLost(network: Network) = publish()
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) = publish()
        }
        runCatching { cm.registerDefaultNetworkCallback(callback) }
        onDispose { runCatching { cm.unregisterNetworkCallback(callback) } }
    }
    val caps = capabilities ?: return false
    return canReachJournal(
        caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET),
        caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_CAPTIVE_PORTAL),
        caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED),
        answered,
    )
}

@Composable
internal fun OfflineBanner(visible: Boolean) {
    AnimatedVisibility(
        visible = visible,
        enter = fadeIn() + expandVertically(expandFrom = Alignment.Top),
        exit = fadeOut() + shrinkVertically(shrinkTowards = Alignment.Top),
    ) {
        Surface(
            color = MaterialTheme.colorScheme.errorContainer,
            contentColor = MaterialTheme.colorScheme.onErrorContainer,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Surface(shape = CircleShape, color = MaterialTheme.colorScheme.error, modifier = Modifier.size(8.dp)) {}
                Column(Modifier.padding(start = 10.dp)) {
                    Tr("网络不可用", fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.labelLarge)
                    Tr(
                        "部分内容可能加载失败；恢复后重新进入当前页即可刷新。",
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
            }
        }
    }
}
