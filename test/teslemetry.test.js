'use strict';
require('./helpers/mini-express');
const test = require('node:test');
const assert = require('node:assert/strict');
const { flatten, createTeslemetryHandler } = require('../lib/teslemetry');

const sample = { response: { charge_state: { battery_level: 80, battery_range: 200, charging_state: 'Charging', charger_power: 11, minutes_to_full_charge: 30, charge_limit_soc: 90 }, climate_state: { inside_temp: 21.5, outside_temp: 4 }, vehicle_state: { odometer: 1000, locked: true, sentry_mode: false, tpms_pressure_fl: 2.9, tpms_pressure_fr: 2.8, tpms_pressure_rl: 2.9, tpms_pressure_rr: 2.9, car_version: '2025.2.6 abc' }, drive_state: { timestamp: 1733300000000 } } };

test('flatten: Fleet ფორმატი → ბრტყელი გასაღებები', () => {
  const f = flatten(sample);
  assert.equal(f.battery_level, 80);
  assert.equal(f.range_mi, 200);
  assert.equal(f.locked, true);
  assert.equal(f.charging.powerKw, 11);
  assert.equal(f.tpms_fl, 2.9);
  assert.equal(f.car_version, '2025.2.6');
  assert.equal(f.timestamp, 1733300000000);
});

function run(handler, headers, query) {
  return new Promise((resolve) => {
    const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { resolve({ code: this.code, body: b }); } };
    handler({ headers, query: query || {} }, res);
  });
}

test('handler: ტოკენის შემოწმება, VIN-ის ავტოპოვნა, ძილი, ტოკენის შეცდომა', async () => {
  const calls = [];
  let mode = 'ok';
  const fetchImpl = async (url, o) => {
    calls.push([url, o.headers.authorization]);
    if (mode === 'bad') return { ok: false, status: 401, json: async () => ({}) };
    if (url.endsWith('/api/1/vehicles')) return { ok: true, status: 200, json: async () => ({ response: [{ vin: '7SAYGDEE5LF000001' }] }) };
    if (mode === 'asleep') return { ok: false, status: 408, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => sample };
  };
  const h = createTeslemetryHandler({ fetchImpl });
  assert.equal((await run(h, {})).code, 401);
  assert.equal((await run(h, { 'x-tesla-token': 'a'.repeat(20) }, { vin: 'bad' })).code, 400);
  const ok = await run(h, { 'x-tesla-token': 'a'.repeat(20) });
  assert.equal(ok.body.ok, true);
  assert.equal(ok.body.vin, '7SAYGDEE5LF000001');
  assert.equal(calls[1][0], 'https://api.teslemetry.com/api/1/vehicles/7SAYGDEE5LF000001/vehicle_data');
  mode = 'asleep';
  assert.equal((await run(h, { 'x-tesla-token': 'a'.repeat(20) }, { vin: '7SAYGDEE5LF000001' })).body.error, 'asleep');
  mode = 'bad';
  assert.equal((await run(h, { 'x-tesla-token': 'a'.repeat(20) }, { vin: '7SAYGDEE5LF000001' })).code, 401);
});
