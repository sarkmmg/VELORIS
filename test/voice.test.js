'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { voiceParse } = require('../public/js/voice.js');

const eq = (t, exp) => assert.deepEqual(voiceParse(t), exp, t);

test('ტაბები', () => {
  eq('ჩართე იუთუბი', { type: 'tab', tab: 'youtube' });
  eq('გახსენი მუსიკა', { type: 'tab', tab: 'music' });
  eq('ტვ', { type: 'tab', tab: 'tv' });
  eq('გადადი მთავარზე'.replace('მთავარზე', 'მთავარი'), { type: 'tab', tab: 'home' });
  eq('გახსენი მანქანა', { type: 'tab', tab: 'vehicle' });
});

test('ძიება და ჩართვა', () => {
  eq('მოძებნე ქართული მუსიკა', { type: 'search', q: 'ქართული', music: true });
  eq('დაუკარი ბიგა სიმღერა', { type: 'search', q: 'ბიგა', music: true });
  eq('მოძებნე რეცეპტი', { type: 'search', q: 'რეცეპტი', music: false });
});

test('ნავიგაცია', () => {
  eq('წამიყვანე რუსთაველის გამზირზე', { type: 'nav', q: 'რუსთაველის გამზირზე' });
  eq('მიმიყვანე სახლში', { type: 'nav', q: 'სახლი' });
});

test('პლეერი', () => {
  eq('შემდეგი', { type: 'player', cmd: 'next' });
  eq('წინა', { type: 'player', cmd: 'prev' });
  eq('პაუზა', { type: 'player', cmd: 'pause' });
  eq('გააგრძელე', { type: 'player', cmd: 'play' });
  eq('ხმას დაუწიე', { type: 'player', cmd: 'voldown' });
  eq('მოუმატე ხმას', { type: 'player', cmd: 'volup' });
  eq('გამორთე ხმა', { type: 'player', cmd: 'mute' });
});

test('UI და უცნობი', () => {
  eq('გახსენი შეტყობინებები', { type: 'ui', ui: 'notif' });
  eq('ლიდერბორდი', { type: 'ui', ui: 'leader' });
  assert.equal(voiceParse('ბლა ბლა'), null);
  assert.equal(voiceParse(''), null);
});
