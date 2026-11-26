// Sends Firebase Cloud Messaging messages through the HTTP v1 API, authenticating as the
// service account in FIREBASE_SERVICE_ACCOUNT. No firebase-admin needed (and no Blaze plan).

import { createSign } from 'node:crypto';
import { HttpError } from './http.js';

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
let cachedAccount = null;
let cachedToken = null; // { value, expiresAt }

function serviceAccount() {
  if (cachedAccount) return cachedAccount;
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  if (!raw) throw new HttpError(500, 'Server not configured: FIREBASE_SERVICE_ACCOUNT is missing.');
  let account;
  try {
    // Accept the JSON as-is, or base64-encoded (handy if pasting multi-line JSON is awkward).
    account = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  } catch {
    throw new HttpError(500, 'Server not configured: FIREBASE_SERVICE_ACCOUNT is not valid JSON.');
  }
  if (!account.client_email || !account.private_key || !account.project_id) {
    throw new HttpError(500, 'Server not configured: FIREBASE_SERVICE_ACCOUNT is missing client_email, private_key or project_id.');
  }
  cachedAccount = account;
  return account;
}

const base64url = (input) => Buffer.from(input).toString('base64url');

async function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt - 60 > now) return cachedToken.value;
  const account = serviceAccount();
  const tokenUri = account.token_uri || 'https://oauth2.googleapis.com/token';
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({ iss: account.client_email, scope: SCOPE, aud: tokenUri, iat: now, exp: now + 3600 }),
  );
  const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(account.private_key, 'base64url');
  const response = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${signature}`,
    }),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || !json.access_token) {
    console.error('Google token exchange failed', response.status, json);
    throw new HttpError(502, 'The server could not sign in to Firebase. Check FIREBASE_SERVICE_ACCOUNT.');
  }
  cachedToken = { value: json.access_token, expiresAt: now + Number(json.expires_in || 3600) };
  return cachedToken.value;
}

/**
 * Sends a high-priority data message (never a notification message, so the app's own code
 * runs even when it's closed). Every value in [data] must be a string.
 */
export async function sendData(token, data, ttlSeconds) {
  const account = serviceAccount();
  const response = await fetch(
    `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: { token, data, android: { priority: 'HIGH', ttl: `${ttlSeconds}s` } },
      }),
    },
  );
  if (response.ok) return;

  const json = await response.json().catch(() => ({}));
  const codes = (json.error?.details || []).map((d) => d.errorCode).filter(Boolean);
  console.error('FCM send failed', response.status, json.error?.status, codes);
  if (codes.includes('UNREGISTERED') || response.status === 404) {
    throw new HttpError(410, "The phone's registration has expired. Open the app and tap Register this phone again.");
  }
  if (codes.includes('SENDER_ID_MISMATCH')) {
    throw new HttpError(502, 'The app and the server use different Firebase projects.');
  }
  if (codes.includes('QUOTA_EXCEEDED') || response.status === 429) {
    throw new HttpError(503, 'Firebase is rate-limiting sends right now. Try again in a minute.');
  }
  if (response.status === 401 || response.status === 403) {
    cachedToken = null;
    throw new HttpError(502, "The server isn't allowed to send with this Firebase project. Check FIREBASE_SERVICE_ACCOUNT.");
  }
  throw new HttpError(502, 'Firebase did not accept the message. Try again.');
}

/** For tests. */
export function resetFcmCache() {
  cachedAccount = null;
  cachedToken = null;
}
