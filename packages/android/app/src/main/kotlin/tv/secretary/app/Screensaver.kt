package tv.secretary.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.service.dreams.DreamService
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextClock
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Artwork of the profile's titles, one slowly after the other, with a clock that changes corner so it never burns in. No
 * page: a second WebView would cost a small device more memory than it has to spare. The page hands over what to show
 * (`save`), so a child's profile shows only what its home does; with nothing to show there is the clock.
 */
class Screensaver : DreamService() {
    private val ui = Handler(Looper.getMainLooper())
    private val loader = Executors.newSingleThreadExecutor()
    private lateinit var pictures: List<ImageView>
    private lateinit var words: LinearLayout
    private lateinit var title: TextView
    private var items: List<JSONObject> = emptyList()
    private var at = 0
    private var front = 0
    private var place = 0

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        isInteractive = false
        isFullscreen = true
        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        pictures = List(2) {
            ImageView(this).apply {
                scaleType = ImageView.ScaleType.CENTER_CROP
                alpha = 0f
                root.addView(this, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            }
        }
        // The clock stays legible over a bright picture.
        root.addView(
            View(this).apply { background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0x66000000, 0x22000000, 0x99000000.toInt())) },
            FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT),
        )
        words = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        words.addView(TextClock(this).apply {
            format24Hour = "HH:mm"
            format12Hour = "h:mm"
            typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
            setTextColor(0xE6FFFFFF.toInt())
            setTextSize(TypedValue.COMPLEX_UNIT_PX, 150f * resources.displayMetrics.heightPixels / 1080)
        })
        title = TextView(this).apply {
            setTextColor(0xB3FFFFFF.toInt())
            setTextSize(TypedValue.COMPLEX_UNIT_PX, 34f * resources.displayMetrics.heightPixels / 1080)
        }
        words.addView(title)
        root.addView(words, FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT))
        move()
        setContentView(root)
    }

    override fun onDreamingStarted() {
        super.onDreamingStarted()
        HomeRepair.check(this)
        items = load(this).shuffled()
        next()
    }

    override fun onDreamingStopped() {
        ui.removeCallbacksAndMessages(null)
        super.onDreamingStopped()
    }

    override fun onDetachedFromWindow() {
        ui.removeCallbacksAndMessages(null)
        loader.shutdownNow()
        super.onDetachedFromWindow()
    }

    private fun next() {
        ui.postDelayed(::next, EVERY_MS)
        val item = items.getOrNull(at++ % maxOf(1, items.size)) ?: return move()
        val (w, h) = resources.displayMetrics.run { widthPixels to heightPixels }
        loader.execute {
            val bitmap = fetch(item.getString("src"), w, h) ?: return@execute
            ui.post { show(bitmap, item.optString("title")) }
        }
    }

    private fun show(bitmap: Bitmap, name: String) {
        val old = pictures[front]
        front = 1 - front
        pictures[front].apply {
            setImageBitmap(bitmap)
            bringBehind()
            animate().alpha(1f).setDuration(FADE_MS).withEndAction(null).start()
        }
        old.animate().alpha(0f).setDuration(FADE_MS).withEndAction { old.setImageDrawable(null) }.start()
        words.animate().alpha(0f).setDuration(FADE_MS / 2).withEndAction {
            title.text = name
            move()
            words.animate().alpha(1f).setDuration(FADE_MS / 2).withEndAction(null).start()
        }.start()
    }

    /** The old picture fades out over the new one, so the screen never dips to black. */
    private fun ImageView.bringBehind() {
        val root = parent as FrameLayout
        root.removeView(this)
        root.addView(this, 0)
        alpha = 1f
    }

    private fun move() {
        val gravity = CORNERS[place++ % CORNERS.size]
        val edge = resources.displayMetrics.heightPixels / 12
        val side = if (gravity and Gravity.END == Gravity.END) Gravity.END else Gravity.START
        for (i in 0 until words.childCount) (words.getChildAt(i) as TextView).gravity = side
        words.layoutParams = FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT, gravity).apply { setMargins(edge, edge, edge, edge) }
    }

    companion object {
        private const val EVERY_MS = 20_000L
        private const val FADE_MS = 1_600L
        private const val MOST = 12_000_000
        private val CORNERS = intArrayOf(Gravity.BOTTOM or Gravity.START, Gravity.TOP or Gravity.END, Gravity.BOTTOM or Gravity.END, Gravity.TOP or Gravity.START)

        private fun file(context: Context) = File(context.filesDir, "screensaver.json")

        /** What the page wants shown: `{src, title}` each. */
        fun save(context: Context, items: JSONArray) = file(context).writeText(items.toString())

        private fun load(context: Context): List<JSONObject> = try {
            val all = JSONArray(file(context).readText())
            List(all.length()) { all.getJSONObject(it) }.filter { it.optString("src").startsWith("https://") }
        } catch (e: Exception) {
            emptyList()
        }

        private fun fetch(src: String, w: Int, h: Int): Bitmap? {
            val http = URL(src).openConnection() as HttpURLConnection
            return try {
                http.connectTimeout = 8_000
                http.readTimeout = 12_000
                val bytes = http.inputStream.use { input ->
                    val out = ByteArrayOutputStream()
                    val part = ByteArray(32_768)
                    while (true) {
                        val n = input.read(part)
                        if (n < 0) break
                        out.write(part, 0, n)
                        if (out.size() > MOST) return null
                    }
                    out.toByteArray()
                }
                val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
                var sample = 1
                while (size.outWidth / (sample * 2) >= w && size.outHeight / (sample * 2) >= h) sample *= 2
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
            } catch (e: Exception) {
                Log.i("Secretary", "screensaver: ${e.message}")
                null
            } finally {
                http.disconnect()
            }
        }
    }
}
