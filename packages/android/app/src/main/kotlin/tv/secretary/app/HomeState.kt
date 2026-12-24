package tv.secretary.app

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.Settings
import java.io.File

/**
 * What the Home button does (HomeService), in the few words its process and the page's share. Files, not preferences:
 * those are kept in memory by each process.
 */
object HomeState {
    private const val WINDOW_MS = 5 * 60_000L
    private const val LIMIT = 3
    private val BAD = setOf(
        ApplicationExitInfo.REASON_CRASH,
        ApplicationExitInfo.REASON_CRASH_NATIVE,
        ApplicationExitInfo.REASON_ANR,
        ApplicationExitInfo.REASON_INITIALIZATION_FAILURE,
    )

    /** Whether the service is switched on in the device's accessibility settings: then Secretary is the home. */
    fun on(context: Context): Boolean =
        Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES).orEmpty().split(':')
            .any { ComponentName.unflattenFromString(it) == ComponentName(context, HomeService::class.java) }

    /** The home the device came with: what answers Home without the service. */
    fun stock(context: Context): ComponentName? {
        val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        val found = context.packageManager.resolveActivity(home, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo ?: return null
        // The chooser between several homes is no home.
        return if (found.packageName == "android") null else ComponentName(found.packageName, found.name)
    }

    /** A child's profile is watching: no way to the device's own home. */
    fun setKids(context: Context, on: Boolean) = file(context, "kids").let { if (on) it.writeText("1") else it.delete() }

    fun kids(context: Context): Boolean = file(context, "kids").exists()

    /** The page's own process crashed: three times in a row count like three crashes of the app. */
    fun pageCrashed(context: Context) {
        val f = file(context, "page-crashes")
        val now = System.currentTimeMillis()
        f.writeText((recent(f, now) + now).joinToString("\n"))
    }

    /** Secretary broke three times in five minutes: Home is the device's own until that has passed. */
    fun broken(context: Context): Boolean {
        val now = System.currentTimeMillis()
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val exits = am.getHistoricalProcessExitReasons(context.packageName, 0, 12)
            .count { it.processName == context.packageName && it.reason in BAD && now - it.timestamp < WINDOW_MS }
        return exits >= LIMIT || recent(file(context, "page-crashes"), now).size >= LIMIT
    }

    private fun recent(f: File, now: Long): List<Long> =
        (if (f.exists()) f.readLines() else emptyList()).mapNotNull { it.toLongOrNull() }.filter { now - it in 0 until WINDOW_MS }

    private fun file(context: Context, name: String) = File(context.filesDir, "home-$name")
}
