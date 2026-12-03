package expo.modules.azanplayer

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

// The alarm at an azan's time: start the player, then set the next alarm.
class AzanAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val at = intent.getLongExtra(Azan.EXTRA_AT, 0)
    val item = Azan.itemAt(context, at)
    if (item != null && System.currentTimeMillis() - at < Azan.LATE_MS) {
      AzanService.play(context, item)
    }
    Azan.scheduleNext(context)
  }
}
