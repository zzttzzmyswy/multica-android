/**
 * Multica native Android new-message notification config plugin.
 *
 * Why a native Kotlin plugin instead of FCM / expo-notifications:
 *   1. Self-hosted Multica servers (`v0.17.4-myswy.1`) push live notifications
 *      over authenticated WebSockets (`inbox:new`, `chat:reply_notification`,
 *      `chat:project_activity`) and REST (`/api/inbox`, `/api/chat/sessions`)
 *      without Google FCM — and Android devices in China cannot rely on GMS/FCM.
 *   2. Zero extra npm/Gradle dependencies: uses Android SDK + AndroidX Core +
 *      OkHttp already bundled with React Native.
 *   3. Dual-tier reliable delivery:
 *      - Foreground: JS WSClient dispatches via `NativeModules.MulticaNotifications`
 *        with same-screen suppression and shared atomic dedupe.
 *      - Background / lock screen:
 *          (a) `MulticaRealtimePushService` (`remoteMessaging` foreground service)
 *              holds a single lightweight native OkHttp WebSocket ONLY while
 *              the app is backgrounded (<1s delivery, zero duplicate sockets).
 *          (b) `MulticaNotificationJobService` (`JobScheduler`, 15-min periodic,
 *              persisted across reboot) acts as a battery-friendly fallback when
 *              the persistent service is disabled or reclaimed by an OEM ROM.
 *
 * CommonJS on purpose: Expo's config-plugin resolver loads plugins via Node `require`.
 */
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require("@expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const PACKAGE_MARKER = "Multica: Native notifications package";

const REQUIRED_PERMISSIONS = [
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING",
  "android.permission.RECEIVE_BOOT_COMPLETED",
];

function resolveAndroidPackage(config) {
  return config?.android?.package || "ai.multica.mobile.dev";
}

/**
 * Idempotently add notification permissions + service declarations to AndroidManifest.
 * Exported pure so Vitest can verify manifest structure without running full prebuild.
 */
function applyManifestChanges(manifest) {
  const root = manifest.manifest;
  if (!root) return manifest;

  const perms = root["uses-permission"] ?? [];
  for (const name of REQUIRED_PERMISSIONS) {
    if (!perms.some((p) => p.$?.["android:name"] === name)) {
      perms.push({ $: { "android:name": name } });
    }
  }
  root["uses-permission"] = perms;

  const app = root.application?.[0];
  if (!app) return manifest;

  const services = app.service ?? [];

  const realtimeServiceName = ".notifications.MulticaRealtimePushService";
  if (!services.some((s) => s.$?.["android:name"] === realtimeServiceName)) {
    services.push({
      $: {
        "android:name": realtimeServiceName,
        "android:exported": "false",
        "android:foregroundServiceType": "remoteMessaging",
      },
    });
  }

  const jobServiceName = ".notifications.MulticaNotificationJobService";
  if (!services.some((s) => s.$?.["android:name"] === jobServiceName)) {
    services.push({
      $: {
        "android:name": jobServiceName,
        "android:exported": "false",
        "android:permission": "android.permission.BIND_JOB_SERVICE",
      },
    });
  }

  app.service = services;
  return manifest;
}

/**
 * Idempotently register `MulticaNotificationPackage()` in `MainApplication.kt`.
 * Exported pure for unit testing.
 */
function spliceMainApplication(contents, androidPackage) {
  if (contents.includes(PACKAGE_MARKER)) return contents;

  const importLine = `import ${androidPackage}.notifications.MulticaNotificationPackage`;
  let next = contents;
  if (!next.includes(importLine)) {
    next = next.replace(/(package [^\n]+\n)/, `$1\n${importLine}`);
  }

  const anchor = "PackageList(this).packages.apply {";
  const idx = next.indexOf(anchor);
  if (idx === -1) {
    throw new Error(
      `with-android-notifications: could not find "${anchor}" in MainApplication`,
    );
  }
  const insertPos = idx + anchor.length;
  const snippet = `\n          // ${PACKAGE_MARKER}\n          add(MulticaNotificationPackage())`;
  return next.slice(0, insertPos) + snippet + next.slice(insertPos);
}

/**
 * Generate the 6 native Kotlin source files placed under
 * `android/app/src/main/java/<pkg>/notifications/`.
 */
function buildKotlinFiles(androidPackage) {
  const pkg = `${androidPackage}.notifications`;

  return {
    "MulticaNotificationStore.kt": `package ${pkg}

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

data class WorkspaceMeta(
  val id: String,
  val slug: String,
  val name: String,
)

data class StoredSyncConfig(
  val apiBaseUrl: String,
  val token: String,
  val userId: String,
  val activeWorkspaceId: String,
  val activeWorkspaceSlug: String,
  val workspaces: List<WorkspaceMeta>,
  val systemNotificationsMuted: Boolean,
  val chatRepliesMuted: Boolean,
  val deviceAlertsEnabled: Boolean,
  val backgroundRealtimeEnabled: Boolean,
  val periodicSyncEnabled: Boolean,
  val clientVersion: String,
  val serviceTitle: String,
  val serviceBodyConnected: String,
  val serviceBodyConnecting: String,
  val fallbackInboxTitle: String,
  val fallbackChatTitle: String,
  val fallbackNewMessageBody: String,
)

/**
 * Thread-safe SharedPreferences backing store for Multica Android notifications.
 * Shared across JS foreground calls, the background OkHttp WebSocket FGS, and
 * the 15-min JobScheduler fallback so dedupe IDs and mute preferences stay in sync.
 */
object MulticaNotificationStore {
  private const val PREFS_NAME = "multica_notifications_v1"
  private const val KEY_CONFIG_JSON = "config_json"
  private const val KEY_SEEN_IDS = "seen_ids_json"
  private const val KEY_BASELINE_SEEDED = "baseline_seeded"
  private const val KEY_APP_FOREGROUND = "app_in_foreground"
  private const val MAX_SEEN_IDS = 320

  private val lock = Any()

  private fun prefs(context: Context): SharedPreferences =
    context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  fun saveConfigJson(context: Context, json: String): StoredSyncConfig? {
    val parsed = parseConfig(json) ?: return null
    synchronized(lock) {
      val prevUser = loadConfig(context)?.userId
      val editor = prefs(context).edit().putString(KEY_CONFIG_JSON, json)
      if (prevUser != null && prevUser != parsed.userId) {
        editor.remove(KEY_SEEN_IDS).putBoolean(KEY_BASELINE_SEEDED, false)
      }
      editor.apply()
    }
    return parsed
  }

  fun loadConfig(context: Context): StoredSyncConfig? {
    val raw = synchronized(lock) { prefs(context).getString(KEY_CONFIG_JSON, null) }
      ?: return null
    return parseConfig(raw)
  }

  fun setAppInForeground(context: Context, inForeground: Boolean) {
    synchronized(lock) {
      prefs(context).edit().putBoolean(KEY_APP_FOREGROUND, inForeground).apply()
    }
  }

  fun isAppInForeground(context: Context): Boolean {
    return synchronized(lock) { prefs(context).getBoolean(KEY_APP_FOREGROUND, false) }
  }

  fun isBaselineSeeded(context: Context): Boolean {
    return synchronized(lock) { prefs(context).getBoolean(KEY_BASELINE_SEEDED, false) }
  }

  fun markBaselineSeeded(context: Context) {
    synchronized(lock) {
      prefs(context).edit().putBoolean(KEY_BASELINE_SEEDED, true).apply()
    }
  }

  /**
   * Atomically claim a notification dedupe key. Returns true if this caller is
   * the FIRST to see \`id\`, false if it was already delivered or seeded.
   */
  fun claimSeenId(context: Context, id: String): Boolean {
    val key = id.trim()
    if (key.isEmpty()) return false
    synchronized(lock) {
      val list = readSeenListLocked(context)
      if (list.contains(key)) return false
      list.add(key)
      while (list.size > MAX_SEEN_IDS) {
        list.removeAt(0)
      }
      writeSeenListLocked(context, list)
      return true
    }
  }

  fun markIdsSeen(context: Context, ids: List<String>) {
    if (ids.isEmpty()) return
    synchronized(lock) {
      val list = readSeenListLocked(context)
      val set = HashSet(list)
      var changed = false
      for (raw in ids) {
        val key = raw.trim()
        if (key.isNotEmpty() && set.add(key)) {
          list.add(key)
          changed = true
        }
      }
      if (!changed) return
      while (list.size > MAX_SEEN_IDS) {
        list.removeAt(0)
      }
      writeSeenListLocked(context, list)
    }
  }

  fun clearAll(context: Context) {
    synchronized(lock) {
      prefs(context).edit().clear().apply()
    }
  }

  fun resolveWorkspace(config: StoredSyncConfig, workspaceId: String?): WorkspaceMeta? {
    if (!workspaceId.isNullOrBlank()) {
      config.workspaces.firstOrNull { it.id == workspaceId }?.let { return it }
    }
    if (config.activeWorkspaceSlug.isNotBlank()) {
      config.workspaces.firstOrNull { it.slug == config.activeWorkspaceSlug }?.let { return it }
      return WorkspaceMeta(
        id = config.activeWorkspaceId,
        slug = config.activeWorkspaceSlug,
        name = config.activeWorkspaceSlug,
      )
    }
    return config.workspaces.firstOrNull()
  }

  private fun readSeenListLocked(context: Context): MutableList<String> {
    val raw = prefs(context).getString(KEY_SEEN_IDS, null) ?: return mutableListOf()
    return try {
      val arr = JSONArray(raw)
      val out = ArrayList<String>(arr.length())
      for (i in 0 until arr.length()) {
        val v = arr.optString(i, "")
        if (v.isNotEmpty()) out.add(v)
      }
      out
    } catch (_: Throwable) {
      mutableListOf()
    }
  }

  private fun writeSeenListLocked(context: Context, list: List<String>) {
    val arr = JSONArray()
    for (item in list) arr.put(item)
    prefs(context).edit().putString(KEY_SEEN_IDS, arr.toString()).apply()
  }

  private fun parseConfig(raw: String): StoredSyncConfig? {
    return try {
      val obj = JSONObject(raw)
      val workspaces = mutableListOf<WorkspaceMeta>()
      val wsArr = obj.optJSONArray("workspaces")
      if (wsArr != null) {
        for (i in 0 until wsArr.length()) {
          val w = wsArr.optJSONObject(i) ?: continue
          val id = w.optString("id", "")
          val slug = w.optString("slug", "")
          if (id.isNotEmpty() && slug.isNotEmpty()) {
            workspaces.add(WorkspaceMeta(id = id, slug = slug, name = w.optString("name", slug)))
          }
        }
      }
      StoredSyncConfig(
        apiBaseUrl = obj.optString("apiBaseUrl", "").trimEnd('/'),
        token = obj.optString("token", ""),
        userId = obj.optString("userId", ""),
        activeWorkspaceId = obj.optString("activeWorkspaceId", ""),
        activeWorkspaceSlug = obj.optString("activeWorkspaceSlug", ""),
        workspaces = workspaces,
        systemNotificationsMuted = obj.optBoolean("systemNotificationsMuted", false),
        chatRepliesMuted = obj.optBoolean("chatRepliesMuted", false),
        deviceAlertsEnabled = obj.optBoolean("deviceAlertsEnabled", true),
        backgroundRealtimeEnabled = obj.optBoolean("backgroundRealtimeEnabled", true),
        periodicSyncEnabled = obj.optBoolean("periodicSyncEnabled", true),
        clientVersion = obj.optString("clientVersion", "0.6.166"),
        serviceTitle = obj.optString("serviceTitle", "Multica"),
        serviceBodyConnected = obj.optString("serviceBodyConnected", "Real-time notifications active"),
        serviceBodyConnecting = obj.optString("serviceBodyConnecting", "Reconnecting notification channel…"),
        fallbackInboxTitle = obj.optString("fallbackInboxTitle", "Multica"),
        fallbackChatTitle = obj.optString("fallbackChatTitle", "New chat reply"),
        fallbackNewMessageBody = obj.optString("fallbackNewMessageBody", "You have a new message"),
      )
    } catch (_: Throwable) {
      null
    }
  }
}
`,

    "MulticaNotificationDispatcher.kt": `package ${pkg}

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import ${androidPackage}.R

data class NotificationSpec(
  val id: String,
  val tag: String,
  val channelId: String,
  val title: String,
  val body: String,
  val subText: String? = null,
  val deepLink: String = "multica://",
  val highPriority: Boolean = true,
  val timestampMs: Long = System.currentTimeMillis(),
)

/**
 * Owns Android NotificationChannels, permission checks, notification rendering,
 * deep-link PendingIntents, and markdown preview sanitization for native events.
 */
object MulticaNotificationDispatcher {
  const val CHANNEL_MESSAGES = "multica_messages"
  const val CHANNEL_QUESTIONS = "multica_questions"
  const val CHANNEL_INBOX = "multica_inbox"
  const val CHANNEL_SERVICE = "multica_push_service"

  const val SERVICE_NOTIFICATION_ID = 41001
  private const val SUMMARY_NOTIFICATION_ID = 41002
  private const val GROUP_KEY = "ai.multica.mobile.NOTIFICATIONS"
  private const val BRAND_ACCENT_COLOR = 0xFF3B82F6.toInt()

  private val mdImageRegex = Regex("!\\\\[([^\\\\]]*)\\\\]\\\\([^)]*\\\\)")
  private val mdLinkRegex = Regex("\\\\[([^\\\\]]+)\\\\]\\\\([^)]*\\\\)")
  private val mentionUriRegex = Regex("mention://[^\\\\s)]+")
  private val codeFenceRegex = Regex("\`\`\`[\\\\w-]*\\\\s*")
  private val mdHeadingRegex = Regex("(?m)^\\\\s*#{1,6}\\\\s+")
  private val mdQuoteRegex = Regex("(?m)^\\\\s*>\\\\s?")
  private val mdSyntaxRegex = Regex("[\`*_~]")
  private val whitespaceRegex = Regex("\\\\s+")

  fun ensureChannels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

    val channels = listOf(
      NotificationChannel(
        CHANNEL_MESSAGES,
        "新消息与聊天回复 / Chat & Replies",
        NotificationManager.IMPORTANCE_HIGH,
      ).apply {
        description = "Direct chat replies and project chat messages"
        enableVibration(true)
        setShowBadge(true)
      },
      NotificationChannel(
        CHANNEL_QUESTIONS,
        "智能体提问与提及 / Questions & Mentions",
        NotificationManager.IMPORTANCE_HIGH,
      ).apply {
        description = "Agent question cards, @mentions, and action-required alerts"
        enableVibration(true)
        setShowBadge(true)
      },
      NotificationChannel(
        CHANNEL_INBOX,
        "收件箱与任务动态 / Inbox & Issues",
        NotificationManager.IMPORTANCE_DEFAULT,
      ).apply {
        description = "Assignments, comments, status changes, and issue updates"
        enableVibration(true)
        setShowBadge(true)
      },
      NotificationChannel(
        CHANNEL_SERVICE,
        "后台实时推送通道 / Background Push Channel",
        NotificationManager.IMPORTANCE_MIN,
      ).apply {
        description = "Silent connection indicator for instant background message alerts"
        enableVibration(false)
        setSound(null, null)
        setShowBadge(false)
      },
    )

    for (ch in channels) {
      nm.createNotificationChannel(ch)
    }
  }

  fun hasPostPermission(context: Context): Boolean {
    if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) {
      return false
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      return ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.POST_NOTIFICATIONS,
      ) == PackageManager.PERMISSION_GRANTED
    }
    return true
  }

  fun sanitizePreview(raw: String?, maxChars: Int = 180): String {
    if (raw.isNullOrBlank()) return ""
    var cleaned = mdImageRegex.replace(raw) { m ->
      val alt = m.groupValues.getOrNull(1)?.trim().orEmpty()
      if (alt.isNotEmpty()) "[$alt]" else ""
    }
    cleaned = mdLinkRegex.replace(cleaned) { m -> m.groupValues.getOrNull(1).orEmpty() }
    cleaned = mentionUriRegex.replace(cleaned, "")
    cleaned = codeFenceRegex.replace(cleaned, "")
    cleaned = mdHeadingRegex.replace(cleaned, "")
    cleaned = mdQuoteRegex.replace(cleaned, "")
    cleaned = mdSyntaxRegex.replace(cleaned, "")
    cleaned = whitespaceRegex.replace(cleaned, " ").trim()
    if (cleaned.length <= maxChars) return cleaned
    return cleaned.substring(0, (maxChars - 1).coerceAtLeast(1)).trimEnd() + "…"
  }

  fun buildDeepLink(
    workspaceSlug: String,
    issueId: String? = null,
    chatSessionId: String? = null,
    projectId: String? = null,
  ): String {
    val slug = workspaceSlug.trim()
    if (slug.isEmpty()) return "multica://"
    val encSlug = Uri.encode(slug)
    if (!projectId.isNullOrBlank()) {
      val base = "multica://$encSlug/project/\${Uri.encode(projectId)}"
      return if (!chatSessionId.isNullOrBlank()) "$base?chat=\${Uri.encode(chatSessionId)}" else base
    }
    if (!chatSessionId.isNullOrBlank()) {
      return "multica://$encSlug/chat?session=\${Uri.encode(chatSessionId)}"
    }
    if (!issueId.isNullOrBlank()) {
      return "multica://$encSlug/issue/\${Uri.encode(issueId)}"
    }
    return "multica://$encSlug/inbox"
  }

  /**
   * Atomically deduplicates against \`MulticaNotificationStore.claimSeenId\`
   * (unless \`bypassDedupe = true\` for test alerts) and posts an Android banner.
   */
  fun notify(
    context: Context,
    spec: NotificationSpec,
    bypassDedupe: Boolean = false,
  ): Boolean {
    if (!hasPostPermission(context)) return false
    if (!bypassDedupe && !MulticaNotificationStore.claimSeenId(context, spec.id)) {
      return false
    }

    ensureChannels(context)

    val pendingIntent = buildLaunchIntent(context, spec.deepLink, spec.id.hashCode())
    val safeChannel = when (spec.channelId) {
      CHANNEL_MESSAGES, CHANNEL_QUESTIONS, CHANNEL_INBOX -> spec.channelId
      else -> CHANNEL_INBOX
    }

    val builder = NotificationCompat.Builder(context, safeChannel)
      .setSmallIcon(R.drawable.ic_notification)
      .setColor(BRAND_ACCENT_COLOR)
      .setContentTitle(spec.title.ifBlank { "Multica" })
      .setContentText(spec.body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(spec.body))
      .setAutoCancel(true)
      .setCategory(
        if (safeChannel == CHANNEL_MESSAGES) NotificationCompat.CATEGORY_MESSAGE
        else NotificationCompat.CATEGORY_SOCIAL
      )
      .setPriority(
        if (spec.highPriority) NotificationCompat.PRIORITY_HIGH
        else NotificationCompat.PRIORITY_DEFAULT
      )
      .setDefaults(NotificationCompat.DEFAULT_ALL)
      .setWhen(if (spec.timestampMs > 0L) spec.timestampMs else System.currentTimeMillis())
      .setShowWhen(true)
      .setGroup(GROUP_KEY)
      .setContentIntent(pendingIntent)

    if (!spec.subText.isNullOrBlank()) {
      builder.setSubText(spec.subText)
    }

    val notifId = (spec.id.hashCode() and 0x0FFFFFFF) + 50000
    val manager = NotificationManagerCompat.from(context)
    return try {
      manager.notify(spec.tag.ifBlank { spec.id }, notifId, builder.build())
      maybePostSummary(context, manager)
      true
    } catch (_: SecurityException) {
      false
    }
  }

  fun buildServiceNotification(
    context: Context,
    title: String,
    body: String,
    workspaceSlug: String,
  ): Notification {
    ensureChannels(context)
    val deepLink = buildDeepLink(workspaceSlug)
    val pendingIntent = buildLaunchIntent(context, deepLink, SERVICE_NOTIFICATION_ID)
    return NotificationCompat.Builder(context, CHANNEL_SERVICE)
      .setSmallIcon(R.drawable.ic_notification)
      .setColor(BRAND_ACCENT_COLOR)
      .setContentTitle(title.ifBlank { "Multica" })
      .setContentText(body)
      .setOngoing(true)
      .setSilent(true)
      .setShowWhen(false)
      .setPriority(NotificationCompat.PRIORITY_MIN)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setContentIntent(pendingIntent)
      .build()
  }

  fun cancelByTag(context: Context, tag: String) {
    if (tag.isBlank()) return
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    try {
      for (active in nm.activeNotifications) {
        if (active.tag == tag) {
          nm.cancel(active.tag, active.id)
        }
      }
      refreshSummaryAfterCancel(nm)
    } catch (_: Throwable) {
      // Ignore OEM SecurityException or race.
    }
  }

  fun cancelAllUserNotifications(context: Context) {
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    try {
      for (active in nm.activeNotifications) {
        if (active.id != SERVICE_NOTIFICATION_ID) {
          nm.cancel(active.tag, active.id)
        }
      }
    } catch (_: Throwable) {
      nm.cancelAll()
    }
  }

  private fun maybePostSummary(context: Context, manager: NotificationManagerCompat) {
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    val count = try {
      nm.activeNotifications.count {
        it.id != SERVICE_NOTIFICATION_ID &&
          it.id != SUMMARY_NOTIFICATION_ID &&
          it.notification.group == GROUP_KEY
      }
    } catch (_: Throwable) {
      0
    }
    if (count < 2) return
    val summaryIntent = buildLaunchIntent(context, "multica://", SUMMARY_NOTIFICATION_ID)
    val summary = NotificationCompat.Builder(context, CHANNEL_INBOX)
      .setSmallIcon(R.drawable.ic_notification)
      .setColor(BRAND_ACCENT_COLOR)
      .setContentTitle("Multica")
      .setContentText("$count 条新通知 / $count new notifications")
      .setGroup(GROUP_KEY)
      .setGroupSummary(true)
      .setAutoCancel(true)
      .setSilent(true)
      .setContentIntent(summaryIntent)
      .build()
    try {
      manager.notify(SUMMARY_NOTIFICATION_ID, summary)
    } catch (_: SecurityException) {
      // Ignored.
    }
  }

  private fun refreshSummaryAfterCancel(nm: NotificationManager) {
    val remaining = try {
      nm.activeNotifications.count {
        it.id != SERVICE_NOTIFICATION_ID &&
          it.id != SUMMARY_NOTIFICATION_ID &&
          it.notification.group == GROUP_KEY
      }
    } catch (_: Throwable) {
      0
    }
    if (remaining <= 1) {
      nm.cancel(SUMMARY_NOTIFICATION_ID)
    }
  }

  private fun buildLaunchIntent(
    context: Context,
    deepLink: String,
    requestCode: Int,
  ): PendingIntent {
    val uri = try {
      Uri.parse(deepLink.ifBlank { "multica://" })
    } catch (_: Throwable) {
      Uri.parse("multica://")
    }
    val intent = Intent(Intent.ACTION_VIEW, uri).apply {
      setPackage(context.packageName)
      addFlags(
        Intent.FLAG_ACTIVITY_NEW_TASK or
          Intent.FLAG_ACTIVITY_SINGLE_TOP or
          Intent.FLAG_ACTIVITY_CLEAR_TOP,
      )
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    return PendingIntent.getActivity(context, requestCode, intent, flags)
  }
}
`,

    "MulticaRealtimePushService.kt": `package ${pkg}

import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import kotlin.math.min
import kotlin.random.Random

/**
 * Lightweight native Android Foreground Service (\`remoteMessaging\`) that holds
 * a single OkHttp WebSocket ONLY while Multica is in the background, delivering
 * instant (<1s) heads-up notifications for \`inbox:new\`, \`chat:reply_notification\`,
 * and \`chat:project_activity\` without requiring Google Play / FCM.
 *
 * When the app returns to the foreground, this service disconnects its native
 * socket immediately so only the JS WSClient holds a connection.
 */
class MulticaRealtimePushService : Service() {

  companion object {
    const val ACTION_SYNC = "ai.multica.mobile.notifications.ACTION_SYNC"
    const val ACTION_FOREGROUND_CHANGED = "ai.multica.mobile.notifications.ACTION_FOREGROUND_CHANGED"
    const val ACTION_STOP = "ai.multica.mobile.notifications.ACTION_STOP"

    @Volatile
    var isRunning: Boolean = false
      private set

    @Volatile
    var isBackgroundSocketConnected: Boolean = false
      private set

    fun startOrSync(context: Context): Boolean {
      val cfg = MulticaNotificationStore.loadConfig(context)
      if (cfg == null ||
        cfg.token.isBlank() ||
        cfg.apiBaseUrl.isBlank() ||
        cfg.activeWorkspaceSlug.isBlank() ||
        !cfg.deviceAlertsEnabled ||
        !cfg.backgroundRealtimeEnabled ||
        cfg.systemNotificationsMuted ||
        !MulticaNotificationDispatcher.hasPostPermission(context)
      ) {
        stop(context)
        return false
      }
      val intent = Intent(context.applicationContext, MulticaRealtimePushService::class.java).apply {
        action = ACTION_SYNC
      }
      return try {
        ContextCompat.startForegroundService(context.applicationContext, intent)
        true
      } catch (_: Throwable) {
        // Android 12+ may throw ForegroundServiceStartNotAllowedException if
        // called after entering background; JobScheduler still runs as fallback.
        false
      }
    }

    fun notifyForegroundState(context: Context) {
      if (!isRunning) return
      val intent = Intent(context.applicationContext, MulticaRealtimePushService::class.java).apply {
        action = ACTION_FOREGROUND_CHANGED
      }
      try {
        context.applicationContext.startService(intent)
      } catch (_: Throwable) {
        // Ignore if service already stopping.
      }
    }

    fun stop(context: Context) {
      if (!isRunning) return
      val intent = Intent(context.applicationContext, MulticaRealtimePushService::class.java).apply {
        action = ACTION_STOP
      }
      try {
        context.applicationContext.stopService(intent)
      } catch (_: Throwable) {
        // Ignore.
      }
    }
  }

  private val scheduler = Executors.newSingleThreadScheduledExecutor()
  private val httpClient: OkHttpClient by lazy {
    OkHttpClient.Builder()
      .connectTimeout(15, TimeUnit.SECONDS)
      .readTimeout(0, TimeUnit.MILLISECONDS)
      .pingInterval(25, TimeUnit.SECONDS)
      .retryOnConnectionFailure(true)
      .build()
  }

  private var webSocket: WebSocket? = null
  private var reconnectFuture: ScheduledFuture<*>? = null
  private var heartbeatFuture: ScheduledFuture<*>? = null
  private var reconnectAttempt: Int = 0
  private var activeDialKey: String = ""
  @Volatile private var destroyed: Boolean = false

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    isRunning = true
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val action = intent?.action
    if (action == ACTION_STOP) {
      shutdownAndStop()
      return START_NOT_STICKY
    }

    val cfg = MulticaNotificationStore.loadConfig(this)
    if (cfg == null ||
      cfg.token.isBlank() ||
      cfg.apiBaseUrl.isBlank() ||
      cfg.activeWorkspaceSlug.isBlank() ||
      !cfg.deviceAlertsEnabled ||
      !cfg.backgroundRealtimeEnabled ||
      cfg.systemNotificationsMuted ||
      !MulticaNotificationDispatcher.hasPostPermission(this)
    ) {
      // Must still promote briefly before stopping when launched via startForegroundService.
      promoteForegroundSafe(cfg)
      shutdownAndStop()
      return START_NOT_STICKY
    }

    promoteForegroundSafe(cfg)
    scheduler.execute { reconcileSocket(cfg) }
    return START_STICKY
  }

  override fun onDestroy() {
    destroyed = true
    isRunning = false
    isBackgroundSocketConnected = false
    teardownSocketLocked()
    scheduler.shutdownNow()
    super.onDestroy()
  }

  private fun promoteForegroundSafe(cfg: StoredSyncConfig?) {
    val notification = MulticaNotificationDispatcher.buildServiceNotification(
      context = this,
      title = cfg?.serviceTitle ?: "Multica",
      body = if (isBackgroundSocketConnected || MulticaNotificationStore.isAppInForeground(this)) {
        cfg?.serviceBodyConnected ?: "Real-time notifications active"
      } else {
        cfg?.serviceBodyConnecting ?: "Connecting notification channel…"
      },
      workspaceSlug = cfg?.activeWorkspaceSlug ?: "",
    )
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        startForeground(
          MulticaNotificationDispatcher.SERVICE_NOTIFICATION_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING,
        )
      } else {
        startForeground(MulticaNotificationDispatcher.SERVICE_NOTIFICATION_ID, notification)
      }
    } catch (_: Throwable) {
      // Fallback if OEM restricts foreground promotion.
    }
  }

  private fun updateServiceBanner(cfg: StoredSyncConfig, connected: Boolean) {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    val notification = MulticaNotificationDispatcher.buildServiceNotification(
      context = this,
      title = cfg.serviceTitle,
      body = if (connected) cfg.serviceBodyConnected else cfg.serviceBodyConnecting,
      workspaceSlug = cfg.activeWorkspaceSlug,
    )
    try {
      nm.notify(MulticaNotificationDispatcher.SERVICE_NOTIFICATION_ID, notification)
    } catch (_: Throwable) {
      // Ignore.
    }
  }

  private fun shutdownAndStop() {
    isRunning = false
    isBackgroundSocketConnected = false
    scheduler.execute { teardownSocketLocked() }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        stopForeground(STOP_FOREGROUND_REMOVE)
      } else {
        @Suppress("DEPRECATION")
        stopForeground(true)
      }
    } catch (_: Throwable) {
      // Ignore.
    }
    stopSelf()
  }

  private fun reconcileSocket(cfg: StoredSyncConfig) {
    if (destroyed) return
    val inForeground = MulticaNotificationStore.isAppInForeground(this)
    if (inForeground) {
      // App is open in foreground: JS WSClient handles realtime + smart alerts.
      teardownSocketLocked()
      updateServiceBanner(cfg, connected = true)
      return
    }

    val dialKey = "\${cfg.apiBaseUrl}|\${cfg.activeWorkspaceSlug}|\${cfg.token.hashCode()}"
    if (webSocket != null && dialKey == activeDialKey) {
      return
    }
    teardownSocketLocked()
    activeDialKey = dialKey
    dialSocketLocked(cfg)
  }

  private fun dialSocketLocked(cfg: StoredSyncConfig) {
    if (destroyed || MulticaNotificationStore.isAppInForeground(this)) return
    val wsBase = cfg.apiBaseUrl
      .replaceFirst(Regex("^https://"), "wss://")
      .replaceFirst(Regex("^http://"), "ws://")
      .trimEnd('/')
    val url = "$wsBase/ws" +
      "?workspace_slug=\${Uri.encode(cfg.activeWorkspaceSlug)}" +
      "&client_platform=mobile" +
      "&client_os=android" +
      "&client_version=\${Uri.encode(cfg.clientVersion)}"

    val request = Request.Builder().url(url).build()
    val listener = object : WebSocketListener() {
      override fun onOpen(ws: WebSocket, response: Response) {
        if (ws !== webSocket) return
        val auth = JSONObject()
          .put("type", "auth")
          .put("payload", JSONObject().put("token", cfg.token))
        ws.send(auth.toString())
      }

      override fun onMessage(ws: WebSocket, text: String) {
        if (ws !== webSocket) return
        scheduler.execute { handleFrame(ws, text) }
      }

      override fun onClosing(ws: WebSocket, code: Int, reason: String) {
        ws.close(1000, null)
      }

      override fun onClosed(ws: WebSocket, code: Int, reason: String) {
        scheduler.execute { onSocketLostLocked(ws, authRejected = (code == 4001 || code == 4003 || code == 4401)) }
      }

      override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
        val rejected = response?.code == 401 || response?.code == 403
        scheduler.execute { onSocketLostLocked(ws, authRejected = rejected) }
      }
    }
    webSocket = httpClient.newWebSocket(request, listener)
  }

  private fun onSocketLostLocked(ws: WebSocket, authRejected: Boolean) {
    if (ws !== webSocket) return
    webSocket = null
    isBackgroundSocketConnected = false
    heartbeatFuture?.cancel(false)
    heartbeatFuture = null

    val cfg = MulticaNotificationStore.loadConfig(this) ?: return
    if (destroyed || authRejected || MulticaNotificationStore.isAppInForeground(this)) {
      return
    }
    if (!cfg.deviceAlertsEnabled || !cfg.backgroundRealtimeEnabled || cfg.systemNotificationsMuted) {
      return
    }
    updateServiceBanner(cfg, connected = false)
    val exponent = min(reconnectAttempt, 5)
    reconnectAttempt++
    val baseDelayMs = 2_000L shl exponent // 2s -> 4s -> 8s -> 16s -> 32s -> 64s
    val cappedMs = min(baseDelayMs, 60_000L)
    val jitterMs = Random.nextLong(300L, 1_500L)
    reconnectFuture?.cancel(false)
    reconnectFuture = scheduler.schedule(
      {
        val latest = MulticaNotificationStore.loadConfig(this)
        if (latest != null) reconcileSocket(latest)
      },
      cappedMs + jitterMs,
      TimeUnit.MILLISECONDS,
    )
  }

  private fun teardownSocketLocked() {
    reconnectFuture?.cancel(false)
    reconnectFuture = null
    heartbeatFuture?.cancel(false)
    heartbeatFuture = null
    activeDialKey = ""
    isBackgroundSocketConnected = false
    val current = webSocket
    webSocket = null
    try {
      current?.close(1000, "lifecycle")
    } catch (_: Throwable) {
      // Ignore.
    }
  }

  private fun handleFrame(ws: WebSocket, raw: String) {
    if (ws !== webSocket || destroyed) return
    val msg = try {
      JSONObject(raw)
    } catch (_: Throwable) {
      return
    }
    val type = msg.optString("type", "")
    when (type) {
      "auth_ack" -> {
        reconnectAttempt = 0
        isBackgroundSocketConnected = true
        MulticaNotificationStore.loadConfig(this)?.let { updateServiceBanner(it, connected = true) }
        heartbeatFuture?.cancel(false)
        heartbeatFuture = scheduler.scheduleAtFixedRate(
          {
            try {
              webSocket?.send("""{"type":"ping"}""")
            } catch (_: Throwable) {
              // Failure listener will trigger reconnect.
            }
          },
          25,
          25,
          TimeUnit.SECONDS,
        )
      }
      "pong" -> Unit
      "inbox:new" -> handleInboxNew(msg.optJSONObject("payload"))
      "chat:reply_notification" -> handleChatReply(msg.optJSONObject("payload"))
      "chat:done" -> handleChatDoneFallback(msg.optJSONObject("payload"))
      "chat:project_activity" -> handleProjectChatActivity(msg.optJSONObject("payload"))
    }
  }

  private fun handleInboxNew(payload: JSONObject?) {
    if (payload == null) return
    val cfg = MulticaNotificationStore.loadConfig(this) ?: return
    if (!cfg.deviceAlertsEnabled || cfg.systemNotificationsMuted) return
    if (MulticaNotificationStore.isAppInForeground(this)) return

    val item = payload.optJSONObject("item") ?: return
    val id = item.optString("id", "")
    if (id.isBlank() || item.optBoolean("read", false) || item.optBoolean("archived", false)) return

    val itemType = item.optString("type", "")
    val details = item.optJSONObject("details")
    if (itemType == "status_changed" && details?.optString("to", "") == "in_progress") return
    if (details?.optString("request_waiting", "") == "true") return

    val workspaceId = item.optString("workspace_id", "")
    val ws = MulticaNotificationStore.resolveWorkspace(cfg, workspaceId)
    val slug = ws?.slug ?: cfg.activeWorkspaceSlug
    val issueId = item.optString("issue_id", "").ifBlank { null }
    val severity = item.optString("severity", "")

    val highPriority =
      itemType == "agent_question" ||
      itemType == "question_follow_up" ||
      itemType == "mentioned" ||
      severity == "action_required"

    val channelId = if (highPriority) {
      MulticaNotificationDispatcher.CHANNEL_QUESTIONS
    } else {
      MulticaNotificationDispatcher.CHANNEL_INBOX
    }

    val title = MulticaNotificationDispatcher.sanitizePreview(item.optString("title", ""), 90)
      .ifBlank { cfg.fallbackInboxTitle }
    val body = MulticaNotificationDispatcher.sanitizePreview(item.optString("body", ""), 180)
      .ifBlank { cfg.fallbackNewMessageBody }

    MulticaNotificationDispatcher.notify(
      context = this,
      spec = NotificationSpec(
        id = "inbox:$id",
        tag = if (issueId != null) "issue:$issueId" else "inbox:$id",
        channelId = channelId,
        title = title,
        body = body,
        subText = ws?.name,
        deepLink = MulticaNotificationDispatcher.buildDeepLink(
          workspaceSlug = slug,
          issueId = issueId,
        ),
        highPriority = highPriority,
      ),
    )
  }

  private fun handleChatReply(payload: JSONObject?) {
    if (payload == null) return
    val cfg = MulticaNotificationStore.loadConfig(this) ?: return
    if (!cfg.deviceAlertsEnabled || cfg.systemNotificationsMuted || cfg.chatRepliesMuted) return
    if (MulticaNotificationStore.isAppInForeground(this)) return

    val messageId = payload.optString("message_id", "")
    val sessionId = payload.optString("chat_session_id", "")
    if (messageId.isBlank() || sessionId.isBlank()) return

    val workspaceId = payload.optString("workspace_id", "")
    val ws = MulticaNotificationStore.resolveWorkspace(cfg, workspaceId)
    val slug = ws?.slug ?: cfg.activeWorkspaceSlug

    val title = MulticaNotificationDispatcher.sanitizePreview(payload.optString("title", ""), 90)
      .ifBlank { cfg.fallbackChatTitle }
    val body = MulticaNotificationDispatcher.sanitizePreview(payload.optString("body", ""), 180)
      .ifBlank { cfg.fallbackNewMessageBody }

    MulticaNotificationDispatcher.notify(
      context = this,
      spec = NotificationSpec(
        id = "chat:$messageId",
        tag = "chat:$sessionId",
        channelId = MulticaNotificationDispatcher.CHANNEL_MESSAGES,
        title = title,
        body = body,
        subText = ws?.name,
        deepLink = MulticaNotificationDispatcher.buildDeepLink(
          workspaceSlug = slug,
          chatSessionId = sessionId,
        ),
        highPriority = true,
      ),
    )
  }

  private fun handleChatDoneFallback(payload: JSONObject?) {
    if (payload == null) return
    val cfg = MulticaNotificationStore.loadConfig(this) ?: return
    if (!cfg.deviceAlertsEnabled || cfg.systemNotificationsMuted || cfg.chatRepliesMuted) return
    if (MulticaNotificationStore.isAppInForeground(this)) return

    val messageId = payload.optString("message_id", "")
    val sessionId = payload.optString("chat_session_id", "")
    if (messageId.isBlank() || sessionId.isBlank()) return

    val messageKind = payload.optString("message_kind", "")
    if (messageKind == "no_response" || messageKind == "onboarding_kickoff" || messageKind == "project_kickoff") {
      return
    }

    val notifObj = payload.optJSONObject("notification")
    val workspaceId = notifObj?.optString("workspace_id", "") ?: ""
    val ws = MulticaNotificationStore.resolveWorkspace(cfg, workspaceId)
    val slug = ws?.slug ?: cfg.activeWorkspaceSlug

    val title = MulticaNotificationDispatcher.sanitizePreview(notifObj?.optString("title", ""), 90)
      .ifBlank { cfg.fallbackChatTitle }
    val body = MulticaNotificationDispatcher.sanitizePreview(payload.optString("content", ""), 180)
      .ifBlank { cfg.fallbackNewMessageBody }

    MulticaNotificationDispatcher.notify(
      context = this,
      spec = NotificationSpec(
        id = "chat:$messageId",
        tag = "chat:$sessionId",
        channelId = MulticaNotificationDispatcher.CHANNEL_MESSAGES,
        title = title,
        body = body,
        subText = ws?.name,
        deepLink = MulticaNotificationDispatcher.buildDeepLink(
          workspaceSlug = slug,
          chatSessionId = sessionId,
        ),
        highPriority = true,
      ),
    )
  }

  private fun handleProjectChatActivity(payload: JSONObject?) {
    if (payload == null) return
    val cfg = MulticaNotificationStore.loadConfig(this) ?: return
    if (!cfg.deviceAlertsEnabled || cfg.systemNotificationsMuted || cfg.chatRepliesMuted) return
    if (MulticaNotificationStore.isAppInForeground(this)) return

    val messageId = payload.optString("message_id", "")
    val sessionId = payload.optString("chat_session_id", "")
    if (messageId.isBlank() || sessionId.isBlank()) return

    val workspaceId = payload.optString("workspace_id", "")
    val ws = MulticaNotificationStore.resolveWorkspace(cfg, workspaceId)
    val slug = ws?.slug ?: cfg.activeWorkspaceSlug

    MulticaNotificationDispatcher.notify(
      context = this,
      spec = NotificationSpec(
        id = "chat:$messageId",
        tag = "chat:$sessionId",
        channelId = MulticaNotificationDispatcher.CHANNEL_MESSAGES,
        title = cfg.fallbackChatTitle,
        body = cfg.fallbackNewMessageBody,
        subText = ws?.name,
        deepLink = MulticaNotificationDispatcher.buildDeepLink(
          workspaceSlug = slug,
          chatSessionId = sessionId,
        ),
        highPriority = true,
      ),
    )
  }
}
`,

    "MulticaNotificationJobService.kt": `package ${pkg}

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * 15-minute Android JobScheduler safety-net poller (persisted across reboot).
 *
 * Delivers missed unread inbox items and chat replies even when the user turns
 * off the persistent background WebSocket service or an OEM ROM kills it.
 * Automatically skips HTTP polling whenever the app is foregrounded or the
 * real-time background socket is already connected.
 */
class MulticaNotificationJobService : JobService() {

  companion object {
    const val JOB_ID = 41010
    private const val PERIODIC_INTERVAL_MS = 15L * 60L * 1000L

    fun schedule(context: Context): Boolean {
      val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler
        ?: return false
      val component = ComponentName(context.applicationContext, MulticaNotificationJobService::class.java)
      val builder = JobInfo.Builder(JOB_ID, component)
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setPeriodic(PERIODIC_INTERVAL_MS)
        .setPersisted(true)
      return try {
        scheduler.schedule(builder.build()) == JobScheduler.RESULT_SUCCESS
      } catch (_: Throwable) {
        // Fallback without setPersisted if RECEIVE_BOOT_COMPLETED is restricted.
        try {
          val fallback = JobInfo.Builder(JOB_ID, component)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPeriodic(PERIODIC_INTERVAL_MS)
            .build()
          scheduler.schedule(fallback) == JobScheduler.RESULT_SUCCESS
        } catch (_: Throwable) {
          false
        }
      }
    }

    fun cancel(context: Context) {
      val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler
        ?: return
      try {
        scheduler.cancel(JOB_ID)
      } catch (_: Throwable) {
        // Ignore.
      }
    }
  }

  private val executor = Executors.newSingleThreadExecutor()
  private val httpClient: OkHttpClient by lazy {
    OkHttpClient.Builder()
      .connectTimeout(15, TimeUnit.SECONDS)
      .readTimeout(20, TimeUnit.SECONDS)
      .retryOnConnectionFailure(true)
      .build()
  }

  @Volatile private var cancelled = false

  override fun onStartJob(params: JobParameters): Boolean {
    val cfg = MulticaNotificationStore.loadConfig(this) ?: return false
    if (cfg.token.isBlank() ||
      cfg.apiBaseUrl.isBlank() ||
      cfg.activeWorkspaceSlug.isBlank() ||
      !cfg.deviceAlertsEnabled ||
      !cfg.periodicSyncEnabled ||
      cfg.systemNotificationsMuted ||
      !MulticaNotificationDispatcher.hasPostPermission(this)
    ) {
      return false
    }
    if (MulticaNotificationStore.isAppInForeground(this) || MulticaRealtimePushService.isBackgroundSocketConnected) {
      return false
    }

    cancelled = false
    executor.execute {
      try {
        pollOnce(cfg)
      } catch (_: Throwable) {
        // Swallow network blips; JobScheduler retries on next window.
      } finally {
        jobFinished(params, false)
      }
    }
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean {
    cancelled = true
    return false
  }

  override fun onDestroy() {
    executor.shutdownNow()
    super.onDestroy()
  }

  private fun pollOnce(cfg: StoredSyncConfig) {
    val isFirstSeed = !MulticaNotificationStore.isBaselineSeeded(this)
    val seedIds = mutableListOf<String>()

    val wsList = if (cfg.workspaces.isNotEmpty()) {
      cfg.workspaces.take(5)
    } else {
      listOf(WorkspaceMeta(cfg.activeWorkspaceId, cfg.activeWorkspaceSlug, cfg.activeWorkspaceSlug))
    }

    for (ws in wsList) {
      if (cancelled) return
      pollInboxForWorkspace(cfg, ws, isFirstSeed, seedIds)
      if (!cfg.chatRepliesMuted && !cancelled) {
        pollChatForWorkspace(cfg, ws, isFirstSeed, seedIds)
      }
    }

    if (isFirstSeed) {
      MulticaNotificationStore.markIdsSeen(this, seedIds)
      MulticaNotificationStore.markBaselineSeeded(this)
    }
  }

  private fun pollInboxForWorkspace(
    cfg: StoredSyncConfig,
    ws: WorkspaceMeta,
    isFirstSeed: Boolean,
    seedIds: MutableList<String>,
  ) {
    val body = getJson("\${cfg.apiBaseUrl}/api/inbox?limit=15", cfg.token, ws.slug) ?: return
    val items = try {
      val trimmed = body.trim()
      if (trimmed.startsWith("[")) JSONArray(trimmed)
      else JSONObject(trimmed).optJSONArray("items") ?: JSONArray()
    } catch (_: Throwable) {
      return
    }

    var delivered = 0
    for (i in 0 until items.length()) {
      val item = items.optJSONObject(i) ?: continue
      val id = item.optString("id", "")
      if (id.isBlank() || item.optBoolean("read", false) || item.optBoolean("archived", false)) continue
      val dedupeId = "inbox:$id"
      if (isFirstSeed) {
        seedIds.add(dedupeId)
        continue
      }
      val itemType = item.optString("type", "")
      val details = item.optJSONObject("details")
      if (itemType == "status_changed" && details?.optString("to", "") == "in_progress") continue
      if (details?.optString("request_waiting", "") == "true") continue
      if (delivered >= 4) {
        MulticaNotificationStore.markIdsSeen(this, listOf(dedupeId))
        continue
      }

      val issueId = item.optString("issue_id", "").ifBlank { null }
      val severity = item.optString("severity", "")
      val highPriority =
        itemType == "agent_question" ||
        itemType == "question_follow_up" ||
        itemType == "mentioned" ||
        severity == "action_required"

      val title = MulticaNotificationDispatcher.sanitizePreview(item.optString("title", ""), 90)
        .ifBlank { cfg.fallbackInboxTitle }
      val preview = MulticaNotificationDispatcher.sanitizePreview(item.optString("body", ""), 180)
        .ifBlank { cfg.fallbackNewMessageBody }

      if (MulticaNotificationDispatcher.notify(
          context = this,
          spec = NotificationSpec(
            id = dedupeId,
            tag = if (issueId != null) "issue:$issueId" else "inbox:$id",
            channelId = if (highPriority) MulticaNotificationDispatcher.CHANNEL_QUESTIONS else MulticaNotificationDispatcher.CHANNEL_INBOX,
            title = title,
            body = preview,
            subText = ws.name,
            deepLink = MulticaNotificationDispatcher.buildDeepLink(
              workspaceSlug = ws.slug,
              issueId = issueId,
            ),
            highPriority = highPriority,
          ),
        )
      ) {
        delivered++
      }
    }
  }

  private fun pollChatForWorkspace(
    cfg: StoredSyncConfig,
    ws: WorkspaceMeta,
    isFirstSeed: Boolean,
    seedIds: MutableList<String>,
  ) {
    val body = getJson("\${cfg.apiBaseUrl}/api/chat/sessions?limit=15", cfg.token, ws.slug) ?: return
    val sessions = try {
      val trimmed = body.trim()
      if (trimmed.startsWith("[")) JSONArray(trimmed)
      else JSONObject(trimmed).optJSONArray("sessions") ?: JSONArray()
    } catch (_: Throwable) {
      return
    }

    var delivered = 0
    for (i in 0 until sessions.length()) {
      val s = sessions.optJSONObject(i) ?: continue
      val sessionId = s.optString("id", "")
      val hasUnread = s.optBoolean("has_unread", false) || s.optInt("unread_count", 0) > 0
      if (sessionId.isBlank() || !hasUnread) continue

      val lastMsg = s.optJSONObject("last_message")
      val lastRole = lastMsg?.optString("role", "").orEmpty()
      val lastKind = lastMsg?.optString("message_kind", "").orEmpty()
      if (lastRole == "user" || lastKind == "no_response" || lastKind == "onboarding_kickoff" || lastKind == "project_kickoff") {
        continue
      }
      val stamp = lastMsg?.optString("created_at", "").orEmpty().ifBlank { s.optString("updated_at", "") }
      if (stamp.isBlank()) continue
      val dedupeId = "chat-session:$sessionId:$stamp"
      if (isFirstSeed) {
        seedIds.add(dedupeId)
        continue
      }
      if (delivered >= 3) {
        MulticaNotificationStore.markIdsSeen(this, listOf(dedupeId))
        continue
      }

      val title = MulticaNotificationDispatcher.sanitizePreview(s.optString("title", ""), 90)
        .ifBlank { cfg.fallbackChatTitle }
      val preview = MulticaNotificationDispatcher.sanitizePreview(lastMsg?.optString("content", ""), 180)
        .ifBlank { cfg.fallbackNewMessageBody }

      if (MulticaNotificationDispatcher.notify(
          context = this,
          spec = NotificationSpec(
            id = dedupeId,
            tag = "chat:$sessionId",
            channelId = MulticaNotificationDispatcher.CHANNEL_MESSAGES,
            title = title,
            body = preview,
            subText = ws.name,
            deepLink = MulticaNotificationDispatcher.buildDeepLink(
              workspaceSlug = ws.slug,
              chatSessionId = sessionId,
            ),
            highPriority = true,
          ),
        )
      ) {
        delivered++
      }
    }
  }

  private fun getJson(url: String, token: String, workspaceSlug: String): String? {
    val req = Request.Builder()
      .url(url)
      .header("Authorization", "Bearer $token")
      .header("X-Workspace-Slug", workspaceSlug)
      .header("X-Client-Platform", "mobile")
      .header("X-Client-OS", "android")
      .build()
    return try {
      httpClient.newCall(req).execute().use { resp ->
        if (!resp.isSuccessful) return null
        resp.body?.string()
      }
    } catch (_: Throwable) {
      null
    }
  }
}
`,

    "MulticaNotificationsModule.kt": `package ${pkg}

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.annotation.Keep
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener
import org.json.JSONArray
import org.json.JSONObject

@Keep
class MulticaNotificationsModule(
  private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val MODULE_NAME = "MulticaNotifications"
    private const val PERMISSION_REQUEST_CODE = 41099
  }

  override fun getName(): String = MODULE_NAME

  override fun initialize() {
    super.initialize()
    MulticaNotificationDispatcher.ensureChannels(reactContext)
  }

  @ReactMethod
  fun getPermissionStatus(promise: Promise) {
    promise.resolve(computePermissionStatus())
  }

  @ReactMethod
  fun requestPermission(promise: Promise) {
    MulticaNotificationDispatcher.ensureChannels(reactContext)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      promise.resolve(computePermissionStatus())
      return
    }
    if (ContextCompat.checkSelfPermission(reactContext, Manifest.permission.POST_NOTIFICATIONS)
      == PackageManager.PERMISSION_GRANTED
    ) {
      promise.resolve(computePermissionStatus())
      return
    }
    val activity = reactContext.currentActivity as? PermissionAwareActivity
    if (activity == null) {
      promise.resolve("denied")
      return
    }
    val listener = PermissionListener { requestCode, _, grantResults ->
      if (requestCode != PERMISSION_REQUEST_CODE) return@PermissionListener false
      val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
      if (granted) {
        promise.resolve(computePermissionStatus())
      } else {
        val currentAct = reactContext.currentActivity
        val canAskAgain = currentAct != null &&
          ActivityCompat.shouldShowRequestPermissionRationale(
            currentAct,
            Manifest.permission.POST_NOTIFICATIONS,
          )
        promise.resolve(if (canAskAgain) "denied" else "blocked")
      }
      true
    }
    try {
      activity.requestPermissions(
        arrayOf(Manifest.permission.POST_NOTIFICATIONS),
        PERMISSION_REQUEST_CODE,
        listener,
      )
    } catch (_: Throwable) {
      promise.resolve("denied")
    }
  }

  @ReactMethod
  fun openSystemNotificationSettings(promise: Promise) {
    try {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
          putExtra(Settings.EXTRA_APP_PACKAGE, reactContext.packageName)
        }
      } else {
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
          data = Uri.fromParts("package", reactContext.packageName, null)
        }
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      reactContext.startActivity(intent)
      promise.resolve(null)
    } catch (e: Throwable) {
      promise.reject("E_OPEN_SETTINGS", e)
    }
  }

  @ReactMethod
  fun openBatteryOptimizationSettings(promise: Promise) {
    try {
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
      } else {
        Intent(Settings.ACTION_SETTINGS)
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      reactContext.startActivity(intent)
      promise.resolve(null)
    } catch (e: Throwable) {
      promise.reject("E_OPEN_BATTERY", e)
    }
  }

  @ReactMethod
  fun isIgnoringBatteryOptimizations(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      promise.resolve(true)
      return
    }
    val pm = reactContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
    val ignoring = try {
      pm?.isIgnoringBatteryOptimizations(reactContext.packageName) ?: false
    } catch (_: Throwable) {
      false
    }
    promise.resolve(ignoring)
  }

  @ReactMethod
  fun configureBackgroundSync(configJson: String, promise: Promise) {
    MulticaNotificationDispatcher.ensureChannels(reactContext)
    val cfg = MulticaNotificationStore.saveConfigJson(reactContext, configJson)
    if (cfg == null || cfg.token.isBlank() || !cfg.deviceAlertsEnabled || cfg.systemNotificationsMuted) {
      MulticaRealtimePushService.stop(reactContext)
      MulticaNotificationJobService.cancel(reactContext)
      val out = Arguments.createMap().apply {
        putBoolean("realtimeRunning", false)
        putBoolean("periodicScheduled", false)
      }
      promise.resolve(out)
      return
    }

    val periodicScheduled = if (cfg.periodicSyncEnabled) {
      MulticaNotificationJobService.schedule(reactContext)
    } else {
      MulticaNotificationJobService.cancel(reactContext)
      false
    }

    val realtimeRunning = if (cfg.backgroundRealtimeEnabled) {
      MulticaRealtimePushService.startOrSync(reactContext)
    } else {
      MulticaRealtimePushService.stop(reactContext)
      false
    }

    val out = Arguments.createMap().apply {
      putBoolean("realtimeRunning", realtimeRunning)
      putBoolean("periodicScheduled", periodicScheduled)
    }
    promise.resolve(out)
  }

  @ReactMethod
  fun setAppForegroundState(inForeground: Boolean) {
    MulticaNotificationStore.setAppInForeground(reactContext, inForeground)
    MulticaRealtimePushService.notifyForegroundState(reactContext)
  }

  @ReactMethod
  fun showLocalNotification(payloadJson: String, promise: Promise) {
    try {
      val obj = JSONObject(payloadJson)
      val spec = NotificationSpec(
        id = obj.optString("id", "local:\${System.currentTimeMillis()}"),
        tag = obj.optString("tag", ""),
        channelId = obj.optString("channelId", MulticaNotificationDispatcher.CHANNEL_INBOX),
        title = obj.optString("title", "Multica"),
        body = obj.optString("body", ""),
        subText = obj.optString("subText", "").ifBlank { null },
        deepLink = obj.optString("deepLink", "multica://"),
        highPriority = obj.optBoolean("highPriority", true),
        timestampMs = obj.optLong("timestampMs", System.currentTimeMillis()),
      )
      val shown = MulticaNotificationDispatcher.notify(reactContext, spec)
      promise.resolve(shown)
    } catch (_: Throwable) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun markIdsSeen(idsJson: String) {
    try {
      val arr = JSONArray(idsJson)
      val list = ArrayList<String>(arr.length())
      for (i in 0 until arr.length()) {
        val v = arr.optString(i, "")
        if (v.isNotEmpty()) list.add(v)
      }
      MulticaNotificationStore.markIdsSeen(reactContext, list)
      if (list.isNotEmpty()) {
        MulticaNotificationStore.markBaselineSeeded(reactContext)
      }
    } catch (_: Throwable) {
      // Ignore malformed list.
    }
  }

  @ReactMethod
  fun cancelNotificationsByTag(tag: String) {
    MulticaNotificationDispatcher.cancelByTag(reactContext, tag)
  }

  @ReactMethod
  fun clearSession(promise: Promise) {
    MulticaRealtimePushService.stop(reactContext)
    MulticaNotificationJobService.cancel(reactContext)
    MulticaNotificationDispatcher.cancelAllUserNotifications(reactContext)
    MulticaNotificationStore.clearAll(reactContext)
    promise.resolve(null)
  }

  @ReactMethod
  fun sendTestNotification(title: String, body: String, deepLink: String, promise: Promise) {
    val shown = MulticaNotificationDispatcher.notify(
      context = reactContext,
      spec = NotificationSpec(
        id = "test:\${System.currentTimeMillis()}",
        tag = "multica:test",
        channelId = MulticaNotificationDispatcher.CHANNEL_MESSAGES,
        title = title,
        body = body,
        deepLink = deepLink,
        highPriority = true,
      ),
      bypassDedupe = true,
    )
    promise.resolve(shown)
  }

  private fun computePermissionStatus(): String {
    if (!NotificationManagerCompat.from(reactContext).areNotificationsEnabled()) {
      return "blocked"
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val granted = ContextCompat.checkSelfPermission(
        reactContext,
        Manifest.permission.POST_NOTIFICATIONS,
      ) == PackageManager.PERMISSION_GRANTED
      return if (granted) "granted" else "denied"
    }
    return "granted"
  }
}
`,

    "MulticaNotificationPackage.kt": `package ${pkg}

import androidx.annotation.Keep
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

@Keep
class MulticaNotificationPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(MulticaNotificationsModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`,
  };
}

function withAndroidNotifications(config) {
  const androidPackage = resolveAndroidPackage(config);

  config = withAndroidManifest(config, (cfg) => {
    cfg.modResults = applyManifestChanges(cfg.modResults);
    return cfg;
  });

  config = withMainApplication(config, (cfg) => {
    cfg.modResults.contents = spliceMainApplication(
      cfg.modResults.contents,
      androidPackage,
    );
    return cfg;
  });

  config = withDangerousMod(config, [
    "android",
    async (cfg) => {
      const javaRoot = path.join(
        cfg.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
        "java",
        ...androidPackage.split("."),
        "notifications",
      );
      fs.mkdirSync(javaRoot, { recursive: true });
      const files = buildKotlinFiles(androidPackage);
      for (const [filename, source] of Object.entries(files)) {
        fs.writeFileSync(path.join(javaRoot, filename), source, "utf8");
      }
      return cfg;
    },
  ]);

  return config;
}

module.exports = withAndroidNotifications;
module.exports.PACKAGE_MARKER = PACKAGE_MARKER;
module.exports.REQUIRED_PERMISSIONS = REQUIRED_PERMISSIONS;
module.exports.applyManifestChanges = applyManifestChanges;
module.exports.spliceMainApplication = spliceMainApplication;
module.exports.buildKotlinFiles = buildKotlinFiles;
