package com.evilalarm.app.alarm

import com.evilalarm.app.data.AppSettings
import com.evilalarm.app.remote.RemoteTrigger
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class RingingAlarm(
    val alarmId: Int,
    val label: String,
    /** Settings as of when it started ringing: sound, how to turn it off, snooze length… */
    val settings: AppSettings,
    /** Length of the app block this ring set up, or null if it didn't set one up. */
    val blockMinutes: Int?,
    /** Grace period before that block starts; 0 if the apps locked the moment it rang. */
    val blockStartsInMinutes: Int,
    /** When ringing started, for "how long it took you to get up". */
    val startedAt: Long,
    /** Name and message from the trusted sender, if a remote alarm set this off or joined in. */
    val remote: RemoteTrigger? = null,
) {
    val isTest: Boolean get() = alarmId == AlarmScheduler.TEST_ALARM_ID

    /**
     * Rung only by the remote trigger: same noise and challenge, but no snooze, no app block,
     * no wake-up check and no stats.
     */
    val isRemote: Boolean get() = alarmId == AlarmScheduler.REMOTE_ALARM_ID
}

/** What is ringing right now, shared between [AlarmService] and the ring screen. */
object RingState {
    private val _ringing = MutableStateFlow<RingingAlarm?>(null)
    val ringing: StateFlow<RingingAlarm?> = _ringing.asStateFlow()

    internal fun set(alarm: RingingAlarm?) {
        _ringing.value = alarm
    }
}
