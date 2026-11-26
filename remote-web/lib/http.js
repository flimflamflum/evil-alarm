// Small helpers shared by every API route.

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/**
 * Wraps a route: POST only, JSON only, no caching, and errors turned into
 * `{ ok: false, error }` responses. Requiring `application/json` also means a
 * browser on another site can't send these requests without a CORS preflight,
 * which we never answer.
 */
export function route(handler) {
  return async function (req, res) {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        throw new HttpError(405, 'Use POST.');
      }
      const type = String(req.headers['content-type'] || '');
      if (!type.toLowerCase().startsWith('application/json')) {
        throw new HttpError(415, 'Send JSON.');
      }
      let body;
      try {
        body = req.body; // Vercel parses JSON lazily and throws here if it's malformed.
      } catch {
        throw new HttpError(400, 'The request body is not valid JSON.');
      }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        throw new HttpError(400, 'The request body must be a JSON object.');
      }
      const result = await handler(req, body);
      res.status(200).json({ ok: true, ...result });
    } catch (err) {
      if (err instanceof HttpError) {
        if (err.status === 429 && err.extra.retryAfterSeconds) {
          res.setHeader('Retry-After', String(err.extra.retryAfterSeconds));
        }
        res.status(err.status).json({ ok: false, error: err.message, ...err.extra });
      } else {
        console.error(err);
        res.status(500).json({ ok: false, error: 'Something went wrong on the server.' });
      }
    }
  };
}

/** The caller's IP as Vercel saw it. Vercel sets these headers itself, so they can't be spoofed there. */
export function clientIp(req) {
  const real = req.headers['x-real-ip'];
  if (typeof real === 'string' && real) return real.trim();
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

/** The secret from `Authorization: Bearer <secret>`, or '' if there isn't one. */
export function bearer(req) {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return '';
  const match = /^Bearer (.+)$/.exec(header);
  return match ? match[1].trim() : '';
}
