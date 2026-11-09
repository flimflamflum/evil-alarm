package com.evilalarm.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.evilalarm.app.blocker.Blocker
import com.evilalarm.app.blocker.rememberBlockerEnabled
import com.evilalarm.app.data.AppSettings
import com.evilalarm.app.data.BlockWindow
import com.evilalarm.app.data.BlockerUnlockMethod
import com.evilalarm.app.data.Difficulty
import com.evilalarm.app.math.MathChallenge
import com.evilalarm.app.ui.theme.Glass
import com.evilalarm.app.ui.theme.GlassButton
import com.evilalarm.app.ui.theme.GlassCard
import com.evilalarm.app.ui.theme.GlassSegmented
import com.evilalarm.app.ui.theme.ScreenHeader
import com.evilalarm.app.ui.theme.SectionTitle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.time.LocalDate

@Composable
fun BlockerScreen(
    settings: AppSettings,
    block: BlockWindow,
    lastDailyBlock: LocalDate?,
    onChange: ((AppSettings) -> AppSettings) -> Unit,
    onStartBlock: () -> Unit,
    onEndBlock: () -> Unit,
    onPickApps: () -> Unit,
    onScanCode: () -> Unit,
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    val enabled = rememberBlockerEnabled()
    val now = currentTimeMillis()
    val active = block.isActive(now)
    // Set up by an alarm, but still in its grace period.
    val pending = block.isPending(now)
    var solving by remember { mutableStateOf(false) }
    LaunchedEffect(active || pending) { if (!active && !pending) solving = false }
    val delay = settings.blockDelayMinutes
    val blockedLabels by rememberInstalledLabels(settings.blockedPackages)

    Column(
        Modifier
            .fillMaxSize()
            .systemBarsPadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        ScreenHeader("App blocker", onBack)

        if (!enabled) {
            GlassCard(Modifier.fillMaxWidth()) {
                Text("Turn on the blocker", color = Glass.TextPrimary, fontSize = 18.sp)
                Spacer(Modifier.height(4.dp))
                Text(
                    "Android needs you to switch Evil Alarm on under Accessibility. It's only told which app is open, never what's on your screen.",
                    color = Glass.TextSecondary,
                    fontSize = 13.sp,
                )
                Spacer(Modifier.height(16.dp))
                GlassButton(
                    "Open Accessibility settings",
                    onClick = { context.startActivity(Blocker.accessibilitySettingsIntent()) },
                    accent = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(12.dp))
                Text(
                    "Look for \"Evil Alarm app blocker\" (sometimes under Installed or Downloaded apps). " +
                        "If the switch is greyed out: open Evil Alarm's App info, tap ⋮ → Allow restricted settings, then try again.",
                    color = Glass.TextFaint,
                    fontSize = 12.sp,
                )
            }
        }

        GlassCard(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            if (active) {
                SectionTitle("Blocking now")
                Text(formatCountdown(block.until - now), color = Glass.TextPrimary, fontSize = 56.sp, fontWeight = FontWeight.Thin)
                Spacer(Modifier.height(12.dp))
                if (!solving) {
                    GlassButton(
                        endBlockLabel(settings),
                        onClick = { solving = true },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            } else if (pending) {
                SectionTitle("Apps lock in")
                Text(formatCountdown(block.from - now), color = Glass.TextPrimary, fontSize = 56.sp, fontWeight = FontWeight.Thin)
                Text(
                    "Then they stay locked for ${(block.until - block.from) / 60_000} minutes. Time to get out of bed.",
                    color = Glass.TextSecondary,
                    fontSize = 13.sp,
                )
                Spacer(Modifier.height(12.dp))
                if (!solving) {
                    GlassButton(
                        endBlockLabel(settings, action = "Call the block off"),
                        onClick = { solving = true },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            } else {
                val usedToday = lastDailyBlock == LocalDate.now()
                Text(
                    if (usedToday) "Today's block is done" else "Waiting for your alarm",
                    color = Glass.TextPrimary,
                    fontSize = 18.sp,
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    if (usedToday) {
                        "Tomorrow's first alarm starts the next ${settings.blockMinutes}-minute block."
                    } else {
                        "Your first alarm today locks these apps for ${settings.blockMinutes} minutes, " +
                            if (delay > 0) "$delay minutes after it rings." else "the moment it rings."
                    },
                    color = Glass.TextSecondary,
                    fontSize = 13.sp,
                )
                Spacer(Modifier.height(16.dp))
                GlassButton(
                    "Start a ${settings.blockMinutes}-minute block now",
                    onClick = onStartBlock,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        if ((active || pending) && solving) {
            EndBlockChallenge(
                settings,
                onSolved = {
                    solving = false
                    onEndBlock()
                },
            )
        }

        Column {
            SectionTitle("End a block early by")
            GlassCard(Modifier.fillMaxWidth()) {
                // Changing how a block ends while one is running, or about to, would be an easy way out of it.
                if (!active && !pending) {
                    GlassSegmented(
                        options = BlockerUnlockMethod.entries,
                        selected = settings.blockerUnlock,
                        label = { it.label },
                        onSelect = { method ->
                            // Scanning needs a code first; registering one switches the method over.
                            if (method == BlockerUnlockMethod.QR && settings.blockerCode == null) onScanCode()
                            else onChange { it.copy(blockerUnlock = method) }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    if (settings.blockerUnlock == BlockerUnlockMethod.MATH) {
                        Spacer(Modifier.height(16.dp))
                        Text(
                            "DIFFICULTY",
                            color = Glass.TextFaint,
                            fontSize = 11.sp,
                            letterSpacing = 1.5.sp,
                            modifier = Modifier.padding(start = 4.dp, bottom = 6.dp),
                        )
                        GlassSegmented(
                            options = Difficulty.entries,
                            selected = settings.blockerDifficulty,
                            label = { it.label },
                            onSelect = { difficulty -> onChange { it.copy(blockerDifficulty = difficulty) } },
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    Spacer(Modifier.height(12.dp))
                }
                val exampleDifficulty =
                    if (settings.blockerUnlock == BlockerUnlockMethod.MATH) settings.blockerDifficulty else Difficulty.HARD
                val example = remember(exampleDifficulty) { MathChallenge.question(exampleDifficulty).text }
                Text(
                    when (settings.blockerUnlock) {
                        BlockerUnlockMethod.MATH ->
                            "Solve ${MathChallenge.END_BLOCK_QUESTIONS} problems like  $example  to end a block early."
                        BlockerUnlockMethod.QR ->
                            "Scan your blocker code to end a block early. It has to be a different code from your alarm one, " +
                                "so put it somewhere else out of the way. Can't scan it? Then it's " +
                                "${MathChallenge.END_BLOCK_SCAN_FALLBACK_QUESTIONS} hard problems like  $example ."
                    },
                    color = Glass.TextSecondary,
                    fontSize = 13.sp,
                    modifier = Modifier.padding(horizontal = 4.dp),
                )
                if (active || pending) {
                    Spacer(Modifier.height(8.dp))
                    Text(
                        "Locked until this block ends.",
                        color = Glass.TextFaint,
                        fontSize = 12.sp,
                        modifier = Modifier.padding(horizontal = 4.dp),
                    )
                } else if (settings.blockerUnlock == BlockerUnlockMethod.QR) {
                    Text(
                        "Scan a new code",
                        color = Glass.Pink,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 14.sp,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable(onClick = onScanCode)
                            .padding(horizontal = 4.dp, vertical = 10.dp),
                    )
                }
            }
        }

        Column {
            SectionTitle("Block length")
            GlassCard(Modifier.fillMaxWidth()) {
                GlassSegmented(
                    options = listOf(15, 30, 45, 60),
                    selected = settings.blockMinutes,
                    label = { "$it min" },
                    onSelect = { minutes -> onChange { it.copy(blockMinutes = minutes) } },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        Column {
            SectionTitle("Grace period")
            GlassCard(Modifier.fillMaxWidth()) {
                GlassSegmented(
                    options = listOf(0, 10, 15, 20),
                    selected = delay,
                    label = { if (it == 0) "None" else "$it min" },
                    onSelect = { minutes -> onChange { it.copy(blockDelayMinutes = minutes) } },
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(12.dp))
                Text(
                    if (delay == 0) {
                        "Apps lock the moment your first alarm of the day rings."
                    } else {
                        "After your first alarm of the day rings you get $delay minutes to scroll yourself awake. " +
                            "Then the apps lock, whether or not you've turned the alarm off."
                    },
                    color = Glass.TextSecondary,
                    fontSize = 13.sp,
                    modifier = Modifier.padding(horizontal = 4.dp),
                )
            }
        }

        Column {
            SectionTitle("Blocked apps")
            GlassCard(
                Modifier.fillMaxWidth(),
                contentPadding = PaddingValues(horizontal = 20.dp, vertical = 16.dp),
                onClick = onPickApps,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            when (blockedLabels.size) {
                                0 -> "No apps picked"
                                1 -> "1 app"
                                else -> "${blockedLabels.size} apps"
                            },
                            color = Glass.TextPrimary,
                            fontSize = 16.sp,
                        )
                        if (blockedLabels.isNotEmpty()) {
                            Text(blockedLabels.joinToString(", "), color = Glass.TextSecondary, fontSize = 13.sp, maxLines = 2)
                        }
                    }
                    Spacer(Modifier.width(12.dp))
                    Text("Edit", color = Glass.Pink, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                }
            }
        }
        Spacer(Modifier.height(8.dp))
    }
}

/** Names of the [packages] that are actually installed, sorted. */
@Composable
fun rememberInstalledLabels(packages: Set<String>): State<List<String>> {
    val context = LocalContext.current
    return produceState(initialValue = emptyList(), packages) {
        value = withContext(Dispatchers.IO) {
            packages.mapNotNull { Blocker.installedLabel(context, it) }.sortedBy { it.lowercase() }
        }
    }
}
