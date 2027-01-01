package tv.secretary.app

import android.Manifest
import android.accessibilityservice.AccessibilityServiceInfo
import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.SystemClock
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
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
    fun on(context: Context): Boolean = inUse(context) != null

    /** Switched on, and Android does not run it: Home opens the device's own. Also true for a moment as it starts. */
    fun stuck(context: Context): Boolean = on(context) && accessibility(context)
        .getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
        .none { it.resolveInfo.serviceInfo.packageName == context.packageName }

    /** Secretary may change protected settings (`android.mjs home on`): it can switch its own service on again. */
    fun may(context: Context): Boolean =
        context.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED

    /**
     * Turns to the service's other name, off the main thread. Android keeps the one it gave up on in a list of names, and
     * before Android 14 only closing the app by force, an update or a restart takes it out. True when Home is switched on
     * under the new name. Where Secretary may not do that, false: the old name is gone and the viewer switches on the new.
     */
    fun swap(context: Context, waitMs: Long): Boolean {
        val now = inUse(context) ?: return false
        val next = names(context).first { it != now }
        // The old name goes last: Android takes one that is disabled out of the setting, and Home would be off if this
        // process ended halfway.
        val may = may(context)
        enable(context, next, true)
        if (!may) enable(context, now, false)
        tell(context)
        val end = SystemClock.elapsedRealtime() + waitMs
        while (!offered(context, next)) if (SystemClock.elapsedRealtime() > end) return false else Thread.sleep(250)
        // Or the viewer switched it off in the meantime.
        if (!may || now !in listed(context)) return false
        val others = setting(context).filter { ComponentName.unflattenFromString(it) !in names(context) }
        Settings.Secure.putString(context.contentResolver, LIST, (others + next.flattenToString()).joinToString(":"))
        enable(context, now, false)
        tell(context)
        return true
    }

    /** The accessibility manager, and so the device's settings, know this name. */
    private fun offered(context: Context, name: ComponentName) =
        accessibility(context).installedAccessibilityServiceList.map { it.resolveInfo.serviceInfo }
            .any { ComponentName(it.packageName, it.name) == name }

    private fun enable(context: Context, name: ComponentName, on: Boolean) = context.packageManager.setComponentEnabledSetting(
        name,
        if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
        PackageManager.DONT_KILL_APP,
    )

    /**
     * The accessibility manager looks at an app's services again when the whole app changed, not for a part of it. Both of
     * these mean the same for an app that is on.
     */
    private fun tell(context: Context) {
        val pm = context.packageManager
        val whole = pm.getApplicationEnabledSetting(context.packageName)
        pm.setApplicationEnabledSetting(
            context.packageName,
            if (whole == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT) PackageManager.COMPONENT_ENABLED_STATE_ENABLED
            else PackageManager.COMPONENT_ENABLED_STATE_DEFAULT,
            PackageManager.DONT_KILL_APP,
        )
    }

    private const val LIST = Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
    private fun setting(context: Context) =
        Settings.Secure.getString(context.contentResolver, LIST).orEmpty().split(':').filter { it.isNotEmpty() }
    private fun listed(context: Context) = setting(context).mapNotNull { ComponentName.unflattenFromString(it) }

    private fun names(context: Context) =
        listOf(HomeService::class.java, HomeServiceAgain::class.java).map { ComponentName(context, it) }

    /** The name that is switched on. One that is disabled does not count: some Androids leave it in the setting. */
    private fun inUse(context: Context): ComponentName? {
        val on = listed(context)
        val (first, again) = names(context)
        val pm = context.packageManager
        return when {
            first in on && pm.getComponentEnabledSetting(first) != PackageManager.COMPONENT_ENABLED_STATE_DISABLED -> first
            again in on && pm.getComponentEnabledSetting(again) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> again
            else -> null
        }
    }

    private fun accessibility(context: Context) = context.getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager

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
