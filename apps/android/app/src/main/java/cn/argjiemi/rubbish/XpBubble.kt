package cn.argjiemi.rubbish

import android.os.Build
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.filter
import org.json.JSONObject

internal enum class XpAction(val label: String, val english: String) {
    Read("谢谢你读到这里", "Thanks for reading"),
    Comment("谢谢你的回应", "Thanks for commenting"),
    Topic("谢谢你发起讨论", "Thanks for starting a discussion"),
    Reply("谢谢你的回复", "Thanks for replying"),
    CheckIn("谢谢你今天来签到", "Thanks for checking in"),
    Submit("谢谢你的投稿", "Thanks for submitting"),
    Review("谢谢你的审阅", "Thanks for reviewing"),
}

internal data class XpReceipt(val owner: Long, val xp: Int, val action: XpAction) {
    fun combine(previous: XpReceipt?): XpReceipt =
        if (previous?.owner == owner) copy(xp = previous.xp + xp) else this

    companion object {
        private val reading = Regex("reader/history/[0-9]+")
        private val replies = Regex("forum/topics/[0-9]+/replies")
        private val reviews = Regex("review/assignments/[0-9]+/submit")

        // Only inspect a signed-in user's successful POST to an earning endpoint.
        fun parse(owner: Long, path: String, body: String): XpReceipt? {
            val action = when {
                path == "comments" -> XpAction.Comment
                path == "gamification/wallet/checkin" -> XpAction.CheckIn
                path == "forum/topics" -> XpAction.Topic
                path == "submissions" -> XpAction.Submit
                reading.matches(path) -> XpAction.Read
                replies.matches(path) -> XpAction.Reply
                reviews.matches(path) -> XpAction.Review
                else -> return null
            }
            val xp = runCatching { JSONObject(body).opt("xp_awarded") as? Int }.getOrNull() ?: return null
            return if (xp > 0) XpReceipt(owner, xp, action) else null
        }
    }
}

@Composable
internal fun XpBubble(api: JournalApi, owner: Long, modifier: Modifier = Modifier) {
    val accessibility = LocalAccessibilityManager.current
    var current by remember(owner) { mutableStateOf<XpReceipt?>(null) }
    var visible by remember(owner) { mutableStateOf(false) }
    LaunchedEffect(api, owner) {
        api.xpReceipts.filter { it.owner == owner }.collectLatest { next ->
            try {
                current = next.combine(if (visible) current else null)
                visible = true
                val timeout =
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        runCatching {
                            accessibility?.calculateRecommendedTimeoutMillis(4000L, containsText = true) ?: 4000L
                        }.getOrDefault(4000L)
                    } else {
                        4000L
                    }
                delay(timeout)
                visible = false
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                visible = false
            }
        }
    }
    // A visual overlay only. Leave touch events, focus and navigation with the page.
    AnimatedVisibility(
        visible = visible, modifier = modifier.padding(horizontal = 12.dp),
        enter = fadeIn() + slideInVertically { -it / 4 }, exit = fadeOut(),
    ) {
        val award = current ?: return@AnimatedVisibility
        val english = LocalLanguage.current == "en"
        val ink = Color(0xFFC2FFE4)
        Row(
            modifier = Modifier.widthIn(max = 340.dp)
                .background(Color(0xBF0E221E), RoundedCornerShape(24.dp))
                .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }
                .padding(horizontal = 18.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("+${award.xp}", color = ink, fontSize = 22.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold)
            Text(if (english) "XP" else "经验", modifier = Modifier.padding(start = 4.dp),
                color = ink, fontSize = 14.sp, fontWeight = FontWeight.Medium)
            Spacer(Modifier.padding(horizontal = 12.dp).width(1.dp).height(16.dp)
                .background(Color.White.copy(alpha = .30f)))
            Text(if (english) award.action.english else award.action.label,
                modifier = Modifier.weight(1f, fill = false), color = Color.White,
                fontSize = 14.sp, lineHeight = 19.sp, fontWeight = FontWeight.Medium)
        }
    }
}
