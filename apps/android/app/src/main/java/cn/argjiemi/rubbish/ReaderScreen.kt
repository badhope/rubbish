package cn.argjiemi.rubbish

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Typeface
import android.text.SpannableString
import android.text.Spanned
import android.text.method.LinkMovementMethod
import android.text.style.ClickableSpan
import android.text.style.StyleSpan
import android.view.View
import android.widget.TextView
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.*
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import androidx.compose.ui.viewinterop.AndroidView
import io.ratex.RaTeXSpan
import java.io.File
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal fun passageFingerprint(value: String): String {
    val text = value.replace(Regex("(?U)\\s+"), " ").trim()
    var hash = 2166136261L.toInt()
    text.codePoints().forEach { hash = (hash xor it) * 16777619 }
    return ((hash.toLong() and 0xffffffffL) % 2176782336L).toString(36).padStart(6, '0')
}

internal val locatorPattern = Regex("[1-9][0-9]{0,5}\\.[0-9a-z]{6}")

internal data class ParagraphMark(val position: Int, val number: Int, val fingerprint: String)

@Composable
internal fun ArticleText(text: AnnotatedString, size: Int) {
    val formulae =
        text.getStringAnnotations(0, text.length).filter {
            it.tag == "math" || it.tag == "display-math"
        }
    val ctx = LocalContext.current.applicationContext
    val color = LocalContentColor.current.toArgb()
    val scaled = with(LocalDensity.current) { size.sp.toDp().value }
    val links by rememberUpdatedState(LocalUriHandler.current)
    // Native TextView keeps long Chinese paragraphs selectable without relying
    // on Compose SelectionContainer layout paths, and already carries RaTeX
    // spans on devices where the native math library is available.
    val styled by
        produceState<CharSequence>(text.text, text, scaled, color) {
            value =
                runCatching {
                    val result = SpannableString(text.text)
                    for (span in text.spanStyles) {
                        val style =
                            when {
                                span.item.fontWeight == FontWeight.Bold -> Typeface.BOLD
                                span.item.fontStyle == androidx.compose.ui.text.font.FontStyle.Italic ->
                                    Typeface.ITALIC
                                else -> Typeface.NORMAL
                            }
                        result.setSpan(
                            StyleSpan(style),
                            span.start,
                            span.end,
                            Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
                        )
                    }
                    for (link in text.getLinkAnnotations(0, text.length)) {
                        val url = (link.item as? LinkAnnotation.Url)?.url ?: continue
                        result.setSpan(
                            object : ClickableSpan() {
                                override fun onClick(widget: View) {
                                    links.openUri(url)
                                }
                            },
                            link.start,
                            link.end,
                            Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
                        )
                    }
                    for (f in formulae) {
                        try {
                            val span = RaTeXSpan.create(ctx, f.item, scaled, color, f.tag == "display-math")
                            result.setSpan(span, f.start, f.end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                        } catch (_: Throwable) {
                            /* Unsupported notation or a missing native library keeps the source. */
                        }
                    }
                    result as CharSequence
                }.getOrElse { text.text }
        }
    AndroidView(
        factory = {
            TextView(it).apply {
                includeFontPadding = false
                setLineSpacing(0f, 1.55f)
                setTextIsSelectable(true)
                movementMethod = LinkMovementMethod.getInstance()
            }
        },
        modifier = Modifier.fillMaxWidth(),
        update = { view ->
            view.setTextColor(color)
            view.textSize = size.toFloat()
            view.text = styled
        },
    )
}

internal suspend fun JournalApi.bitmap(parts: List<String>, owner: Long?, cache: File): Bitmap =
    withContext(Dispatchers.IO) {
        val tmp = File.createTempFile("reader-", ".image", cache)
        try {
            val mime = download(parts, owner, emptyList(), tmp, maxBytes = 32L * 1024 * 1024)
            require(mime in JournalApi.rasterTypes) { "这项内容不是可显示的图片。" }
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(tmp.path, bounds)
            require(bounds.outWidth > 0 && bounds.outHeight > 0)
            var sample = 1
            while (bounds.outWidth / sample > 2560 || bounds.outHeight / sample > 3072) sample *= 2
            requireNotNull(
                BitmapFactory.decodeFile(
                    tmp.path,
                    BitmapFactory.Options().apply { inSampleSize = sample },
                )
            )
        } finally {
            tmp.delete()
        }
    }

@Composable
internal fun PageImage(
    api: JournalApi,
    parts: List<String>,
    owner: Long?,
    alt: String,
    zoomable: Boolean,
) {
    val cache = LocalContext.current.cacheDir
    var retry by remember { mutableIntStateOf(0) }
    val result = readResult(parts, retry) { api.bitmap(parts, owner, cache) }
    LoadResult(result, "正在读取图片…", { retry++ }) { bmp ->
        var zoom by remember(parts) { mutableFloatStateOf(1f) }
        var offset by remember(parts) { mutableStateOf(Offset.Zero) }
        val zoomModifier =
            if (!zoomable) Modifier
            else
                Modifier.clipToBounds().pointerInput(parts) {
                    detectTransformGestures { _, pan, factor, _ ->
                        zoom = (zoom * factor).coerceIn(1f, 4f)
                        val dx = size.width * (zoom - 1) / 2
                        val dy = size.height * (zoom - 1) / 2
                        offset =
                            Offset(
                                (offset.x + pan.x).coerceIn(-dx, dx),
                                (offset.y + pan.y).coerceIn(-dy, dy),
                            )
                    }
                }
        Box(zoomModifier) {
            Image(
                bmp.asImageBitmap(),
                alt,
                Modifier.fillMaxWidth()
                    .aspectRatio(bmp.width.toFloat() / bmp.height)
                    .graphicsLayer {
                        scaleX = zoom
                        scaleY = zoom
                        translationX = offset.x
                        translationY = offset.y
                    },
                contentScale = ContentScale.Fit,
            )
        }
    }
}

@Composable
private fun Facsimile(api: JournalApi, id: Long, owner: Long?, signIn: () -> Unit) {
    var retry by remember { mutableIntStateOf(0) }
    val descriptor =
        readResult(id, retry) {
            try {
                val meta = api.jsonOperation("catalog/$id/preview/pages", owner)
                meta.getInt("pages") to listOf("catalog", id.toString(), "preview")
            } catch (e: ServiceError) {
                if (e.status !in setOf(404, 409, 415, 422)) throw e
                val meta = api.jsonOperation("catalog/$id/source-preview/pages", owner)
                meta.getInt("pages") to
                    listOf("catalog", id.toString(), "source-preview", meta.getString("token"))
            }
        }
    LoadResult(descriptor, "正在打开原件排版…", { retry++ }, signIn) { (pages, path) ->
        var page by rememberSaveable(id) { mutableIntStateOf(1) }
        if (pages < 1) Notice("这篇作品还没有可显示的排版页。")
        else {
            PageButtons(page, pages) { page = it }
            key(page) {
                PageImage(api, path + "$page.png", owner, "原件第 $page 页，共 $pages 页。双指可缩放。", true)
            }
        }
    }
}

@Composable
fun ReaderScreen(
    api: JournalApi,
    id: Long,
    account: Account?,
    signIn: () -> Unit,
    locator: String? = null,
) {
    val ctx = LocalContext.current
    val prefs = remember(ctx) { ctx.getSharedPreferences("reader-display", 0) }
    var size by remember { mutableIntStateOf(prefs.getInt("size", 17).coerceIn(14, 28)) }
    var mode by rememberSaveable(id) { mutableStateOf("text") }
    var retry by remember { mutableIntStateOf(0) }
    var settings by rememberSaveable { mutableStateOf(false) }
    var showNumbers by rememberSaveable(id) { mutableStateOf(locator != null) }
    Column(
        Modifier.fillMaxSize().padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            FilterChip(mode == "text", { mode = "text" }, { Tr("正文") })
            FilterChip(mode == "original", { mode = "original" }, { Tr("原件排版") })
            if (mode == "text") TextButton({ settings = !settings }) { Tr("字号") }
            if (mode == "text") TextButton({ showNumbers = !showNumbers }) { Tr("段号") }
        }
        if (settings && mode == "text")
            Row {
                TextButton(
                    {
                        size = (size - 1).coerceAtLeast(14)
                        prefs.edit().putInt("size", size).apply()
                    },
                    enabled = size > 14,
                ) {
                    Tr("缩小")
                }
                Tr("$size sp", Modifier.padding(10.dp))
                TextButton(
                    {
                        size = (size + 1).coerceAtMost(28)
                        prefs.edit().putInt("size", size).apply()
                    },
                    enabled = size < 28,
                ) {
                    Tr("放大")
                }
            }
        if (mode == "original") {
            Facsimile(api, id, account?.uid, signIn)
            return@Column
        }
        val source =
            readResult(id, retry) {
                val raw = api.manuscript(id)
                withContext(Dispatchers.Default) { NativeMarkdown.blocks(raw) }
            }
        when (source) {
            ResultState.Busy -> Loading("正在获取正文…")
            is ResultState.Failed -> {
                Failure(source.error, signIn) { retry++ }
                if ((source.error as? ServiceError)?.status in setOf(404, 409, 415, 422))
                    OutlinedButton({ mode = "original" }) { Tr("打开原件排版") }
            }
            is ResultState.Ready -> {
                val blocks = source.value
                val marks =
                    remember(blocks) {
                        blocks
                            .mapIndexedNotNull { i, b ->
                                if (b.numbered) i to passageFingerprint(b.text.text) else null
                            }
                            .mapIndexed { j, (pos, fp) -> ParagraphMark(pos, j + 1, fp) }
                    }
                val byPosition = remember(marks) { marks.associateBy { it.position } }
                val list = rememberLazyListState()
                val target =
                    remember(marks, locator) {
                        locator?.takeIf(locatorPattern::matches)?.let { token ->
                            val no = token.substringBefore('.').toInt()
                            val hash = token.substringAfter('.')
                            marks.getOrNull(no - 1)?.takeIf { it.fingerprint == hash }
                                ?: marks.find { it.fingerprint == hash }
                                ?: marks.getOrNull(no - 1)
                        }
                    }
                LaunchedEffect(locator, blocks) {
                    if (target != null) list.scrollToItem(target.position)
                }
                if (
                    locator != null &&
                        (target == null || target.fingerprint != locator.substringAfter('.'))
                )
                    Tr("引用的段落已变更，请核对原文。")
                if (blocks.isEmpty()) Notice("没有文字正文。", "打开原件排版", { mode = "original" })
                LazyColumn(
                    state = list,
                    contentPadding = PaddingValues(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    itemsIndexed(blocks) { index, b ->
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            BlockText(b, size)
                            for (image in b.text.getStringAnnotations("figure", 0, b.text.length)) {
                                val part = image.item.removePrefix("/api/catalog/$id/img/")
                                if (JournalApi.imageName.matches(part))
                                    PageImage(
                                        api,
                                        listOf("catalog", id.toString(), "img", part),
                                        account?.uid,
                                        b.text.text.substring(image.start, image.end),
                                        false,
                                    )
                            }
                            if (showNumbers)
                                byPosition[index]?.let { mark ->
                                    TextButton(
                                        {
                                            shareLink(
                                                ctx,
                                                "第 ${mark.number} 段",
                                                "$SITE/catalog/$id?p=${mark.number}.${mark.fingerprint}",
                                            )
                                        },
                                        contentPadding = PaddingValues(horizontal = 3.dp),
                                    ) {
                                        Tr(
                                            "¶ ${mark.number}",
                                            style = MaterialTheme.typography.labelSmall,
                                        )
                                    }
                                }
                        }
                    }
                }
            }
        }
    }
}
