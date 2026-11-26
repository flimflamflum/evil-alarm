// A thin client for Upstash Redis's REST API, so the project needs no npm packages.
// https://upstash.com/docs/redis/features/restapi

import { HttpError } from './http.js';

function connection() {
  // The Vercel Marketplace integration sets KV_REST_API_*; a direct Upstash setup uses UPSTASH_REDIS_REST_*.
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    throw new HttpError(500, 'Server not configured: connect an Upstash Redis database (see README).');
  }
  return { url: url.replace(/\/+$/, ''), token };
}

async function call(path, body) {
  const { url, token } = connection();
  const response = await fetch(url + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok || json === null) {
    throw new Error(`Upstash ${path || '/'} failed: HTTP ${response.status} ${JSON.stringify(json)}`);
  }
  return json;
}

function unwrap(reply) {
  if (reply && reply.error) throw new Error(`Redis error: ${reply.error}`);
  return reply.result;
}

/** Runs one Redis command, e.g. `command('GET', 'device')`. */
export async function command(...args) {
  return unwrap(await call('', args.map(String)));
}

/** Runs several commands atomically (MULTI/EXEC) and returns their results in order. */
export async function transaction(...commands) {
  const replies = await call('/multi-exec', commands.map((c) => c.map(String)));
  return replies.map(unwrap);
}

export async function getJson(key) {
  const value = await command('GET', key);
  if (value === null || value === undefined) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export async function setJson(key, value, ttlSeconds) {
  const args = ['SET', key, JSON.stringify(value)];
  if (ttlSeconds) args.push('EX', ttlSeconds);
  await command(...args);
}
