@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package tv.secretary.app

import android.content.Context
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.decoder.ffmpeg.FfmpegLibrary
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.audio.AudioOffloadSupport
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import java.nio.ByteBuffer

/**
 * What the viewer asked of the sound (docs/android.md, "Louder voices"): set on the main thread, read by the player's own.
 * Nothing can be done to Dolby or DTS on its way to a receiver, so while something is on they are decoded here instead, by
 * FFmpeg: it keeps every channel, where a device's own decoder may hand over two.
 */
class Voices {
    /** 0, 1 or 2: Off, On, Strong. */
    @Volatile var level = 0
    @Volatile var softer = false
    val on get() = level > 0 || softer

    /** Of what a receiver would take as it is, what is decoded here now. */
    private fun ours(mime: String?) = on && mime != null && mime in SURROUND && FfmpegLibrary.isAvailable() && FfmpegLibrary.supportsFormat(mime)

    fun renderers(context: Context): DefaultRenderersFactory = object : DefaultRenderersFactory(context) {
        override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioOutputPlaybackParams: Boolean): AudioSink =
            Sink(
                DefaultAudioSink.Builder(context).setEnableFloatOutput(enableFloatOutput)
                    .setEnableAudioOutputPlaybackParameters(enableAudioOutputPlaybackParams).setAudioProcessors(arrayOf(Processor())).build(),
            )
    }.setMediaCodecSelector { mime, secure, tunneling ->
        if (ours(mime)) emptyList() else MediaCodecSelector.DEFAULT.getDecoderInfos(mime, secure, tunneling)
    }

    private inner class Sink(sink: AudioSink) : ForwardingAudioSink(sink) {
        override fun supportsFormat(format: Format) = getFormatSupport(format) != AudioSink.SINK_FORMAT_UNSUPPORTED
        override fun getFormatSupport(format: Format) = if (ours(format.sampleMimeType)) AudioSink.SINK_FORMAT_UNSUPPORTED else super.getFormatSupport(format)
        override fun getFormatOffloadSupport(format: Format): AudioOffloadSupport =
            if (on) AudioOffloadSupport.DEFAULT_UNSUPPORTED else super.getFormatOffloadSupport(format)
    }

    /** [VoiceMix] in the player's chain. It is there with everything off too, so that a change needs no new start. */
    internal inner class Processor : BaseAudioProcessor() {
        private var mix: VoiceMix? = null

        override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat =
            if (inputAudioFormat.encoding == C.ENCODING_PCM_16BIT) inputAudioFormat else AudioProcessor.AudioFormat.NOT_SET

        override fun onFlush(streamMetadata: AudioProcessor.StreamMetadata) {
            mix = if (isActive) VoiceMix(inputAudioFormat.channelCount, inputAudioFormat.sampleRate) else null
        }

        override fun queueInput(inputBuffer: ByteBuffer) {
            val m = mix ?: return
            m.voices = level
            m.softer = softer
            val from = inputBuffer.asShortBuffer()
            val out = replaceOutputBuffer(m.room(from.remaining()) * 2)
            val to = out.asShortBuffer()
            m.process(from, to)
            inputBuffer.position(inputBuffer.limit())
            out.limit(to.position() * 2)
        }

        override fun onReset() {
            mix = null
        }
    }

    private companion object {
        val SURROUND = setOf(
            MimeTypes.AUDIO_AC3, MimeTypes.AUDIO_E_AC3, MimeTypes.AUDIO_E_AC3_JOC, MimeTypes.AUDIO_TRUEHD,
            MimeTypes.AUDIO_DTS, MimeTypes.AUDIO_DTS_HD, MimeTypes.AUDIO_DTS_EXPRESS, MimeTypes.AUDIO_DTS_X,
        )
    }
}
