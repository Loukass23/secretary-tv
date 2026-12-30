package tv.secretary.app

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONObject
import org.json.JSONTokener

private const val POLL_MS = 250L
/** What YouTube's player says it does. */
private const val PLAYING = 1
private const val PAUSED = 2
private const val BUFFERING = 3
private const val READ = "JSON.stringify(window.secretaryState||null)"

/**
 * The hosted YouTube player page (docs/youtube.md, "The player page") in a WebView of its own, under Secretary's page.
 * It shows pages that are not Secretary's, so it has no bridge to the device: the shell reads the page's state and hands it
 * commands (launcher/src/youtube/player.ts, `shellLink`).
 */
class YoutubeView(private val activity: Activity, private val root: FrameLayout, private val awake: Awake, private val send: (JSONObject) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private var web: WebView? = null
    private var loaded = false
    private val waiting = mutableListOf<String>()

    fun handle(m: JSONObject) {
        when (m.getString("op")) {
            "show" -> show(m.getString("url"))
            "command" -> m.getJSONObject("command").toString().let { if (loaded) command(it) else waiting += it }
            "hide" -> close()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun show(url: String) {
        close()
        if (!url.startsWith("https://")) return
        val w = WebView(activity)
        web = w
        w.setBackgroundColor(Color.BLACK)
        // The remote's keys are Secretary's.
        w.isFocusable = false
        w.isFocusableInTouchMode = false
        w.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            // The page fills the screen in its own pixels; 1080p is asked for by the size of the player.
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
        }
        w.webViewClient = Client(w, url)
        // Over the films' surface, under Secretary's page.
        root.addView(w, 1, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        w.loadUrl(url)
    }

    private inner class Client(private val mine: WebView, private val page: String) : WebViewClient() {
        // YouTube's player loads inside the page; nothing takes the page's place.
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.isForMainFrame && request.url.toString() != page

        override fun onPageFinished(view: WebView, url: String) {
            if (web !== mine || loaded) return
            loaded = true
            waiting.forEach(::command)
            waiting.clear()
            main.post(poll)
        }

        // Without the page there is no state to read, and Secretary stops waiting by itself (SILENT_MS).
        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) Log.w("Secretary", "player page: ${error.description}")
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (request.isForMainFrame) Log.w("Secretary", "player page: ${response.statusCode}")
        }

        // Both WebViews may share the process that was killed; each has to say that it knows.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            Log.w("Secretary", "player process gone, crashed=${detail.didCrash()}")
            if (web === mine) close() else view.destroy()
            return true
        }
    }

    private fun command(json: String) {
        web?.evaluateJavascript("window.secretaryCommand&&window.secretaryCommand($json)", null)
    }

    private val poll = object : Runnable {
        override fun run() {
            val w = web ?: return
            w.evaluateJavascript(READ) { raw ->
                // The answer is a JSON string that holds JSON.
                val state = (JSONTokener(raw ?: "null").nextValue() as? String)?.let { JSONTokener(it).nextValue() } as? JSONObject
                if (web === w && state != null) {
                    when (state.optInt("state")) {
                        PLAYING -> awake.playing()
                        PAUSED, BUFFERING -> awake.paused()
                        else -> awake.off()
                    }
                    send(JSONObject().put("t", "ytpage").put("state", state))
                }
            }
            main.postDelayed(this, POLL_MS)
        }
    }

    /** Another app took the screen: the video stops there, and stays paused when Secretary is back. */
    fun hide() {
        val w = web ?: return
        command("{yt:1,op:'pause'}")
        main.removeCallbacks(poll)
        awake.off()
        w.onPause()
    }

    fun show() {
        val w = web ?: return
        w.onResume()
        if (loaded) main.post(poll)
    }

    fun close() {
        main.removeCallbacks(poll)
        waiting.clear()
        loaded = false
        val w = web ?: return
        web = null
        awake.off()
        root.removeView(w)
        w.destroy()
    }
}
