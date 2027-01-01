package tv.secretary.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.KeyEvent
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.inputmethod.InputMethodManager
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONArray
import org.json.JSONObject
import kotlin.concurrent.thread

private const val PAGE = "file:///android_asset/index.html"
private const val TAG = "Secretary"

/**
 * Secretary's page in a WebView, over the video (docs/android.md). The page is the same build as on Samsung TVs; what it
 * asks of the device goes through `SecretaryAndroid.post`, and answers and events come back to `__secretaryAndroid`
 * (tv-kit/src/android.ts).
 */
class MainActivity : Activity() {
    private lateinit var root: FrameLayout
    private lateinit var surface: SurfaceView
    private lateinit var web: WebView
    private lateinit var player: Player
    private lateinit var youtube: YoutubeView
    private lateinit var buttons: Buttons
    private lateinit var updates: Updates
    private lateinit var speech: Speech
    private var typing = false
    private var visible = false
    /** The page's process was killed while another app was in front: the page starts again when Secretary is back. */
    private var gone = false

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        surface = SurfaceView(this).apply { visibility = View.GONE }
        root.addView(surface, FrameLayout.LayoutParams(MATCH, MATCH))
        buttons = Buttons(this) { code ->
            key("keydown", code)
            key("keyup", code)
        }
        val awake = Awake(this, Handler(Looper.getMainLooper()))
        player = Player(this, root, surface, buttons, awake) { send(it) }
        youtube = YoutubeView(this, root, awake) { send(it) }
        updates = Updates(this) { send(it) }
        speech = Speech(this) { send(it) }
        addWeb()
        setContentView(root)
        window.insetsController?.apply {
            hide(WindowInsets.Type.systemBars())
            systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
        // The TV keyboard hid by itself (its own Back or Done): the page ends its typing session.
        root.setOnApplyWindowInsetsListener { v, insets ->
            val open = insets.isVisible(WindowInsets.Type.ime())
            if (typing && !open) send(JSONObject().put("t", "keyboard").put("open", false))
            typing = open
            v.onApplyWindowInsets(insets)
        }
    }

