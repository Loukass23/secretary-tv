package tv.secretary.app

import android.app.Activity
import android.os.Handler
import android.view.WindowManager

/** How long a paused film holds the screen. The device's own count, to its screensaver and then to its sleep, starts after. */
private const val PAUSED_MS = 30 * 60_000L

/**
 * Keeps the screen on for what plays, and for a while for what is paused: a Shield went to its screensaver 5 minutes into a
 * pause and to sleep after 20, with the projector and the receiver (docs/android.md, "Screen and sleep"). One for the
 * window, shared by the films (Player.kt) and YouTube (YoutubeView.kt), which says what it does four times a second: only a
 * change counts, so a pause is not counted again from its start.
 */
class Awake(private val activity: Activity, private val main: Handler) {
    private var on = false
    private var pausing = false
    private val over = Runnable { keep(false) }

    fun playing() {
        main.removeCallbacks(over)
        pausing = false
        keep(true)
    }

    /** Paused, or waiting for data. */
    fun paused() {
        if (pausing) return
        pausing = true
        keep(true)
        main.postDelayed(over, PAUSED_MS)
    }

    /** Nothing to watch: over, closed, or another app is in front. */
    fun off() {
        main.removeCallbacks(over)
        pausing = false
        keep(false)
    }

    private fun keep(wanted: Boolean) {
        if (on == wanted) return
        on = wanted
        val flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        if (wanted) activity.window.addFlags(flag) else activity.window.clearFlags(flag)
    }
}
