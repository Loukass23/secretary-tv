package tv.secretary.app

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.provider.Settings
import android.util.Log

/**
 * The remote's microphone button (docs/android.md, "Mic button"). Android gives it to the app named in its `assistant`
 * setting before any app or accessibility service sees the key. So that setting names Secretary while it is on the screen,
 * and what it named before (Google's assistant) at any other time. It takes a permission that only a computer can give
 * (`android.mjs mic on`); without it the button is never touched.
 */
object MicButton {
    private const val SETTING = "assistant"
    /** The device's voice assistant: what the button is given back to when nothing was kept. */
    private const val DEVICE = "voice_interaction_service"
    private const val KEPT = "before"
    /** "0" where the permission was given for the Home button alone (`android.mjs home on`). */
    private const val WANTED = "secretary_mic_button"

    fun may(context: Context) =
        HomeState.may(context) && Settings.Global.getString(context.contentResolver, WANTED) != "0"

    /** Secretary is on the screen. */
    fun take(context: Context) {
        val may = may(context)
        offer(context, may)
        if (!may) return
        val now = read(context, SETTING)
        if (ours(context, now)) return
        kept(context).edit().putString(KEPT, now).apply()
        write(context, me(context).flattenToShortString())
    }

    /** It no longer is. */
    fun giveBack(context: Context) {
        if (!may(context) || !ours(context, read(context, SETTING))) return
        write(context, kept(context).getString(KEPT, null)?.takeIf { it.isNotEmpty() && !ours(context, it) } ?: read(context, DEVICE))
    }

    /** What answers the button without Secretary. */
    fun others(context: Context): ComponentName? = context.packageManager
        .queryIntentActivities(Intent(Intent.ACTION_ASSIST), PackageManager.MATCH_DEFAULT_ONLY)
        .map { it.activityInfo }
        .firstOrNull { it.packageName != context.packageName }
        ?.let { ComponentName(it.packageName, it.name) }

    /** MicActivity is off until it is of use: a second app to answer the button could make the device ask which one. */
    private fun offer(context: Context, on: Boolean) {
        val want = if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
        val pm = context.packageManager
        if (pm.getComponentEnabledSetting(me(context)) != want) pm.setComponentEnabledSetting(me(context), want, PackageManager.DONT_KILL_APP)
    }

    private fun me(context: Context) = ComponentName(context, MicActivity::class.java)
    private fun ours(context: Context, name: String) = ComponentName.unflattenFromString(name) == me(context)
    private fun kept(context: Context) = context.getSharedPreferences("mic-button", Context.MODE_PRIVATE)
    private fun read(context: Context, name: String) = Settings.Secure.getString(context.contentResolver, name).orEmpty()
    private fun write(context: Context, value: String) {
        try {
            Settings.Secure.putString(context.contentResolver, SETTING, value)
        } catch (e: RuntimeException) {
            Log.w("Secretary", "mic button: ${e.message}")
        }
    }
}

/** What the button opens while it is Secretary's: nothing to see, it passes the press on and is gone. */
class MicActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val secretary = MainActivity.front
        if (secretary != null) secretary.mic()
        else {
            // Secretary went without giving the button back (it was killed): this press and the next are the device's.
            MicButton.giveBack(this)
            MicButton.others(this)?.let {
                try {
                    startActivity(Intent(intent).setComponent(it).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (e: RuntimeException) {
                    Log.w("Secretary", "mic button: ${e.message}")
                }
            }
        }
        finish()
    }
}
