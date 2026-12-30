@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package tv.secretary.app

import android.os.SystemClock
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import java.util.concurrent.atomic.AtomicLong

/** What makes a fill long enough to tell a speed: this long with this much, or this much however fast it came. */
private const val LONG_MS = 3_000L
private const val SOME_BYTES = 4_000_000L
private const val MANY_BYTES = 24_000_000L

/**
 * How fast a source really comes in, in Mb/s: counted only while the buffer fills, because after that a film is read no
 * faster than it plays. ExoPlayer's own estimate divides by the time a connection was open, those waits included, and so
 * comes down to the film's bitrate. The page puts the files that are too heavy for it last (catalog-kit/src/lib/speed.ts).
 */
class Speed(private val tell: (mbps: Double) -> Unit) : TransferListener {
    private val got = AtomicLong()
    private val firstAt = AtomicLong()
    private var filling = false
    /** Of the fills that are over. */
    private var bytes = 0L
    private var ms = 0L
    /** The time behind the last word given; the next one waits for twice as much. */
    private var told = 0L

    override fun onBytesTransferred(source: DataSource, spec: DataSpec, network: Boolean, count: Int) {
        firstAt.compareAndSet(0, SystemClock.elapsedRealtime())
        got.addAndGet(count.toLong())
    }

    /** The buffer starts to fill, or is full. */
    fun filling(on: Boolean) {
        if (filling) look()?.let { (b, t) ->
            bytes += b
            ms += t
        }
        got.set(0)
        firstAt.set(0)
        filling = on
    }

    /** Says the speed when there is more to go by; returns this fill's bytes and time once it is long enough. */
    fun look(): Pair<Long, Long>? {
        val first = firstAt.get()
        if (!filling || first == 0L) return null
        val b = got.get()
        val t = (SystemClock.elapsedRealtime() - first).coerceAtLeast(1)
        if (b < MANY_BYTES && (t < LONG_MS || b < SOME_BYTES)) return null
        if (ms + t >= told * 2) {
            told = ms + t
            tell((bytes + b) * 8.0 / told / 1000)
        }
        return b to t
    }

    override fun onTransferInitializing(source: DataSource, spec: DataSpec, network: Boolean) {}
    override fun onTransferStart(source: DataSource, spec: DataSpec, network: Boolean) {}
    override fun onTransferEnd(source: DataSource, spec: DataSpec, network: Boolean) {}
}
