package expo.modules.azanplayer

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject

// The full azan, played by the app (AzanService) instead of as a
// notification's sound: Android stops a notification's sound as soon as the
// user wakes the phone or pulls down the shade, which cut the azan off within
// seconds (tested on two realme phones, 2026-12-02/03). The service plays
// until it ends or the user taps Stop.
//
// The app stores today's azans (save: [{at, prayer, title, body}] plus the
// Stop and channel labels); an alarm at the next one starts the service,
// which shows the prayer's reminder in place of the usual one.
object Azan {
  private const val PREFS = "simplesolat_azan"
  private const val KEY_DATA = "data"
  const val CHANNEL_ID = "azan_v2"
  const val EXTRA_AT = "at"
  private const val ACTION_ALARM = "com.simplesolat.AZAN_ALARM"

  // Missed by more than this (phone off, alarm late), it's skipped: an azan
  // long after the time would be wrong.
  const val LATE_MS = 5 * 60 * 1000L

  private val PRAYERS = listOf("fajr", "dhuhr", "asr", "maghrib", "isha")

  fun save(context: Context, json: String) {
    prefs(context).edit().putString(KEY_DATA, json).apply()
  }

  fun data(context: Context): JSONObject? {
    val json = prefs(context).getString(KEY_DATA, null) ?: return null
    return try {
      JSONObject(json)
    } catch (e: Exception) {
      null
    }
  }

  // The stored azan at exactly this time.
  fun itemAt(context: Context, at: Long): JSONObject? {
    val items = data(context)?.optJSONArray("items") ?: return null
    for (i in 0 until items.length()) {
      val item = items.getJSONObject(i)
      if (item.optLong("at") == at) return item
    }
    return null
  }

  fun scheduleNext(context: Context) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val now = System.currentTimeMillis()
    var next = Long.MAX_VALUE
    val items = data(context)?.optJSONArray("items")
    if (items != null) {
      for (i in 0 until items.length()) {
        val at = items.getJSONObject(i).optLong("at")
        if (at > now && at < next) next = at
      }
    }
    alarms.cancel(alarmIntent(context, 0))
    if (next == Long.MAX_VALUE) return

    val intent = alarmIntent(context, next)
    val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()
    if (exact) {
      // An alarm clock, like the prayer reminders: realme phones delay other
      // exact alarms by up to an hour. It also lets the service start from
      // the background (Android 12+ allows that from an exact alarm).
      val show = launchIntent(context, 5)
      alarms.setAlarmClock(AlarmManager.AlarmClockInfo(next, show), intent)
    } else {
      alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, intent)
    }
  }

  // One alarm at a time, so the same request code; FLAG_UPDATE_CURRENT
  // replaces the time it carries.
  private fun alarmIntent(context: Context, at: Long): PendingIntent {
    val intent = Intent(context, AzanAlarmReceiver::class.java)
      .setAction(ACTION_ALARM)
      .putExtra(EXTRA_AT, at)
    return PendingIntent.getBroadcast(
      context, 1, intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  fun launchIntent(context: Context, requestCode: Int): PendingIntent? =
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      PendingIntent.getActivity(context, requestCode, it, PendingIntent.FLAG_IMMUTABLE)
    }

  // One notification per prayer, so a reminder stays until the next one
  // replaces only its own.
  fun notificationId(prayer: String): Int =
    7100 + PRAYERS.indexOf(prayer).let { if (it < 0) 9 else it }

  fun createChannel(context: Context, name: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(NotificationManager::class.java)
    // The service plays the azan, so the channel itself is silent.
    val channel = NotificationChannel(CHANNEL_ID, name, NotificationManager.IMPORTANCE_HIGH).apply {
      setSound(null, null)
    }
    manager.createNotificationChannel(channel)
    // Channels of the first test builds, which played the azan as the
    // notification's sound.
    for (prayer in PRAYERS) manager.deleteNotificationChannel("azan_${prayer}_v1")
  }

  fun builder(context: Context, item: JSONObject): NotificationCompat.Builder =
    NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(R.drawable.ic_stat_azan)
      .setContentTitle(item.optString("title"))
      .setContentText(item.optString("body"))
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setSilent(true)
      .setAutoCancel(true)
      .setContentIntent(launchIntent(context, 6))

  // The reminder without the azan: when the phone is silent, or the service
  // couldn't start.
  fun showReminder(context: Context, item: JSONObject) {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return
    createChannel(context, data(context)?.optString("channel") ?: "Azan")
    try {
      manager.notify(notificationId(item.optString("prayer")), builder(context, item).build())
    } catch (e: SecurityException) {
      // Notification permission revoked.
    }
  }

  private fun prefs(context: Context) =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
