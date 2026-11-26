package com.evilalarm.app.ui

import android.app.TimePickerDialog
import android.text.format.DateFormat
import android.widget.Toast
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.evilalarm.app.alarm.AlarmScheduler
import com.evilalarm.app.data.RemoteSettings
import com.evilalarm.app.remote.RemoteClient
import com.evilalarm.app.remote.RemoteKind
import com.evilalarm.app.remote.RemoteTrigger
import com.evilalarm.app.remoteRepository
import com.evilalarm.app.ui.theme.Glass
import com.evilalarm.app.ui.theme.GlassButton
import com.evilalarm.app.ui.theme.GlassCard
import com.evilalarm.app.ui.theme.GlassSwitch
import com.evilalarm.app.ui.theme.ScreenHeader
import com.evilalarm.app.ui.theme.SectionTitle
import com.evilalarm.app.ui.theme.glassTextFieldColors
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant

/** Lets one trusted person nudge you, or set off an alarm, from the remote-web sender page. */
@Composable
fun RemoteTriggerScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val repository = context.remoteRepository
    val saved by repository.settings.collectAsStateWithLifecycle(initialValue = null)
    val settings = saved ?: return
    val scope = rememberCoroutineScope()
    val firebaseReady = remember { RemoteClient.isFirebaseReady(context) }

    var serverUrl by remember { mutableStateOf("") }
    var deviceSecret by remember { mutableStateOf("") }
    var showSecret by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<RemoteClient.Outcome?>(null) }
    // Fill the fields once from what's saved; after that they're the user's to edit.
    LaunchedEffect(Unit) {
        serverUrl = settings.serverUrl
        deviceSecret = settings.deviceSecret
    }

    fun update(transform: (RemoteSettings) -> RemoteSettings) {
        scope.launch { repository.update(transform) }
    }

    fun run(action: suspend () -> RemoteClient.Outcome) {
        if (busy) return
        busy = true
        result = null
        scope.launch {
            result = action()
            busy = false
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .systemBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        ScreenHeader("Remote trigger", onBack)

        if (!firebaseReady) {
            GlassCard(Modifier.fillMaxWidth()) {
                Text("Firebase isn't set up", color = Glass.Danger, fontSize = 16.sp)
                Text(
                    "This build has no Firebase config, so it can't receive anything. Put your google-services.json " +
                        "in the app/ folder and rebuild. The README explains how to get one.",
                    color = Glass.TextSecondary,
                    fontSize = 13.sp,
                )
            }
        }

        GlassCard(Modifier.fillMaxWidth()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Remote trigger", color = Glass.TextPrimary, fontSize = 16.sp)
                    Text(
                        "Let one person you trust send you a nudge or set off an alarm from a web page. " +
                            "When this is off, anything they send is ignored and their page says so.",
                        color = Glass.TextSecondary,
                        fontSize = 13.sp,
                    )
                }
                Spacer(Modifier.width(12.dp))
                GlassSwitch(settings.enabled, onCheckedChange = { on -> update { it.copy(enabled = on) } })
            }
        }

        Column {
            SectionTitle("Your server")
            GlassCard(Modifier.fillMaxWidth(), contentPadding = PaddingValues(16.dp)) {
                OutlinedTextField(
                    value = serverUrl,
                    onValueChange = { serverUrl = it.take(200) },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Server URL") },
                    placeholder = { Text("https://your-project.vercel.app") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                    shape = RoundedCornerShape(16.dp),
                    colors = glassTextFieldColors(),
                )
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = deviceSecret,
                    onValueChange = { deviceSecret = it.trim().take(200) },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Device secret") },
                    singleLine = true,
                    visualTransformation = if (showSecret) VisualTransformation.None else PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
                    shape = RoundedCornerShape(16.dp),
                    colors = glassTextFieldColors(),
                    trailingIcon = {
                        Text(
                            if (showSecret) "Hide" else "Show",
                            color = Glass.Pink,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier
                                .clip(RoundedCornerShape(50))
                                .clickable { showSecret = !showSecret }
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                        )
                    },
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    "Use the device secret that npm run secrets printed (the server only keeps its hash). " +
                        "It's just for this phone: the person sending you alarms gets a different passphrase.",
                    color = Glass.TextFaint,
                    fontSize = 12.sp,
                    modifier = Modifier.padding(horizontal = 4.dp),
                )
                Spacer(Modifier.height(16.dp))
                GlassButton(
                    if (busy) "Working…" else "Register this phone",
                    accent = true,
                    enabled = !busy && firebaseReady,
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        val url = RemoteClient.normalizeServerUrl(serverUrl)
                        when {
                            url == null -> result = RemoteClient.Outcome(false, "The server URL has to start with https://")
                            deviceSecret.length < 16 -> result = RemoteClient.Outcome(false, "That device secret is too short.")
                            else -> run {
                                repository.update { it.copy(serverUrl = url, deviceSecret = deviceSecret) }
                                serverUrl = url
                                RemoteClient.registerThisPhone(context)
                            }
                        }
                    },
                )
                Spacer(Modifier.height(10.dp))
                GlassButton(
                    "Send a test nudge through the server",
                    enabled = !busy && settings.registeredAt > 0,
                    modifier = Modifier.fillMaxWidth(),
                    onClick = { run { RemoteClient.sendTestNudge(context) } },
                )
                Spacer(Modifier.height(12.dp))
                val status = result
                Text(
                    when {
                        status != null -> status.message
                        settings.registeredAt > 0 -> "Registered ${ago(settings.registeredAt)}."
                        else -> "Not registered yet."
                    },
                    color = when {
                        status?.ok == false -> Glass.Danger
                        status?.ok == true || settings.registeredAt > 0 -> Glass.Success
                        else -> Glass.TextSecondary
                    },
                    fontSize = 13.sp,
                    modifier = Modifier.padding(horizontal = 4.dp),
                )
            }
        }

        Column {
            SectionTitle("Quiet hours")
            GlassCard(Modifier.fillMaxWidth()) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Hold back alarms", color = Glass.TextPrimary, fontSize = 16.sp)
                        Text(
                            "During these hours, remote alarms arrive as a nudge instead of ringing.",
                            color = Glass.TextSecondary,
                            fontSize = 13.sp,
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    GlassSwitch(settings.quietHours, onCheckedChange = { on -> update { it.copy(quietHours = on) } })
                }
                if (settings.quietHours) {
                    Spacer(Modifier.height(12.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        TimeChip("From", settings.quietFromMinutes, Modifier.weight(1f)) { minutes ->
                            update { it.copy(quietFromMinutes = minutes) }
                        }
                        TimeChip("To", settings.quietToMinutes, Modifier.weight(1f)) { minutes ->
                            update { it.copy(quietToMinutes = minutes) }
                        }
                    }
                }
            }
        }

        Column {
            SectionTitle("Make sure it gets through")
            PermissionsCard(
                onlyMissing = false,
                keys = setOf(
                    RequirementKey.NOTIFICATIONS,
                    RequirementKey.FULL_SCREEN,
                    RequirementKey.EXACT_ALARMS,
                    RequirementKey.BATTERY,
                ),
            )
            Spacer(Modifier.height(8.dp))
            Text(
                "Do Not Disturb: remote alarms ring through it as long as Do Not Disturb lets alarms through, " +
                    "which it does unless you've changed that. Nudges stay quiet during Do Not Disturb.",
                color = Glass.TextFaint,
                fontSize = 12.sp,
                modifier = Modifier.padding(horizontal = 4.dp),
            )
        }

        GlassButton(
            "Try a remote alarm in 10 seconds",
            modifier = Modifier.fillMaxWidth(),
            onClick = {
                val trigger = RemoteTrigger(
                    id = RemoteTrigger.LOCAL_TEST_ID,
                    kind = RemoteKind.ALARM,
                    from = "Test",
                    message = "This is what a remote alarm looks like.",
                    sentAt = System.currentTimeMillis(),
                )
                val scheduled = AlarmScheduler.scheduleRemote(context, trigger, delayMillis = 10_000)
                Toast.makeText(
                    context,
                    if (scheduled) "Rings in 10 seconds. Lock your phone." else "Allow exact alarms first.",
                    Toast.LENGTH_LONG,
                ).show()
            },
        )
        Spacer(Modifier.height(8.dp))
    }
}

