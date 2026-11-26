// POST /api/register  (phone, device secret)  { token }
// Stores the phone's FCM push token so sends know where to go.
import { route } from '../lib/http.js';
import { requireDevice } from '../lib/auth.js';
import { fcmToken } from '../lib/validate.js';
import { saveDevice } from '../lib/triggers.js';

export default route(async (req, body) => {
  await requireDevice(req);
  await saveDevice(fcmToken(body));
  return { message: 'Phone registered. Remote nudges and alarms will come here.' };
});
