'use strict';

/**
 * მარტივი in-memory ლიმიტერი (ფანჯარა: windowMs, მაქს. max მოქმედება კლავიშზე).
 * hit(key)  → true, თუ ლიმიტი ჯერ არ არის ამოწურული (და ითვლის ერთ მოქმედებას)
 * peek(key) → true, თუ ლიმიტი ამოწურულია (არ ითვლის)
 */
function createLimiter({ windowMs, max }) {
  const buckets = new Map();

  function bucket(key, now) {
    let b = buckets.get(key);
    if (!b || now >= b.resetAt) {
      b = { count: 0, resetAt: now + windowMs };
      buckets.set(key, b);
    }
    return b;
  }

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, b] of buckets) if (now >= b.resetAt) buckets.delete(k);
  }, Math.max(windowMs, 30000));
  if (timer.unref) timer.unref();

  return {
    hit(key, now = Date.now()) {
      const b = bucket(key, now);
      b.count += 1;
      return b.count <= max;
    },
    exhausted(key, now = Date.now()) {
      const b = buckets.get(key);
      return !!b && now < b.resetAt && b.count >= max;
    },
    reset(key) { buckets.delete(key); }
  };
}

module.exports = { createLimiter };
