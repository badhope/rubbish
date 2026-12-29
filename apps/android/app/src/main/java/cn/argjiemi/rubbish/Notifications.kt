package cn.argjiemi.rubbish

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit
import org.json.JSONObject

/** Optional 15-minute unread check. No vendor push SDK, no foreground service. */
internal object BackgroundNotifications {
    private const val PREFS = "reading"
    private const val ENABLED = "background_notifications"
    private const val LAST = "background_last_unread"
    private const val WORK = "rubbish.background.notifications"
    private const val CHANNEL = "rubbish.updates"

    fun isEnabled(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(ENABLED, false)

    fun setEnabled(context: Context, enabled: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putBoolean(ENABLED, enabled).apply()
        if (enabled) schedule(context) else WorkManager.getInstance(context).cancelUniqueWork(WORK)
    }

    fun ensureScheduled(context: Context) {
        if (isEnabled(context)) schedule(context)
    }

    private fun schedule(context: Context) {
        val request = PeriodicWorkRequestBuilder<NotificationWorker>(15, TimeUnit.MINUTES).build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            WORK, ExistingPeriodicWorkPolicy.UPDATE, request,
        )
    }

    internal fun lastUnread(context: Context): Int =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(LAST, 0)

    internal fun rememberUnread(context: Context, value: Int) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt(LAST, value).apply()
    }

    internal fun canNotify(context: Context): Boolean =
        Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED

    internal fun show(context: Context, unread: Int) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) return
        I18n.init(context)
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(
                NotificationChannel(
                    CHANNEL,
                    if (I18n.isEnglish) "Messages & alerts" else "消息与提醒",
                    NotificationManager.IMPORTANCE_DEFAULT,
                ).apply {
                    description = if (I18n.isEnglish) "Unread 科情六处 notifications" else "科情六处未读消息提醒"
                }
            )
        }
        val intent = Intent(context, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            data = "https://rubbish.argjiemi.cn/me?tab=notifications".toUri()
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pending = PendingIntent.getActivity(
            context, 1101, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val message = if (I18n.isEnglish) {
            if (unread == 1) "1 unread notification" else "$unread unread notifications"
        } else {
            if (unread == 1) "你有 1 条未读消息" else "你有 $unread 条未读消息"
        }
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_launcher_monochrome)
            .setContentTitle("科情六处")
            .setContentText(message)
            .setContentIntent(pending)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .build()
        runCatching { NotificationManagerCompat.from(context).notify(1101, notification) }
    }
}

private fun String.toUri() = android.net.Uri.parse(this)

class NotificationWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        val context = applicationContext
        if (!BackgroundNotifications.isEnabled(context) || !BackgroundNotifications.canNotify(context))
            return Result.success()
        val store = SecureStore(context)
        if (store.read() == null) return Result.success()
        val api = JournalApi(store)
        return try {
            val unread = JSONObject(api.read("notifications/unread-count")).optInt("unread", 0)
            if (unread > BackgroundNotifications.lastUnread(context))
                BackgroundNotifications.show(context, unread)
            BackgroundNotifications.rememberUnread(context, unread)
            Result.success()
        } catch (_: ServiceError) {
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }
}
