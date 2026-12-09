'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createVehicleTelemetry, sanitize } = require('../lib/vehicleTelemetry');
const { createStore } = require('../lib/store');

const VIN = '5YJ3E1EA7KF317000';
const mkRes = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };

test('sanitize ჭრის უცნობ ველებს და ზღვრებს', () => {
  const d = sanitize({ battery: 140, rangeKm: 380, evil: 'x', tires: { fl: 2.9 }, charging: { state: 'Charging', powerKw: 11 } }, 5);
  assert.equal(d.battery, null);
  assert.equal(d.rangeKm, 380);
  assert.equal(d.tires.fl, 2.9);
  assert.equal(d.evil, undefined);
  assert.equal(d.updatedAt, 5);
});

test('ჩაწერა და წაკითხვა; სხვა მომხმარებელი ვერ კითხულობს', async () => {
  const store = createStore();
  const vt = createVehicleTelemetry({ store, now: () => 1733400000000 });
  let r = mkRes();
  await vt.ingest({ body: { vin: VIN, battery: 78, rangeKm: 380, locked: true }, user: { uid: 'a' } }, r);
  assert.equal(r.body.ok, true);
  r = mkRes();
  await vt.read({ query: {}, user: { uid: 'a' } }, r);
  assert.equal(r.body.battery, 78);
  assert.equal(r.body.data.rangeKm, 380);
  r = mkRes();
  await vt.read({ query: { vin: VIN }, user: { uid: 'b' } }, r);
  assert.equal(r.code, 403);
  r = mkRes();
  await vt.ingest({ body: { vin: VIN, battery: 1 }, user: { uid: 'b' } }, r);
  assert.equal(r.code, 403);
  r = mkRes();
  await vt.ingest({ body: { vin: 'bad' }, user: { uid: 'a' } }, r);
  assert.equal(r.code, 400);
});

test('აპის მიერ პირდაპირ Firebase-ში ჩაწერილ მონაცემს პირველი მკითხველი ითვისებს', async () => {
  const store = createStore();
  await store.set(`vehicles/${VIN}/telemetry`, { battery: 58, rangeKm: 250 });
  const vt = createVehicleTelemetry({ store, now: () => 1 });
  let r = mkRes();
  await vt.read({ query: { vin: VIN }, user: { uid: 'a' } }, r);
  assert.equal(r.body.battery, 58);
  r = mkRes();
  await vt.read({ query: { vin: VIN }, user: { uid: 'b' } }, r);
  assert.equal(r.code, 403);
});

test('pair: BLE აპი აგზავნის ტელემეტრიას, მანქანა poll-ით იღებს და ბაზაში ინახება', async () => {
  const { createPairStore } = require('../lib/pair');
  const saved = [];
  const ps = createPairStore({ onVehicle: async (email, vin, d) => saved.push([email, vin, d.battery]) });
  const car = ps.register({ code: 'TM-1234', email: 'a@b.co', deviceId: 'car-1' });
  const ph = ps.join({ code: 'TM-1234', email: 'a@b.co', deviceId: 'phone-1' });
  ps.setVehicle('TM-1234', ph.token, { vin: VIN, battery: 61, rangeKm: 300 });
  const r = await ps.poll('TM-1234', car.token, 0, 0, null, 0, 0);
  assert.equal(r.vehicle.battery, 61);
  assert.equal(r.vehicle.vin, VIN);
  assert.equal(saved.length, 1);
  assert.throws(() => ps.setVehicle('TM-1234', ph.token, { vin: 'x' }), /VIN/);
});
