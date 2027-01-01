package tv.secretary.app

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent

/**
 * Makes Secretary the device's home while it is switched on in the accessibility settings (docs/android.md, "Home
 * button"). The device's own home outranks every installed app, and turning it off breaks casting, so it stays and this
 * opens Secretary instead: on the Home key, and whenever that home comes up by itself (at start-up, leaving an app).
 * Holding Home opens it on purpose. It sees the remote's keys and which window opened, never what is on the screen, and
 * runs in a process of its own: the system waits for it at every key.
 */
open class HomeService : AccessibilityService() {
    private val ui = Handler(Looper.getMainLooper())
    private var stock: ComponentName? = null
    /** The viewer asked for the device's own home: it stays until Home is pressed again. */
    private var asked = false
    private var held = false

    override fun onServiceConnected() {
        stock = HomeState.stock(this)
        // At start-up the device's home may be up before this service is, with no window left to see opening. Later (the
        // switch, an update of the app, a repair) nothing comes up over what is playing.
        if (!HomeRepair.mended && SystemClock.elapsedRealtime() < START_MS) ui.postDelayed({ if (!asked) show() }, 1_000)
    }

    override fun onKeyEvent(e: KeyEvent): Boolean {
        if (e.keyCode != KeyEvent.KEYCODE_HOME) return false
        if (e.action == KeyEvent.ACTION_DOWN && e.repeatCount == 0) {
            held = false
            // Not ours just now: the whole press goes to the device.
            passing = HomeState.broken(this)
            if (!passing) ui.postDelayed(hold, HOLD_MS)
        }
        if (passing) return false
        if (e.action == KeyEvent.ACTION_UP) {
            ui.removeCallbacks(hold)
            if (!held && !e.isCanceled) {
                asked = false
                show()
            }
        }
        return true
    }

    private var passing = false

    private val hold = Runnable {
        held = true
        val home = stock ?: HomeState.stock(this)
        if (home == null || HomeState.kids(this)) return@Runnable
        asked = true
        start(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).setComponent(home))
    }

    override fun onAccessibilityEvent(e: AccessibilityEvent) {
        val home = stock ?: return
        if (asked || e.packageName != home.packageName || e.className != home.className) return
        if (!HomeState.broken(this)) show()
    }

    private fun show() = start(Intent(this, MainActivity::class.java).setAction(MainActivity.HOME))

    // Nothing may escape: a service that keeps crashing is one the system stops binding.
    private fun start(intent: Intent) {
        try {
            startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION))
        } catch (err: RuntimeException) {
            Log.w("Secretary", "home: ${err.message}")
        }
    }

    override fun onInterrupt() {}

    private companion object {
        const val HOLD_MS = 600L
        const val START_MS = 180_000L
    }
}

/** The same service under a second name, for when Android has given up on the first (HomeState.swap). */
class HomeServiceAgain : HomeService()
