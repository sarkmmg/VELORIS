// Lightweight In-Memory Rate Limiter
module.exports = function createRateLimiter({ windowMs = 60000, max = 120 } = {}) {
  const hits = new Map();
  return function rateLimiter(req, res, next) {
    const ip = req.ip || req.socket.remoteAddress || 'local';
    const now = Date.now();
    let entry = hits.get(ip);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(ip, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json({ ok: false, error: 'Too many requests, slow down.' });
    }
    next();
  };
};