import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import { UPSTASH_URL, call, installFakes, makeServiceAccount } from './fakes.js';
import { hashPassphrase, sha256Hex } from '../lib/auth.js';
import { resetFcmCache } from '../lib/fcm.js';
import register from '../api/register.js';
import trigger from '../api/trigger.js';
import status from '../api/status.js';
import ack from '../api/ack.js';
import testNudge from '../api/test.js';

const PASSPHRASE = 'abcde-fghjk-mnpqr-stuvw';
const DEVICE_SECRET = 'device-secret-0123456789-abcdefghijklmnop';
const PUSH_TOKEN = 'fcm-token:APA91b' + 'x'.repeat(140);
const { account, publicKey } = makeServiceAccount();
const passphraseHash = await hashPassphrase(PASSPHRASE, randomBytes(16));

let fakes;

beforeEach(() => {
  Object.assign(process.env, {
    UPSTASH_REDIS_REST_URL: UPSTASH_URL,
    UPSTASH_REDIS_REST_TOKEN: 'fake-token',
    SENDER_PASSPHRASE_HASH: passphraseHash,
    DEVICE_SECRET_SHA256: sha256Hex(DEVICE_SECRET),
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify(account),
    OWNER_NAME: 'Theo',
  });
  for (const name of ['ALARM_LIMIT', 'ALARM_WINDOW_MINUTES', 'NUDGE_LIMIT', 'NUDGE_WINDOW_MINUTES']) delete process.env[name];
  resetFcmCache();
  fakes = installFakes({ publicKey });
});

const registerPhone = () => call(register, { auth: DEVICE_SECRET, body: { token: PUSH_TOKEN } });
const sendAlarm = (body = {}, opts = {}) =>
  call(trigger, { auth: PASSPHRASE, body: { type: 'alarm', from: 'Sam', message: 'Wake up!', ...body }, ...opts });

describe('device registration', () => {
  it('rejects a wrong or missing device secret', async () => {
    assert.equal((await call(register, { auth: 'nope', body: { token: PUSH_TOKEN } })).status, 401);
    assert.equal((await call(register, { body: { token: PUSH_TOKEN } })).status, 401);
    assert.equal(fakes.redis.run(['GET', 'device']), null);
  });

  it('does not accept the sender passphrase as a device secret', async () => {
    assert.equal((await call(register, { auth: PASSPHRASE, body: { token: PUSH_TOKEN } })).status, 401);
  });

  it('stores a valid token', async () => {
    const res = await registerPhone();
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(fakes.redis.run(['GET', 'device'])).token, PUSH_TOKEN);
  });

  it('rejects junk tokens', async () => {
    const res = await call(register, { auth: DEVICE_SECRET, body: { token: 'has spaces <script>' } });
    assert.equal(res.status, 400);
  });
});

describe('sending', () => {
  it('needs the passphrase', async () => {
    await registerPhone();
    assert.equal((await sendAlarm({}, { auth: 'wrong passphrase' })).status, 401);
    assert.equal((await sendAlarm({}, { auth: DEVICE_SECRET })).status, 401);
    assert.equal(fakes.fcm.sent.length, 0);
  });

  it('sends a high-priority data message (not a notification message)', async () => {
    await registerPhone();
    const res = await sendAlarm();
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.match(res.body.id, /^[a-f0-9]{32}$/);
    const [message] = fakes.fcm.sent;
    assert.equal(message.token, PUSH_TOKEN);
    assert.equal(message.notification, undefined);
    assert.deepEqual(message.android, { priority: 'HIGH', ttl: '3600s' });
    assert.equal(message.data.type, 'alarm');
    assert.equal(message.data.id, res.body.id);
    assert.equal(message.data.from, 'Sam');
    assert.equal(message.data.msg, 'Wake up!');
    for (const value of Object.values(message.data)) assert.equal(typeof value, 'string');
  });

  it('reuses the Google access token between sends', async () => {
    await registerPhone();
    await sendAlarm();
    await call(trigger, { auth: PASSPHRASE, body: { type: 'nudge', from: 'Sam' } });
    assert.equal(fakes.google.exchanges, 1);
  });

  it('says so when the phone has not registered', async () => {
    const res = await sendAlarm();
    assert.equal(res.status, 409);
  });

  it('validates and length-limits input', async () => {
    await registerPhone();
    assert.equal((await sendAlarm({ type: 'siren' })).status, 400);
    assert.equal((await sendAlarm({ from: '' })).status, 400);
    assert.equal((await sendAlarm({ from: '   \u0000\u0007 ' })).status, 400);
    assert.equal((await sendAlarm({ from: 'x'.repeat(41) })).status, 400);
    assert.equal((await sendAlarm({ message: 'x'.repeat(201) })).status, 400);
    assert.equal((await sendAlarm({ message: 42 })).status, 400);
    assert.equal((await sendAlarm({ from: { $gt: '' } })).status, 400);
    // 200 emoji are 200 characters, not 400 UTF-16 units.
    assert.equal((await sendAlarm({ message: '⏰'.repeat(200) })).status, 200);
  });

  it('strips control and bidi-override characters but keeps emoji', async () => {
    await registerPhone();
    await sendAlarm({ from: 'Sa\u0000m‮', message: 'line one\r\nline two\u0007 👨‍👩‍👧' });
    const { data } = fakes.fcm.sent.at(-1);
    assert.equal(data.from, 'Sam');
    assert.equal(data.msg, 'line one\nline two 👨‍👩‍👧');
  });

  it('only accepts JSON POSTs', async () => {
    assert.equal((await call(trigger, { method: 'GET', auth: PASSPHRASE })).status, 405);
    assert.equal((await call(trigger, { auth: PASSPHRASE, contentType: 'text/plain' })).status, 415);
    assert.equal((await call(trigger, { auth: PASSPHRASE, body: 'type=alarm' })).status, 400);
  });
});

