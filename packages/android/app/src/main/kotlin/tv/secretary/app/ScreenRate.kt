package tv.secretary.app

import android.app.Activity
import android.content.Context
import android.hardware.display.DisplayManager
import android.os.Handler
import android.os.SystemClock
import android.util.Log
import android.view.Display
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

/** From Android's word that the screen has the film's rate until the film starts. */
private const val SETTLE_MS = 2_000L
/** The film starts without that word after this long. */
private const val SWITCH_MS = 4_000L
/** And after this long whatever the screen does. */
private const val SWITCH_MAX_MS = 8_000L
/** Between two changes. A projector behind a receiver took 11 s to show the picture again. */
private const val APART_MS = 15_000L
/** How long a film that is to follow may take to start before the screen gets its own rate back. */
private const val NEXT_MS = 30_000L
/** How long after a change a receiver may still drop the link: 48 s was measured. */
private const val LINK_MS = 60_000L

/**
 * Gives the screen a film's frame rate, so that 24 a second do not judder, and its own back (docs/android.md, "Frame rate").
 * Each change turns a projector black. One made before the last is through sent a receiver into dropping the link again and
 * again, with no picture for a minute or more: changes keep their distance, and a film right after another keeps the rate.
 */
class ScreenRate(private val activity: Activity, private val main: Handler, private val onLink: (steady: Boolean) -> Unit) {
    private val displays = activity.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
    private val screen: Display get() = displays.getDisplay(Display.DEFAULT_DISPLAY)
    /** The mode the window asks for; 0 is the screen's own. */
    private var asked = 0
    /** The screen's own mode, read before each change away from it. */
    private var own = 0
    private var changedAt = -LINK_MS
    private var step: Runnable? = null
    private var listener: DisplayManager.DisplayListener? = null
    private val restore = Runnable { change(0) }
    private val settled = Runnable { onLink(true) }

    /** Off for a while after a change: a link that drops then is none of the viewer's doing. */
    val steady get() = SystemClock.uptimeMillis() >= changedAt + LINK_MS
    val waiting get() = step != null

    /** Runs `start` once the screen suits a film of `rate`, 0 for its own; returns how long that may take, 0 for at once. */
    fun give(rate: Float, start: () -> Unit): Long {
        stopWaiting()
        main.removeCallbacks(restore)
        val mode = if (rate > 0) modeFor(rate) else 0
        if (mode == asked) return 0L.also { start() }
        val wait = apart()
        val turn = Runnable { if (change(mode)) whenChanged(if (mode == 0) own else mode, start) else done(start) }
        if (wait == 0L) turn.run() else post(turn, wait)
        return if (waiting) wait + SWITCH_MAX_MS else 0
    }

    /** The film is over; `next`, another one follows. */
    fun back(next: Boolean) {
        stopWaiting()
        main.removeCallbacks(restore)
        if (asked != 0) main.postDelayed(restore, max(apart(), if (next) NEXT_MS else 0))
    }

    /** Secretary comes back from behind another app, and the screen with it to the rate the window asks for. */
    fun shown() {
        if (asked != 0) moved()
    }

    private fun moved() {
        changedAt = SystemClock.uptimeMillis()
        main.removeCallbacks(settled)
        main.postDelayed(settled, LINK_MS)
        onLink(false)
    }

    fun stopWaiting() {
        step?.let(main::removeCallbacks)
        step = null
        listener?.let(displays::unregisterDisplayListener)
        listener = null
    }

    private fun apart() = max(0, changedAt + APART_MS - SystemClock.uptimeMillis())

    private fun post(then: Runnable, ms: Long) {
        step?.let(main::removeCallbacks)
        step = then
        main.postDelayed(then, ms)
    }

    private fun done(start: () -> Unit) {
        stopWaiting()
        start()
    }

    /** True when the screen now has to change. */
    private fun change(mode: Int): Boolean {
        val now = screen.mode.modeId
        if (asked == 0) own = now
        asked = mode
        activity.window.attributes = activity.window.attributes.apply { preferredDisplayModeId = mode }
        if (now == (if (mode == 0) own else mode)) return false
        moved()
        return true
    }

    private fun whenChanged(mode: Int, start: () -> Unit) {
        val end = SystemClock.uptimeMillis() + SWITCH_MAX_MS
        val go = Runnable { done(start) }
        fun goIn(ms: Long) = post(go, ms.coerceAtMost(max(0, end - SystemClock.uptimeMillis())))
        var last = 0
        // The link may drop as the rate changes: the screen is then at its own for a second, and changes again.
        listener = object : DisplayManager.DisplayListener {
            override fun onDisplayAdded(id: Int) {}
            override fun onDisplayRemoved(id: Int) {}
            override fun onDisplayChanged(id: Int) {
                val now = if (id == Display.DEFAULT_DISPLAY) displays.getDisplay(id)?.mode?.modeId else null
                if (now == null || now == last) return
                last = now
                goIn(if (now == mode) SETTLE_MS else SWITCH_MS)
            }
        }.also { displays.registerDisplayListener(it, main) }
        goIn(SWITCH_MS)
    }

    /** The mode of the same size that shows each of the film's frames as long as the next; 0 when there is none. */
    private fun modeFor(rate: Float): Int {
        val now = screen.mode
        /** How far the mode is from showing every frame a whole number of times. */
        fun off(m: Display.Mode) = (m.refreshRate / rate).let { abs(it / max(1, it.roundToInt()) - 1) }
        val near = screen.supportedModes.filter { it.physicalWidth == now.physicalWidth && it.physicalHeight == now.physicalHeight && off(it) < 0.002f }
        // 24 Hz is near a film of 23.976, and good enough where there is no 23.976 Hz.
        val best = near.filter { off(it) < 0.0005f }.ifEmpty { near }.maxByOrNull { it.refreshRate }
        Log.i("Secretary", "film of $rate frames a second, screen at ${now.refreshRate} Hz, best ${best?.refreshRate}")
        return best?.modeId ?: 0
    }
}
