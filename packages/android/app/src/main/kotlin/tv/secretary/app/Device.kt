@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package tv.secretary.app

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.hardware.display.DisplayManager
import android.media.MediaCodecList
import android.os.Build
import android.provider.Settings
import android.view.Display
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.decoder.ffmpeg.FfmpegLibrary
import androidx.media3.exoplayer.audio.AudioCapabilities
import org.json.JSONArray
import org.json.JSONObject

/** What this device and the screen and sound it is plugged into can play, in the tokens of core/src/caps.ts. */
object Device {
    private val decoders by lazy { MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter { !it.isEncoder } }

    private fun decodes(mime: String) = decoders.any { d -> d.supportedTypes.any { it.equals(mime, ignoreCase = true) } }

    private fun decodes4k(mime: String) = decoders.any { d ->
        d.isHardwareAccelerated && d.supportedTypes.any { it.equals(mime, ignoreCase = true) } &&
            d.getCapabilitiesForType(mime).videoCapabilities?.isSizeSupported(3840, 2160) == true
    }

    /** A software AV1 decoder exists on most devices and cannot keep up with a film. */
    private fun hardware(mime: String) =
        decoders.any { d -> d.isHardwareAccelerated && d.supportedTypes.any { it.equals(mime, ignoreCase = true) } }

    @Suppress("DEPRECATION")
    fun info(context: Activity): JSONObject {
        val display = (context.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager).getDisplay(Display.DEFAULT_DISPLAY)
        val hdr = display.hdrCapabilities?.supportedHdrTypes?.toSet() ?: emptySet()
        val sound = AudioCapabilities.getCapabilities(context, AudioAttributes.DEFAULT, null)
        val plays = { mime: String, encoding: Int -> sound.supportsEncoding(encoding) || decodes(mime) || FfmpegLibrary.supportsFormat(mime) }
        val caps = buildList {
            add("avc")
            if (decodes(MimeTypes.VIDEO_H265)) add("hevc")
            if (hardware(MimeTypes.VIDEO_AV1)) add("av1")
            if (Display.HdrCapabilities.HDR_TYPE_HDR10 in hdr) add("hdr10")
            if (Display.HdrCapabilities.HDR_TYPE_HDR10_PLUS in hdr) add("hdr10+")
            if (Display.HdrCapabilities.HDR_TYPE_DOLBY_VISION in hdr && decodes(MimeTypes.VIDEO_DOLBY_VISION)) add("dv")
            if (display.supportedModes.any { maxOf(it.physicalWidth, it.physicalHeight) >= 3840 } && decodes4k(MimeTypes.VIDEO_H265)) add("4k")
            add("aac")
            if (plays(MimeTypes.AUDIO_AC3, C.ENCODING_AC3)) add("ac3")
            if (plays(MimeTypes.AUDIO_E_AC3, C.ENCODING_E_AC3)) add("eac3")
            if (sound.supportsEncoding(C.ENCODING_E_AC3_JOC)) add("atmos")
            if (plays(MimeTypes.AUDIO_DTS, C.ENCODING_DTS)) add("dts")
            if (plays(MimeTypes.AUDIO_TRUEHD, C.ENCODING_DOLBY_TRUEHD)) add("truehd")
        }
        return JSONObject()
            .put("model", Build.MODEL)
            // What the owner called it when setting it up ("Living room TV"), for the phones paired with it.
            .put("name", Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME) ?: Build.MODEL)
            .put("sdk", Build.VERSION.SDK_INT)
            .put("lowRam", lowRam(context))
            .put("matchRate", mayMatchRate(context))
            .put("caps", JSONArray(caps))
    }

    /** The viewer's own setting in Android ("Match content frame rate", on Always); before Android 12 there is none. */
    fun mayMatchRate(context: Context) = Build.VERSION.SDK_INT < 31 ||
        (context.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager).matchContentFrameRateUserPreference == DisplayManager.MATCH_CONTENT_FRAMERATE_ALWAYS

    /** Under 2 GB, like the Chromecast HD. */
    fun lowRam(context: Context): Boolean {
        val memory = ActivityManager.MemoryInfo()
        (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(memory)
        return memory.totalMem < 2_000_000_000L
    }
}
