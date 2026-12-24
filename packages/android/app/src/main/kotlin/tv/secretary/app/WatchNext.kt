package tv.secretary.app

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.Cursor
import android.graphics.ImageDecoder
import android.media.tv.TvContract.WatchNextPrograms as Next
import android.net.Uri
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

/**
 * What was left halfway in the device's other apps, from the list Android TV keeps for its home screen. Only apps that
 * share it are there. The page gets what a tile shows and a key; what opens the title stays here.
 */
object WatchNext {
    const val PERMISSION = "android.permission.READ_TV_LISTINGS"
    private const val MAX = 16

    /**
     * Nuvio's apps share the progress of whichever profile they were last on. Secretary reads that from Nuvio itself, for
     * the profile that is watching: from here it would put one family member's titles on another's home.
     */
    private val OWN = listOf("com.nuvio.", "space.nuvio.")

    private val opens = HashMap<String, Pair<String, String>>()

    fun allowed(context: Context) = context.checkSelfPermission(PERMISSION) == PackageManager.PERMISSION_GRANTED

    fun list(context: Context): JSONArray {
        val out = JSONArray()
        if (!allowed(context)) return out
        val found = ArrayList<Pair<Long, JSONObject>>()
        val seen = HashMap<String, Pair<String, String>>()
        try {
            // The provider refuses a selection or an order from an app: the rows are chosen here.
            context.contentResolver.query(Next.CONTENT_URI, null, null, null, null)?.use { c ->
                while (c.moveToNext()) row(context, c, seen)?.let { found.add(it) }
            }
        } catch (e: RuntimeException) {
            Log.w("Secretary", "watch next: ${e.message}")
        }
        synchronized(opens) {
            opens.clear()
            opens.putAll(seen)
        }
        found.sortedByDescending { it.first }.take(MAX).forEach { out.put(it.second) }
        return out
    }

    private fun row(context: Context, c: Cursor, seen: HashMap<String, Pair<String, String>>): Pair<Long, JSONObject>? {
        val app = c.text(Next.COLUMN_PACKAGE_NAME) ?: return null
        val title = c.text(Next.COLUMN_TITLE) ?: return null
        val open = c.text(Next.COLUMN_INTENT_URI) ?: return null
        if (app == context.packageName || OWN.any(app::startsWith) || c.text(Next.COLUMN_BROWSABLE) == "0") return null
        if (c.number(Next.COLUMN_WATCH_NEXT_TYPE).toInt() !in setOf(Next.WATCH_NEXT_TYPE_CONTINUE, Next.WATCH_NEXT_TYPE_NEXT)) return null
        val kind = when (c.number(Next.COLUMN_TYPE).toInt()) {
            Next.TYPE_MOVIE -> "movie"
            Next.TYPE_TV_SERIES, Next.TYPE_TV_SEASON, Next.TYPE_TV_EPISODE -> "series"
            else -> return null
        }
        val name = try {
            context.packageManager.run { getApplicationLabel(getApplicationInfo(app, 0)).toString() }
        } catch (e: PackageManager.NameNotFoundException) {
            return null
        }
        val key = "$app/${c.number(Next._ID)}"
        seen[key] = app to open
        val at = c.number(Next.COLUMN_LAST_ENGAGEMENT_TIME_UTC_MILLIS)
        return at to JSONObject()
            .put("key", key)
            .put("app", name)
            .put("kind", kind)
            .put("title", title)
            .put("season", c.text(Next.COLUMN_SEASON_DISPLAY_NUMBER))
            .put("episode", c.text(Next.COLUMN_EPISODE_DISPLAY_NUMBER))
            .put("episodeTitle", c.text(Next.COLUMN_EPISODE_TITLE))
            .put("posMs", c.number(Next.COLUMN_LAST_PLAYBACK_POSITION_MILLIS))
            .put("durMs", c.number(Next.COLUMN_DURATION_MILLIS))
            .put("at", at)
            .put("picture", picture(context, c.text(Next.COLUMN_THUMBNAIL_URI) ?: c.text(Next.COLUMN_POSTER_ART_URI)))
    }

    /** An address the page can show: the app's own on the web, or a picture on the device, drawn small. */
    private fun picture(context: Context, address: String?): String? {
        val uri = Uri.parse(address ?: return null)
        return when (uri.scheme) {
            "https" -> address
            ContentResolver.SCHEME_CONTENT, ContentResolver.SCHEME_ANDROID_RESOURCE -> try {
                val bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { d, info, _ ->
                    d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                    d.setTargetSampleSize(maxOf(1, info.size.width / 480))
                }
                Apps.dataUri(bitmap)
            } catch (e: Exception) {
                null
            }
            else -> null
        }
    }

    /** What opens a title: the app's own words for it, held to that app and to nothing but opening a screen. */
    fun intent(key: String): Intent {
        val (app, open) = synchronized(opens) { opens[key] } ?: throw IllegalArgumentException("no longer there")
        return Intent.parseUri(open, Intent.URI_INTENT_SCHEME).apply {
            selector = null
            clipData = null
            flags = 0
            if (component?.packageName != app) component = null
            setPackage(app)
        }
    }

    private fun Cursor.text(column: String): String? = getColumnIndex(column).let { if (it < 0 || isNull(it)) null else getString(it).takeIf(String::isNotBlank) }

    private fun Cursor.number(column: String): Long = getColumnIndex(column).let { if (it < 0 || isNull(it)) 0 else getLong(it) }
}
