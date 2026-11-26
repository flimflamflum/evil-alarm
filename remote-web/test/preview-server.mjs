// Local preview of the sender page with a pretend phone, no Firebase or Upstash needed:
//   node test/preview-server.mjs     then open http://localhost:4173  (passphrase: preview-passphrase)
// The real API code runs; Redis, Google and FCM are the in-memory fakes from the tests, and the
// "phone" acknowledges each send (received, then awake/seen a few seconds later).

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

import { UPSTASH_URL, installFakes, makeServiceAccount } from './fakes.js';
import { hashPassphrase, sha256Hex } from '../lib/auth.js';
import { acknowledge, saveDevice } from '../lib/triggers.js';

const PORT = Number(process.env.PORT || 4173);
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const { account, publicKey } = makeServiceAccount();

Object.assign(process.env, {
  UPSTASH_REDIS_REST_URL: UPSTASH_URL,
  UPSTASH_REDIS_REST_TOKEN: 'fake-token',
  SENDER_PASSPHRASE_HASH: await hashPassphrase('preview-passphrase', randomBytes(16)),
  DEVICE_SECRET_SHA256: sha256Hex('preview-device-secret'),
  FIREBASE_SERVICE_ACCOUNT: JSON.stringify(account),
  OWNER_NAME: process.env.OWNER_NAME || 'Theo',
});
const fakes = installFakes({ publicKey });
await saveDevice('preview-phone-token-' + 'x'.repeat(40));

// The pretend phone.
fakes.fcm.respond = (body) => {
  const { id, type } = body.message.data;
  setTimeout(() => acknowledge(id, 'received'), 1500);
  setTimeout(() => acknowledge(id, type === 'alarm' ? 'awake' : 'seen'), 8000);
  return { status: 200, body: {} };
};

const routes = Object.fromEntries(
  await Promise.all(
    ['trigger', 'status', 'register', 'ack', 'test'].map(async (name) => [`/api/${name}`, (await import(`../api/${name}.js`)).default]),
  ),
);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const vercel = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));

createServer(async (req, res) => {
  for (const { key, value } of vercel.headers[0].headers) res.setHeader(key, value);
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const handler = routes[url.pathname];
  if (handler) {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    try {
      req.body = req.headers['content-type']?.startsWith('application/json') && raw ? JSON.parse(raw) : raw;
    } catch {
      req.body = null;
    }
    res.status = (code) => ((res.statusCode = code), res);
    res.json = (value) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(value));
    };
    return handler(req, res);
  }
  const path = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!path.startsWith(PUBLIC)) return res.writeHead(403).end();
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(PORT, () => console.log(`Preview: http://localhost:${PORT}  (passphrase: preview-passphrase)`));
