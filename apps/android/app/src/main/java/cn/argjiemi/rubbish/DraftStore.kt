package cn.argjiemi.rubbish

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject

internal data class ForumDraft(
    val title: String,
    val body: String,
    val question: Boolean,
)

internal fun draftPreferenceKey(owner: Long?, key: String) = "u${owner ?: 0L}:$key"

internal fun encodeDraft(title: String, body: String, question: Boolean): String =
    JSONObject()
        .put("title", title.take(200))
        .put("body", body.take(20_000))
        .put("question", question)
        .toString()

internal fun decodeDraft(raw: String?): ForumDraft? {
    if (raw.isNullOrBlank()) return null
    return runCatching {
        val json = JSONObject(raw)
        val draft = ForumDraft(
            title = json.optString("title"),
            body = json.optString("body"),
            question = json.optBoolean("question", false),
        )
        if (draft.title.isBlank() && draft.body.isBlank()) null else draft
    }.getOrNull()
}

/**
 * Forum drafts live on this device only, keyed by account and thread/new-topic.
 * They survive a cold start, unlike `rememberSaveable`, which only covers
 * activity recreation. Anonymous drafts are kept under uid 0 and are cleared
 * on publish/discard just like signed-in drafts.
 */
internal class DraftStore(context: Context) {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences("forum-drafts", Context.MODE_PRIVATE)

    fun load(owner: Long?, key: String): ForumDraft? =
        decodeDraft(prefs.getString(draftPreferenceKey(owner, key), null))

    fun save(owner: Long?, key: String, title: String, body: String, question: Boolean) {
        if (title.isBlank() && body.isBlank()) {
            clear(owner, key)
            return
        }
        prefs.edit().putString(draftPreferenceKey(owner, key), encodeDraft(title, body, question)).apply()
    }

    fun clear(owner: Long?, key: String) {
        prefs.edit().remove(draftPreferenceKey(owner, key)).apply()
    }
}
