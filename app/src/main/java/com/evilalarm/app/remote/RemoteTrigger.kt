package com.evilalarm.app.remote

import android.content.Intent

enum class RemoteKind(val wire: String) {
    NUDGE("nudge"),
    ALARM("alarm"),
}

/** One nudge or alarm sent from the trusted person's web page, as it arrives in the push message. */
data class RemoteTrigger(
    /** Server-generated id, used to acknowledge it back to the sender page. */
    val id: String,
    val kind: RemoteKind,
    val from: String,
    val message: String,
    /** When the server sent it, in epoch millis. */
    val sentAt: Long,
) {
    fun putInto(intent: Intent): Intent = intent
        .putExtra(EXTRA_ID, id)
        .putExtra(EXTRA_KIND, kind.wire)
        .putExtra(EXTRA_FROM, from)
        .putExtra(EXTRA_MESSAGE, message)
        .putExtra(EXTRA_SENT_AT, sentAt)

    companion object {
        const val MAX_FROM = 40
        const val MAX_MESSAGE = 200

        /** Id for "Try a remote alarm" on the phone itself; never acknowledged to the server. */
        val LOCAL_TEST_ID = "0".repeat(16)
        private val ID_PATTERN = Regex("^[a-f0-9]{16,64}$")

        private const val EXTRA_ID = "remote_id"
        private const val EXTRA_KIND = "remote_kind"
        private const val EXTRA_FROM = "remote_from"
        private const val EXTRA_MESSAGE = "remote_message"
        private const val EXTRA_SENT_AT = "remote_sent_at"

        /**
         * Parses the push message's data. Only our server can push to this phone, but the text
         * still started life in a web form, so it's checked and trimmed again here.
         */
        fun fromData(data: Map<String, String>, sentAt: Long): RemoteTrigger? = build(
            id = data["id"],
            kind = data["type"],
            from = data["from"],
            message = data["msg"],
            sentAt = sentAt,
        )

        fun fromIntent(intent: Intent): RemoteTrigger? = build(
            id = intent.getStringExtra(EXTRA_ID),
            kind = intent.getStringExtra(EXTRA_KIND),
            from = intent.getStringExtra(EXTRA_FROM),
            message = intent.getStringExtra(EXTRA_MESSAGE),
            sentAt = intent.getLongExtra(EXTRA_SENT_AT, 0),
        )

        private fun build(id: String?, kind: String?, from: String?, message: String?, sentAt: Long): RemoteTrigger? {
            val parsedKind = RemoteKind.entries.find { it.wire == kind } ?: return null
            if (id == null || !ID_PATTERN.matches(id)) return null
            return RemoteTrigger(
                id = id,
                kind = parsedKind,
                from = clean(from, MAX_FROM, allowNewlines = false).ifBlank { "Someone" },
                message = clean(message, MAX_MESSAGE, allowNewlines = true),
                sentAt = sentAt,
            )
        }

        /** Drops control characters and cuts to [max] characters without splitting an emoji. */
        fun clean(text: String?, max: Int, allowNewlines: Boolean): String {
            val codePoints = text.orEmpty().codePoints()
                .filter { cp -> !Character.isISOControl(cp) || (allowNewlines && cp == '\n'.code) }
                .limit(max.toLong())
                .toArray()
            return String(codePoints, 0, codePoints.size).trim()
        }
    }
}
