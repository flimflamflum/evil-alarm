package com.evilalarm.app.remote

import android.util.Log
import com.evilalarm.app.alarm.AlarmScheduler
import com.evilalarm.app.alarm.AlarmService
import com.evilalarm.app.remoteRepository
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.runBlocking
import java.text.DateFormat
import java.time.LocalTime
import java.util.Date

/**
 * Receives the server's high-priority data messages. Firebase calls these on a background thread
 * and gives us a few seconds, so blocking for settings and the acknowledgement is fine.
 */
class RemoteFcmService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        val trigger = RemoteTrigger.fromData(message.data, message.sentTime)
        if (trigger == null) {
            Log.w(TAG, "Ignoring a push message that isn't a remote trigger")
            return
        }
        val settings = runBlocking { remoteRepository.current() }
        val state = if (!settings.enabled) AckState.OFF else deliver(trigger, settings.inQuietHours(LocalTime.now()))
        if (settings.isConfigured) RemoteClient.ack(settings, trigger.id, state)
    }

    private fun deliver(trigger: RemoteTrigger, quiet: Boolean): AckState {
        if (trigger.kind == RemoteKind.NUDGE) return nudge(trigger, note = null, ok = AckState.RECEIVED)

        val ageMillis = System.currentTimeMillis() - trigger.sentAt
        if (trigger.sentAt > 0 && ageMillis > STALE_ALARM_MILLIS) {
            val sentAt = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(trigger.sentAt))
            return nudge(trigger, note = "Sent at $sentAt, arrived late", ok = AckState.DOWNGRADED)
        }
        if (quiet) return nudge(trigger, note = "Quiet hours: not ringing", ok = AckState.DOWNGRADED)

        try {
            AlarmService.ringRemote(this, trigger)
            return AckState.RECEIVED
        } catch (e: IllegalStateException) {
            // ForegroundServiceStartNotAllowedException: Android didn't treat this push as high
            // priority (e.g. the app is in the Restricted battery bucket). An alarm clock can still ring.
            Log.w(TAG, "Couldn't start the ringing service from the push; using an alarm clock", e)
        }
        if (AlarmScheduler.scheduleRemote(this, trigger)) return AckState.RECEIVED
        return nudge(trigger, note = "Couldn't ring: allow exact alarms", ok = AckState.DOWNGRADED)
    }

    private fun nudge(trigger: RemoteTrigger, note: String?, ok: AckState): AckState =
        if (RemoteNudge.show(this, trigger, note)) ok else AckState.BLOCKED

    override fun onNewToken(token: String) {
        // Tokens change now and then (app data cleared, restored phone…). Keep the server current.
        val settings = runBlocking { remoteRepository.current() }
        if (!settings.isConfigured || settings.registeredAt == 0L) return
        val outcome = RemoteClient.register(settings, token)
        if (outcome.ok) runBlocking { remoteRepository.update { it.copy(registeredAt = System.currentTimeMillis()) } }
        else Log.w(TAG, "Couldn't re-register the new push token: ${outcome.message}")
    }

    private companion object {
        const val TAG = "RemoteFcmService"

        /** An alarm this late (the phone was off or offline) would just be confusing; show it instead. */
        const val STALE_ALARM_MILLIS = 10 * 60_000L
    }
}
