// POST /api/test  (phone, device secret)  {}
// Pushes a test nudge to the registered phone, which proves the whole route works.
import { route } from '../lib/http.js';
import { requireDevice } from '../lib/auth.js';
import { take } from '../lib/limits.js';
import { send } from '../lib/triggers.js';

export default route(async (req) => {
  await requireDevice(req);
  const { release } = await take('test');
  try {
    await send({ type: 'nudge', from: 'Evil Alarm server', message: 'Test nudge. If you can read this, the remote trigger works.' });
  } catch (err) {
    await release();
    throw err;
  }
  return { message: 'Test nudge sent. Your phone should buzz in a few seconds.' };
});
