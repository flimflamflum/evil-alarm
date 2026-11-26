// Test doubles: an in-memory Redis behind Upstash's REST API, Google's token endpoint, and FCM,
// all served through a stubbed global fetch so the real route code runs unchanged.

import { createVerify, generateKeyPairSync } from 'node:crypto';

export const UPSTASH_URL = 'https://fake-redis.upstash.io';

class FakeRedis {
  constructor() {
    this.data = new Map(); // key -> { value, expiresAt }
  }

  live(key) {
    const entry = this.data.get(key);
    if (entry && entry.expiresAt && entry.expiresAt <= Date.now()) this.data.delete(key);
    return this.data.get(key);
  }

  zset(key) {
    const entry = this.live(key);
    if (!entry) {
      const created = { value: new Map(), expiresAt: null };
      this.data.set(key, created);
      return created.value;
    }
    return entry.value;
  }

  run([name, ...args]) {
    const cmd = name.toUpperCase();
    switch (cmd) {
      case 'GET':
        return this.live(args[0])?.value ?? null;
      case 'SET': {
        const [key, value, ...opts] = args;
        const ex = opts[0]?.toUpperCase() === 'EX' ? Number(opts[1]) : null;
        this.data.set(key, { value, expiresAt: ex ? Date.now() + ex * 1000 : null });
        return 'OK';
      }
      case 'DEL':
        return this.data.delete(args[0]) ? 1 : 0;
      case 'TTL': {
        const entry = this.live(args[0]);
        if (!entry) return -2;
        if (!entry.expiresAt) return -1;
        return Math.ceil((entry.expiresAt - Date.now()) / 1000);
      }
      case 'INCR': {
        const entry = this.live(args[0]);
        const next = Number(entry?.value ?? 0) + 1;
        this.data.set(args[0], { value: String(next), expiresAt: entry?.expiresAt ?? null });
        return next;
      }
      case 'EXPIRE':
      case 'PEXPIRE': {
        const entry = this.live(args[0]);
        if (!entry) return 0;
        entry.expiresAt = Date.now() + Number(args[1]) * (cmd === 'EXPIRE' ? 1000 : 1);
        return 1;
      }
      case 'ZADD':
        this.zset(args[0]).set(args[2], Number(args[1]));
        return 1;
      case 'ZREM':
        return this.zset(args[0]).delete(args[1]) ? 1 : 0;
      case 'ZCARD':
        return this.zset(args[0]).size;
      case 'ZREMRANGEBYSCORE': {
        const set = this.zset(args[0]);
        const min = args[1] === '-inf' ? -Infinity : Number(args[1]);
        const max = Number(args[2]);
        let removed = 0;
        for (const [member, score] of set) {
          if (score >= min && score <= max) {
            set.delete(member);
            removed++;
          }
        }
        return removed;
      }
      case 'ZRANGE': {
        const sorted = [...this.zset(args[0])].sort((a, b) => a[1] - b[1]);
        const slice = sorted.slice(Number(args[1]), Number(args[2]) + 1);
        return args[3]?.toUpperCase() === 'WITHSCORES' ? slice.flatMap(([m, s]) => [m, String(s)]) : slice.map(([m]) => m);
      }
      default:
        throw new Error(`FakeRedis: unsupported ${cmd}`);
    }
  }
}

export function makeServiceAccount() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    publicKey,
    account: {
      type: 'service_account',
      project_id: 'test-project',
      client_email: 'sender@test-project.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      token_uri: 'https://oauth2.googleapis.com/token',
    },
  };
}

/** Installs the fake fetch. `fcm.respond` can be swapped to simulate FCM errors. */
export function installFakes({ publicKey }) {
  const redis = new FakeRedis();
  const fcm = { sent: [], respond: () => ({ status: 200, body: { name: 'projects/test-project/messages/1' } }) };
  const google = { exchanges: 0 };

  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    if (href.startsWith(UPSTASH_URL)) {
      if (init.headers.Authorization !== 'Bearer fake-token') return json(401, { error: 'Unauthorized' });
      const body = JSON.parse(init.body);
      const path = href.slice(UPSTASH_URL.length);
      const runOne = (c) => {
        try {
          return { result: redis.run(c) };
        } catch (e) {
          return { error: e.message };
        }
      };
      return json(200, path === '/multi-exec' ? body.map(runOne) : runOne(body));
    }
    if (href === 'https://oauth2.googleapis.com/token') {
      google.exchanges++;
      const params = new URLSearchParams(init.body.toString());
      const [header, claims, signature] = params.get('assertion').split('.');
      const valid = createVerify('RSA-SHA256').update(`${header}.${claims}`).verify(publicKey, signature, 'base64url');
      const decoded = JSON.parse(Buffer.from(claims, 'base64url').toString());
      if (!valid || decoded.scope !== 'https://www.googleapis.com/auth/firebase.messaging') {
        return json(400, { error: 'invalid_grant' });
      }
      return json(200, { access_token: 'google-access-token', expires_in: 3599 });
    }
    if (href === 'https://fcm.googleapis.com/v1/projects/test-project/messages:send') {
      if (init.headers.Authorization !== 'Bearer google-access-token') return json(401, {});
      const body = JSON.parse(init.body);
      const reply = fcm.respond(body);
      if (reply.status === 200) fcm.sent.push(body.message);
      return json(reply.status, reply.body);
    }
    throw new Error(`Unexpected fetch to ${href}`);
  };
  return { redis, fcm, google };
}

/** Calls a Vercel-style handler with a fake req/res and returns { status, body, headers }. */
export async function call(handler, { method = 'POST', auth, body = {}, ip = '203.0.113.7', contentType = 'application/json' } = {}) {
  const headers = { 'content-type': contentType, 'x-forwarded-for': ip };
  if (auth !== undefined) headers.authorization = `Bearer ${auth}`;
  const req = { method, headers, body, socket: { remoteAddress: ip } };
  const out = { status: 200, body: undefined, headers: {} };
  const res = {
    setHeader(name, value) {
      out.headers[name.toLowerCase()] = value;
    },
    status(code) {
      out.status = code;
      return res;
    },
    json(value) {
      out.body = value;
      return res;
    },
  };
  await handler(req, res);
  return out;
}
