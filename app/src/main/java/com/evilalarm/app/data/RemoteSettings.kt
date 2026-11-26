package com.evilalarm.app.data

import android.content.Context
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import java.time.LocalTime

/** Settings for letting one trusted person nudge you or set off an alarm from a web page. */
data class RemoteSettings(
    /** Master switch: when off, incoming nudges and alarms are dropped. */
    val enabled: Boolean = false,
    /** Base URL of the Vercel deployment, e.g. https://evil-alarm-remote.vercel.app */
    val serverUrl: String = "",
    /** Proves to the server that registrations and acknowledgements come from this phone. */
    val deviceSecret: String = "",
    /** When this phone last registered its push token with the server; 0 if it never has. */
    val registeredAt: Long = 0,
    /** During quiet hours remote alarms arrive as nudges instead. */
    val quietHours: Boolean = false,
    val quietFromMinutes: Int = 23 * 60,
    val quietToMinutes: Int = 7 * 60,
) {
    val isConfigured: Boolean get() = serverUrl.isNotBlank() && deviceSecret.isNotBlank()

    fun inQuietHours(now: LocalTime): Boolean {
        if (!quietHours || quietFromMinutes == quietToMinutes) return false
        val minute = now.hour * 60 + now.minute
        return if (quietFromMinutes < quietToMinutes) {
            minute in quietFromMinutes until quietToMinutes
        } else {
            // Wraps past midnight, e.g. 23:00–07:00.
            minute >= quietFromMinutes || minute < quietToMinutes
        }
    }
}

/**
 * Kept in its own DataStore file so the backup rules can leave it out: the device secret
 * shouldn't end up in a cloud backup.
 */
private val Context.remoteStore by preferencesDataStore(name = "remote_trigger")

class RemoteRepository(context: Context) {
    private val store = context.applicationContext.remoteStore

    val settings: Flow<RemoteSettings> = store.data.map(::decode)

    suspend fun current(): RemoteSettings = settings.first()

    suspend fun update(transform: (RemoteSettings) -> RemoteSettings) {
        store.edit { prefs ->
            val next = transform(decode(prefs))
            prefs[ENABLED] = next.enabled
            prefs[SERVER_URL] = next.serverUrl
            prefs[DEVICE_SECRET] = next.deviceSecret
            prefs[REGISTERED_AT] = next.registeredAt
            prefs[QUIET_HOURS] = next.quietHours
            prefs[QUIET_FROM] = next.quietFromMinutes
            prefs[QUIET_TO] = next.quietToMinutes
        }
    }

    private fun decode(prefs: Preferences): RemoteSettings {
        val defaults = RemoteSettings()
        return RemoteSettings(
            enabled = prefs[ENABLED] ?: defaults.enabled,
            serverUrl = prefs[SERVER_URL] ?: defaults.serverUrl,
            deviceSecret = prefs[DEVICE_SECRET] ?: defaults.deviceSecret,
            registeredAt = prefs[REGISTERED_AT] ?: defaults.registeredAt,
            quietHours = prefs[QUIET_HOURS] ?: defaults.quietHours,
            quietFromMinutes = prefs[QUIET_FROM] ?: defaults.quietFromMinutes,
            quietToMinutes = prefs[QUIET_TO] ?: defaults.quietToMinutes,
        )
    }

    private companion object {
        val ENABLED = booleanPreferencesKey("enabled")
        val SERVER_URL = stringPreferencesKey("server_url")
        val DEVICE_SECRET = stringPreferencesKey("device_secret")
        val REGISTERED_AT = longPreferencesKey("registered_at")
        val QUIET_HOURS = booleanPreferencesKey("quiet_hours")
        val QUIET_FROM = intPreferencesKey("quiet_from")
        val QUIET_TO = intPreferencesKey("quiet_to")
    }
}
