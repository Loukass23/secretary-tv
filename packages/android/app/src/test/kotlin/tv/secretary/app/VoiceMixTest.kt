package tv.secretary.app

import java.nio.ShortBuffer
import java.util.Random
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.sin
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

private const val RATE = 48_000

/** Louder voices and softer loud scenes (VoiceMix.kt), on made-up sound. */
class VoiceMixTest {
    /** `seconds` of sound, each sample from its time and its channel. */
    private fun sound(seconds: Double, channels: Int, at: (t: Double, c: Int) -> Double) =
        ShortArray((seconds * RATE).toInt() * channels) { i -> (at((i / channels).toDouble() / RATE, i % channels) * 32767).toInt().toShort() }

    private fun tone(hz: Double, t: Double) = sin(2 * PI * hz * t)

    private fun run(mix: VoiceMix, from: ShortArray, chunk: Int = 960 * 6): ShortArray {
        val out = ShortBuffer.allocate(mix.room(from.size))
        var i = 0
        while (i < from.size) {
            val n = minOf(chunk, from.size - i)
            val part = ShortBuffer.allocate(mix.room(n))
            mix.process(ShortBuffer.wrap(from, i, n), part)
            part.flip()
            out.put(part)
            i += n
        }
        return out.array().copyOf(out.position())
    }

    /** How loud a channel is over the last half of it, in dB. */
    private fun level(s: ShortArray, channels: Int, c: Int): Double {
        val frames = s.size / channels
        var sum = 0.0
        for (f in frames / 2 until frames) sum += (s[f * channels + c] / 32768.0).let { it * it }
        return 10 * log10(sum / (frames - frames / 2) + 1e-12)
    }

    private fun peak(s: ShortArray) = s.maxOf { abs(it.toInt()) } / 32768.0
    private fun mix(channels: Int, voices: Int = 0, softer: Boolean = false) = VoiceMix(channels, RATE).also { it.voices = voices; it.softer = softer }

    @Test
    fun offChangesNothing() {
        val r = Random(1)
        for (channels in listOf(1, 2, 6, 8)) {
            val loud = ShortArray(RATE / 10 * channels) { r.nextInt(65536).minus(32768).toShort() }
            assertArrayEquals("$channels channels", loud, run(mix(channels), loud))
        }
    }

    @Test
    fun theCentreRisesAgainstTheRest() {
        for (channels in listOf(3, 5, 6, 8)) {
            val from = sound(1.0, channels) { t, c -> 0.1 * tone(300.0 + 70 * c, t) }
            for ((voices, up, down) in listOf(Triple(1, 3.0, -3.0), Triple(2, 4.0, -6.0))) {
                val to = run(mix(channels, voices), from)
                for (c in 0 until channels) {
                    val want = if (c == 2) up else down
                    assertEquals("$channels channels, $c at $voices", want, level(to, channels, c) - level(from, channels, c), 0.1)
                }
            }
        }
    }

    @Test
    fun inStereoTheVoicesAreWhatBothSidesShare() {
        val shared = sound(1.0, 2) { t, _ -> 0.1 * tone(1500.0, t) }
        val aside = sound(1.0, 2) { t, c -> (if (c == 0) 0.1 else -0.1) * tone(1500.0, t) }
        val deep = sound(1.0, 2) { t, _ -> 0.1 * tone(50.0, t) }
        val gained = { from: ShortArray, voices: Int -> level(run(mix(2, voices), from), 2, 0) - level(from, 2, 0) }
        assertEquals(3.0, gained(shared, 1), 0.1)
        assertEquals(4.0, gained(shared, 2), 0.1)
        assertEquals(-3.0, gained(aside, 1), 0.1)
        assertEquals("the music's bass is no voice", -3.0, gained(deep, 1), 0.3)
        val mono = sound(1.0, 1) { t, _ -> 0.1 * tone(1500.0, t) }
        assertEquals(3.0, level(run(mix(1, 1), mono), 1, 0) - level(mono, 1, 0), 0.1)
    }

    @Test
    fun nothingIsEverCutOff() {
        // Silence, then everything at its loudest at once: the hardest thing there is.
        for (channels in listOf(1, 2, 6)) for (voices in 0..2) for (softer in listOf(false, true)) {
            if (voices == 0 && !softer) continue
            val from = sound(0.6, channels) { t, _ -> if (t % 0.2 < 0.1) 0.0 else if (tone(700.0, t) > 0) 1.0 else -1.0 }
            val top = peak(run(mix(channels, voices, softer), from, chunk = 1001 * channels))
            assertTrue("$channels channels, voices $voices, softer $softer: $top", top <= 0.971)
        }
    }

    @Test
    fun loudScenesComeDownAndQuietOnesUp() {
        val at = { amp: Double -> sound(3.0, 6) { t, c -> amp * tone(200.0 + 50 * c, t) } }
        val gained = { amp: Double -> at(amp).let { level(run(mix(6, softer = true), it), 6, 0) - level(it, 6, 0) } }
        val (whisper, talk, blast) = listOf(gained(0.004), gained(0.02), gained(0.5))
        assertEquals("a whisper", 6.0, whisper, 0.5)
        assertTrue("talk is raised a little: $talk", talk in 3.0..6.1)
        assertTrue("a blast comes down: $blast", blast in -12.0..-7.0)
        assertTrue("silence stays silent", peak(run(mix(6, softer = true), at(0.0))) == 0.0)
    }

    @Test
    fun theSizeOfTheBuffersDoesNotMatter() {
        val from = sound(0.5, 6) { t, c -> 0.6 * tone(90.0 * (c + 1), t) * tone(3.0, t) }
        val whole = run(mix(6, 2, true), from, from.size)
        for (frames in listOf(1, 7, 48, 1536)) assertArrayEquals("$frames frames", whole, run(mix(6, 2, true), from, frames * 6))
        assertTrue("two milliseconds are on their way at most", from.size - whole.size in 0..96 * 6)
    }

    @Test
    fun switchedOffItGoesBackToTheUntouchedSoundWithNothingLost() {
        val quiet = sound(1.5, 6) { t, c -> 0.05 * tone(110.0 * (c + 1), t) }
        val m = mix(6, 2, true)
        val first = run(m, quiet)
        m.voices = 0
        m.softer = false
        val back = run(m, quiet)
        assertEquals("every sample came out", 2 * quiet.size, first.size + back.size)
        assertArrayEquals(quiet.copyOfRange(quiet.size / 2, quiet.size), back.copyOfRange(back.size - quiet.size / 2, back.size))
    }

    @Test
    fun aChangeIsNoClick() {
        val from = sound(0.4, 6) { t, _ -> 0.3 * tone(100.0, t) }
        val m = mix(6)
        val out = run(m, from).toMutableList()
        for (v in listOf(2, 1, 0)) { m.voices = v; out += run(m, from).toList() }
        val centre = out.filterIndexed { i, _ -> i % 6 == 2 }.map { it / 32768.0 }
        // A 100 Hz tone at 0.3 goes 0.0039 from one sample to the next at most, and 0.0062 raised by 4 dB.
        val jump = centre.zipWithNext { a, b -> abs(b - a) }.max()
        assertTrue("$jump", jump < 0.007)
    }
}
