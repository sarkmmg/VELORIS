'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPairStore, normalizeCode, PairError } = require('../lib/pair');

const car = { code: 'tm-1234', email: 'Driver@Example.com', deviceId: 'car-device-1' };

function expectErr(fn, status, code) {
  assert.throws(fn, (e) => e instanceof PairError && e.status === status && (!code || e.code === code));
}

test('normalizeCode: 4 ციფრი → TM-XXXX', () => {
  assert.equal(normalizeCode(' 1234 '), 'TM-1234');
  assert.equal(normalizeCode('tm-9876'), 'TM-9876');
});

test('register + join: Mail და კოდი უნდა ემთხვეოდეს', () => {
  const store = createPairStore();
  const reg = store.register(car);
  assert.equal(reg.code, 'TM-1234');
  const joined = store.join({ code: '1234', email: 'driver@example.com', deviceId: 'phone-1' }, '9.9.9.9');
  assert.ok(joined.token && joined.token !== reg.token);
  expectErr(() => store.join({ code: 'TM-1234', email: 'other@example.com', deviceId: 'phone-2' }, '9.9.9.9'), 403, 'no_match');
  expectErr(() => store.join({ code: 'TM-0000', email: 'driver@example.com', deviceId: 'phone-2' }, '9.9.9.9'), 403, 'no_match');
});

test('register: სხვა მოწყობილობა იგივე კოდზე → 409, იგივე მოწყობილობა → იგივე token', () => {
  const store = createPairStore();
  const a = store.register(car);
  expectErr(() => store.register({ ...car, deviceId: 'intruder-1' }), 409, 'code_taken');
  assert.equal(store.register(car).token, a.token);
  const b = store.register({ ...car, email: 'new@example.com' }); // Mail შეიცვალა → ახალი ოთახი
  assert.notEqual(b.token, a.token);
});

test('ვალიდაცია: ცუდი კოდი/mail/deviceId', () => {
  const store = createPairStore();
  expectErr(() => store.register({ ...car, code: 'XX' }), 400, 'bad_code');
  expectErr(() => store.register({ ...car, email: 'nope' }), 400, 'bad_email');
  expectErr(() => store.register({ ...car, deviceId: '' }), 400, 'bad_device');
});

test('brute-force დაცვა: 10 ჩავარდნის შემდეგ 429', () => {
  const store = createPairStore();
  store.register(car);
  for (let i = 0; i < 10; i++) {
    expectErr(() => store.join({ code: 'TM-1235', email: 'driver@example.com', deviceId: 'phone' + i }, '5.5.5.5'), 403);
  }
  expectErr(() => store.join({ code: 'TM-1234', email: 'driver@example.com', deviceId: 'phoneX' }, '5.5.5.5'), 429, 'too_many_attempts');
  // სხვა IP-ს არ ეხება
  assert.ok(store.join({ code: 'TM-1234', email: 'driver@example.com', deviceId: 'phoneY' }, '6.6.6.6').token);
});

test('ბრძანება: ვალიდაცია, token-ის შემოწმება, long-poll გაღვიძება', async () => {
  const store = createPairStore();
  const reg = store.register(car);
  const phone = store.join({ code: 'TM-1234', email: car.email, deviceId: 'phone-1' }, 'ip');

  expectErr(() => store.pushCommand('TM-1234', 'wrong-token', { type: 'NEXT' }), 401);
  expectErr(() => store.pushCommand('TM-1234', phone.token, { type: 'REBOOT' }), 400, 'bad_command');
  expectErr(() => store.pushCommand('TM-1234', phone.token, { type: 'SEEK', payload: {} }), 400);
  expectErr(() => store.poll('TM-1234', phone.token, 0, 0), 403, 'car_only');

  // მანქანა ელოდება → ტელეფონი აგზავნის → poll მაშინვე პასუხობს
  const pending = store.poll('TM-1234', reg.token, 0, 5000);
  store.pushCommand('TM-1234', phone.token, { type: 'SEEK', payload: { percent: 250 } });
  const out = await pending;
  assert.equal(out.commands.length, 1);
  assert.deepEqual(out.commands[0], { seq: 1, type: 'SEEK', payload: { percent: 100 } });
  assert.equal(out.controllers, 1);

  // since გაფილტრავს უკვე მიღებულს; timeout → ცარიელი სია
  const again = await store.poll('TM-1234', reg.token, out.seq, 30);
  assert.deepEqual(again.commands, []);
});

