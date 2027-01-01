@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package tv.secretary.app

import android.os.SystemClock
import android.util.Log
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener

/** What makes a fill long enough to tell a speed: this long with this much, or this much however fast it came. */
private const val LONG_MS = 1_000L
private const val SOME_BYTES = 4_000_000L
private const val MANY_BYTES = 8_000_000L
/** What a request takes to get up to speed: its first second came at 20 to 36 Mb/s where the next ones came at 100. */
private const val RAMP_MS = 1_000L

/**
 * How fast a source really comes in, in Mb/s: counted only while the buffer fills, because after that a film is read no
 * faster than it plays, and within each request from a second after its first byte to its last. A film opens with a few
 * requests (its head, its index, the place to start from), and a server may take seconds to answer one: on a Shield at 100
 * Mb/s, those waits made 13 of it. A request that stops halfway still counts as slow. ExoPlayer's own estimate divides by
 * the time a connection was open, a full buffer included, and so comes down to the film's bitrate. The page puts the files
 * that are too heavy for it last (catalog-kit/src/lib/speed.ts).
 *
 * The bytes are told on the player's loading thread, the rest on the main one.
 */
class Speed(private val tell: (mbps: Double) -> Unit) : TransferListener {
    private var filling = false
    /** The request under way: when it is up to speed (0 before its first byte in this fill), its last byte, and the bytes between. */
    private var fastAt = 0L
    private var lastAt = 0L
    private var got = 0L
    /** Of this fill's requests that are over. */
    private var fillBytes = 0L
    private var fillMs = 0L
    /** Of the fills that are over. */
    private var bytes = 0L
    private var ms = 0L
    /** The time behind the last word given; the next one waits for twice as much. */
    private var told = 0L

    @Synchronized
    override fun onBytesTransferred(source: DataSource, spec: DataSpec, network: Boolean, count: Int) {
        if (!filling) return
        lastAt = SystemClock.elapsedRealtime()
        if (fastAt == 0L) fastAt = lastAt + RAMP_MS
        if (lastAt > fastAt) got += count
    }

    @Synchronized
    override fun onTransferEnd(source: DataSource, spec: DataSpec, network: Boolean) = endRequest()

    private fun endRequest() {
        fillBytes += got
        fillMs += (lastAt - fastAt).coerceAtLeast(0)
        fastAt = 0
        lastAt = 0
        got = 0
    }

    /** The buffer starts to fill, or is full. */
    @Synchronized
    fun filling(on: Boolean) {
        endRequest()
        if (filling) look()
        if (enough(fillBytes, fillMs)) {
            bytes += fillBytes
            ms += fillMs
        }
        fillBytes = 0
        fillMs = 0
        filling = on
    }

    private fun enough(b: Long, t: Long) = b >= MANY_BYTES || (t >= LONG_MS && b >= SOME_BYTES)

    /** Says the speed when there is more to go by. */
    @Synchronized
    fun look() {
        if (!filling) return
        val b = fillBytes + got
        val t = fillMs + if (fastAt > 0) (SystemClock.elapsedRealtime() - fastAt).coerceAtLeast(0) else 0
        val all = (ms + t).coerceAtLeast(1)
        if (!enough(b, t) || all < told * 2) return
        told = all
        val mbps = (bytes + b) * 8.0 / all / 1000
        Log.i("Secretary", "source at ${mbps.toInt()} Mb/s: ${(bytes + b) / 1_000_000} MB in $all ms")
        tell(mbps)
    }

    override fun onTransferInitializing(source: DataSource, spec: DataSpec, network: Boolean) {}
    override fun onTransferStart(source: DataSource, spec: DataSpec, network: Boolean) {}
}
