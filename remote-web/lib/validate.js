// Input checks. Everything from a client is treated as hostile until it passes these.

import { HttpError } from './http.js';

export const MAX_FROM = 40;
export const MAX_MESSAGE = 200;
export const ACK_STATES = ['received', 'downgraded', 'off', 'blocked', 'seen', 'awake'];

/** Bidi overrides and isolates can make text display reversed or out of order ("Sam" shown as "maS"). */
const isBidiControl = (code) =>
  code === 0x200e || code === 0x200f || code === 0x061c || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);

/** Strips control and bidi-control characters (keeping newlines if asked) and trims. */
function clean(value, allowNewlines) {
  return Array.from(value)
    .filter((ch) => {
      const code = ch.codePointAt(0);
      if (allowNewlines && ch === '\n') return true;
      return !(code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029 || isBidiControl(code));
    })
    .join('')
    .trim();
}

/** Length in characters as a person counts them (an emoji is one), not UTF-16 units. */
function length(text) {
  return Array.from(text).length;
}

export function text(body, field, { max, required, allowNewlines = false, label = field }) {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') {
    if (required) throw new HttpError(400, `${label} is required.`);
    return '';
  }
  if (typeof raw !== 'string') throw new HttpError(400, `${label} must be text.`);
  // Bound the work before cleaning, then check the real limit after.
  if (raw.length > max * 4) throw new HttpError(400, `${label} is too long (max ${max} characters).`);
  const value = clean(raw.replace(/\r\n?/g, '\n'), allowNewlines);
  if (required && !value) throw new HttpError(400, `${label} is required.`);
  if (length(value) > max) throw new HttpError(400, `${label} is too long (max ${max} characters).`);
  return value;
}

export function oneOf(body, field, allowed) {
  const value = body[field];
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new HttpError(400, `${field} must be one of: ${allowed.join(', ')}.`);
  }
  return value;
}

export function triggerId(body, field = 'id') {
  const value = body[field];
  if (typeof value !== 'string' || !/^[a-f0-9]{32}$/.test(value)) throw new HttpError(400, `${field} is not a valid id.`);
  return value;
}

/** FCM registration tokens: long, URL-safe-ish, no spaces. */
export function fcmToken(body) {
  const value = body.token;
  if (typeof value !== 'string' || !/^[A-Za-z0-9:_-]{20,4096}$/.test(value)) {
    throw new HttpError(400, 'token is not a valid push token.');
  }
  return value;
}

/** The name the sender page shows for you, e.g. "Theo is awake". */
export function ownerName() {
  const name = clean(String(process.env.OWNER_NAME || ''), false);
  return name && length(name) <= MAX_FROM ? name : 'They';
}
