'use strict';
require('./helpers/mini-express');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server');
const { createMemoryStore, createFirebaseStore } = require('../lib/store');
const { uidOf } = require('../lib/auth');

const ADMIN = 'sarkmmg@gmail.com';
const tokens = { 'admin-token-aaaaaaaaaaaaaaaa': { email: ADMIN, name: 'Admin' }, 'user1-token-aaaaaaaaaaaaaaaa': { email: 'u1@example.com', name: 'User One', picture: 'https://x/p.png' }, 'user2-token-aaaaaaaaaaaaaaaa': { email: 'u2@example.com', name: 'User Two' } };
const fakeFetch = async (url, opts) => {
  const t = String((opts.headers.authorization || '')).replace('Bearer ', '');
  const u = tokens[t];
  if (!u) return { ok: false, status: 401, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => ({ ...u, email_verified: true }) };
};

let server, base, dataStore;
test.before(async () => {
  dataStore = createMemoryStore();
  const app = createApp({ dataStore, fetchImpl: fakeFetch });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.closeAllConnections && server.closeAllConnections(); server.close(); });

const call = (method, path, tok, body) => fetch(base + path, {
  method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
  body: method === 'POST' ? JSON.stringify(body || {}) : undefined
}).then(async (r) => ({ status: r.status, body: await r.json() }));
const A = 'admin-token-aaaaaaaaaaaaaaaa', U1 = 'user1-token-aaaaaaaaaaaaaaaa', U2 = 'user2-token-aaaaaaaaaaaaaaaa';
const uid1 = uidOf('u1@example.com'), uid2 = uidOf('u2@example.com');

test('ავტორიზაცია: ტოკენის გარეშე 401, ადმინის გზა არაადმინს 404', async () => {
  assert.equal((await call('POST', '/api/me/hello')).status, 401);
  assert.equal((await call('GET', '/api/admin/users', U1)).status, 404);
  assert.equal((await call('GET', '/api/admin/users', 'bad-token-aaaaaaaaaaaaaaaaaaa')).status, 401);
  assert.equal((await call('GET', '/api/admin/users', A)).status, 200);
});

test('hello: მომხმარებელი იქმნება, შეზღუდვები უხილავია ნაგულისხმევად', async () => {
  const r = await call('POST', '/api/me/hello', U1, { ver: '2.1.0', role: 'car' });
  assert.equal(r.body.ok, true);
  assert.equal(r.body.points, undefined);
  assert.equal(r.body.ban, undefined);
  assert.equal(r.body.consent, 'unknown');
  assert.equal(r.body.isAdmin, false);
  await call('POST', '/api/me/hello', U2, {});
  assert.equal((await call('POST', '/api/me/hello', A)).body.isAdmin, true);
});

test('მდებარეობა: თანხმობის გარეშე 403, თანხმობის შემდეგ ჩანს ადმინში, გაუქმებისას იშლება', async () => {
  assert.equal((await call('POST', '/api/me/loc', U1, { lat: 41.7, lon: 44.8, speed: 30 })).status, 403);
  await call('POST', '/api/me/consent', U1, { granted: true });
  assert.equal((await call('POST', '/api/me/loc', U1, { lat: 41.7, lon: 44.8, speed: 30 })).status, 200);
  let users = (await call('GET', '/api/admin/users', A)).body.users;
  const me = users.find((u) => u.uid === uid1);
  assert.equal(me.loc.lat, 41.7);
  assert.equal(me.consent, true);
  await call('POST', '/api/me/consent', U1, { granted: false });
  users = (await call('GET', '/api/admin/users', A)).body.users;
  assert.equal(users.find((u) => u.uid === uid1).loc, null);
  assert.equal((await call('POST', '/api/me/loc', U1, { lat: 0, lon: 0 })).status, 400);
});

test('შეტყობინებები: პირადი და საერთო მოდის inbox-ში', async () => {
  assert.equal((await call('POST', '/api/admin/message', U1, { uid: uid1, title: 'x' })).status, 404);
  assert.equal((await call('POST', '/api/admin/message', A, { uid: uid1, title: 'გამარჯობა', text: 'ტესტი' })).status, 200);
  assert.equal((await call('POST', '/api/admin/message', A, { uid: 'all', title: 'სიახლე', text: 'ახალი ფუნქცია' })).status, 200);
  assert.equal((await call('POST', '/api/admin/message', A, { uid: 'f'.repeat(24), title: 'x' })).status, 404);
  const i1 = (await call('GET', '/api/me/inbox', U1)).body.items;
  const i2 = (await call('GET', '/api/me/inbox', U2)).body.items;
  assert.equal(i1.length, 2);
  assert.equal(i2.length, 1);
  assert.equal(i2[0].type, 'news');
});

