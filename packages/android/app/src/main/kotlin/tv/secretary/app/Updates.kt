package tv.secretary.app

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.concurrent.thread

/**
 * Installs a release over this app (docs/releases.md): the page found it and the viewer pressed OK (launcher
 * src/updates.ts). The file has to come from this project's releases and be the one the release describes; that it is
 * signed with this app's own key is Android's to check, and it installs nothing else over it.
 */
class Updates(private val activity: Activity, private val send: (JSONObject) -> Unit) {
    /** Waits for the viewer to allow installs in the device's settings, then goes on by itself. */
    private var waiting: JSONObject? = null
    @Volatile private var busy = false

    private val answer: (String, String?) -> Unit = { state, why -> say(state, why) }

    init {
        heard = answer
    }

    fun install(m: JSONObject) {
        if (busy) return
        if (!activity.packageManager.canRequestPackageInstalls()) {
            waiting = m
            say("allow")
            val allow = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.fromParts("package", activity.packageName, null))
            // A device without that page: its app details lead there.
            if (runCatching { activity.startActivity(allow) }.isFailure) {
                activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", activity.packageName, null)))
            }
            return
        }
        waiting = null
        busy = true
        say("loading")
        thread {
            val file = File(activity.cacheDir, "update.apk")
            try {
                download(m.getString("url"), m.getLong("bytes"), m.getString("sha256"), file)
                say("installing")
                commit(file)
            } catch (e: Refused) {
                say("failed", e.why)
            } catch (e: IOException) {
                Log.w(TAG, "update: ${e.message}")
                say("failed", if (activity.cacheDir.usableSpace < m.optLong("bytes") * 2) "room" else "network")
            } catch (e: RuntimeException) {
                Log.w(TAG, "update: ${e.message}")
                say("failed", "refused")
            } finally {
                file.delete()
                busy = false
            }
        }
    }

    /** Secretary is in front again. */
    fun show() {
        val m = waiting ?: return
        if (activity.packageManager.canRequestPackageInstalls()) install(m)
        else {
            waiting = null
            say("idle")
        }
    }

    fun close() {
        // A window that opened after this one has its own by now.
        if (heard === answer) heard = null
    }

    private fun say(state: String, why: String? = null) =
        send(JSONObject().put("t", "update").put("state", state).put("why", why))

    private fun download(url: String, bytes: Long, sha256: String, file: File) {
        if (!url.startsWith("${BuildConfig.RELEASES}/download/") || url.contains("..")) throw Refused("refused")
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15_000
        c.readTimeout = 30_000
        try {
            if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode}")
            val hash = MessageDigest.getInstance("SHA-256")
            var at = 0L
            var shown = 0L
            c.inputStream.use { from ->
                file.outputStream().use { to ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val n = from.read(buffer)
                        if (n < 0) break
                        at += n
                        if (at > bytes) throw Refused("damaged")
                        hash.update(buffer, 0, n)
                        to.write(buffer, 0, n)
                        if (at * 100 / bytes > shown) {
                            shown = at * 100 / bytes
                            send(JSONObject().put("t", "update").put("state", "loading").put("part", shown / 100.0))
                        }
                    }
                }
            }
            if (at != bytes) throw IOException("$at of $bytes bytes")
            if (hash.digest().joinToString("") { "%02x".format(it) } != sha256) throw Refused("damaged")
        } finally {
            c.disconnect()
        }
    }

    private fun commit(file: File) {
        val installer = activity.packageManager.packageInstaller
        // One that was left halfway keeps its copy of the file.
        installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(activity.packageName)
            setSize(file.length())
            // An app may update itself without another question; Android still asks when it wants to.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("secretary", 0, file.length()).use { out ->
                file.inputStream().use { it.copyTo(out) }
                session.fsync(out)
            }
            UpdateReceiver.expect(activity)
            val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
            val result = PendingIntent.getBroadcast(activity, id, Intent(activity, UpdateReceiver::class.java).setAction(UpdateReceiver.RESULT), PendingIntent.FLAG_UPDATE_CURRENT or mutable)
            session.commit(result.intentSender)
        }
    }

    private class Refused(val why: String) : Exception(why)

    companion object {
        private const val TAG = "Secretary"

        /** The page of the window that is open, for what the installer answers (UpdateReceiver). */
        @Volatile var heard: ((state: String, why: String?) -> Unit)? = null
    }
}

/** What Android's installer says of an update, and the start of the new version after it. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            RESULT -> result(context, intent)
            Intent.ACTION_MY_PACKAGE_REPLACED -> replaced(context)
        }
    }

    @Suppress("DEPRECATION")
    private fun result(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_SUCCESS) return
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            val ask = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
            context.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return
        }
        Log.w("Secretary", "update: status $status, ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
        flag(context).delete()
        when (status) {
            // The viewer said no to Android's question.
            PackageInstaller.STATUS_FAILURE_ABORTED -> Updates.heard?.invoke("idle", null)
            PackageInstaller.STATUS_FAILURE_STORAGE -> Updates.heard?.invoke("failed", "room")
            else -> Updates.heard?.invoke("failed", "refused")
        }
    }

    /**
     * The update closed Secretary under the viewer: it opens again. Android lets only a device whose Home button is
     * Secretary's do that (HomeService); elsewhere it is opened from its tile. Installed from a computer, it stays closed.
     */
    private fun replaced(context: Context) {
        val f = flag(context)
        val fresh = f.exists() && System.currentTimeMillis() - f.lastModified() < 10 * 60_000
        f.delete()
        if (fresh) runCatching { context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    companion object {
        const val RESULT = "tv.secretary.app.UPDATE_RESULT"

        private fun flag(context: Context) = File(context.filesDir, "updating")

        fun expect(context: Context) = flag(context).writeText("1")
    }
}
