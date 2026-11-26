// POST /api/ack  (phone, device secret)  { id, state }
// The phone reports what happened to a send: received, seen, awake, ...
import { route } from '../lib/http.js';
import { requireDevice } from '../lib/auth.js';
import { ACK_STATES, oneOf, triggerId } from '../lib/validate.js';
import { acknowledge } from '../lib/triggers.js';

export default route(async (req, body) => {
  await requireDevice(req);
  await acknowledge(triggerId(body), oneOf(body, 'state', ACK_STATES));
  return {};
});