@Composable
private fun TimeChip(label: String, minutes: Int, modifier: Modifier = Modifier, onPick: (Int) -> Unit) {
    val context = LocalContext.current
    val is24h = DateFormat.is24HourFormat(context)
    val (time, amPm) = formatTime(minutes / 60, minutes % 60, is24h)
    Column(
        modifier
            .clip(RoundedCornerShape(16.dp))
            .clickable {
                TimePickerDialog(context, { _, hour, minute -> onPick(hour * 60 + minute) }, minutes / 60, minutes % 60, is24h)
                    .show()
            }
            .padding(horizontal = 12.dp, vertical = 8.dp),
    ) {
        Text(label.uppercase(), color = Glass.TextFaint, fontSize = 11.sp, letterSpacing = 1.5.sp)
        Text(listOfNotNull(time, amPm).joinToString(" "), color = Glass.TextPrimary, fontSize = 22.sp)
    }
}

private fun ago(epochMillis: Long): String {
    val minutes = Duration.between(Instant.ofEpochMilli(epochMillis), Instant.now()).toMinutes()
    return when {
        minutes < 1 -> "just now"
        minutes < 60 -> "$minutes min ago"
        minutes < 48 * 60 -> "${minutes / 60} h ago"
        else -> "${minutes / (24 * 60)} days ago"
    }
}
