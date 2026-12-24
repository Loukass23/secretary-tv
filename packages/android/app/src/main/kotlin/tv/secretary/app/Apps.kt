package tv.secretary.app

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/** The TV's other apps, for the shelf under the home cards. */
object Apps {
    private const val ICON = 128
    private const val BANNER_W = 320
    private const val BANNER_H = 180

    /** An app's pictures as last drawn, by package and when it was installed: the list is asked for at every return. */
    private val drawn = HashMap<String, Pair<Long, JSONObject>>()

    fun list(context: Context): JSONArray {
        val pm = context.packageManager
        val query = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER)
        val out = JSONArray()
        for (r in pm.queryIntentActivities(query, 0).distinctBy { it.activityInfo.packageName }) {
            val id = r.activityInfo.packageName
            if (id == context.packageName) continue
            val since = pm.getPackageInfo(id, 0).lastUpdateTime
            val known = synchronized(drawn) { drawn[id] }
            val app = known?.takeIf { it.first == since }?.second ?: describe(pm, r).also { synchronized(drawn) { drawn[id] = since to it } }
            out.put(app)
        }
        return out
    }

    private fun describe(pm: PackageManager, r: ResolveInfo): JSONObject {
        val app = JSONObject().put("id", r.activityInfo.packageName).put("name", r.loadLabel(pm).toString())
        // The banner is the picture a TV app makes for a home screen; few come without.
        val banner = r.activityInfo.loadBanner(pm) ?: r.activityInfo.applicationInfo.loadBanner(pm)
        return if (banner != null) app.put("banner", dataUri(banner, BANNER_W, BANNER_H))
        else app.put("iconPath", dataUri(r.activityInfo.applicationInfo.loadIcon(pm), ICON, ICON))
    }

    fun intent(context: Context, id: String): Intent =
        context.packageManager.getLeanbackLaunchIntentForPackage(id) ?: throw IllegalArgumentException("$id cannot be opened")

    private fun dataUri(picture: Drawable, w: Int, h: Int): String {
        val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        picture.setBounds(0, 0, w, h)
        picture.draw(Canvas(bitmap))
        return dataUri(bitmap)
    }

    fun dataUri(bitmap: Bitmap): String {
        val bytes = ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.WEBP_LOSSY, 88, it) }.toByteArray()
        return "data:image/webp;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
    }
}
