'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

globalThis.BroadcastChannel = undefined;
require('../public/js/core.js');

test('device.kind: Tesla → car, iPhone/Android → phone, desktop', () => {
  const k = globalThis.TM.device.kind;
  assert.equal(k('Mozilla/5.0 (X11; GNU/Linux) Tesla/2024.8 QtCarBrowser'), 'car');
  assert.equal(k('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148 Safari/604'), 'phone');
  assert.equal(k('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36'), 'phone');
  assert.equal(k('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120'), 'desktop');
});
