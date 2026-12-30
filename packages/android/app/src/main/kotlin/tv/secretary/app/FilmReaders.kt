@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package tv.secretary.app

import android.net.Uri
import androidx.media3.common.MimeTypes
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.mkv.MatroskaExtractor
import androidx.media3.extractor.text.DefaultSubtitleParserFactory

/** Media3's own readers, but for Matroska, whose films then tell their frame rate (Player.kt gives it to the screen). */
object FilmReaders : ExtractorsFactory {
    private val all = DefaultExtractorsFactory()

    override fun createExtractors() = withRate(all.createExtractors())
    override fun createExtractors(uri: Uri, headers: Map<String, List<String>>) = withRate(all.createExtractors(uri, headers))

    private fun withRate(readers: Array<Extractor>): Array<Extractor> =
        Array(readers.size) { i -> if (readers[i] is MatroskaExtractor) RatedMatroska() else readers[i] }
}

private const val TRACK_ENTRY = 0xAE

/**
 * Media3 fills in Format.frameRate for MP4 alone (1.11.2). A Matroska file says how long a frame lasts too (DefaultDuration),
 * and its reader keeps that for itself. It goes into the format at the end of the track's header, before the format is sent.
 */
private class RatedMatroska : MatroskaExtractor(DefaultSubtitleParserFactory()) {
    override fun endMasterElement(id: Int) {
        val track = if (id == TRACK_ENTRY) getCurrentTrack(id) else null
        super.endMasterElement(id)
        val format = track?.format ?: return
        if (!MimeTypes.isVideo(format.sampleMimeType) || format.frameRate > 0 || track.defaultSampleDurationNs <= 0) return
        val rate = 1e9f / track.defaultSampleDurationNs
        // Some files carry a duration of no use, such as a millisecond.
        if (rate in 10f..121f) track.format = format.buildUpon().setFrameRate(rate).build()
    }
}
