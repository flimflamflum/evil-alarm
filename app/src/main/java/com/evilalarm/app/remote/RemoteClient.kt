package com.evilalarm.app.remote

import android.content.Context
import android.util.Log
import com.evilalarm.app.appScope
import com.evilalarm.app.data.RemoteSettings
import com.evilalarm.app.remoteRepository
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** What the phone tells the sender page happened to a nudge or alarm. */
enum class AckState(val wire: String) {
    /** The push arrived and the phone is buzzing or ringing. */
    RECEIVED("received"),
    /** An alarm arrived during quiet hours (or late) and was shown as a notification instead. */
    DOWNGRADED("downgraded"),
    /** Remote trigger is switched off on the phone. */
    OFF("off"),
    /** It arrived, but notifications are switched off for the app, so nothing could be shown. */
    BLOCKED("blocked"),
    /** The nudge's "Seen" button was tapped. */
    SEEN("seen"),
    /** The alarm's challenge was solved. */
    AWAKE("awake"),
}

/** Talks to the remote-web server. Every call proves itself with the device secret. */
object RemoteClient {
    private const val TAG = "RemoteClient"
    private const val TIMEOUT_MS = 10_000
    private val json = Json { ignoreUnknownKeys = true }

    data class Outcome(val ok: Boolean, val message: String)

    fun isFirebaseReady(context: Context): Boolean = FirebaseApp.getApps(context).isNotEmpty()

    /** "https://x.vercel.app/" → "https://x.vercel.app"; null if it isn't an https URL. */
    fun normalizeServerUrl(raw: String): String? {
        val trimmed = raw.trim().trimEnd('/')
        val uri = runCatching { URI(trimmed) }.getOrNull() ?: return null
        if (uri.scheme != "https" || uri.host.isNullOrBlank() || uri.rawQuery != null || uri.rawFragment != null) return null
        return trimmed
    }

    /** Gets this phone's push token and sends it to the server. */
    suspend fun registerThisPhone(context: Context): Outcome {
        if (!isFirebaseReady(context)) {
            return Outcome(false, "Firebase isn't set up in this build. Add app/google-services.json and rebuild.")
        }
        val settings = context.remoteRepository.current()
        if (!settings.isConfigured) return Outcome(false, "Enter the server URL and device secret first.")
        val messaging = FirebaseMessaging.getInstance()
        // Push stays off until you register, so the app doesn't talk to Google for nothing.
        messaging.isAutoInitEnabled = true
        val token = try {
            messaging.fetchToken()
        } catch (e: Exception) {
            Log.w(TAG, "Couldn't get a push token", e)
            return Outcome(false, "Couldn't get a push token. Is Google Play services up to date and the phone online?")
        }
        val outcome = withContext(Dispatchers.IO) { register(settings, token) }
        if (outcome.ok) context.remoteRepository.update { it.copy(registeredAt = System.currentTimeMillis()) }
        return outcome
    }

    /** Blocking: only call off the main thread. */
    fun register(settings: RemoteSettings, token: String): Outcome =
        post(settings, "/api/register", buildJsonObject { put("token", token) })

    /** Asks the server to push a test nudge to this phone, which checks the whole route. */
    suspend fun sendTestNudge(context: Context): Outcome {
        val settings = context.remoteRepository.current()
        if (!settings.isConfigured) return Outcome(false, "Enter the server URL and device secret first.")
        if (settings.registeredAt == 0L) return Outcome(false, "Register this phone first.")
        return withContext(Dispatchers.IO) { post(settings, "/api/test", buildJsonObject { }) }
    }

    /** Blocking: only call off the main thread. */
    fun ack(settings: RemoteSettings, id: String, state: AckState): Outcome =
        post(settings, "/api/ack", buildJsonObject {
            put("id", id)
            put("state", state.wire)
        })

    /** Fire-and-forget acknowledgement from places that can't block, like the ring screen. */
    fun ackLater(context: Context, id: String, state: AckState) {
        if (id == RemoteTrigger.LOCAL_TEST_ID) return
        val app = context.applicationContext
        app.appScope.launch(Dispatchers.IO) {
            val settings = app.remoteRepository.current()
            if (settings.isConfigured) ack(settings, id, state)
        }
    }

    private fun post(settings: RemoteSettings, path: String, body: JsonObject): Outcome {
        val base = normalizeServerUrl(settings.serverUrl)
            ?: return Outcome(false, "The server URL has to start with https://")
        return try {
            val connection = URL(base + path).openConnection() as HttpURLConnection
            try {
                connection.requestMethod = "POST"
                connection.connectTimeout = TIMEOUT_MS
                connection.readTimeout = TIMEOUT_MS
                connection.doOutput = true
                connection.instanceFollowRedirects = false
                connection.setRequestProperty("Content-Type", "application/json")
                connection.setRequestProperty("Authorization", "Bearer ${settings.deviceSecret}")
                connection.outputStream.use { it.write(body.toString().toByteArray()) }
                val code = connection.responseCode
                val text = (if (code in 200..299) connection.inputStream else connection.errorStream)
                    ?.bufferedReader()?.use { it.readText() }.orEmpty()
                val message = runCatching {
                    val obj = json.parseToJsonElement(text) as JsonObject
                    (obj["message"] ?: obj["error"])?.jsonPrimitive?.content
                }.getOrNull()
                when {
                    code in 200..299 -> Outcome(true, message ?: "Done.")
                    else -> Outcome(false, message ?: "The server said HTTP $code.")
                }
            } finally {
                connection.disconnect()
            }
        } catch (e: IOException) {
            Log.w(TAG, "POST $path failed", e)
            Outcome(false, "Couldn't reach the server. Check the URL and your connection.")
        }
    }

    private suspend fun FirebaseMessaging.fetchToken(): String = suspendCancellableCoroutine { cont ->
        token.addOnCompleteListener { task ->
            val result = if (task.isSuccessful) task.result else null
            if (result != null) cont.resume(result)
            else cont.resumeWithException(task.exception ?: IllegalStateException("No token"))
        }
    }
}
