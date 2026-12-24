package cn.argjiemi.rubbish

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import org.json.JSONObject

internal fun nativeLink(address: String): String? {
    val url = address.toHttpUrlOrNull() ?: return null
    if (
        !url.isHttps ||
            url.host != "rubbish.argjiemi.cn" ||
            url.port != 443 ||
            url.username.isNotEmpty() ||
            url.password.isNotEmpty()
    )
        return null
    val parts = url.pathSegments.dropLastWhile(String::isEmpty)
    fun pos(s: String?) = s?.toLongOrNull()?.takeIf { it > 0 }
    val key = parts.joinToString("/")
    fun task(path: String, values: JSONObject = JSONObject()) = siteRoute("GET", path, values)
    fun filtered(path: String, keys: Set<String>, init: JSONObject = JSONObject()): String {
        for (k in keys) url.queryParameter(k)?.take(300)?.takeIf(String::isNotBlank)?.let {
            init.put(k, it)
        }
        return task(path, init)
    }
    if (parts.size == 2 && parts[0] == "catalog") {
        val id = pos(parts[1]) ?: return null
        val anchor = url.queryParameter("p")
        if (anchor != null)
            return if (locatorPattern.matches(anchor)) "reader/$id/$anchor" else null
        val passage = pos(url.queryParameter("passage"))
        if (passage != null) return "margins/$id/$passage"
        return "paper/$id"
    }
    if (parts.size == 2 && parts[0] == "forum") {
        val id = pos(parts[1]) ?: return null
        val reply = pos(url.fragment?.removePrefix("reply-")) ?: pos(url.queryParameter("reply"))
        return if (reply == null) "topic/$id" else "topic/$id/$reply"
    }
    if (key == "studio" || key == "studio/works") return "workbench"
    if (key == "studio/review")
        return pos(url.queryParameter("assignment"))?.let { "assignment/$it" } ?: "workbench/review"
    if (key == "studio/editorial") return "editor"
    if (key == "write")
        return pos(url.queryParameter("edit"))?.let { "studio/$it" } ?: "studio/new"
    if (key == "submissions/revise")
        return pos(url.queryParameter("id"))?.let { "revision/$it" } ?: "workbench"
    if (parts.size == 2) {
        val arg =
            parts[1].takeIf {
                it.isNotBlank() && it.length <= 200 && !it.contains('/') && it !in setOf(".", "..")
            } ?: return null
        when (parts[0]) {
            "series" ->
                return pos(arg)?.let {
                    task("reading-lists/{list_id}", JSONObject().put("list_id", it))
                }
            "toolbox" ->
                return if (arg == "academic") null
                else task("toolbox/{slug}", JSONObject().put("slug", arg))
            "u" -> return task("users/{username}/public", JSONObject().put("username", arg))
            "fields" -> return task("catalog/disciplines/{slug}", JSONObject().put("slug", arg))
            "tags" -> return task("catalog", JSONObject().put("tag", arg))
        }
    }
    if (parts.size == 3 && parts[0] == "collections")
        return task(
            "catalog",
            JSONObject().put("volume", parts[1].take(40)).put("issue", parts[2].take(40)),
        )
    return when (key) {
        "" -> "home"
        "catalog" ->
            filtered(
                "catalog",
                setOf(
                    "q",
                    "type",
                    "track",
                    "paper_kind",
                    "author",
                    "tag",
                    "discipline",
                    "year",
                    "volume",
                    "issue",
                ),
            )
        "search" -> filtered("search", setOf("q"))
        "explore" -> "space/discover"
        "guide" ->
            "guide/" +
                (url.queryParameter("tab")?.takeIf { it in setOf("authors", "help", "policies") }
                    ?: "guide")
        "accessibility",
        "about" -> "guide/$key"
        "toolbox" -> task("toolbox")
        "privacy" -> "agreement"
        "login",
        "register" -> key
        "forgot-password",
        "reset-password" -> "recover"
        "verify-email" -> siteRoute("POST", "auth/verify-email")
        "restore-account" -> siteRoute("POST", "users/me/restore")
        "forum" ->
            if (url.querySize > 0) filtered("forum/topics", setOf("board_id", "kind", "q", "sort"))
            else "forum"
        "issues" -> task("catalog/volumes/stats")
        "tags" -> task("catalog/facets")
        "me" ->
            if (url.queryParameter("notifications") in setOf("1", "true")) "space/inbox"
            else
                when (url.queryParameter("tab")) {
                    "notifications" -> "space/inbox"
                    "security",
                    "settings" -> "space/account"
                    "library" -> "space/lists"
                    "creator" -> "space/creator"
                    "points" -> "space/growth"
                    else -> "account"
                }
        "messages" -> task("notifications")
        "status" -> "space/status"
        "admin" -> "manage"
        "admin/content" -> "space/staffcontent"
        "admin/people" -> "space/people"
        "admin/economy" -> "space/economy"
        "admin/system" -> "space/system"
        "403" -> "denied"
        else -> null
    }
}