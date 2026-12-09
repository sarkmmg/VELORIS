'use strict';

/**
 * Google ტოკენის შემოწმება სერვერზე (კლიენტის სიტყვას არ ვენდობით).
 * კლიენტი აგზავნის: Authorization: Bearer <Google access token>.
 * ვამოწმებთ Google-ის userinfo-თი და ვიღებთ დამოწმებულ მეილს.
 */

const crypto = require('crypto');

const DEFAULT_ADMIN = 'sarkmmg@gmail.com';
const CACHE_MS = 5 * 60 * 1000;

function uidOf(email) {
  return crypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex').slice(0, 24);
}

function createAuth({ fetchImpl = fetch, adminEmail = process.env.ADMIN_EMAIL || DEFAULT_ADMIN, now = () => Date.now() } = {}) {
  const cache = new Map();
  const admin = String(adminEmail).trim().toLowerCase();

  function bearer(req) {
    const h = (req.headers && (req.headers.authorization || req.headers.Authorization)) || '';
    const m = String(h).match(/^Bearer\s+([A-Za-z0-9._~+\-/]{20,2048})$/);
    return m ? m[1] : '';
  }

  async function verify(req) {
    const token = bearer(req);
    if (!token) return null;
    const hit = cache.get(token);
    if (hit && hit.exp > now()) return hit.user;
    let user = null;
    try {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const t = ctl ? setTimeout(() => ctl.abort(), 6000) : null;
      const res = await fetchImpl('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { authorization: `Bearer ${token}` }, signal: ctl ? ctl.signal : undefined });
      if (t) clearTimeout(t);
      if (res.ok) {
        const j = await res.json();
        const email = String(j.email || '').trim().toLowerCase();
        if (email && j.email_verified !== false) {
          user = { uid: uidOf(email), email, name: String(j.name || '').slice(0, 80), picture: /^https:\/\//.test(j.picture || '') ? String(j.picture).slice(0, 300) : '', isAdmin: email === admin };
        }
      }
    } catch (e) { user = null; }
    if (user) {
      cache.set(token, { user, exp: now() + CACHE_MS });
      if (cache.size > 2000) for (const [k, v] of cache) { if (v.exp < now()) cache.delete(k); }
    }
    return user;
  }

  /** Express middleware: მოითხოვს შესულ მომხმარებელს */
  const requireUser = (req, res, next) => {
    verify(req).then((u) => {
      if (!u) return res.status(401).json({ ok: false, error: 'unauthorized' });
      req.user = u;
      next();
    }).catch(next);
  };

  /** მხოლოდ ადმინი; სხვას 404 (არსებობაც არ ვაჩვენოთ) */
  const requireAdmin = (req, res, next) => {
    verify(req).then((u) => {
      if (!u) return res.status(401).json({ ok: false, error: 'unauthorized' });
      if (!u.isAdmin) return res.status(404).json({ ok: false, error: 'not_found' });
      req.user = u;
      next();
    }).catch(next);
  };

  return { verify, requireUser, requireAdmin, uidOf, adminEmail: admin };
}

module.exports = { createAuth, uidOf, DEFAULT_ADMIN };
