package cn.argjiemi.rubbish

import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.Headers
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONObject

class JournalApi(
    private val store: SessionStore,
    private val base: HttpUrl = "$SITE/api/".toHttpUrl(),
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS).readTimeout(65, TimeUnit.SECONDS)
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build()
) {
    private val authLock = Mutex()
    @Volatile private var session = store.read()
    private val who = MutableStateFlow(session?.let { Account(it.uid, it.name) })
    val account = who.asStateFlow()
    // No replay. Opening the app or switching accounts must never repeat a reward.
    private val awards = kotlinx.coroutines.flow.MutableSharedFlow<XpReceipt>(extraBufferCapacity = 8)
    internal val xpReceipts = awards.asSharedFlow()

    // Report only transport reachability. HTTP errors also prove the host answered.
    private val reachability = kotlinx.coroutines.flow.MutableSharedFlow<Boolean>(extraBufferCapacity = 8)
    internal val siteResponses = reachability.asSharedFlow()

    private fun recordAward(owner: Long?, path: String, response: String) {
        if (owner != null) XpReceipt.parse(owner, path, response)?.let { awards.tryEmit(it) }
    }

    private fun request(path: String, params: Map<String, String> = emptyMap()): Request.Builder {
        return requestParts(path.split('/'), params.entries.map { it.key to it.value })
    }

    private fun requestParts(parts: List<String>, params: List<Pair<String, String>>): Request.Builder {
        val url = base.newBuilder().apply {
            for (part in parts) {
                require(part.isNotEmpty() && part != "." && part != "..") { "无效的站内地址" }
                addPathSegment(part)
            }
            params.forEach { (key, value) -> addQueryParameter(key, value) }
        }.build()
        return Request.Builder().url(url).header("Accept", "application/json, text/markdown")
    }

    private fun Request.Builder.authorize(s: Session?) = apply {
        if (s != null) header("Authorization", "Bearer ${s.access}")
    }

    internal data class Payload(val body: String, val headers: Headers)

    private suspend fun execute(req: Request, seconds: Int = 20): String = exchange(req, seconds).body

    private suspend fun exchange(req: Request, seconds: Int): Payload =
        suspendCancellableCoroutine { cont ->
            val call = client.newCall(req)
            call.timeout().timeout(seconds.toLong(), TimeUnit.SECONDS)
            cont.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    if (cont.isActive && !call.isCanceled()) reachability.tryEmit(false)
                    cont.resumeWithException(e)
                }
                override fun onResponse(call: Call, response: Response) {
                    reachability.tryEmit(true)
                    try {
                        val text = response.use {
                            val raw = it.body?.string().orEmpty()
                            if (!it.isSuccessful) {
                                val reason = serviceReason(raw)
                                throw ServiceError(it.code, reason)
                            }
                            Payload(raw, it.headers)
                        }
                        cont.resume(text)
                    } catch (e: Exception) { cont.resumeWithException(e) }
                }
            })
        }

    private fun jsonBody(o: JSONObject) = o.toString().toRequestBody("application/json".toMediaType())

    private suspend fun save(next: Session?) {
        withContext(Dispatchers.IO + kotlinx.coroutines.NonCancellable) {
            store.write(next)
            session = next
            who.value = next?.let { Account(it.uid, it.name) }
        }
    }

    private suspend fun refresh(previous: Session) = authLock.withLock { rotate(previous) }

    private suspend fun rotate(previous: Session) {
        val current = session ?: throw ServiceError(401)
        if (current.uid != previous.uid) throw ServiceError(401)
        if (current.access == previous.access) {
            try {
                val req = request("auth/refresh").post(jsonBody(JSONObject().put("refresh_token", current.refresh)))
                save(Session.from(JSONObject(execute(req.build()))))
            } catch (e: ServiceError) {
                if (e.status == 401 || e.status == 403) save(null)
                throw e
            }
        }
    }

    // A replay after token rotation consumes one GET from the same attempt budget.
    internal suspend fun read(path: String, params: Map<String, String> = emptyMap(),
                              timeouts: List<Int> = listOf(20, 20), retryTransient: Boolean = false): String =
        readPayload(path, params, timeouts, retryTransient).body

    internal suspend fun readPayload(path: String, params: Map<String, String> = emptyMap(),
                                     timeouts: List<Int> = listOf(20, 20), retryTransient: Boolean = false): Payload {
        val owner = session?.uid
        var refreshed = false
        for ((attempt, timeout) in timeouts.withIndex()) {
            val token = session
            if (token?.uid != owner) throw ServiceError(401)
            try {
                val result = exchange(request(path, params).authorize(token).build(), timeout)
                if (session?.uid != owner) throw ServiceError(401)
                return result
            } catch (e: ServiceError) {
                if (attempt == timeouts.lastIndex) throw e
                if (e.status == 401 && token != null && !refreshed) {
                    refreshed = true
                    refresh(token)
                } else if (!retryTransient || e.status !in listOf(502, 503, 504)) throw e
            } catch (e: InterruptedIOException) {
                if (!retryTransient || attempt == timeouts.lastIndex) throw e
            }
        }
        error("Missing request budget")
    }

    suspend fun catalog(query: String, section: Section, page: Int): Page {
        val params = mutableMapOf("page" to page.toString(), "page_size" to PAGE_SIZE.toString(),
            "sort" to "published_at", "order" to "desc")
        query.trim().takeIf(String::isNotEmpty)?.let { params["q"] = it }
        section.track?.let { params["track"] = it }
        section.kind?.let { params["paper_kind"] = it }
        val response = read("catalog", params)
        return withContext(Dispatchers.Default) { Page.from(response) }
    }

    internal suspend fun publicPost(path: String, body: JSONObject): String =
        execute(request(path).post(jsonBody(body)).build())

    internal suspend fun operation(parts: List<String>, owner: Long?, method: String = "GET",
                                   params: List<Pair<String, String>> = emptyList(), body: okhttp3.RequestBody? = null): Payload {
        val before = session
        if (before?.uid != owner) throw ServiceError(401)
        fun build(token: Session?) = requestParts(parts, params).authorize(token).method(method, body).build()
        val timeout = if (body is okhttp3.MultipartBody) 180 else 35
        val result = try {
            exchange(build(before), timeout)
        } catch (e: ServiceError) {
            if (e.status != 401 || before == null) throw e
            refresh(before)
            if (method != "GET") throw ServiceError(409, "登录凭据已更新，请核对后再提交。")
            val next = session
            if (next?.uid != owner) throw ServiceError(401)
            exchange(build(next), timeout)
        }
        if (session?.uid != owner) throw ServiceError(401)
        if (method == "POST") recordAward(owner, parts.joinToString("/"), result.body)
        return result
    }

    private sealed interface FileResult {
        data class Saved(val mime:String):FileResult
        data class Redirect(val url:HttpUrl):FileResult
    }

    private val fileClient by lazy {
        client.newBuilder().followRedirects(false).followSslRedirects(false).cookieJar(okhttp3.CookieJar.NO_COOKIES).build()
    }

    internal suspend fun download(parts: List<String>, owner: Long?, params: List<Pair<String, String>>,
                                  target: java.io.File, method: String = "GET", body: okhttp3.RequestBody? = null,
                                  maxBytes: Long = Long.MAX_VALUE, allowFileRedirect: Boolean = false): String {
        val before = session
        if (before?.uid != owner) throw ServiceError(401)
        suspend fun stream(request:Request, redirected:Boolean): FileResult = suspendCancellableCoroutine { continuation ->
            val call = fileClient.newCall(request).apply { timeout().timeout(180, TimeUnit.SECONDS) }
            continuation.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) { continuation.resumeWithException(e) }
                override fun onResponse(call: Call, response: Response) {
                    try {
                        val result = response.use {
                            if (it.code in setOf(301,302,303,307,308)) {
                                val location=it.header("Location")?.let(request.url::resolve)
                                if(!allowFileRedirect || redirected || location==null || !location.isHttps || location.username.isNotEmpty() || location.password.isNotEmpty() ||
                                    (request.method!="GET" && it.code!=303)) throw IOException("文件地址不可用。")
                                return@use FileResult.Redirect(location)
                            }
                            if (!it.isSuccessful) {
                                if(redirected) throw IOException("文件下载地址已失效，请重新获取。")
                                throw ServiceError(it.code, serviceReason(it.peekBody(2048).string()))
                            }
                            val data = it.body ?: throw IOException("文件为空")
                            if (data.contentLength() > maxBytes) throw IOException("文件超出本次读取上限。")
                            target.outputStream().use { out -> data.byteStream().use { input ->
                                val buffer = ByteArray(32768)
                                var size = 0L
                                while (true) {
                                    val n = input.read(buffer)
                                    if (n < 0) break
                                    size += n
                                    if (size > maxBytes) throw IOException("文件超出本次读取上限。")
                                    out.write(buffer,0,n)
                                }
                            } }
                            FileResult.Saved(data.contentType()?.toString()?.substringBefore(';') ?: "application/octet-stream")
                        }
                        if (session?.uid != owner) throw ServiceError(401)
                        continuation.resume(result)
                    } catch (e: Exception) { continuation.resumeWithException(e) }
                }
            })
        }
        suspend fun fetch(token:Session?):String {
            val request=requestParts(parts,params).authorize(token).header("Accept","*/*").method(method,body).build()
            return when(val first=stream(request,false)) {
                is FileResult.Saved -> first.mime
                is FileResult.Redirect -> {
                    // The API grants access before redirecting to its file store. Only the signed URL goes there.
                    val targetRequest=Request.Builder().url(first.url).get().build()
                    val delivered=stream(targetRequest,true) as FileResult.Saved
                    delivered.mime
                }
            }
        }
        return try { fetch(before) } catch (e: ServiceError) {
            if (e.status != 401 || before == null) throw e
            refresh(before)
            if (method != "GET") throw ServiceError(409, "登录凭据已更新，请重新确认。")
            val next = session
            if (next?.uid != owner) throw ServiceError(401)
            fetch(next)
        }
    }

    internal suspend fun forumPost(path: String, body: JSONObject, owner: Long?): String {
        if (session?.uid != owner) throw ServiceError(401)
        // Forum writes also accept guests. Check an intended signed author on a protected endpoint.
        if (owner != null && JSONObject(read("auth/me")).getLong("id") != owner) throw ServiceError(401)
        return authLock.withLock {
            val current = session
            if (current?.uid != owner) throw ServiceError(401)
            execute(request(path).authorize(current).post(jsonBody(body)).build()).also {
                recordAward(owner, path, it)
            }
        }
    }
    suspend fun paper(id: Long) = Paper.from(JSONObject(read("catalog/$id")))
    suspend fun manuscript(id: Long) = read("catalog/$id/manuscript")
    suspend fun profile() = Profile.from(JSONObject(read("me/profile",
        timeouts = listOf(20, 40, 60), retryTransient = true)))

    suspend fun login(identifier: String, password: String): LoginResult = authLock.withLock {
        val body = JSONObject().put("username", identifier.trim()).put("password", password)
        val response = JSONObject(execute(request("auth/login").post(jsonBody(body)).build()))
        acceptLoginResult(response)
    }

    private suspend fun acceptLoginResult(response:JSONObject):LoginResult =
        if (response.optBoolean("two_factor_required")) {
            LoginResult.Challenge(response.getString("pending_token"))
        } else {
            save(Session.from(response))
            LoginResult.SignedIn
        }

    internal suspend fun verifyEmailCode(email:String, code:String):LoginResult = authLock.withLock {
        acceptLoginResult(JSONObject(publicPost("auth/email-code/verify",JSONObject().put("email",email.trim()).put("code",code.trim()))))
    }

    internal suspend fun finishPasskeyLogin(owner:Long?,name:String,credential:JSONObject):LoginResult = authLock.withLock {
        if (session?.uid != owner) throw ServiceError(409,"当前登录账号已变更，请重新开始。")
        acceptLoginResult(JSONObject(publicPost("auth/webauthn/authenticate/complete",JSONObject().put("username",name.trim()).put("credential",credential))))
    }

    suspend fun secondFactor(pending: String, code: String) = authLock.withLock {
        val body = JSONObject().put("pending_token", pending).put("code", code.trim())
        val response = execute(request("auth/login/2fa").post(jsonBody(body)).build())
        save(Session.from(JSONObject(response)))
    }

    suspend fun logout() = authLock.withLock {
        val old = session ?: return@withLock
        suspend fun revoke(current: Session) {
            val req = request("auth/logout").authorize(current)
                .header("Cookie", "rubbish_refresh=${current.refresh}")
                .post(ByteArray(0).toRequestBody(null)).build()
            execute(req)
        }
        try {
            try { revoke(old) }
            catch (e: ServiceError) {
                if (e.status != 401) throw e
                rotate(old)
                session?.let { revoke(it) }
            }
        } finally {
            save(null)
        }
    }

    // Only the article's own numbered image endpoint is reachable from reader documents.
    fun image(id: Long, name: String, owner: Long?): Response? {
        if (!imageName.matches(name)) return null
        val current = session
        if (current?.uid != owner) return null
        val req = request("catalog/$id/img/$name").authorize(current).build()
        val call = client.newCall(req).apply { timeout().timeout(20, TimeUnit.SECONDS) }
        return call.execute().takeIf { response ->
            val allowed = response.isSuccessful && response.header("Content-Type")
                ?.substringBefore(';')?.lowercase() in rasterTypes && session?.uid == owner
            if (!allowed) response.close()
            allowed
        }
    }

    companion object {
        val imageName = Regex("[1-9][0-9]*")
        val rasterTypes = setOf("image/png", "image/jpeg", "image/webp", "image/gif")
    }
}
