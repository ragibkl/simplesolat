package expo.modules.azanplayer

import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

class AzanPlayerModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AzanPlayer")

    // {items: [{at, prayer, title, body}], stop, channel}, from
    // lib/service/notifee.ts. Replaces what was stored.
    AsyncFunction("schedule") { json: String ->
      Azan.save(context, json)
      Azan.scheduleNext(context)
    }

    // {prayer, title, body, stop, channel}: play now.
    AsyncFunction("test") { json: String ->
      AzanService.play(context, JSONObject(json))
    }

    AsyncFunction("stop") {
      AzanService.stop(context)
    }
  }
}
