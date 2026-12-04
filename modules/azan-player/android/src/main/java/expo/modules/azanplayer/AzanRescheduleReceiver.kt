package expo.modules.azanplayer

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

// Reboots, app updates and clock changes clear or shift alarms: set the next
// one again.
class AzanRescheduleReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    Azan.scheduleNext(context)
  }
}
