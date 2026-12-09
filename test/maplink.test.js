'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseMapsUrl, resolveMapLink, allowedUrl } = require('../lib/maplink');

test('parseMapsUrl: @lat,lon, !3d!4d, ?q=lat,lon', () => {
  assert.deepEqual(parseMapsUrl('https://www.google.com/maps/place/Rustaveli/@41.7,44.8,17z'), { lat: 41.7, lon: 44.8, name: 'Rustaveli' });
  assert.equal(parseMapsUrl('https://www.google.com/maps/place/X/data=!3d41.1!4d44.2').lat, 41.1);
  assert.equal(parseMapsUrl('https://www.google.com/maps?q=41.5,44.5').lon, 44.5);
  assert.equal(parseMapsUrl('https://www.google.com/maps/place/Foo+Bar/').name, 'Foo Bar');
});

test('allowedUrl: უცხო ჰოსტი და http იბლოკება (SSRF)', () => {
  assert.equal(allowedUrl('http://maps.app.goo.gl/x'), null);
  assert.equal(allowedUrl('https://evil.com/maps'), null);
  assert.equal(allowedUrl('https://169.254.169.254/'), null);
  assert.ok(allowedUrl('https://maps.app.goo.gl/abc'));
});

test('resolveMapLink: მოკლე ლინკის redirect-ს მიჰყვება, უცხო ჰოსტზე არ გადადის', async () => {
  const ok = async () => ({ status: 302, headers: new Map([['location', 'https://www.google.com/maps/place/A/@41.2,44.3,15z']]) });
  assert.deepEqual(await resolveMapLink('https://maps.app.goo.gl/abc', ok), { lat: 41.2, lon: 44.3, name: 'A' });
  let called = 0;
  const bad = async () => { called++; return { status: 302, headers: new Map([['location', 'http://127.0.0.1/admin']]) }; };
  assert.equal(await resolveMapLink('https://maps.app.goo.gl/abc', bad), null);
  assert.equal(called, 1);
});
