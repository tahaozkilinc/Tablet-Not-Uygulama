package expo.modules.hattstylus

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Kalemin yan tusunu ve silgi ucunu JS tarafina bildirir.
 *
 * React Native ve hareket kutuphanesi kalemin basili tusunu iletmez. Bu modul
 * pencereye gelen dokunma ve havada gezinme olaylarini YALNIZCA OKUR (hicbirini
 * tuketmez ya da degistirmez) ve durum degisince "onChange" olayi gonderir:
 *   button: yan tus basili mi
 *   eraser: kalemin silgi ucu mu kullaniliyor
 *
 * Etkin kalemler (S Pen, Wacom, USI) ekrana degmeden once havada algilanir; tusa
 * basildigi bilgisi bu sirada gelir ve kalem degdiginde JS tarafinda hazirdir.
 */
class HattStylusModule : Module() {
  private var button = false
  private var eraser = false
  private var attachedTo: Activity? = null
  private val main = Handler(Looper.getMainLooper())

  // Kalem havada algilanma alanindan cikinca (ve kisa surede ekrana degmezse) tus birakilmis sayilir.
  // Kalem ekrana degerken de once "havadan cikti" olayi gelir; bu yuzden hemen birakilmaz.
  private val leaveRunnable = Runnable { update(false, false) }

  override fun definition() = ModuleDefinition {
    Name("HattStylus")

    Events("onChange")

    Function("state") {
      mapOf("button" to button, "eraser" to eraser)
    }

    OnCreate { attach() }

    OnActivityEntersForeground { attach() }

    OnDestroy { detach() }
  }

  private fun attach() {
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread {
      if (attachedTo === activity) return@runOnUiThread
      val window = activity.window ?: return@runOnUiThread
      val current = window.callback ?: return@runOnUiThread
      if (current !is StylusWindowCallback) {
        window.callback = StylusWindowCallback(current) { observe(it) }
      }
      attachedTo = activity
    }
  }

  private fun detach() {
    main.removeCallbacks(leaveRunnable)
    val activity = attachedTo ?: return
    attachedTo = null
    activity.runOnUiThread {
      val window = activity.window ?: return@runOnUiThread
      val current = window.callback
      if (current is StylusWindowCallback) window.callback = current.inner
    }
  }

  private fun observe(event: MotionEvent) {
    var pen = -1
    for (i in 0 until event.pointerCount) {
      val type = event.getToolType(i)
      if (type == MotionEvent.TOOL_TYPE_STYLUS || type == MotionEvent.TOOL_TYPE_ERASER) {
        pen = i
        break
      }
    }
    if (pen < 0) return
    val action = event.actionMasked
    if (action == MotionEvent.ACTION_HOVER_EXIT) {
      main.removeCallbacks(leaveRunnable)
      main.postDelayed(leaveRunnable, LEAVE_DELAY_MS)
      return
    }
    if (action == MotionEvent.ACTION_CANCEL) return
    main.removeCallbacks(leaveRunnable)
    val pressed = (event.buttonState and BUTTON_MASK) != 0
    val eraserTip = event.getToolType(pen) == MotionEvent.TOOL_TYPE_ERASER
    update(pressed, eraserTip)
  }

  private fun update(pressed: Boolean, eraserTip: Boolean) {
    if (pressed == button && eraserTip == eraser) return
    button = pressed
    eraser = eraserTip
    sendEvent("onChange", mapOf("button" to pressed, "eraser" to eraserTip))
  }

  companion object {
    private const val LEAVE_DELAY_MS = 400L

    // Yan tus cihaza gore farkli bildirilir: cogu kalem BUTTON_STYLUS_PRIMARY,
    // eski Samsung S Pen BUTTON_SECONDARY, iki tuslu kalemler BUTTON_STYLUS_SECONDARY.
    private const val BUTTON_MASK =
      MotionEvent.BUTTON_STYLUS_PRIMARY or MotionEvent.BUTTON_STYLUS_SECONDARY or MotionEvent.BUTTON_SECONDARY
  }
}