    // The page is Secretary's own, from the package. File access is what lets it read from any host, as a Tizen widget
    // does; nothing else is ever loaded in this WebView (shouldOverrideUrlLoading), in a frame neither: the bridge would be
    // open to it. YouTube's player has a WebView of its own (YoutubeView.kt).
    @Suppress("DEPRECATION", "SetJavaScriptEnabled")
    private fun addWeb() {
        web = WebView(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = true
                allowFileAccessFromFileURLs = true
                allowUniversalAccessFromFileURLs = true
                mediaPlaybackRequiresUserGesture = false
                mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                useWideViewPort = true
                loadWithOverviewMode = true
                textZoom = 100
                setSupportZoom(false)
            }
            webViewClient = Client()
            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                    if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) Log.w(TAG, "${m.message()} (${m.lineNumber()})")
                    return true
                }
            }
            addJavascriptInterface(Host(), "SecretaryAndroid")
        }
        WebView.setWebContentsDebuggingEnabled(true)
        root.addView(web, FrameLayout.LayoutParams(MATCH, MATCH))
        web.loadUrl(PAGE)
        web.requestFocus()
    }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.url.toString() != PAGE

        // The page's process was killed, for memory most likely: start it again instead of closing the app. Behind another
        // app that waits, or it would take back the memory that app just needed.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            Log.w(TAG, "page process gone, crashed=${detail.didCrash()}")
            player.close()
            youtube.close()
            root.removeView(view)
            view.destroy()
            typing = false
            if (detail.didCrash()) HomeState.pageCrashed(this@MainActivity)
            if (visible) addWeb() else gone = true
            return true
        }
    }

    fun send(event: JSONObject) {
        runOnUiThread {
            if (!isDestroyed && !gone) web.evaluateJavascript("window.__secretaryAndroid&&window.__secretaryAndroid($event)", null)
        }
    }

    /** What the page can call. These run on a WebView thread, so everything that touches a view moves to the UI's. */
    private inner class Host {
        @JavascriptInterface
        fun info(): String = Device.info(this@MainActivity)
            .put("home", HomeState.on(this@MainActivity))
            .put("homeStuck", HomeState.stuck(this@MainActivity))
            .put("watching", WatchNext.allowed(this@MainActivity))
            .put("speech", Speech.there(this@MainActivity))
            .put("micButton", MicButton.may(this@MainActivity))
            .toString()

        @JavascriptInterface
        fun post(message: String) {
            val m = JSONObject(message)
            runOnUiThread { if (!isDestroyed) handle(m) }
        }
    }

    private fun handle(m: JSONObject) {
        when (m.getString("m")) {
            "player" -> player.handle(m)
            "ytpage" -> youtube.handle(m)
            "keyboard" -> keyboard(m.getBoolean("open"))
            "exit" -> finishAndRemoveTask()
            "apps" -> thread { reply(m) { Apps.list(this) } }
            "launch" -> reply(m) { JSONArray().also { open(Apps.intent(this, m.getString("app"))) } }
            "settings" -> reply(m) { JSONArray().also { open(Intent(Settings.ACTION_SETTINGS)) } }
            "details" -> reply(m) { JSONArray().also { open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", m.getString("app"), null))) } }
            // Where the Home button is switched on and off (HomeService).
            "accessibility" -> thread {
                reply(m) {
                    // The switch of the other name is there a second or so later.
                    if (HomeState.stuck(this)) HomeState.swap(this, 5_000)
                    JSONArray().also { open(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
                }
            }
            "watching" -> thread { reply(m) { WatchNext.list(this) } }
            "resume" -> reply(m) { JSONArray().also { open(WatchNext.intent(m.getString("key"))) } }
            "allow-watching" -> requestPermissions(arrayOf(WatchNext.PERMISSION), 1)
            "saver" -> Screensaver.save(this, m.getJSONArray("items"))
            "update" -> updates.install(m)
            "speech" -> speech.handle(m)
            "kids" -> HomeState.setKids(this, m.getBoolean("on"))
            "youtube" -> reply(m) {
                val uri = Uri.Builder().scheme("https").authority("www.youtube.com").path("watch").appendQueryParameter("v", m.getString("video")).build()
                JSONArray().also { open(Intent(Intent.ACTION_VIEW, uri).setPackage(m.getString("app"))) }
            }
        }
    }

    private fun open(intent: Intent) = startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

    private fun reply(m: JSONObject, work: () -> JSONArray) {
        val out = JSONObject().put("t", "reply").put("id", m.getInt("id"))
        try {
            out.put("value", work())
        } catch (e: Exception) {
            out.put("error", e.message ?: e.javaClass.simpleName)
        }
        send(out)
    }

    private fun keyboard(open: Boolean) {
        val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        if (open) {
            // Asking for a focus it already has would blur the page's field, and end the typing.
            if (!web.hasFocus()) web.requestFocus()
            imm.showSoftInput(web, 0)
        } else imm.hideSoftInputFromWindow(web.windowToken, 0)
    }

    // Every key of the remote is sent with the code a Samsung remote uses, which the page already knows (tv-kit/src/keys.ts,
    // use-keys.ts). The WebView would pass arrows and OK on by itself, but it loses `repeat` on a held OK, and with it the
    // long-press menus. While the TV keyboard is open the keys are its own.
    override fun dispatchKeyEvent(e: KeyEvent): Boolean {
        val code = KEYS[e.keyCode] ?: return super.dispatchKeyEvent(e)
        if (typing) return super.dispatchKeyEvent(e)
        val type = when (e.action) {
            KeyEvent.ACTION_DOWN -> "keydown"
            KeyEvent.ACTION_UP -> "keyup"
            else -> return true
        }
        key(type, code, e.repeatCount > 0)
        return true
    }

    private fun key(type: String, code: Int, repeat: Boolean = false) = if (gone) Unit else web.evaluateJavascript(
        "(document.activeElement||document.body||window).dispatchEvent(new KeyboardEvent('$type'," +
            "{key:'${NAMES[code] ?: ""}',keyCode:$code,which:$code,repeat:$repeat,bubbles:true,cancelable:true}))",
        null,
    )

    override fun onRequestPermissionsResult(code: Int, asked: Array<out String>, results: IntArray) {
        if (code == Speech.ASK) speech.allowed(results.firstOrNull() == PackageManager.PERMISSION_GRANTED)
        else send(JSONObject().put("t", "watching"))
    }

    /** The remote's microphone button (MicButton.kt), under the name a Samsung remote's has. */
    fun mic() {
        key("keydown", MIC)
        key("keyup", MIC)
    }

    // Home was pressed (HomeService): from another app, or from a film or a title page here.
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.action == HOME) send(JSONObject().put("t", "home"))
    }

    override fun onStart() {
        super.onStart()
        visible = true
        front = this
        if (gone) {
            gone = false
            addWeb()
        } else web.onResume()
        player.show()
        youtube.show()
    }

    // Not onStart: a TV's settings are a panel over the app, which never stops behind them.
    override fun onResume() {
        super.onResume()
        MicButton.take(this)
        HomeRepair.check(this)
        updates.show()
    }

    override fun onStop() {
        visible = false
        front = null
        speech.close()
        MicButton.giveBack(this)
        player.hide()
        youtube.hide()
        if (!gone) web.onPause()
        super.onStop()
    }

    override fun onDestroy() {
        player.close()
        youtube.close()
        buttons.release()
        updates.close()
        if (!gone) {
            root.removeView(web)
            web.destroy()
        }
        super.onDestroy()
    }

    companion object {
        const val HOME = "tv.secretary.app.HOME"
        private const val MIC = 10225

        /** Secretary while it is on the screen, for the microphone button. */
        var front: MainActivity? = null
            private set
        private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
        private val NAMES = mapOf(37 to "ArrowLeft", 38 to "ArrowUp", 39 to "ArrowRight", 40 to "ArrowDown", 13 to "Enter")
        private val KEYS = mapOf(
            KeyEvent.KEYCODE_DPAD_LEFT to 37,
            KeyEvent.KEYCODE_DPAD_UP to 38,
            KeyEvent.KEYCODE_DPAD_RIGHT to 39,
            KeyEvent.KEYCODE_DPAD_DOWN to 40,
            KeyEvent.KEYCODE_DPAD_CENTER to 13,
            KeyEvent.KEYCODE_ENTER to 13,
            KeyEvent.KEYCODE_NUMPAD_ENTER to 13,
            KeyEvent.KEYCODE_BUTTON_A to 13,
            KeyEvent.KEYCODE_BACK to 10009,
            KeyEvent.KEYCODE_ESCAPE to 10009,
            KeyEvent.KEYCODE_BUTTON_B to 10009,
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE to 10252,
            KeyEvent.KEYCODE_MEDIA_PLAY to 415,
            KeyEvent.KEYCODE_MEDIA_PAUSE to 19,
            KeyEvent.KEYCODE_MEDIA_STOP to 413,
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD to 417,
            KeyEvent.KEYCODE_MEDIA_REWIND to 412,
            KeyEvent.KEYCODE_CHANNEL_UP to 427,
            KeyEvent.KEYCODE_CHANNEL_DOWN to 428,
            KeyEvent.KEYCODE_SEARCH to 405,
            KeyEvent.KEYCODE_PROG_RED to 403,
            KeyEvent.KEYCODE_PROG_GREEN to 404,
            KeyEvent.KEYCODE_PROG_BLUE to 406,
            KeyEvent.KEYCODE_INFO to 457,
            KeyEvent.KEYCODE_MENU to 457,
        )
    }
}
