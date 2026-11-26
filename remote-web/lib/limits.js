// Sliding-window rate limits, kept in Redis sorted sets (one member per send, scored by time).

import { randomBytes } from 'node:crypto';
import { HttpError } from './http.js';
import { command, transaction } from './store.js';

function envInt(name, fallback, min, max) {
  const value = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

/** Limits per kind of send. Change them with env vars; no code change needed. */
export function limitFor(kind) {
  switch (kind) {
    case 'alarm':
      return { limit: envInt('ALARM_LIMIT', 3, 1, 100), windowMinutes: envInt('ALARM_WINDOW_MINUTES', 10, 1, 1440) };
    case 'nudge':
      return { limit: envInt('NUDGE_LIMIT', 10, 1, 100), windowMinutes: envInt('NUDGE_WINDOW_MINUTES', 10, 1, 1440) };
    case 'test':
      return { limit: 5, windowMinutes: 10 };
    default:
      throw new Error(`Unknown limit ${kind}`);
  }
}

function describe(kind, count, oldestScore, now) {
  const { limit, windowMinutes } = limitFor(kind);
  const windowMs = windowMinutes * 60_000;
  const remaining = Math.max(0, limit - count);
  const oldest = Number(oldestScore);
  const resetInSeconds = count > 0 && Number.isFinite(oldest) ? Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)) : 0;
  return { limit, windowMinutes, remaining, resetInSeconds };
}

/**
 * Records one send of [kind], or throws 429 if the window is full. Adding first and counting in the
 * same transaction means two sends at the same instant can't both squeeze into the last slot.
 * Returns the limit status and a `release()` to give the slot back if the send then fails.
 */
export async function take(kind, now = Date.now()) {
  const { windowMinutes } = limitFor(kind);
  const windowMs = windowMinutes * 60_000;
  const key = `rl:${kind}`;
  const member = `${now}-${randomBytes(4).toString('hex')}`;
  const [, , count, oldest] = await transaction(
    ['ZREMRANGEBYSCORE', key, '-inf', now - windowMs],
    ['ZADD', key, now, member],
    ['ZCARD', key],
    ['ZRANGE', key, 0, 0, 'WITHSCORES'],
    ['PEXPIRE', key, windowMs],
  );
  const status = describe(kind, Number(count), oldest?.[1], now);
  const release = () => command('ZREM', key, member);
  if (Number(count) > status.limit) {
    await release();
    const minutes = status.windowMinutes;
    throw new HttpError(429, `Rate limit hit: at most ${status.limit} ${kind}s per ${minutes} minutes. Try again in ${formatWait(status.resetInSeconds)}.`, {
      limits: { [kind]: { ...status, remaining: 0 } },
      retryAfterSeconds: status.resetInSeconds,
    });
  }
  return { status, release };
}

/** Current status without using up a slot. */
export async function peek(kind, now = Date.now()) {
  const { windowMinutes } = limitFor(kind);
  const key = `rl:${kind}`;
  const [, count, oldest] = await transaction(
    ['ZREMRANGEBYSCORE', key, '-inf', now - windowMinutes * 60_000],
    ['ZCARD', key],
    ['ZRANGE', key, 0, 0, 'WITHSCORES'],
  );
  return describe(kind, Number(count), oldest?.[1], now);
}

function formatWait(seconds) {
  if (seconds < 60) return `${seconds} seconds`;
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}
