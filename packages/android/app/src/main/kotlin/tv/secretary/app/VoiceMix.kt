package tv.secretary.app

import java.nio.ShortBuffer
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

private fun gain(db: Float) = 10f.pow(db / 20f)

/** The voices against everything else: Off, On (6 dB between them), Strong (10 dB). */
private val UP = floatArrayOf(1f, gain(3f), gain(4f))
private val DOWN = floatArrayOf(1f, gain(-3f), gain(-6f))

/** What stereo shares between its two sides around here is mostly speech. */
private const val VOICE_HZ = 1500.0
private const val VOICE_Q = 0.5

/** Softer loud scenes: everything is raised by this, and what is louder than the knee is let through at a third. */
private const val RAISE = 6f
private const val KNEE = -26f
private const val HELD_BACK = 2f / 3f

/** Quieter than this is room noise, which is not raised. */
private const val HUSH = -70f
private const val QUIET = -50f

/** Nothing leaves louder than this, of 1. */
private const val CEILING = 0.97f

/**
 * Louder voices and softer loud scenes, on 16-bit sound of any number of channels (docs/android.md, "Louder voices").
 * Nothing of Android is used here, so it is tested on a computer (VoiceMixTest.kt).
 *
 * With a centre channel, that is the voices. In stereo they are in the middle: what both sides share, in the range of speech.
 * The sound is worked on a millisecond at a time, and each millisecond waits for the next one to be known: the volume can
 * then be down before a peak comes, so nothing is ever cut off. With both off, once it is back to where it was, the samples
 * go through untouched.
 */
class VoiceMix(private val channels: Int, rate: Int) {
    /** 0, 1 or 2: Off, On, Strong. */
    var voices = 0
    var softer = false

    private val block = max(1, rate / 1000)
    private val centre = if (channels == 3 || channels >= 5) 2 else -1
    /** The deep-bass channel says nothing of how loud a scene is. */
    private val bass = if (channels >= 6) 3 else -1

    private var next = FloatArray(block * channels)
    private var filled = 0
    private var waiting = FloatArray(block * channels)
    private var waits = 0
    /** How loud the block that waits may be played, and the volume it starts at. */
    private var may = 1f
    private var volume = 1f

    private var up = 1f
    private var down = 1f
    /** A change of the setting is heard as a swell of a few hundredths of a second, not as a click. */
    private val swell = 1f / (0.015f * rate)
    /** How loud the scene has been lately, in dB. */
    private var scene = HUSH

    // A band-pass around the voices, added to the sound rather than put in its way, so that its share can change at any time.
    private val b0: Float
    private val a1: Float
    private val a2: Float
    private var x1 = 0f
    private var x2 = 0f
    private var y1 = 0f
    private var y2 = 0f

    init {
        val w = 2 * PI * VOICE_HZ / rate
        val alpha = sin(w) / (2 * VOICE_Q)
        b0 = (alpha / (1 + alpha)).toFloat()
        a1 = (-2 * cos(w) / (1 + alpha)).toFloat()
        a2 = ((1 - alpha) / (1 + alpha)).toFloat()
    }

    /** Nothing asked, and nothing of what was asked before is left in the sound. */
    private val resting get() = voices == 0 && !softer && up == 1f && down == 1f && volume == 1f && may >= 1f

    /** How many samples [process] may write for this many. */
    fun room(samples: Int) = samples + 2 * block * channels

    fun process(from: ShortBuffer, to: ShortBuffer) {
        while (from.remaining() >= channels) {
            if (resting) {
                // What still waits goes first.
                if (filled > 0) turn(to)
                if (waits > 0) turn(to)
                to.put(from)
                return
            }
            take(from)
            if (filled == block) turn(to)
        }
    }

    /** One frame, with the voices raised. */
    private fun take(from: ShortBuffer) {
        val at = filled * channels
        for (c in 0 until channels) next[at + c] = from.get() / 32768f
        up = nearer(up, UP[voices])
        down = nearer(down, DOWN[voices])
        val lift = up - down
        if (centre >= 0) {
            for (c in 0 until channels) next[at + c] *= if (c == centre) up else down
        } else {
            val middle = if (channels == 1) next[at] else (next[at] + next[at + 1]) / 2
            val voice = band(middle) * lift
            for (c in 0 until channels) next[at + c] = next[at + c] * down + if (c < 2) voice else 0f
        }
        filled++
    }

    private fun band(x: Float): Float {
        val y = b0 * (x - x2) - a1 * y1 - a2 * y2
        x2 = x1
        x1 = x
        y2 = y1
        y1 = y
        return y
    }

    /** The block that waited is played, its volume going evenly from what the one before allowed to what the one after does. */
    private fun turn(to: ShortBuffer) {
        val allowed = if (filled > 0) allow() else 1f
        if (waits > 0) {
            // Down at once, and up again by some 20 dB a second. The last hair of the way is taken at once, so that it ends.
            var end = min(volume * 1.0023f, min(may, allowed))
            if (!softer && end > 0.999f) end = 1f
            val step = (end - volume) / waits
            for (f in 0 until waits) {
                val v = volume + step * (f + 1)
                for (c in 0 until channels) to.put((waiting[f * channels + c] * v * 32768f).roundToInt().coerceIn(-32768, 32767).toShort())
            }
            volume = end
        } else {
            volume = min(1f, allowed)
        }
        val played = waiting
        waiting = next
        next = played
        waits = filled
        may = allowed
        filled = 0
    }

    private fun nearer(now: Float, goal: Float) = if (abs(goal - now) < 0.0005f) goal else now + (goal - now) * swell

    /** How loud the block just filled may be played: softer if the scene is loud, and never over the ceiling. */
    private fun allow(): Float {
        var peak = 0f
        var power = 0f
        for (i in 0 until filled * channels) {
            val x = abs(next[i])
            if (x > peak) peak = x
            if (i % channels != bass) power += x * x
        }
        val within = CEILING / max(peak, 1e-6f)
        // With nothing raised the film's own peaks are left as they are.
        val most = if (up > 1f || softer || volume < 1f) within else max(1f, within)
        if (!softer) {
            scene = HUSH
            return min(1f, most)
        }
        val level = max(HUSH, 10 * log10(power / filled + 1e-9f))
        scene += (level - scene) * if (level > scene) 0.2f else 0.005f
        val raise = RAISE * ((scene - HUSH) / (QUIET - HUSH)).coerceIn(0f, 1f)
        return min(gain(raise - max(0f, scene - KNEE) * HELD_BACK), most)
    }
}
