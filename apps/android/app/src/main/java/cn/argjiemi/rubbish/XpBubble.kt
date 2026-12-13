package cn.argjiemi.rubbish

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.filter
import org.json.JSONObject

internal enum class XpAction(val label: String, val english: String) {
    Read("谢谢你读到这里", "Thanks for reading"),
    Comment("谢谢你分享新的视角", "Thanks for sharing your view"),
    Topic("谢谢你发起讨论", "Thanks for starting a discussion"),
    Reply("谢谢你参与讨论", "Thanks for joining in"),
    CheckIn("签到成功，欢迎回来", "Checked in. Welcome back!"),
    Submit("谢谢你投稿", "Thanks for submitting"),
    Review("感谢你认真审阅", "Thanks for reviewing"),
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
            current = next.combine(if (visible) current else null)
            visible = true
            delay(accessibility?.calculateRecommendedTimeoutMillis(4000L, containsText = true) ?: 4000L)
            visible = false
        }
    }
    // A visual overlay only. Leave touch events, focus and navigation with the page.
    AnimatedVisibility(
        visible = visible, modifier = modifier.padding(horizontal = 12.dp),
        enter = fadeIn() + slideInVertically { -it / 4 }, exit = fadeOut(),
    ) {
        val award = current ?: return@AnimatedVisibility
        val english = LocalLanguage.current == "en"
        val gold = Color(0xFFFFDF90)
        val outline = RoundedCornerShape(22.dp)
        Row(
            Modifier.widthIn(max = 360.dp).shadow(8.dp, outline)
                .background(Brush.horizontalGradient(listOf(Color(0xFF0B7454), Color(0xFF003F33))), outline)
                .border(1.dp, gold.copy(alpha = .65f), outline)
                .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }
                .padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Filled.Star, contentDescription = null,
                modifier = Modifier.size(34.dp).background(gold, CircleShape).padding(6.dp), tint = Color(0xFF68460D))
            Text("+${award.xp}", color = gold, fontSize = 26.sp, fontWeight = FontWeight.Bold)
            Column(Modifier.weight(1f, fill = false)) {
                Text(if (english) "XP earned" else "获得经验", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                Text(if (english) award.action.english else award.action.label,
                    color = Color(0xFFCCF1E4), fontSize = 13.sp, lineHeight = 18.sp)
            }
        }
    }
}
