'use strict';
// სერვერის ბოლომდე ტესტი რეალურ HTTP-ზე + core.js-ის TM.pair კლიენტი.
// express ამ გარემოში არ დგას, ამიტომ test/helpers/mini-express.js-ის შემცვლელი გამოიყენება.
require('./helpers/mini-express');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server');

let server, base;
test.before(async () => {
  delete process.env.YOUTUBE_API_KEY;
  const app = createApp();
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.closeAllConnections && server.closeAllConnections(); server.close(); });

const post = (path, body, token) => fetch(base + path, {
  method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-pair-token': token } : {}) },
  body: JSON.stringify(body)
}).then(async (r) => ({ status: r.status, body: await r.json() }));
const get = (path, token) => fetch(base + path, { headers: token ? { 'x-pair-token': token } : {} })
  .then(async (r) => ({ status: r.status, body: await r.json() }));

test('healthz და უცნობი /api მისამართი', async () => {
  assert.equal((await get('/healthz')).body.ok, true);
  assert.equal((await get('/api/nope')).status, 404);
});

test('/api/yt-search: ცარიელი q → 400', async () => {
  const r = await get('/api/yt-search');
  assert.equal(r.status, 400);
  assert.deepEqual(r.body.items, []);
});

test('არასწორი JSON → 400, სერვერი ცოცხალი რჩება', async () => {
  const res = await fetch(base + '/api/pair/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
  assert.equal(res.status, 400);
  assert.equal((await get('/healthz')).status, 200);
});

test('სრული ციკლი HTTP-ზე: register → join → command → poll → state', async () => {
  const email = 'driver@example.com';
  const reg = await post('/api/pair/register', { code: 'TM-4321', email, deviceId: 'car-dev-1' });
  assert.equal(reg.status, 200);
  const join = await post('/api/pair/join', { code: '4321', email, deviceId: 'phone-dev-1' });
  assert.equal(join.status, 200);
  const bad = await post('/api/pair/join', { code: 'TM-4321', email: 'x@y.com', deviceId: 'phone-dev-2' });
  assert.equal(bad.status, 403);

  const pollPromise = get('/api/pair/poll?code=TM-4321&since=0&wait=5', reg.body.token);
  await new Promise(r => setTimeout(r, 50));
  const cmd = await post('/api/pair/command', { code: 'TM-4321', command: { type: 'SEARCH', payload: { q: 'lofi' } } }, join.body.token);
  assert.equal(cmd.status, 200);
  const polled = await pollPromise;
  assert.equal(polled.body.commands[0].type, 'SEARCH');
  assert.equal(polled.body.commands[0].payload.q, 'lofi');

  assert.equal((await post('/api/pair/state', { code: 'TM-4321', state: { title: 'Song', isPlaying: true } }, reg.body.token)).status, 200);
  const st = await get('/api/pair/state?code=TM-4321', join.body.token);
  assert.equal(st.body.state.title, 'Song');
  assert.equal((await get('/api/pair/state?code=TM-4321', 'bad-token')).status, 401);
});

test('core.js TM.pair: მანქანა იღებს ბრძანებას ტელეფონისგან, ტელეფონი ხედავს სტატუსს', async () => {
  // ბრაუზერის გარემოს მინიმალური იმიტაცია
  const mem = new Map();
  const makeStorage = () => ({ getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) });
  globalThis.localStorage = makeStorage();
  globalThis.addEventListener = () => {};
  globalThis.BroadcastChannel = undefined; // Node-ში ღია BroadcastChannel პროცესს არ აცდის გამოსვლას
  delete require.cache[require.resolve('../public/js/core.js')];
  require('../public/js/core.js');
  const TM = globalThis.TM;
  TM.config.base = base;
  assert.ok(TM.session.deviceId().startsWith('dev_'));

  // ლაიქები/მრიცხველი
  assert.equal(TM.favorites.toggleLike({ id: 'abc', title: 'T' }), true);
  assert.equal(TM.favorites.isLiked('abc'), true);
  TM.favorites.recordPlay({ id: 'abc' }); TM.favorites.recordPlay({ id: 'abc' });
  assert.equal(TM.favorites.frequent(1)[0].plays, 2);
  assert.equal(TM.favorites.toggleLike({ id: 'abc' }), false);

  const received = [];
  let peers = -1;
  await TM.pair.startCar({
    code: 'TM-7777', email: 'Me@Example.com',
    getState: () => ({ title: 'Now Playing', isPlaying: true, progress: 42 }),
    onCommand: (c) => received.push(c.type),
    onPeers: (n) => { peers = n; }
  });
  assert.equal(TM.pair.role(), 'car');

  // ტელეფონი იგივე კოდით, იგივე Mail-ით (დიდი/პატარა ასოებით განსხვავებულად)
  const phoneSession = await post('/api/pair/join', { code: 'TM-7777', email: 'me@example.com', deviceId: 'phone-xyz' });
  assert.equal(phoneSession.status, 200);
  await post('/api/pair/command', { code: 'TM-7777', command: { type: 'NEXT' } }, phoneSession.body.token);
  await post('/api/pair/command', { code: 'TM-7777', command: { type: 'PLAY_PAUSE' } }, phoneSession.body.token);

  for (let i = 0; i < 40 && received.length < 2; i++) await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(received, ['NEXT', 'PLAY_PAUSE']);
  assert.equal(peers, 1);

  // car state push ყოველ 3 წმ-ში — ველოდებით პირველ გაგზავნას
  let st;
  for (let i = 0; i < 80; i++) {
    st = await get('/api/pair/state?code=TM-7777', phoneSession.body.token);
    if (st.body.state) break;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.equal(st.body.state.title, 'Now Playing');
  assert.equal(st.body.state.progress, 42);

  TM.pair.stopCar();
  assert.equal(TM.pair.role(), null);
  await new Promise(r => setTimeout(r, 100));
  assert.equal((await get('/api/pair/state?code=TM-7777', phoneSession.body.token)).status, 401);
});
