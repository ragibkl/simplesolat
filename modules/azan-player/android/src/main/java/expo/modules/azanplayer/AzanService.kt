package expo.modules.azanplayer

import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import org.json.JSONObject

// Plays one azan with the prayer's reminder as its notification. Only Stop
// (or swiping the notification away) ends it early; waking the phone or
// opening the shade doesn't. When it ends, the reminder stays without the
// Stop button.
//
// It follows the phone's sound settings itself, since it isn't a
// notification sound: silent or vibrate mode, Do Not Disturb or a call
// means no azan, just the reminder.
class AzanService : Service() {
  private var player: MediaPlayer? = null
  private var focus: AudioFocusRequest? = null
  private var item: JSONObject? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_PLAY -> start(JSONObject(intent.getStringExtra(EXTRA_ITEM) ?: "{}"))
      ACTION_STOP -> finish(keepReminder = true)
      ACTION_DISMISSED -> finish(keepReminder = false)
      else -> stopSelf()
    }
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    release()
    super.onDestroy()
  }

  private fun start(next: JSONObject) {
    release()
    item = next
    val labels = Azan.data(this)
    Azan.createChannel(this, next.optString("channel").ifEmpty { labels?.optString("channel") ?: "Azan" })
    val prayer = next.optString("prayer")
    val stopLabel = next.optString("stop").ifEmpty { labels?.optString("stop") ?: "Stop" }
    val notification = Azan.builder(this, next)
      .setOngoing(true)
      .setAutoCancel(false)
      .addAction(0, stopLabel, serviceIntent(ACTION_STOP, 2))
      .setDeleteIntent(serviceIntent(ACTION_DISMISSED, 3))
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .build()
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
    } else 0
    try {
      ServiceCompat.startForeground(this, Azan.notificationId(prayer), notification, type)
    } catch (e: Exception) {
      Azan.showReminder(this, next)
      stopSelf()
      return
    }

    val resId = resources.getIdentifier("azan_$prayer", "raw", packageName)
    if (resId == 0 || !soundAllowed()) {
      finish(keepReminder = true)
      return
    }

    val attributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_NOTIFICATION)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()
    try {
      val afd = resources.openRawResourceFd(resId)
      player = MediaPlayer().apply {
        setAudioAttributes(attributes)
        setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
        afd.close()
        setWakeMode(this@AzanService, PowerManager.PARTIAL_WAKE_LOCK)
        setOnCompletionListener { finish(keepReminder = true) }
        setOnErrorListener { _, _, _ -> finish(keepReminder = true); true }
        prepare()
      }
    } catch (e: Exception) {
      finish(keepReminder = true)
      return
    }
    requestFocus(attributes)
    player?.start()
  }

  private fun soundAllowed(): Boolean {
    val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (audio.ringerMode != AudioManager.RINGER_MODE_NORMAL) return false
    if (audio.mode != AudioManager.MODE_NORMAL) return false // a call
    val notifications = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val filter = notifications.currentInterruptionFilter
    return filter == NotificationManager.INTERRUPTION_FILTER_ALL ||
      filter == NotificationManager.INTERRUPTION_FILTER_UNKNOWN
  }

  // Pause music or a video while the azan plays.
  private fun requestFocus(attributes: AudioAttributes) {
    val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(attributes)
        .build()
      focus = request
      audio.requestAudioFocus(request)
    } else {
      @Suppress("DEPRECATION")
      audio.requestAudioFocus(null, AudioManager.STREAM_NOTIFICATION, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
    }
  }

  private fun release() {
    player?.run {
      setOnCompletionListener(null)
      try {
        stop()
      } catch (e: Exception) {
      }
      release()
    }
    player = null
    val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      focus?.let { audio.abandonAudioFocusRequest(it) }
    } else {
      @Suppress("DEPRECATION")
      audio.abandonAudioFocus(null)
    }
    focus = null
  }

  private fun finish(keepReminder: Boolean) {
    release()
    val current = item
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    if (keepReminder && current != null) Azan.showReminder(this, current)
    item = null
    stopSelf()
  }

  private fun serviceIntent(action: String, requestCode: Int): PendingIntent =
    PendingIntent.getService(
      this, requestCode, Intent(this, AzanService::class.java).setAction(action),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

  companion object {
    const val ACTION_PLAY = "com.simplesolat.AZAN_PLAY"
    const val ACTION_STOP = "com.simplesolat.AZAN_STOP"
    const val ACTION_DISMISSED = "com.simplesolat.AZAN_DISMISSED"
    const val EXTRA_ITEM = "item"

    fun play(context: Context, item: JSONObject) {
      val intent = Intent(context, AzanService::class.java)
        .setAction(ACTION_PLAY)
        .putExtra(EXTRA_ITEM, item.toString())
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
      } catch (e: Exception) {
        // Android refused to start it from the background: the reminder
        // without the azan.
        Azan.showReminder(context, item)
      }
    }

    fun stop(context: Context) {
      try {
        context.startService(Intent(context, AzanService::class.java).setAction(ACTION_STOP))
      } catch (e: Exception) {
      }
    }
  }
}
