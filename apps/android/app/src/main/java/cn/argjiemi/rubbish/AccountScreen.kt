package cn.argjiemi.rubbish

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

@Composable
fun LoginScreen(api: JournalApi, register: () -> Unit, recover: () -> Unit, done: () -> Unit) {
    var identifier by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var pending by remember { mutableStateOf<String?>(null) }
    var code by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val enabled = !busy && (if (pending == null) identifier.isNotBlank() && password.isNotEmpty() else code.isNotBlank())
    fun submit() {
        if (!enabled) return
        busy=true; error=""
        scope.launch {
            try {
                val token = pending
                if (token != null) { api.secondFactor(token, code); done() }
                else when (val result = api.login(identifier, password)) {
                    is LoginResult.Challenge -> { pending=result.pending; password="" }
                    LoginResult.SignedIn -> done()
                }
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                error = if (e is ServiceError && e.status == 401)
                    (if (pending == null) "用户名、邮箱或密码有误，请核对后重试。" else "验证码无效或已过期，可以返回重新登录。")
                    else e.readerMessage()
            } finally { busy=false }
        }
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(22.dp),
        verticalArrangement=Arrangement.spacedBy(14.dp)) {
        Masthead(if (pending == null) "登录期刊账号" else "验证身份", "RUBBISH  /  账号")
        if (pending == null) {
            OutlinedTextField(identifier, { identifier=it }, enabled=!busy, singleLine=true,
                label={ Tr("用户名或邮箱") }, modifier=Modifier.fillMaxWidth(),
                keyboardOptions=KeyboardOptions(imeAction=ImeAction.Next))
            OutlinedTextField(password, { password=it }, enabled=!busy, singleLine=true, label={ Tr("密码") },
                modifier=Modifier.fillMaxWidth(), visualTransformation=PasswordVisualTransformation(),
                keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password, imeAction=ImeAction.Done),
                keyboardActions=KeyboardActions(onDone={ submit() }))
        } else {
            OutlinedTextField(code, { code=it }, enabled=!busy, singleLine=true, label={ Tr("验证器验证码或恢复码") },
                modifier=Modifier.fillMaxWidth(), keyboardOptions=KeyboardOptions(imeAction=ImeAction.Done),
                keyboardActions=KeyboardActions(onDone={ submit() }))
        }
        if (error.isNotEmpty()) Tr(error, color=MaterialTheme.colorScheme.error)
        Button(onClick={ submit() }, enabled=enabled, modifier=Modifier.fillMaxWidth()) {
            Tr(if (busy) "正在验证…" else if (pending == null) "登录" else "验证并登录")
        }
        if (pending != null) TextButton(onClick={ pending=null; code=""; error="" }, enabled=!busy) { Tr("返回账号登录") }
        else {
            HorizontalDivider()
            OtherSignIn(api,identifier) { result -> when(result) {
                is LoginResult.Challenge -> {pending=result.pending;password="";code=""}
                LoginResult.SignedIn -> done()
            } }
            TextButton(onClick=register, enabled=!busy) { Tr("注册期刊账号") }
            TextButton(onClick=recover, enabled=!busy) { Tr("找回密码") }
        }
    }
}

@Composable
fun AccountScreen(api: JournalApi, account: Account?, palette: String, changePalette: (String) -> Unit,
                  onSignIn: () -> Unit, openDesk: () -> Unit, openAgreement: () -> Unit, open:(String)->Unit,
                  showXp: Boolean, changeXp: (Boolean) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var leaving by remember { mutableStateOf(false) }
    var retry by remember { mutableIntStateOf(0) }
    var backgroundNotify by remember(account?.uid) {
        mutableStateOf(BackgroundNotifications.isEnabled(context))
    }
    val notificationPermission = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            BackgroundNotifications.setEnabled(context, true)
            backgroundNotify = true
        } else {
            Toast.makeText(context, "未授予通知权限，后台提醒保持关闭。", Toast.LENGTH_LONG).show()
        }
    }
    fun setBackgroundNotify(enabled: Boolean) {
        val needsPermission = enabled && Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        if (needsPermission) notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        else { BackgroundNotifications.setEnabled(context, enabled); backgroundNotify = enabled }
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement=Arrangement.spacedBy(12.dp)) {
        Masthead(account?.name ?: "我的", "RUBBISH  /  个人中心")
        if (account == null) Notice("使用你的期刊账号查看个人资料、保存作品。", "登录", onSignIn)
        else {
            when (val data = readResult(account.uid, retry) { api.profile() }) {
                ResultState.Busy -> Loading("正在读取个人资料…")
                is ResultState.Failed -> Failure(data.error, onSignIn) { retry++ }
                is ResultState.Ready -> {
                    val p = data.value
                    if (p.role.isNotBlank()) Tr(p.role, style=MaterialTheme.typography.titleMedium)
                    val stats = listOfNotNull(p.level?.let { "等级 $it" }, p.published?.let { "已发表 $it 篇" })
                    if (stats.isNotEmpty()) Tr(stats.joinToString("  ·  "))
                }
            }
        }
        HorizontalDivider()
        Tr("界面配色", style=MaterialTheme.typography.titleMedium)
        Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            palettes.forEach { FilterChip(selected=it==palette, onClick={ changePalette(it) }, label={ Tr(it) }) }
        }
        HorizontalDivider()
        TextButton(onClick=openDesk) { Tr("投稿与审稿工作台") }
        if (account!=null) {
            TextButton({open("space/account")}) {Tr("资料与账号安全")}
            TextButton({open("space/inbox")}) {Tr("消息与通知")}
            Row(Modifier.fillMaxWidth().padding(vertical = 2.dp),
                verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Tr("后台消息提醒", style = MaterialTheme.typography.titleSmall)
                    Tr("每 15 分钟检查一次未读消息，系统可能延迟。", style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Switch(checked = backgroundNotify, onCheckedChange = ::setBackgroundNotify)
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Tr("经验气泡", style = MaterialTheme.typography.titleSmall)
                    Tr("获得经验时短暂显示，关闭后仍可累积经验。", style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                val label = I18n.translate("经验气泡", LocalLanguage.current)
                Switch(checked = showXp, onCheckedChange = changeXp,
                    modifier = Modifier.semantics { contentDescription = label })
            }
            key(account.uid) { MedalShelf(api, account.uid, onSignIn) }
            TextButton({open("space/growth")}) {Tr("贡献、等级与兑换")}
        }
        TextButton(onClick=openAgreement) { Tr("隐私政策及用户协议") }
        if (account != null) OutlinedButton(enabled=!leaving, onClick={
            leaving=true
            scope.launch {
                try { api.logout() }
                catch (e: CancellationException) { throw e }
                catch (_: Exception) {
                    val message = if (api.account.value == null) "本机已退出，服务器未确认登出。" else "未能退出，请重试。"
                    Toast.makeText(context, message, Toast.LENGTH_LONG).show()
                }
                finally { leaving=false }
            }
        }) { Tr(if (leaving) "正在退出…" else "退出登录") }
    }
}
