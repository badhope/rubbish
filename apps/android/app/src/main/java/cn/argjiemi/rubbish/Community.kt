package cn.argjiemi.rubbish

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import org.json.JSONArray
import org.json.JSONObject

data class RegistrationPolicy(
    val open: Boolean, val emailDelivery: Boolean, val emailCode: Boolean,
    val invite: Boolean, val captcha: Boolean
) {
    companion object {
        fun from(json: JSONObject): RegistrationPolicy {
            val emailCode = json.getBoolean("registration_email_code_required")
            return RegistrationPolicy(json.getBoolean("registration_open"), json.getBoolean("email_delivery"),
                emailCode, json.getBoolean("registration_invite_required"),
                json.getBoolean("captcha_required_for_registration") && !emailCode)
        }
    }
}

data class Agreement(val version: String, val markdown: String)
data class Captcha(val token: String, val question: String)

internal fun resetToken(link: String): String? {
    val url = link.trim().toHttpUrlOrNull() ?: return null
    if (url.scheme != "https" || url.host != SITE.toHttpUrlOrNull()?.host || url.port != 443 ||
        url.encodedPath != "/reset-password" || url.username.isNotEmpty() || url.password.isNotEmpty()) return null
    return url.queryParameterValues("token").singleOrNull()?.takeIf { it.isNotBlank() }
}

data class Topic(
    val id: Long, val title: String, val body: String, val board: String, val author: String,
    val replies: Int, val question: Boolean, val locked: Boolean, val status: String, val paper: Long?,
    val hasPassage: Boolean, val quote: String, val prefix:String="", val suffix:String=""
) {
    companion object {
        fun from(j: JSONObject) = Topic(j.getLong("id"), j.getString("title"), j.string("body"),
            j.string("board_path").ifEmpty { j.string("board_name") }, authorName(j), j.optInt("reply_count"),
            j.string("kind") == "question", j.optBoolean("is_locked"), j.string("moderation_status"),
            j.optLong("paper_id").takeIf { it > 0 }, j.optBoolean("has_passage"),
            j.optJSONObject("passage")?.string("quote").orEmpty(),
            j.optJSONObject("passage")?.string("prefix").orEmpty(),j.optJSONObject("passage")?.string("suffix").orEmpty())
    }
}

data class ForumReply(val id: Long, val author: String, val body: String, val parentExcerpt: String, val xpAwarded: Int = 0) {
    companion object {
        fun from(j: JSONObject) = ForumReply(j.getLong("id"), authorName(j), j.getString("body"), j.string("parent_excerpt"), j.optInt("xp_awarded"))
    }
}

private fun authorName(j: JSONObject): String {
    if (j.optBoolean("anonymous")) return "匿名读者"
    val author = j.optJSONObject("author") ?: return "已注销用户"
    val name = author.string("display_name").ifBlank { author.string("username") }
    if (name.isBlank()) return "已注销用户"
    val medal = author.optJSONObject("primary_badge")?.string("name").orEmpty()
    return if (medal.isBlank()) name else "$name  ·  $medal"
}

internal fun <T> JSONArray.rows(parse: (JSONObject) -> T): List<T> =
    (0 until length()).map { parse(getJSONObject(it)) }

data class NativePage<T>(val items: List<T>, val page: Int, val pages: Int, val total: Int) {
    companion object {
        fun <T> from(json: JSONObject, parse: (JSONObject) -> T): NativePage<T> {
            val meta = json.getJSONObject("meta")
            return NativePage(json.getJSONArray("data").rows(parse), meta.getInt("page"),
                meta.getInt("total_pages"), meta.getInt("total"))
        }
    }
}
data class ReplyPage(val items: List<ForumReply>, val next: Long?)

data class SubmissionItem(val id: Long, val title: String, val status: String, val abstract: String, val updated: String) {
    companion object {
        fun from(j: JSONObject) = SubmissionItem(j.getLong("id"), j.getString("title"), j.getString("status"),
            j.string("abstract"), j.string("updated_at").ifEmpty { j.string("created_at") }.take(10))
    }
}
data class ReviewTask(val id: Long, val title: String, val status: String, val due: String) {
    companion object {
        fun from(j: JSONObject) = ReviewTask(j.getLong("assignment_id"), j.string("title").ifEmpty { "稿件 ${j.getLong("submission_id")}" },
            j.getString("status"), j.string("due_label"))
    }
}
data class ReviewDesk(val pending: List<ReviewTask>, val completed: List<ReviewTask>)

internal fun workflowStatus(s: String): String = when (s) {
    "pending" -> "待处理"
    "reviewing", "under_review" -> "评审中"
    "needs_revision", "rework_requested" -> "待修改"
    "major_revision" -> "大修"
    "minor_revision" -> "小修"
    "resubmitted" -> "已重新提交"
    "accepted" -> "已接受"
    "rejected" -> "未通过"
    "withdrawn" -> "已撤回"
    "declined" -> "已婉拒"
    "completed" -> "已交报告"
    "cancelled" -> "已撤销"
    else -> s
}

internal val reviewRoles = setOf("reviewer", "senior_reviewer", "editor", "section_editor", "board_editor",
    "chief_editor", "deputy_editor", "editor_in_chief")
