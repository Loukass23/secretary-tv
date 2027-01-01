@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package tv.secretary.app

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.SurfaceView
import android.view.View
import android.widget.FrameLayout
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.roundToInt

private const val TICK_MS = 250L
/** How long the page may keep the title's art over a film that plays without a picture yet. */
private const val PICTURE_MS = 3_000L

/**
 * ExoPlayer behind the page. One source at a time: the page names each `open` with a token, and every event carries the
 * token it belongs to, so a late event of a closed source is ignored there (catalog-kit/src/player/android.ts).
 */
class Player(
    private val activity: Activity,
    private val root: FrameLayout,
    private val surface: SurfaceView,
    private val buttons: Buttons,
    private val awake: Awake,
    private val send: (JSONObject) -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    private var exo: ExoPlayer? = null
    private var token = 0
    private var ready = false
    private var hidden = false
    /** Play was asked for: until then the source is only being prepared, ahead of the viewer's Play. */
    private var started = false
    /** The film's picture is on the screen. The surface is black before that, so the page still shows the title's art. */
    private var seen = false
    private var aspect = "fit"
    private var video = VideoSize.UNKNOWN
    private var speed: Speed? = null
    /** Louder voices and softer loud scenes: the page says so with each source, and when the viewer changes them. */
    private val voices = Voices()
    /** A link that drops pauses a film as pulled earphones do, but not while the screen gets over a change of rate. */
    private val rate = ScreenRate(activity, main) { steady -> exo?.setHandleAudioBecomingNoisy(steady) }

    init {
        root.addOnLayoutChangeListener { _, l, t, r, b, ol, ot, or, ob -> if (r - l != or - ol || b - t != ob - ot) root.post(::place) }
    }

    fun handle(m: JSONObject) {
        val asked = m.getInt("token")
        if (m.getString("op") == "open") {
            voices.level = m.optInt("voices").coerceIn(0, 2)
            voices.softer = m.optBoolean("softer")
            return open(asked, m.getString("url"), m.getLong("at"), m.optJSONArray("langs"))
        }
        val p = exo ?: return
        if (asked != token) return
        when (m.getString("op")) {
            "play" -> {
                surface.visibility = View.VISIBLE
                if (!rate.waiting) play(p, m.optBoolean("match", true))
            }
            "pause" -> {
                stopWaiting()
                p.pause()
            }
            "seek" -> p.seekTo(m.getLong("at"))
            "audio" -> selectAudio(p, m.getInt("index"))
            "sound" -> sound(p, m.optInt("voices").coerceIn(0, 2), m.optBoolean("softer"))
            "aspect" -> {
                aspect = m.getString("mode")
                place()
            }
            "close" -> {
                release()
                rate.back(next = m.optBoolean("next"))
            }
        }
    }

    /** The film waits for the screen, and the page for the film: it takes a source without a picture for a dead one. */
    private fun play(p: ExoPlayer, match: Boolean) {
        val fps = if (match && Device.mayMatchRate(activity)) p.videoFormat?.frameRate ?: 0f else 0f
        val wait = rate.give(fps) { p.play() }
        if (wait > 0) send(event("hold").put("ms", wait))
    }

    /** A pause, or another app, before the film began: for the page it has, and is paused. */
    private fun stopWaiting() {
        val p = exo ?: return
        if (!rate.waiting) return
        rate.stopWaiting()
        started = true
        awake.paused()
        send(event("playing").put("pos", p.currentPosition).put("dur", duration(p)))
        send(event("wanted").put("on", false))
    }

    private fun open(asked: Int, url: String, at: Long, langs: JSONArray?) {
        release()
        token = asked
        aspect = "fit"
        val measure = Speed { send(event("speed").put("mbps", it)) }
        speed = measure
        val http = DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true).setTransferListener(measure)
        val selector = DefaultTrackSelector(activity).apply {
            // Bluetooth earphones connected or left during a film change what the output takes: choose the track again.
            setParameters(buildUponParameters().setAllowInvalidateSelectionsOnRendererCapabilitiesChange(true).setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true))
            // Before the file is read, or its own default would fill the buffer, and be heard until the page's pick is in.
            if (langs != null) setParameters(buildUponParameters().setPreferredAudioLanguages(*Array(langs.length(), langs::getString)))
        }
        // The device's own decoders and passthrough first; FFmpeg's sound decoder for what they do not take.
        val renderers = voices.renderers(activity).setEnableDecoderFallback(true)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON)
        val p = ExoPlayer.Builder(activity, renderers)
            .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(activity, http), FilmReaders))
            .setTrackSelector(selector)
            .setLoadControl(DefaultLoadControl.Builder().setTargetBufferBytes(bufferBytes()).build())
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            .setHandleAudioBecomingNoisy(rate.steady)
            // ScreenRate's doing, or nobody's when Settings says so.
            .setVideoChangeFrameRateStrategy(C.VIDEO_CHANGE_FRAME_RATE_STRATEGY_OFF)
            .build()
        exo = p
        p.addListener(Events(p, asked))
        // The surface stays hidden until Play. ExoPlayer shows the first frame as soon as it is prepared, and an HDR one
        // switches the whole screen to HDR behind the page. Without a surface it still prepares, on one of its own.
        p.setVideoSurfaceView(surface)
        p.setMediaItem(MediaItem.fromUri(url), at)
        p.prepare()
        main.postDelayed(tick, TICK_MS)
    }

    /** The buffer lives in the app's heap, which is small on the Chromecast HD. */
    private fun bufferBytes(): Int {
        val heap = (activity.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).largeMemoryClass
        return (heap / 3).coerceIn(32, 144) * 1024 * 1024
    }

    fun close() {
        release()
        rate.back(next = false)
    }

    private fun release() {
        main.removeCallbacks(tick)
        main.removeCallbacks(unseen)
        rate.stopWaiting()
        exo?.release()
        exo = null
        speed = null
        buttons.off()
        started = false
        seen = false
        ready = false
        video = VideoSize.UNKNOWN
        surface.visibility = View.GONE
        awake.off()
    }

    /** Another app took the screen: the decoder is given back, the place in the film kept, and it returns paused. */
    fun hide() {
        val p = exo ?: return
        hidden = true
        stopWaiting()
        p.pause()
        p.stop()
        buttons.off()
        awake.off()
    }

    fun show() {
        rate.shown()
        if (!hidden) return
        hidden = false
        val p = exo ?: return
        p.prepare()
        if (!started) return
        buttons.on(p.playWhenReady, p.currentPosition)
        awake.paused()
    }

    private val tick = object : Runnable {
        override fun run() {
            val p = exo ?: return
            speed?.look()
            if (p.isPlaying) event("time").put("pos", p.currentPosition).put("dur", duration(p)).also(send)
            main.postDelayed(this, TICK_MS)
        }
    }

    /** The page takes the title's art away on this word. */
    private fun tellPlaying(p: ExoPlayer) {
        main.removeCallbacks(unseen)
        seen = true
        send(event("playing").put("pos", p.currentPosition).put("dur", duration(p)))
    }

    /** Waits while the film plays without a picture. None came: sound alone, or a picture this device cannot show. */
    private val unseen = Runnable { exo?.let(::tellPlaying) }

    private fun event(e: String) = JSONObject().put("t", "player").put("token", token).put("e", e)
    private fun duration(p: ExoPlayer) = if (p.duration == C.TIME_UNSET) 0 else p.duration

    private inner class Events(private val p: ExoPlayer, private val mine: Int) : androidx.media3.common.Player.Listener {
        private val current get() = exo === p && token == mine

        override fun onPlaybackStateChanged(state: Int) {
            if (!current || hidden) return
            when (state) {
                androidx.media3.common.Player.STATE_READY -> {
                    if (!ready) {
                        ready = true
                        send(event("ready").put("pos", p.currentPosition).put("dur", duration(p)).put("audio", audio(p)))
                    }
                    send(event("buffering").put("on", false))
                }
                androidx.media3.common.Player.STATE_BUFFERING -> if (ready) send(event("buffering").put("on", true))
                androidx.media3.common.Player.STATE_ENDED -> send(event("ended"))
                else -> {}
            }
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (!current) return
            val open = p.playbackState == androidx.media3.common.Player.STATE_READY || p.playbackState == androidx.media3.common.Player.STATE_BUFFERING
            if (isPlaying) awake.playing() else if (started && open && !hidden) awake.paused() else awake.off()
            if (isPlaying && seen) tellPlaying(p)
            else if (isPlaying && !main.hasCallbacks(unseen)) main.postDelayed(unseen, PICTURE_MS)
        }

        override fun onRenderedFirstFrame() {
            if (!current || surface.visibility != View.VISIBLE) return
            seen = true
            if (main.hasCallbacks(unseen)) tellPlaying(p)
        }

        // Also when Android pauses it: earphones gone, or another app took the sound.
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            if (!current) return
            if (playWhenReady) started = true
            if (started && !hidden) buttons.on(playWhenReady, p.currentPosition)
            // Paused before the picture came: the page has its film, and it is paused.
            if (!playWhenReady && main.hasCallbacks(unseen)) tellPlaying(p)
            send(event("wanted").put("on", playWhenReady))
        }

        override fun onIsLoadingChanged(isLoading: Boolean) {
            if (current) speed?.filling(isLoading)
        }

        override fun onTracksChanged(tracks: Tracks) {
            if (current && ready) send(event("audio").put("audio", audio(p)))
        }

        override fun onVideoSizeChanged(size: VideoSize) {
            if (!current) return
            video = size
            place()
        }

        override fun onPlayerError(error: PlaybackException) {
            if (current) send(event("error").put("message", error.errorCodeName.removePrefix("ERROR_CODE_")))
        }
    }

    private fun audioGroups(p: ExoPlayer) = p.currentTracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }

    /** The tracks this device can play on the current output, each under its place in the file. */
    private fun audio(p: ExoPlayer): JSONArray {
        val out = JSONArray()
        audioGroups(p).forEachIndexed { i, g ->
            if (!g.isSupported) return@forEachIndexed
            val f = g.getTrackFormat(0)
            out.put(
                JSONObject().put("index", i).put("language", f.language ?: "").put("label", f.label ?: "")
                    .put("channels", max(0, f.channelCount)).put("codec", f.sampleMimeType ?: "").put("on", g.isSelected),
            )
        }
        return out
    }

    private fun selectAudio(p: ExoPlayer, index: Int) {
        val g = audioGroups(p).getOrNull(index) ?: return
        p.trackSelectionParameters = p.trackSelectionParameters.buildUpon()
            .setOverrideForType(TrackSelectionOverride(g.mediaTrackGroup, 0)).build()
    }

    /**
     * The change is heard at once, but for Dolby and DTS, which go to a receiver as they are only while nothing is on: the
     * player then has to choose again who plays the track. It does when what it chooses by changes, so a limit no track comes near
     * goes to its other value, whichever it has: a film may have been opened with something on.
     */
    private fun sound(p: ExoPlayer, level: Int, softer: Boolean) {
        val before = voices.on
        voices.level = level
        voices.softer = softer
        if (voices.on == before) return
        val now = p.trackSelectionParameters
        p.trackSelectionParameters = now.buildUpon().setMaxAudioBitrate(if (now.maxAudioBitrate == Int.MAX_VALUE) Int.MAX_VALUE - 1 else Int.MAX_VALUE).build()
    }

    /** Fit keeps the whole picture, Fill covers the screen and crops, Stretch pulls it to the screen. */
    private fun place() {
        val w = root.width
        val h = root.height
        if (w == 0 || h == 0 || video.width == 0 || video.height == 0) return
        val ratio = video.width * video.pixelWidthHeightRatio / video.height
        val wide = ratio > w.toFloat() / h
        val (vw, vh) = when {
            aspect == "stretch" -> w to h
            wide == (aspect == "fit") -> w to (w / ratio).roundToInt()
            else -> (h * ratio).roundToInt() to h
        }
        surface.layoutParams = FrameLayout.LayoutParams(vw, vh, Gravity.CENTER)
    }
}
