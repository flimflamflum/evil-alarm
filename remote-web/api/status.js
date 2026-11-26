// POST /api/status  (sender page, passphrase)  { id? }
// Checks the passphrase, and reports rate limits, whether the phone is registered, and,
// given an id, what the phone has acknowledged for that send.
import { route } from '../lib/http.js';
import { requireSender } from '../lib/auth.js';
import { peek } from '../lib/limits.js';
import { ownerName, triggerId } from '../lib/validate.js';
import { device, trigger } from '../lib/triggers.js';

export default route(async (req, body) => {
  await requireSender(req);
  const [registered, alarm, nudge] = await Promise.all([device(), peek('alarm'), peek('nudge')]);
  let sent = null;
  if (body.id !== undefined) {
    const found = await trigger(triggerId(body));
    sent = found ? { type: found.type, sentAt: found.sentAt, ack: found.ack } : null;
  }
  return {
    owner: ownerName(),
    phoneRegistered: Boolean(registered?.token),
    registeredAt: registered?.registeredAt ?? null,
    limits: { alarm, nudge },
    trigger: sent,
  };
});