test('ძველი ბრძანება (>60 წმ) აღარ ბრუნდება', async () => {
  let t = 1000;
  const store = createPairStore({ now: () => t });
  const reg = store.register(car);
  const phone = store.join({ code: 'TM-1234', email: car.email, deviceId: 'phone-1' }, 'ip');
  store.pushCommand('TM-1234', phone.token, { type: 'NEXT' });
  t += 61000;
  const out = await store.poll('TM-1234', reg.token, 0, 0);
  assert.deepEqual(out.commands, []);
});

test('სტატუსი: მხოლოდ მანქანა წერს, ორივე კითხულობს; გასუფთავება', () => {
  const store = createPairStore();
  const reg = store.register(car);
  const phone = store.join({ code: 'TM-1234', email: car.email, deviceId: 'phone-1' }, 'ip');
  expectErr(() => store.setState('TM-1234', phone.token, { title: 'x' }), 403, 'car_only');
  store.setState('TM-1234', reg.token, { title: 'A'.repeat(500), isPlaying: 1, progress: 150, context: 'music', evil: '<script>' });
  const { state, carOnline } = store.getState('TM-1234', phone.token);
  assert.equal(state.title.length, 200);
  assert.equal(state.isPlaying, true);
  assert.equal(state.progress, 100);
  assert.equal(state.context, 'music');
  assert.equal(state.evil, undefined);
  assert.equal(carOnline, true);
});

test('leave: ტელეფონი გადის, მანქანა ოთახს ხურავს; ვადაგასული ოთახი იშლება', () => {
  let t = 0;
  const store = createPairStore({ now: () => t });
  const reg = store.register(car);
  const phone = store.join({ code: 'TM-1234', email: car.email, deviceId: 'phone-1' }, 'ip');
  store.leave('TM-1234', phone.token, 'phone-1');
  assert.equal(store._rooms.get('TM-1234').controllers.size, 0);
  store.leave('TM-1234', reg.token);
  assert.equal(store._rooms.size, 0);

  store.register(car);
  t += 7 * 60 * 60 * 1000;
  store.sweep();
  assert.equal(store._rooms.size, 0);
});

test('PLAY_TRACK: რიგი, index, პოზიცია ვალიდირდება და იწმინდება', async () => {
  const store = createPairStore();
  const reg = store.register(car);
  const phone = store.join({ code: 'TM-1234', email: car.email, deviceId: 'phone-1' }, 'ip');
  const track = (id) => ({ id, title: 'T'.repeat(300), channel: 'C', thumb: 'https://i.ytimg.com/vi/x/hq.jpg', evil: 1 });

  expectErr(() => store.pushCommand('TM-1234', phone.token, { type: 'PLAY_TRACK', payload: { queue: [], index: 0 } }), 400);
  expectErr(() => store.pushCommand('TM-1234', phone.token, { type: 'PLAY_TRACK', payload: { queue: [track('dQw4w9WgXcQ')], index: 3 } }), 400);
  expectErr(() => store.pushCommand('TM-1234', phone.token, { type: 'PLAY_TRACK', payload: { queue: [track('bad id!')], index: 0 } }), 400);

  store.pushCommand('TM-1234', phone.token, {
    type: 'PLAY_TRACK',
    payload: { queue: [track('dQw4w9WgXcQ'), track('jfKfPfyJRdk'), { id: 'junk' }], index: 1, context: 'music', positionSec: 83.5 }
  });
  const out = await store.poll('TM-1234', reg.token, 0, 0);
  const p = out.commands[0].payload;
  assert.equal(p.queue.length, 2);          // არასწორი ელემენტი გაიფილტრა
  assert.equal(p.queue[0].title.length, 200);
  assert.equal(p.queue[0].evil, undefined);
  assert.equal(p.index, 1);
  assert.equal(p.context, 'music');
  assert.equal(p.positionSec, 83.5);
  assert.equal(p.play, true);
});

test('NAVIGATE და SEEK(seconds)', async () => {
  const store = createPairStore();
  const reg = store.register(car);
  const phone = store.join({ code: 'TM-1234', email: car.email, deviceId: 'phone-1' }, 'ip');
  expectErr(() => store.pushCommand('TM-1234', phone.token, { type: 'NAVIGATE', payload: { q: '  ' } }), 400);
  store.pushCommand('TM-1234', phone.token, { type: 'NAVIGATE', payload: { q: 'თბილისის აეროპორტი' } });
  store.pushCommand('TM-1234', phone.token, { type: 'SEEK', payload: { seconds: 61 } });
  store.pushCommand('TM-1234', phone.token, { type: 'CLEAR_ROUTE' });
  const out = await store.poll('TM-1234', reg.token, 0, 0);
  assert.deepEqual(out.commands.map(c => c.type), ['NAVIGATE', 'SEEK', 'CLEAR_ROUTE']);
  assert.equal(out.commands[0].payload.q, 'თბილისის აეროპორტი');
  assert.deepEqual(out.commands[1].payload, { seconds: 61 });
});

