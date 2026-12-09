'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
global.appState = {}; // cloud.js-ს არ სჭირდება ჩატვირთვისას, მაგრამ უსაფრთხოებისთვის
const { runCreate, runFeed } = require('../public/js/cloud.js');

const feed = (metric, samples) => { const s = runCreate(metric); samples.forEach(([v, t]) => runFeed(s, v, t)); return s; };

test('0-100: ინტერპოლაცია ორ GPS ნიმუშს შორის', () => {
  // v = 10*t (კმ/სთ წამში): 0 წმ-ზე დგას, 100 კმ/სთ 10 წმ-ზე
  const sm = [[0, 0], [0, 1000], [0, 2000], [10, 3000], [20, 4000]];
  for (let i = 5; i <= 12; i++) sm.push([(i - 2) * 10, i * 1000]);
  const s = feed('z100', sm);
  assert.equal(s.phase, 'done');
  assert.ok(Math.abs(s.result - 10000) < 300, `result ${s.result}`);
});

test('გადაკვეთა ნიმუშებს შორის: ზუსტად 100 კმ/სთ ინტერპოლირდება', () => {
  const s = feed('z100', [[0, 0], [0, 1000], [30, 2000], [60, 3000], [90, 4000], [120, 5000]]);
  assert.equal(s.phase, 'done');
  // 100 კმ/სთ = 4000 + 1000*(10/30) = 4333 მს; დაწყება ~1000 მს
  assert.ok(Math.abs(s.result - 3333) < 150, `result ${s.result}`);
});

test('100-200: დაწყება 100-ის გადაკვეთისას', () => {
  const s = feed('r100200', [[80, 0], [90, 1000], [110, 2000], [150, 3000], [190, 4000], [210, 5000]]);
  assert.equal(s.phase, 'done');
  assert.ok(s.result > 2500 && s.result < 3500, `result ${s.result}`);
});

test('შეწყვეტა: სიჩქარის დაცემა და GPS-ის გაწყვეტა', () => {
  assert.equal(feed('z100', [[0, 0], [0, 1000], [30, 2000], [60, 3000], [40, 4000]]).phase, 'abort');
  assert.equal(feed('z100', [[0, 0], [0, 1000], [30, 2000], [60, 9000]]).phase, 'abort');
});

test('არ იწყება, თუ მანქანა არ იდგა', () => {
  const s = feed('z100', [[50, 0], [70, 1000], [90, 2000], [110, 3000]]);
  assert.notEqual(s.phase, 'done');
});
