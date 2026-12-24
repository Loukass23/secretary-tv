package tv.secretary.app

import android.content.Context
import android.media.session.MediaSession
import android.media.session.PlaybackState

/**
 * Play and Pause on Bluetooth earphones. Android gives those to the app with an active media session, never to the window
 * as it does the remote's keys. They are passed on as the remote's own (`press`, a Samsung key code), so the page saves
 * the place or tells the watch party as it always does. Only while a film is on screen: Android goes on sending them to
 * the last app that played, so they are dropped here when the session is not active.
 */
class Buttons(context: Context, private val press: (Int) -> Unit) {
    private val session: MediaSession = MediaSession(context, "Secretary").apply {
        setCallback(object : MediaSession.Callback() {
            override fun onPlay() = pass(415)
            override fun onPause() = pass(19)
        })
    }

    private fun pass(code: Int) {
        if (session.isActive) press(code)
    }

    /** Which of the two a single button means, and what the earphones are told, follows the state given here. */
    fun on(playing: Boolean, at: Long) {
        session.setPlaybackState(
            PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE)
                .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, at, if (playing) 1f else 0f)
                .build(),
        )
        session.isActive = true
    }

    fun off() {
        session.isActive = false
    }

    fun release() = session.release()
}
