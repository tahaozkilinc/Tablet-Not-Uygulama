package expo.modules.hattstylus

import android.annotation.TargetApi
import android.os.Build
import android.view.KeyboardShortcutGroup
import android.view.Menu
import android.view.MotionEvent
import android.view.Window

/**
 * Pencerenin olay geri cagirimini sarar: dokunma ve havada gezinme olaylarini
 * once okur, sonra hicbir degisiklik yapmadan asil geri cagirima iletir.
 * Diger tum cagrilar dogrudan asil geri cagirima gider.
 */
internal class StylusWindowCallback(
  val inner: Window.Callback,
  private val onPenEvent: (MotionEvent) -> Unit,
) : Window.Callback by inner {
  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    peek(event)
    return inner.dispatchTouchEvent(event)
  }

  override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
    peek(event)
    return inner.dispatchGenericMotionEvent(event)
  }

  // Varsayilan govdeli arayuz yontemleri de acikca iletilir.
  @TargetApi(Build.VERSION_CODES.N)
  override fun onProvideKeyboardShortcuts(data: MutableList<KeyboardShortcutGroup>?, menu: Menu?, deviceId: Int) {
    inner.onProvideKeyboardShortcuts(data, menu, deviceId)
  }

  @TargetApi(Build.VERSION_CODES.O)
  override fun onPointerCaptureChanged(hasCapture: Boolean) {
    inner.onPointerCaptureChanged(hasCapture)
  }

  private fun peek(event: MotionEvent) {
    // Okuma hicbir zaman uygulamayi durdurmamali.
    try {
      onPenEvent(event)
    } catch (_: Throwable) {
    }
  }
}
