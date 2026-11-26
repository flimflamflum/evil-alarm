// POST /api/trigger  (sender page, passphrase)  { type: "nudge" | "alarm", from, message }
import { route } from '../lib/http.js';
import { requireSender } from '../lib/auth.js';
import { take } from '../lib/limits.js';
import { MAX_FROM, MAX_MESSAGE, oneOf, text } from '../lib/validate.js';
import { send } from '../lib/triggers.js';

export default route(async (req, body) => {
  await requireSender(req);
  const type = oneOf(body, 'type', ['nudge', 'alarm']);
  const from = text(body, 'from', { max: MAX_FROM, required: true, label: 'Your name' });
  const message = text(body, 'message', { max: MAX_MESSAGE, required: false, allowNewlines: true, label: 'Message' });

  const { status, release } = await take(type);
  let sent;
  try {
    sent = await send({ type, from, message });
  } catch (err) {
    // A send that never left shouldn't use up the limit.
    await release();
    throw err;
  }
  return {
    id: sent.id,
    sentAt: sent.sentAt,
    message: type === 'alarm' ? 'Alarm sent.' : 'Nudge sent.',
    limits: { [type]: status },
  };
});
