package tv.secretary.app

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import org.json.JSONObject

/**
 * What is said into the remote, as words (docs/android.md, "Mic button"). The device's own speech service listens: it is
 * the one that can open a remote's microphone, it needs no key, and it tells the words while they are spoken.
 * `launcher/src/speech.ts` is the page's side; each listening has a number, so a late answer finds nobody.
 */
class Speech(private val activity: Activity, private val send: (JSONObject) -> Unit) : RecognitionListener {
    private var ears: SpeechRecognizer? = null
    private var id = 0
    /** What was asked for while the viewer is asked about the microphone. */
    private var waiting: JSONObject? = null

    fun handle(m: JSONObject) {
        val of = m.getInt("id")
        when (m.getString("do")) {
            "start" -> start(m)
            "stop" -> if (of == id) ears?.stopListening()
            "cancel" -> if (of == id) release()
        }
    }

    private fun start(m: JSONObject) {
        close()
        id = m.getInt("id")
        if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            waiting = m
            return activity.requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), ASK)
        }
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, m.getString("lang"))
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, activity.packageName)
        try {
            ears = SpeechRecognizer.createSpeechRecognizer(activity).also {
                it.setRecognitionListener(this)
                it.startListening(intent)
            }
        } catch (e: RuntimeException) {
            Log.w(TAG, "speech: ${e.message}")
            end("error") { put("why", "failed") }
        }
    }

    /** The viewer's answer about the microphone. */
    fun allowed(yes: Boolean) {
        val m = waiting ?: return
        waiting = null
        if (yes) start(m) else end("error") { put("why", "refused") }
    }

    /** Secretary leaves the screen, or something else is to be heard: the page's listening ends without words. */
    fun close() {
        if (ears != null || waiting != null) end("over")
    }

    private fun release() {
        waiting = null
        // Its late answers would count as the next listening's.
        ears?.destroy()
        ears = null
    }

    private fun tell(on: String, fields: JSONObject.() -> Unit = {}) = send(JSONObject().put("t", "speech").put("id", id).put("on", on).apply(fields))

    private fun end(on: String, fields: JSONObject.() -> Unit = {}) {
        release()
        tell(on, fields)
    }

    override fun onReadyForSpeech(params: Bundle?) = tell("ready")
    override fun onRmsChanged(rmsdB: Float) = tell("level") { put("db", rmsdB.toDouble()) }
    override fun onPartialResults(partial: Bundle?) = tell("words") { put("text", first(partial)) }
    override fun onResults(results: Bundle?) = end("done") { put("text", first(results)) }

    override fun onError(error: Int) {
        Log.i(TAG, "speech: error $error")
        end("error") {
            put(
                "why",
                when (error) {
                    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "silence"
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "refused"
                    SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER -> "network"
                    else -> "failed"
                },
            )
        }
    }

    override fun onBeginningOfSpeech() {}
    override fun onBufferReceived(buffer: ByteArray?) {}
    override fun onEndOfSpeech() {}
    override fun onEvent(eventType: Int, params: Bundle?) {}

    private fun first(b: Bundle?): String = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()

    companion object {
        /** The number of the question about the microphone. */
        const val ASK = 2
        private const val TAG = "Secretary"

        fun there(context: Context): Boolean = SpeechRecognizer.isRecognitionAvailable(context)
    }
}
