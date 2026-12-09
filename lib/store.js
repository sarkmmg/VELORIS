'use strict';

/**
 * მონაცემთა საცავი: ერთი ინტერფეისი, ორი რეალიზაცია.
 *  - memory   : დროებითი (სერვერის გადატვირთვისას იკარგება) — ნაგულისხმევი
 *  - firebase : Firebase Realtime Database REST-ით
 *      FIREBASE_DB_URL           = https://<project>-default-rtdb.<region>.firebasedatabase.app
 *      FIREBASE_SERVICE_ACCOUNT  = სერვისის ანგარიშის JSON (მთლიანი ტექსტი)  ← რეკომენდებულია
 *      FIREBASE_DB_SECRET        = (ალტერნატივა) ძველი database secret
 *
 * API (ყველაფერი async): get(path), set(path, value), update(path, patch), remove(path), push(path, value) → key
 * path მაგალითი: 'users/abc/loc'
 */

const crypto = require('crypto');

function cleanPath(p) {
  const parts = String(p || '').split('/').filter(Boolean);
  for (const s of parts) if (/[.$#[\]]/.test(s)) throw new Error(`bad path segment: ${s}`);
  return parts;
}

let lastPushMs = 0, pushCounter = 0;
/** დროით დალაგებადი უნიკალური გასაღები */
function pushKey(now = Date.now()) {
  if (now === lastPushMs) pushCounter++; else { lastPushMs = now; pushCounter = 0; }
  return now.toString(36).padStart(9, '0') + pushCounter.toString(36).padStart(2, '0') + crypto.randomBytes(2).toString('hex');
}

function createMemoryStore() {
  let root = {};
  const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  function walk(parts, create) {
    let cur = root;
    for (const s of parts) {
      if (cur === null || typeof cur !== 'object') return undefined;
      if (!(s in cur)) { if (!create) return undefined; cur[s] = {}; }
      cur = cur[s];
    }
    return cur;
  }
  return {
    kind: 'memory',
    async get(path) { const v = walk(cleanPath(path), false); return v === undefined ? null : clone(v); },
    async set(path, value) {
      const parts = cleanPath(path);
      if (!parts.length) { root = value && typeof value === 'object' ? clone(value) : {}; return; }
      const parent = walk(parts.slice(0, -1), true);
      if (value === null || value === undefined) delete parent[parts[parts.length - 1]];
      else parent[parts[parts.length - 1]] = clone(value);
    },
    async update(path, patch) {
      const parts = cleanPath(path);
      let node = walk(parts, true);
      if (node === null || typeof node !== 'object') { await this.set(path, {}); node = walk(parts, true); }
      for (const [k, v] of Object.entries(patch || {})) {
        if (v === null || v === undefined) delete node[k]; else node[k] = clone(v);
      }
    },
    async remove(path) { await this.set(path, null); },
    async push(path, value) { const k = pushKey(); await this.set(`${path}/${k}`, value); return k; }
  };
}

// ───────────── Firebase REST ─────────────
function b64url(buf) { return Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_'); }

function createServiceAccountTokens({ account, fetchImpl, now = () => Date.now() }) {
  let cached = null;
  return async function getToken() {
    if (cached && cached.exp - 60000 > now()) return cached.token;
    const iat = Math.floor(now() / 1000);
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = b64url(JSON.stringify({
      iss: account.client_email, sub: account.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
      aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600
    }));
    const sign = crypto.createSign('RSA-SHA256');
    sign.update(`${header}.${claim}`);
    const sig = b64url(sign.sign(account.private_key));
    const res = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${header}.${claim}.${sig}`
    });
    if (!res.ok) throw new Error(`firebase token ${res.status}`);
    const j = await res.json();
    cached = { token: j.access_token, exp: now() + (Number(j.expires_in) || 3600) * 1000 };
    return cached.token;
  };
}

function createFirebaseStore({ url, account, secret, fetchImpl = fetch }) {
  const base = String(url).replace(/\/+$/, '');
  const tokens = account ? createServiceAccountTokens({ account, fetchImpl }) : null;

  async function call(method, path, body) {
    cleanPath(path);
    const q = secret ? `?auth=${encodeURIComponent(secret)}` : `?access_token=${encodeURIComponent(await tokens())}`;
    const res = await fetchImpl(`${base}/${path}.json${q}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`firebase ${method} ${res.status}`);
    return res.status === 204 ? null : res.json();
  }
  return {
    kind: 'firebase',
    get: (path) => call('GET', path),
    set: (path, value) => (value === null || value === undefined ? call('DELETE', path) : call('PUT', path, value)).then(() => undefined),
    update: (path, patch) => call('PATCH', path, patch).then(() => undefined),
    remove: (path) => call('DELETE', path).then(() => undefined),
    async push(path, value) { const k = pushKey(); await call('PUT', `${path}/${k}`, value); return k; }
  };
}

function createStore(env = process.env, fetchImpl = fetch) {
  const url = env.FIREBASE_DB_URL;
  if (url && (env.FIREBASE_SERVICE_ACCOUNT || env.FIREBASE_DB_SECRET)) {
    let account = null;
    if (env.FIREBASE_SERVICE_ACCOUNT) {
      try { account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT); } catch (e) { console.error('FIREBASE_SERVICE_ACCOUNT არასწორი JSON-ია'); }
      if (account && account.private_key) account.private_key = String(account.private_key).replace(/\\n/g, '\n');
    }
    if (account || env.FIREBASE_DB_SECRET) return createFirebaseStore({ url, account, secret: env.FIREBASE_DB_SECRET, fetchImpl });
  }
  return createMemoryStore();
}

module.exports = { createStore, createMemoryStore, createFirebaseStore, createServiceAccountTokens, pushKey };
