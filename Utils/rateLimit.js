// Utils/rateLimit.js
// Tiny in-memory rate limiter for the two PUBLIC dues endpoints (name search + receipt submit).
// No extra dependency. Counters live in this server process only (they reset on restart / are per instance),
// which is fine as a basic guard against someone hammering the page — it is not a replacement for auth.

const buckets = new Map();

const clientKey = (req) => {
  // Behind Render's proxy the real caller is the LAST address the proxy appended; anything before it can be forged.
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  return xff.length ? xff[xff.length - 1] : (req.ip || req.socket?.remoteAddress || 'unknown');
};

const rateLimit = ({ name, windowMs, max, message }) => (req, res, next) => {
  const key = `${name}:${clientKey(req)}`;
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now > b.resetAt) { b = { count: 0, resetAt: now + windowMs }; buckets.set(key, b); }
  b.count += 1;
  if (b.count > max) {
    res.set('Retry-After', String(Math.ceil((b.resetAt - now) / 1000)));
    return res.status(429).json({ message: message || 'Too many attempts. Please wait a few minutes and try again.' });
  }
  next();
};

// Clean out expired buckets so the map cannot grow forever. unref() so it never keeps the process alive.
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now > b.resetAt) buckets.delete(k);
}, 10 * 60 * 1000).unref();

module.exports = { rateLimit, clientKey, _buckets: buckets };