test('ქულები და ბლოკი: გამორთულისას მომხმარებელი არაფერს ხედავს, ჩართულისას ხედავს', async () => {
  await call('POST', '/api/admin/points', A, { uid: uid2, delta: -30, reason: 'ტესტი' });
  await call('POST', '/api/admin/ban', A, { uid: uid2, hours: 0, reason: 'წესები' });
  let h = (await call('POST', '/api/me/hello', U2, {})).body;
  assert.equal(h.ban, undefined);
  assert.equal(h.points, undefined);
  await call('POST', '/api/admin/config', A, { restrictions: { enabled: true } });
  h = (await call('POST', '/api/me/hello', U2, {})).body;
  assert.equal(h.points, 70);
  assert.equal(h.ban.until, 0);
  await call('POST', '/api/admin/ban', A, { uid: uid2, hours: null });
  h = (await call('POST', '/api/me/hello', U2, {})).body;
  assert.equal(h.ban, undefined);
  await call('POST', '/api/admin/config', A, { restrictions: { enabled: false } });
  const log = (await call('GET', '/api/admin/log', A)).body;
  assert.ok(log.audit.some((x) => x.action === 'ban'));
});

test('დარღვევები: დეტექცია გამორთულია → არაფერი; ჩართულისას pending, დადასტურება აკლებს ქულებს; run:true გათავისუფლებულია', async () => {
  await call('POST', '/api/me/consent', U1, { granted: true });
  const loc = (extra) => call('POST', '/api/me/loc', U1, { lat: 41.7, lon: 44.8, ...extra });
  const cloud = (await import('../lib/cloud.js')).createCloud;
  assert.ok(cloud);
  await call('POST', '/api/admin/config', A, { detection: { enabled: true, minReports: 1, cooldownMin: 1, absoluteMaxKmh: 160 } });
  await loc({ speed: 250, run: true });
  assert.equal((await call('GET', '/api/admin/log', A)).body.violations.length, 0);
  await new Promise((r) => setTimeout(r, 4100));
  await loc({ speed: 250 });
  const v = (await call('GET', '/api/admin/log', A)).body.violations;
  assert.equal(v.length, 1);
  assert.equal(v[0].status, 'pending');
  const before = (await call('GET', '/api/admin/users', A)).body.users.find((u) => u.uid === uid1).points;
  await call('POST', '/api/admin/violation', A, { id: v[0].id, action: 'confirm' });
  const after = (await call('GET', '/api/admin/users', A)).body.users.find((u) => u.uid === uid1).points;
  assert.equal(after, before - 5);
});

test('ლიდერბორდი: opt-in, დამაჯერებლობა, საუკეთესო შედეგი, ჩემპიონი, მეილი არ ჩანს', async () => {
  const run = (tok, metric, ms) => call('POST', '/api/me/run', tok, { metric, ms, car: { model: 'Model 3', year: 2022 } });
  assert.equal((await run(U1, 'z100', 4000)).status, 403);
  await call('POST', '/api/me/leaderboard', U1, { optIn: true, displayName: 'Giorgi' });
  await call('POST', '/api/me/leaderboard', U2, { optIn: true });
  assert.equal((await run(U1, 'z100', 500)).status, 400);
  assert.equal((await run(U1, 'bad', 4000)).status, 400);
  assert.equal((await run(U1, 'z100', 4500)).body.improved, true);
  assert.equal((await run(U1, 'z100', 5000)).body.improved, false);
  assert.equal((await run(U2, 'z100', 6000)).body.rank, 2);
  let lb = (await call('GET', '/api/leaderboard')).body;
  assert.equal(lb.champion, undefined);
  await run(U1, 'z200', 15000); await run(U1, 'r100200', 7000);
  lb = (await call('GET', '/api/leaderboard')).body;
  assert.equal(lb.champion.name, 'Giorgi');
  assert.equal(lb.champion.times.z100, 4500);
  assert.ok(!JSON.stringify(lb).includes('example.com'));
  await run(U2, 'z200', 12000);
  assert.equal((await call('GET', '/api/leaderboard')).body.champion, undefined);
  await call('POST', '/api/admin/lb-delete', A, { metric: 'z200', uid: uid2 });
  assert.ok((await call('GET', '/api/leaderboard')).body.champion);
});

test('გასაჩივრება და სტატისტიკა', async () => {
  assert.equal((await call('POST', '/api/me/appeal', U2, { text: 'ა' })).status, 400);
  assert.equal((await call('POST', '/api/me/appeal', U2, { text: 'შეცდომაა' })).status, 200);
  const s = (await call('GET', '/api/admin/overview', A)).body;
  assert.equal(s.stats.storage, 'memory');
  assert.equal(s.stats.openAppeals, 1);
});

test('store: memory push/update/remove და Firebase REST მოთხოვნები', async () => {
  const s = createMemoryStore();
  const k = await s.push('a/b', { x: 1 });
  await s.update(`a/b/${k}`, { y: 2, x: null });
  assert.deepEqual(await s.get(`a/b/${k}`), { y: 2 });
  await s.remove('a');
  assert.equal(await s.get('a'), null);
  await assert.rejects(() => s.get('a/b.c'));
  const calls = [];
  const fb = createFirebaseStore({ url: 'https://db.example/', secret: 'S', fetchImpl: async (u, o) => { calls.push([o.method, u]); return { ok: true, status: 200, json: async () => ({ v: 1 }) }; } });
  assert.deepEqual(await fb.get('users/x'), { v: 1 });
  await fb.set('users/x', { a: 1 });
  assert.equal(calls[0][1], 'https://db.example/users/x.json?auth=S');
  assert.equal(calls[1][0], 'PUT');
});
