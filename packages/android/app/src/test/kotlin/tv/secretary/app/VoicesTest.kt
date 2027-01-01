@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package tv.secretary.app

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessingPipeline
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.audio.AudioProcessor.StreamMetadata
import androidx.media3.common.audio.SonicAudioProcessor
import com.google.common.collect.ImmutableList
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.ShortBuffer
import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** [Voices] in Media3's own chain, fed as its audio sink does: a buffer is offered until it is taken, and what comes out is drained. */
class VoicesTest {
    private val sound = ShortArray(48_000 * 6) { i -> (0.3 * sin(2 * PI * (100 + 40 * (i % 6)) * (i / 6) / 48_000) * 32767).toInt().toShort() }

    private fun chain(voices: Voices, format: AudioFormat = AudioFormat(48_000, 6, C.ENCODING_PCM_16BIT)) =
        AudioProcessingPipeline(ImmutableList.of(voices.Processor(), SonicAudioProcessor())).also {
            assertEquals("what goes on to the output is of the same kind", format, it.configure(format))
            it.flush(StreamMetadata.DEFAULT)
        }

    private fun feed(chain: AudioProcessingPipeline, from: ShortArray, frames: Int): ShortArray {
        val out = ArrayList<Short>()
        fun drain() {
            while (true) {
                val b = chain.output
                if (!b.hasRemaining()) return
                while (b.remaining() >= 2) out += b.short
            }
        }
        for (part in from.asList().chunked(frames * 6)) {
            val b = ByteBuffer.allocateDirect(part.size * 2).order(ByteOrder.nativeOrder())
            for (s in part) b.putShort(s)
            b.flip()
            while (b.hasRemaining()) {
                chain.queueInput(b)
                drain()
            }
        }
        return out.toShortArray()
    }

    @Test
    fun offItIsInTheChainAndTouchesNothing() {
        val chain = chain(Voices())
        assertTrue(chain.isOperational)
        assertArrayEquals(sound, feed(chain, sound, 1536))
    }

    @Test
    fun aChangeIsHeardInTheFilmThatPlays() {
        val voices = Voices()
        val chain = chain(voices)
        feed(chain, sound, 1536)
        voices.level = 2
        voices.softer = true
        val mix = VoiceMix(6, 48_000).also { it.voices = 2; it.softer = true }
        val want = ShortBuffer.allocate(mix.room(sound.size))
        mix.process(ShortBuffer.wrap(sound), want)
        assertArrayEquals(want.array().copyOf(want.position()), feed(chain, sound, 1536))
    }

    @Test
    fun aJumpInTheFilmForgetsWhatWaited() {
        val voices = Voices().also { it.level = 1 }
        val chain = chain(voices)
        val first = feed(chain, sound, 1000)
        chain.flush(StreamMetadata.DEFAULT)
        assertArrayEquals("as from a fresh start", first, feed(chain, sound, 1000))
    }

    @Test
    fun soundOfAnotherKindGoesPastIt() {
        val voices = Voices().also { it.level = 1 }
        val chain = AudioProcessingPipeline(ImmutableList.of(voices.Processor()))
        val float = AudioFormat(48_000, 6, C.ENCODING_PCM_FLOAT)
        assertEquals(float, chain.configure(float))
        chain.flush(StreamMetadata.DEFAULT)
        assertFalse(chain.isOperational)
    }

    @Test
    fun onIsEitherOfTheTwo() {
        val v = Voices()
        assertFalse(v.on)
        assertTrue(Voices().also { it.level = 1 }.on)
        assertTrue(Voices().also { it.softer = true }.on)
    }
}
