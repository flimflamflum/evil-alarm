package com.evilalarm.app.data

/**
 * When blocked apps are locked: from [from] until [until], both epoch millis. An alarm's block starts
 * a grace period after it rings, so [from] can still be ahead.
 */
data class BlockWindow(val from: Long = 0L, val until: Long = 0L) {
    fun isActive(now: Long): Boolean = now >= from && now < until

    /** Set, but still in its grace period. */
    fun isPending(now: Long): Boolean = now < from && from < until

    companion object {
        val NONE = BlockWindow()
    }
}
