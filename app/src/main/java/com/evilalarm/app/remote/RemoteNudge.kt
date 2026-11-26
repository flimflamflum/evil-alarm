package com.evilalarm.app.remote

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.evilalarm.app.R
import com.evilalarm.app.alarm.Notifications
import com.evilalarm.app.ui.MainActivity

/** The "attention" notification for nudges, and for alarms held back by quiet hours. */
object RemoteNudge {
    private const val ACTION_SEEN = "com.evilalarm.app.action.REMOTE_SEEN"
    private const val EXTRA_ID = "id"
    private const val EXTRA_NOTIFICATION_ID = "notification_id"

    /** Shows the nudge. Returns false if notifications are switched off for the app. */
    fun show(context: Context, trigger: RemoteTrigger, note: String? = null): Boolean {
        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled()) return false
        val notificationId = NOTIFICATION_ID_BASE + (trigger.id.hashCode() and 0xFFFF)

        val open = PendingIntent.getActivity(
            context,
            notificationId,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val seen = PendingIntent.getBroadcast(
            context,
            notificationId,
            Intent(context, RemoteActionReceiver::class.java)
                .setAction(ACTION_SEEN)
                .putExtra(EXTRA_ID, trigger.id)
                .putExtra(EXTRA_NOTIFICATION_ID, notificationId),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val title = when (trigger.kind) {
            RemoteKind.ALARM -> "Alarm from ${trigger.from}"
            RemoteKind.NUDGE -> "${trigger.from} needs you"
        }
        val text = trigger.message.ifBlank { "Check your phone." }
        val notification = NotificationCompat.Builder(context, Notifications.CHANNEL_REMOTE_NUDGE)
            .setSmallIcon(R.drawable.ic_stat_alarm)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setSubText(note)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            // For Android 7 and older, where the channel doesn't hold these.
            .setVibrate(Notifications.NUDGE_VIBRATION)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(open)
            .setAutoCancel(true)
            .addAction(0, "Seen", seen)
            .setWhen(trigger.sentAt.takeIf { it > 0 } ?: System.currentTimeMillis())
            .setShowWhen(true)
            .build()
        return try {
            manager.notify(notificationId, notification)
            true
        } catch (e: SecurityException) {
            false
        }
    }

    internal fun onSeen(context: Context, intent: Intent) {
        NotificationManagerCompat.from(context).cancel(intent.getIntExtra(EXTRA_NOTIFICATION_ID, 0))
        val id = intent.getStringExtra(EXTRA_ID) ?: return
        RemoteClient.ackLater(context, id, AckState.SEEN)
    }

    internal fun handles(intent: Intent) = intent.action == ACTION_SEEN

    private const val NOTIFICATION_ID_BASE = 100_000
}

class RemoteActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (RemoteNudge.handles(intent)) RemoteNudge.onSeen(context, intent)
    }
}
