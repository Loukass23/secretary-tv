package tv.secretary.app

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.util.Log
import kotlin.concurrent.thread

/**
 * Brings the Home button back when Android gave up on HomeService as the device started (docs/android.md, "Home button"):
 * once the device is up, and each time Secretary or its screensaver opens. It runs in the service's own process, which is
 * therefore there by the time Android is asked for the service again. A job, which Android starts again by itself when that
 * process is late once more; a broadcast would wait behind those of every other app, for minutes after a start.
 */
class HomeRepair : JobService() {
    override fun onStartJob(job: JobParameters): Boolean {
        thread {
            val again = try {
                look()
            } catch (e: RuntimeException) {
                Log.w("Secretary", "home: ${e.message}")
                false
            }
            jobFinished(job, again)
        }
        return true
    }

    override fun onStopJob(job: JobParameters) = true

    /** Whether to look again a little later. */
    private fun look(): Boolean {
        // Android may only have been slow about it, as right after an update.
        Thread.sleep(SETTLE_MS)
        if (!HomeState.stuck(this)) return false
        mended = HomeState.may(this)
        val now = if (mended) "starting it under its other name" else "it has to be switched on again"
        Log.w("Secretary", "home: the service was not running; $now")
        if (!mended) return false
        if (!HomeState.swap(this, KNOWN_MS)) return HomeState.stuck(this)
        // This process stays until Android has the service.
        for (i in 1..LOOKS) if (HomeState.stuck(this)) Thread.sleep(500) else break
        Log.i("Secretary", if (HomeState.stuck(this)) "home: still not running" else "home: running again")
        return false
    }

    companion object {
        private const val JOB = 1
        private const val SETTLE_MS = 5_000L
        /** A device that has just started is told of a changed app 10 s late, or more. */
        private const val KNOWN_MS = 60_000L
        private const val LOOKS = 60
        private const val AGAIN_MS = 10_000L

        /** The service comes back by this, a while after the start: it opens nothing over what is on the screen by then. */
        @Volatile var mended = false
            private set

        fun check(context: Context) {
            if (!HomeState.stuck(context)) return
            val jobs = context.getSystemService(JobScheduler::class.java)
            // Asking for it anew would stop one at work.
            if (jobs.getPendingJob(JOB) != null) return
            jobs.schedule(
                JobInfo.Builder(JOB, ComponentName(context, HomeRepair::class.java))
                    .setOverrideDeadline(0)
                    .setBackoffCriteria(AGAIN_MS, JobInfo.BACKOFF_POLICY_LINEAR)
                    .build(),
            )
        }
    }
}

/**
 * The device is up, or the app was updated: Android 11 may leave a service out after that, too. In the app's own process, as
 * the service's may be the very one that is late, and what Android has for a process that does not start in time is lost
 * with it.
 */
class HomeStart : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        HomeRepair.check(context)
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) VoiceRepair.start(context)
    }
}
