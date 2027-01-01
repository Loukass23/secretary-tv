package tv.secretary.app

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import java.io.File
import kotlin.concurrent.thread

/**
 * Gives a Shield its voice assistant back after a start (docs/android.md, "When the device starts too slowly"). Google's
 * voice service misses its ten seconds there as HomeService may, and Android never asks for it again: the assistant opens
 * and hears nothing. Android connects it anew when the setting that names it changes, so this empties the setting and
 * writes the same name back. No app can see whether the service is connected, hence once after each start, and only on the
 * device that is known to lose it.
 */
class VoiceRepair : JobService() {
    override fun onStartJob(job: JobParameters): Boolean {
        thread {
            try {
                // Android looks at the setting a moment after it changed, and has to find it empty.
                if (renew(File(filesDir, "voice-service"), ::read, ::write) { Thread.sleep(GAP_MS) })
                    Log.i("Secretary", "voice: the device's assistant was connected anew")
            } catch (e: Exception) {
                Log.w("Secretary", "voice: ${e.message}")
            }
            jobFinished(job, false)
        }
        return true
    }

    /** Android starts it again, and the name is kept. */
    override fun onStopJob(job: JobParameters) = true

    private fun read() = Settings.Secure.getString(contentResolver, SETTING).orEmpty()
    private fun write(value: String) = Settings.Secure.putString(contentResolver, SETTING, value)

    companion object {
        private const val JOB = 2
        private const val SETTING = "voice_interaction_service"
        private const val GAP_MS = 3_000L
        /** The device is less busy by then, and Android has given up on the service. */
        private const val WAIT_MS = 30_000L
        /** A Shield also says that it is up to an app that was just updated. */
        private const val START_MS = 10 * 60_000L

        /**
         * Empties the setting and writes its name back, which waits in a file meanwhile: what ends halfway (the device is
         * switched off) is finished the next time. True when the name was written back.
         */
        fun renew(kept: File, read: () -> String, write: (String) -> Unit, pause: () -> Unit): Boolean {
            val now = read()
            if (now.isNotEmpty()) {
                kept.writeText(now)
                write("")
                pause()
            }
            // No file: the viewer wants no assistant.
            val name = if (kept.exists()) kept.readText() else ""
            // Another one may have been chosen in the meantime.
            val back = name.isNotEmpty() && read().isEmpty()
            if (back) write(name)
            kept.delete()
            return back
        }

        /** The device is up. */
        fun start(context: Context) {
            if (!Build.MANUFACTURER.equals("NVIDIA", ignoreCase = true) || !HomeState.may(context)) return
            if (SystemClock.elapsedRealtime() > START_MS) return
            context.getSystemService(JobScheduler::class.java).schedule(
                JobInfo.Builder(JOB, ComponentName(context, VoiceRepair::class.java))
                    .setMinimumLatency(WAIT_MS)
                    .setOverrideDeadline(2 * WAIT_MS)
                    .build(),
            )
        }
    }
}
