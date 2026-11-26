// Who's allowed to do what:
//  - the sender (your trusted person) proves themselves with a passphrase, checked against
//    SENDER_PASSPHRASE_HASH (scrypt). Change that env var and redeploy to revoke them.
//  - your phone proves itself with the device secret, checked against DEVICE_SECRET_SHA256.
// Neither secret is ever stored in plain text on the server.

import { createHash, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError, bearer, clientIp } from './http.js';
import { command, transaction } from './store.js';

const scrypt = promisify(scryptCallback);

/** Failed attempts allowed per IP before it's locked out for the rest of the window. */
const MAX_FAILURES = 10;
const FAILURE_WINDOW_SECONDS = 15 * 60;
const MAX_SECRET_LENGTH = 512;

export async function hashPassphrase(passphrase, salt, { N = 16384, r = 8, p = 1 } = {}) {
  const key = await scrypt(passphrase.normalize('NFC'), salt, 32, { N, r, p });
  return `scrypt:${N}:${r}:${p}:${salt.toString('base64')}:${key.toString('base64')}`;
}

export function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

async function passphraseMatches(passphrase, stored) {
  const parts = String(stored).trim().split(':');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    throw new HttpError(500, 'Server not configured: SENDER_PASSPHRASE_HASH is not a hash from make-secrets.');
  }
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, 'base64');
  const actual = await scrypt(passphrase.normalize('NFC'), Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
  });
  return expected.length > 0 && timingSafeEqual(actual, expected);
}

function deviceSecretMatches(secret, storedHex) {
  const expected = Buffer.from(String(storedHex).trim().toLowerCase(), 'hex');
  if (expected.length !== 32) {
    throw new HttpError(500, 'Server not configured: DEVICE_SECRET_SHA256 is not a SHA-256 hash from make-secrets.');
  }
  // Hashing first makes both sides the same length, so the comparison takes the same time either way.
  return timingSafeEqual(Buffer.from(sha256Hex(secret), 'hex'), expected);
}

async function guard(req, who, check) {
  const ip = clientIp(req);
  const failKey = `fail:${who}:${ip}`;
  const failures = Number((await command('GET', failKey)) || 0);
  if (failures >= MAX_FAILURES) {
    const ttl = Number(await command('TTL', failKey));
    throw new HttpError(429, 'Too many wrong attempts. Try again later.', {
      retryAfterSeconds: ttl > 0 ? ttl : FAILURE_WINDOW_SECONDS,
    });
  }
  const secret = bearer(req);
  const ok = secret.length > 0 && secret.length <= MAX_SECRET_LENGTH && (await check(secret));
  if (!ok) {
    // Each failure restarts the window, so someone guessing stays locked out while they keep at it.
    await transaction(['INCR', failKey], ['EXPIRE', failKey, FAILURE_WINDOW_SECONDS]);
    throw new HttpError(401, who === 'sender' ? 'Wrong passphrase.' : 'Wrong device secret.');
  }
}

/** Throws 401/429 unless the request carries the sender passphrase. */
export async function requireSender(req) {
  const stored = process.env.SENDER_PASSPHRASE_HASH;
  if (!stored) throw new HttpError(500, 'Server not configured: SENDER_PASSPHRASE_HASH is missing.');
  await guard(req, 'sender', (secret) => passphraseMatches(secret, stored));
}

/** Throws 401/429 unless the request carries the device secret. */
export async function requireDevice(req) {
  const stored = process.env.DEVICE_SECRET_SHA256;
  if (!stored) throw new HttpError(500, 'Server not configured: DEVICE_SECRET_SHA256 is missing.');
  await guard(req, 'device', async (secret) => deviceSecretMatches(secret, stored));
}
