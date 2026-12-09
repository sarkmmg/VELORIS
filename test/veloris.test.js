const test = require('node:test');
const assert = require('node:assert/strict');
const pair = require('../lib/pair');
const maplink = require('../lib/maplink');
const youtube = require('../lib/youtube');
const telemetry = require('../lib/telemetry');

test('Bidirectional Google Auto-Sync: Phone -> Car', () => {
  const { session } = pair.createSession(null);
  const res = pair.confirmPair(session.code, 'driver@gmail.com');
  assert.equal(res.ok, true);
  assert.equal(res.session.syncDirection, 'phone_to_car');
  assert.equal(res.session.carGoogleEmail, 'driver@gmail.com');
});

test('Bidirectional Google Auto-Sync: Car -> Phone', () => {
  const { session } = pair.createSession('tesla@gmail.com');
  const res = pair.confirmPair(session.code, null);
  assert.equal(res.ok, true);
  assert.equal(res.session.syncDirection, 'car_to_phone');
  assert.equal(res.session.phoneGoogleEmail, 'tesla@gmail.com');
});

test('MapLink extracts coordinates accurately', () => {
  const res = maplink.parseMapLink('https://maps.google.com/?q=41.7151,44.8271');
  assert.equal(res.type, 'coordinates');
  assert.equal(res.lat, 41.7151);
  assert.equal(res.lng, 44.8271);
});

test('YouTube ID extractor handles full and short URLs', () => {
  assert.equal(youtube.extractVideoId('https://youtu.be/jfKfPfyJRdk'), 'jfKfPfyJRdk');
  assert.equal(youtube.isValidId('jfKfPfyJRdk'), true);
});

test('Telemetry merges partial TPMS updates cleanly', () => {
  const updated = telemetry.updateTelemetry('VLR-999', { batteryPct: 18, tiresBar: { rr: 2.1 } });
  assert.equal(updated.batteryPct, 18);
  assert.equal(updated.tiresBar.rr, 2.1);
  assert.equal(updated.tiresBar.fl, 2.9);
});