test('settings სინქრონი: whitelist, rev, long-poll გაღვიძება, მანქანის საწყისი მნიშვნელობები', async () => {
  const store = createPairStore();
  const reg = store.register(car);
  assert.equal(reg.settingsRev, 0);
  const phone = store.join({ code: 'TM-1234', email: car.email, deviceId: 'phone-1' }, 'ip');
  assert.equal(phone.settings.rev, 0);

  expectErr(() => store.pushSettings('TM-1234', phone.token, { apiKey: 'SECRET', brightness: 50 }), 400, 'bad_settings');
  expectErr(() => store.pushSettings('TM-1234', phone.token, { speedUnit: 'furlongs' }), 400, 'bad_settings');

  // მანქანა ელოდება → ტელეფონი ცვლის პარამეტრს → poll ბრუნდება settings-ით
  const pending = store.poll('TM-1234', reg.token, 0, 5000, null, 0);
  const res = store.pushSettings('TM-1234', phone.token, { speedUnit: 'mph', toleranceValue: 7, apiKey: 'x', autoNext: false });
  assert.equal(res.rev, 1);
  const polled = await pending;
  assert.deepEqual(polled.settings, { rev: 1, data: { speedUnit: 'mph', toleranceValue: 7, autoNext: false } });

  // უკვე ნანახი rev აღარ ბრუნდება
  const again = await store.poll('TM-1234', reg.token, polled.seq, 20, null, 1);
  assert.equal(again.settings, undefined);

  // მანქანის ცვლილება ჩანს ტელეფონის state-ში
  store.pushSettings('TM-1234', reg.token, { toleranceValue: 12 });
  const st = store.getState('TM-1234', phone.token);
  assert.equal(st.settings.rev, 2);
  assert.equal(st.settings.data.toleranceValue, 12);
  assert.equal(st.settings.data.speedUnit, 'mph');
});

test('state: telemetry, პოზიცია და დანიშნულება იწმინდება', () => {
  const store = createPairStore();
  const reg = store.register(car);
  store.setState('TM-1234', reg.token, {
    title: 'x', positionSec: 12.7, durationSec: 99999999, destination: 'აეროპორტი',
    telemetry: { speedKmh: 77.6, limitKmh: 60, road: 'რუსთაველი', overspeed: 1, moving: true, hack: 'x' }
  });
  const { state } = store.getState('TM-1234', reg.token);
  assert.equal(state.positionSec, 12.7);
  assert.equal(state.durationSec, 86400);
  assert.deepEqual(state.telemetry, { speedKmh: 78, limitKmh: 60, road: 'რუსთაველი', overspeed: true, moving: true });
  assert.equal(state.destination, 'აეროპორტი');
});

test('QR key: Mail-ის გარეშე რეგისტრაცია, ტელეფონი key-ით უერთდება და Mail-ს მიაბამს ოთახს', () => {
  const store = createPairStore();
  const reg = store.register({ code: 'TM-4321', deviceId: 'car-noemail' });
  assert.match(reg.key, /^[a-f0-9]{24}$/);
  assert.equal(reg.email, '');
  // არასწორი key და Mail-ის გარეშე → უარი
  expectErr(() => store.join({ code: 'TM-4321', key: 'a'.repeat(24), deviceId: 'phone0' }, '1.1.1.1'), 403, 'no_match');
  const j = store.join({ code: 'TM-4321', key: reg.key, email: 'Me@Example.com', deviceId: 'phone0' }, '1.1.1.1');
  assert.equal(j.email, 'me@example.com');
  // მანქანა poll-ში იღებს Mail-ს და ტელეფონების რაოდენობას
  return store.poll('TM-4321', reg.token, 0, 0).then((p) => {
    assert.equal(p.email, 'me@example.com');
    assert.equal(p.controllers, 1);
    // ამის შემდეგ Mail+კოდი ახალ ტელეფონზეც მუშაობს
    const j2 = store.join({ code: 'TM-4321', email: 'me@example.com', deviceId: 'phoneX' }, '1.1.1.1');
    assert.ok(j2.token);
  });
});

test('leave: ტელეფონის გათიშვა მანქანის poll-ს მაშინვე აღვიძებს', async () => {
  const store = createPairStore();
  const reg = store.register({ ...car, deviceId: 'car-leave1' });
  const j = store.join({ code: 'TM-1234', email: car.email, deviceId: 'phoneL' }, '2.2.2.2');
  const waiting = store.poll('TM-1234', reg.token, 0, 5000);
  store.leave('TM-1234', j.token, 'phoneL');
  const res = await waiting;
  assert.equal(res.controllers, 0);
});
