// The phone's registration, and each send with the acknowledgements the phone reports back.

import { randomBytes } from 'node:crypto';
import { HttpError } from './http.js';
import { sendData } from './fcm.js';
import { getJson, setJson, command } from './store.js';

const DEVICE_KEY = 'device';
const TRIGGER_TTL_SECONDS = 24 * 60 * 60;

/**
 * How long FCM keeps trying to deliver to a phone that's off or offline. An alarm arriving more
 * than 10 minutes late is shown as a notification by the app instead, and the sender is told.
 */
const TTL_SECONDS = { alarm: 60 * 60, nudge: 60 * 60 };

/** Later states win over earlier ones, even if the phone's acks arrive out of order. */
const ACK_RANK = { received: 1, downgraded: 1, off: 1, blocked: 1, seen: 2, awake: 2 };

export async function saveDevice(token) {
  await setJson(DEVICE_KEY, { token, registeredAt: Date.now() });
}

export async function device() {
  return getJson(DEVICE_KEY);
}

/** Pushes a nudge or alarm to the registered phone. Returns the new trigger's id. */
export async function send({ type, from, message }) {
  const registered = await device();
  if (!registered?.token) {
    throw new HttpError(409, "The phone hasn't registered yet. Open Evil Alarm → Settings → Remote trigger and tap Register this phone.");
  }
  const id = randomBytes(16).toString('hex');
  const sentAt = Date.now();
  await setJson(`trig:${id}`, { type, from, sentAt, ack: null }, TRIGGER_TTL_SECONDS);
  try {
    await sendData(registered.token, { type, id, from, msg: message, sentAt: String(sentAt) }, TTL_SECONDS[type]);
  } catch (err) {
    await command('DEL', `trig:${id}`);
    throw err;
  }
  return { id, sentAt };
}

export async function trigger(id) {
  return getJson(`trig:${id}`);
}

export async function acknowledge(id, state) {
  const key = `trig:${id}`;
  const current = await getJson(key);
  if (!current) throw new HttpError(404, 'No such trigger (it may have expired).');
  const currentRank = current.ack ? ACK_RANK[current.ack.state] || 0 : 0;
  if (ACK_RANK[state] >= currentRank) {
    const ttl = Number(await command('TTL', key));
    await setJson(key, { ...current, ack: { state, at: Date.now() } }, ttl > 0 ? ttl : TRIGGER_TTL_SECONDS);
  }
}