describe('rate limits', () => {
  it('allows 3 alarms per 10 minutes by default, then explains the limit', async () => {
    await registerPhone();
    for (let i = 0; i < 3; i++) assert.equal((await sendAlarm()).status, 200);
    const blocked = await sendAlarm();
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.error, /at most 3 alarms per 10 minutes/);
    assert.equal(blocked.body.limits.alarm.remaining, 0);
    assert.ok(blocked.body.limits.alarm.resetInSeconds > 0);
    assert.ok(Number(blocked.headers['retry-after']) > 0);
    assert.equal(fakes.fcm.sent.length, 3);
    // Nudges have their own allowance.
    assert.equal((await call(trigger, { auth: PASSPHRASE, body: { type: 'nudge', from: 'Sam' } })).status, 200);
  });

  it('is configurable with env vars', async () => {
    process.env.ALARM_LIMIT = '1';
    await registerPhone();
    assert.equal((await sendAlarm()).status, 200);
    assert.equal((await sendAlarm()).status, 429);
  });

  it('gives the slot back when FCM rejects the send', async () => {
    process.env.ALARM_LIMIT = '1';
    await registerPhone();
    fakes.fcm.respond = () => ({
      status: 404,
      body: { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } },
    });
    const failed = await sendAlarm();
    assert.equal(failed.status, 410);
    assert.match(failed.body.error, /Register this phone again/);
    fakes.fcm.respond = () => ({ status: 200, body: {} });
    assert.equal((await sendAlarm()).status, 200);
  });

  it('locks out an IP after 10 wrong passphrases, even if the 11th is right', async () => {
    await registerPhone();
    for (let i = 0; i < 10; i++) assert.equal((await sendAlarm({}, { auth: `guess-${i}`, ip: '198.51.100.9' })).status, 401);
    assert.equal((await sendAlarm({}, { ip: '198.51.100.9' })).status, 429);
    // Someone else is unaffected.
    assert.equal((await sendAlarm({}, { ip: '203.0.113.50' })).status, 200);
  });
});

describe('status and acknowledgements', () => {
  it('reports registration, limits and owner', async () => {
    await registerPhone();
    await sendAlarm();
    const res = await call(status, { auth: PASSPHRASE });
    assert.equal(res.status, 200);
    assert.equal(res.body.owner, 'Theo');
    assert.equal(res.body.phoneRegistered, true);
    assert.equal(res.body.limits.alarm.remaining, 2);
    assert.equal(res.body.limits.nudge.remaining, 10);
  });

  it('tracks what the phone acknowledges, and ignores a late "received"', async () => {
    await registerPhone();
    const { body: sent } = await sendAlarm();
    const statusOf = async () => (await call(status, { auth: PASSPHRASE, body: { id: sent.id } })).body.trigger.ack;

    assert.equal(await statusOf(), null);
    assert.equal((await call(ack, { auth: DEVICE_SECRET, body: { id: sent.id, state: 'received' } })).status, 200);
    assert.equal((await statusOf()).state, 'received');
    await call(ack, { auth: DEVICE_SECRET, body: { id: sent.id, state: 'awake' } });
    await call(ack, { auth: DEVICE_SECRET, body: { id: sent.id, state: 'received' } });
    assert.equal((await statusOf()).state, 'awake');
  });

  it('only the phone can acknowledge, and only real triggers', async () => {
    await registerPhone();
    const { body: sent } = await sendAlarm();
    assert.equal((await call(ack, { auth: PASSPHRASE, body: { id: sent.id, state: 'awake' } })).status, 401);
    assert.equal((await call(ack, { auth: DEVICE_SECRET, body: { id: 'f'.repeat(32), state: 'awake' } })).status, 404);
    assert.equal((await call(ack, { auth: DEVICE_SECRET, body: { id: sent.id, state: 'pwned' } })).status, 400);
  });
});

describe('revoking access', () => {
  it('rotating SENDER_PASSPHRASE_HASH locks the old passphrase out, with no app change', async () => {
    await registerPhone();
    assert.equal((await sendAlarm()).status, 200);
    process.env.SENDER_PASSPHRASE_HASH = await hashPassphrase('a-brand-new-passphrase', randomBytes(16));
    assert.equal((await sendAlarm()).status, 401);
    assert.equal((await sendAlarm({}, { auth: 'a-brand-new-passphrase' })).status, 200);
    // The phone's registration still works.
    assert.equal((await call(testNudge, { auth: DEVICE_SECRET })).status, 200);
  });
});

describe('server configuration', () => {
  it('fails clearly when env vars are missing', async () => {
    delete process.env.SENDER_PASSPHRASE_HASH;
    const res = await sendAlarm();
    assert.equal(res.status, 500);
    assert.match(res.body.error, /SENDER_PASSPHRASE_HASH/);
  });

  it('accepts a base64-encoded service account', async () => {
    process.env.FIREBASE_SERVICE_ACCOUNT = Buffer.from(JSON.stringify(account)).toString('base64');
    await registerPhone();
    assert.equal((await sendAlarm()).status, 200);
  });
});
