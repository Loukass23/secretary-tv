package tv.secretary.app

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/** The TV's other apps, for the Apps card. */
object Apps {
    private const val ICON = 128

    fun list(context: Context): JSONArray {
        val pm = context.packageManager
        val query = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER)
        val out = JSONArray()
        for (r in pm.queryIntentActivities(query, 0).distinctBy { it.activityInfo.packageName }) {
            val id = r.activityInfo.packageName
            if (id == context.packageName) continue
            out.put(
                JSONObject()
                    .put("id", id)
                    .put("name", r.loadLabel(pm).toString())
                    .put("iconPath", dataUri(r.activityInfo.applicationInfo.loadIcon(pm))),
            )
        }
        return out
    }

    fun intent(context: Context, id: String): Intent =
        context.packageManager.getLeanbackLaunchIntentForPackage(id) ?: throw IllegalArgumentException("$id cannot be opened")

    private fun dataUri(icon: Drawable): String {
        val bitmap = Bitmap.createBitmap(ICON, ICON, Bitmap.Config.ARGB_8888)
        icon.setBounds(0, 0, ICON, ICON)
        icon.draw(Canvas(bitmap))
        val bytes = ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
        return "data:image/png;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
    }
}
