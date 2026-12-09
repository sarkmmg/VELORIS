'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMemoryStore } = require('../lib/store');
const { createCloud } = require('../lib/cloud');
const { createSocial, haversine } = require('../lib/social');
const { uidOf } = require('../lib/auth');

function setup() {
  let t = 1_800_000_000_000;
  const now = () => t;
  const store = createMemoryStore();
  const cloud = createCloud({ store, now });
  const s = createSocial({ store, cloud, now });
  const mk = async (email, name) => { const u = { uid: uidOf(email), email, name, picture: '' }; await store.update(`users/${u.uid}`, { email, name, lastSeen: t }); return u; };
  return { s, store, cloud, mk, adv: (ms) => { t += ms; }, now };
}
const admin = { email: 'sarkmmg@gmail.com' };

test('feedback: გაგზავნა, ლიმიტი, ადმინის პასუხი ინბოქსში, FAQ ნაგულისხმევი და რედაქტირება', async () => {
  const { s, mk, store, adv } = setup();
  const u = await mk('a@x.com', 'A');
  assert.equal((await s.submitFeedback(u, { text: 'x' })).status, 400);
  const r = await s.submitFeedback(u, { kind: 'complaint', text: 'არ მუშაობს რუკა' });
  assert.equal(r.status, 200);
  assert.equal((await s.submitFeedback(u, { text: 'კიდევ ერთი' })).status, 429);
  adv(30000);
  const list = (await s.feedbackAdminList()).body.items;
  assert.equal(list.length, 1);
  assert.equal((await s.feedbackReply(admin, { id: list[0].id, reply: 'გამოვასწორებთ' })).status, 200);
  const mine = (await s.myFeedback(u)).body.items[0];
  assert.equal(mine.status, 'answered');
  assert.equal(Object.values((await store.get(`inbox/${u.uid}`)) || {}).length, 1);
  assert.ok((await s.faqList()).body.items.length >= 3);
  const id = (await s.faqSave(admin, { q: 'კითხვა?', a: 'პასუხი' })).body.id;
  assert.equal((await s.faqList()).body.items.length, 1);
  await s.faqDelete(admin, id);
  assert.ok((await s.faqList()).body.items.length >= 3);
});

test('ჩატი: ნაგულისხმევად გამორთულია; ჩართვის შემდეგ slow mode, mute, წაშლა', async () => {
  const { s, mk, cloud, adv } = setup();
  const u = await mk('a@x.com', 'A');
  assert.equal((await s.chatPost(u, { text: 'hi' })).status, 403);
  assert.equal((await s.chatRead()).body.enabled, false);
  await cloud.setConfig({ social: { chat: true, chatSlowSec: 3 } });
  const r = await s.chatPost(u, { text: 'გამარჯობა' });
  assert.equal(r.status, 200);
  assert.equal((await s.chatPost(u, { text: 'კიდევ' })).status, 429);
  adv(4000);
  assert.equal((await s.chatPost(u, { text: 'კიდევ' })).status, 200);
  const items = (await s.chatRead()).body.items;
  assert.equal(items.length, 2);
  assert.ok(!JSON.stringify(items).includes('a@x.com'));
  await s.chatMute(admin, { uid: u.uid, hours: 1 });
  adv(4000);
  assert.equal((await s.chatPost(u, { text: 'x' })).status, 403);
  await s.chatMute(admin, { uid: u.uid, hours: null });
  assert.equal((await s.chatPost(u, { text: 'ისევ' })).status, 200);
  assert.equal((await s.chatDelete(admin, { id: items[0].id })).status, 200);
  assert.equal((await s.chatRead()).body.items.length, 2);
});

test('მეგობრები: კოდი, მოთხოვნა, დადასტურება, DM, ბლოკი', async () => {
  const { s, mk, store, adv } = setup();
  const a = await mk('a@x.com', 'ანა'), b = await mk('b@x.com', 'ბექა'), c = await mk('c@x.com', 'გია');
  const ca = (await s.friendsList(a)).body.code, cb = (await s.friendsList(b)).body.code;
  assert.match(ca, /^[A-Z2-9]{8}$/);
  assert.notEqual(ca, cb);
  assert.equal((await s.friendRequest(a, { code: ca })).status, 400);
  adv(4000);
  assert.equal((await s.friendRequest(a, { code: 'ZZZZZZZZ' })).status, 404);
  adv(4000);
  assert.equal((await s.dmSend(a, { to: b.uid, text: 'hi' })).status, 403);
  assert.equal((await s.friendRequest(a, { code: cb })).body.status, 'out');
  assert.equal((await s.friendsList(b)).body.items[0].status, 'in');
  assert.equal((await s.friendAccept(a, { uid: b.uid })).status, 404); // ინიციატორი თავად ვერ ადასტურებს
  assert.equal((await s.friendAccept(b, { uid: a.uid })).body.status, 'friend');
  adv(1000);
  assert.equal((await s.dmSend(a, { to: b.uid, text: 'გამარჯობა' })).status, 200);
  adv(1000);
  assert.equal((await s.dmSend(a, { to: b.uid, track: { id: 'jNQXAC9IVRw', title: 'Zoo', channel: 'x' } })).status, 200);
  assert.equal((await s.friendsList(b)).body.items[0].unread, 2);
  const dm = (await s.dmRead(b, { with: a.uid })).body.items;
  assert.equal(dm.length, 2);
  assert.equal(dm[1].kind, 'track');
  assert.equal((await s.friendsList(b)).body.items[0].unread, 0);
  assert.equal((await s.dmRead(c, { with: a.uid })).status, 403);
  await s.friendRemove(b, { uid: a.uid, block: true });
  adv(4000);
  assert.equal((await s.friendRequest(a, { code: cb })).status, 404);
  assert.equal(await store.get(`friends/${a.uid}/${b.uid}`), null);
});

test('ერთად მოსმენა: მხოლოდ მეგობარი, ჰოსტის მდგომარეობა, ვადა', async () => {
  const { s, mk, adv } = setup();
  const a = await mk('a@x.com', 'A'), b = await mk('b@x.com', 'B');
  const cb = (await s.friendsList(b)).body.code;
  await s.friendRequest(a, { code: cb }); await s.friendAccept(b, { uid: a.uid });
  assert.equal((await s.listenJoin(b, { host: a.uid })).status, 404);
  assert.equal((await s.listenPublish(a, { track: { id: 'jNQXAC9IVRw', title: 'Zoo' }, pos: 12, playing: true })).status, 200);
  assert.equal((await s.friendsList(b)).body.items[0].listening, true);
  assert.equal((await s.listenJoin(b, { host: a.uid })).status, 200);
  const st = (await s.listenState(b, { host: a.uid })).body;
  assert.equal(st.active, true);
  assert.equal(st.pos, 12);
  assert.equal((await s.listenPublish(a, { track: { id: 'jNQXAC9IVRw' }, pos: 15, playing: true })).body.guests, 1);
  adv(40000);
  assert.equal((await s.listenState(b, { host: a.uid })).body.active, false);
  const c = await mk('c@x.com', 'C');
  assert.equal((await s.listenState(c, { host: a.uid })).status, 403);
});

test('შეხვედრა: მოწვევა, შეერთება, ორმხრივი პოზიცია, ადგილის შეცვლა, დასრულება შეხვედრისას', async () => {
  const { s, mk, adv } = setup();
  const a = await mk('a@x.com', 'ანა'), b = await mk('b@x.com', 'ბექა'), c = await mk('c@x.com', 'გია');
  const created = (await s.meetCreate(a)).body;
  assert.equal((await s.meetCreate(a)).status, 409);
  assert.equal((await s.meetJoin(a, { ref: created.link })).status, 400);
  assert.equal((await s.meetJoin(b, { ref: `${created.id}.0000000000000000` })).status, 404);
  assert.equal((await s.meetJoin(b, { ref: created.link })).status, 200);
  assert.equal((await s.meetJoin(c, { ref: created.link })).status, 404); // მხოლოდ ერთი მეწყვილე
  const pa = { id: created.id, lat: 41.70, lon: 44.80 }, pb = { id: created.id, lat: 41.75, lon: 44.85 };
  let v = (await s.meetPos(a, pa)).body.meet;
  assert.equal(v.other.pos, null);
  v = (await s.meetPos(b, pb)).body.meet;
  assert.equal(v.other.name, 'ანა');
  assert.equal(v.other.pos.lat, 41.7);
  assert.equal((await s.meetPos(a, pa)).body.meet.other.pos.lat, 41.75);
  assert.equal((await s.meetSpot(a, { id: created.id, lat: 41.72, lon: 44.82, name: 'კაფე' })).body.meet.spot.name, 'კაფე');
  assert.equal((await s.meetSpot(b, { id: created.id, lat: 41.73, lon: 44.83, name: 'პარკი' })).body.meet.spot.name, 'პარკი');
  assert.equal((await s.meetSpot(c, { id: created.id, clear: true })).status, 404);
  await s.meetSpot(b, { id: created.id, clear: true });
  // ორივე ახლოსაა ერთმანეთთან → დასრულდება „met“
  adv(1000);
  await s.meetPos(a, { id: created.id, lat: 41.7, lon: 44.8 });
  const end = (await s.meetPos(b, { id: created.id, lat: 41.7001, lon: 44.8001 })).body.meet;
  assert.equal(end.status, 'ended');
  assert.equal(end.endReason, 'met');
  assert.equal((await s.meetCurrent(a)).body.meet, null);
  // ახალი შეხვედრა და ხელით გაუქმება
  const c2 = (await s.meetCreate(a)).body;
  await s.meetJoin(b, { ref: c2.link });
  await s.meetEnd(b, { id: c2.id });
  assert.equal((await s.meetCurrent(a)).body.meet, null);
  assert.ok(haversine({ lat: 41.7, lon: 44.8 }, { lat: 41.7, lon: 44.8009 }) < 80);
});

test('შეხვედრა: ადგილით დასრულება და ვადა', async () => {
  const { s, mk, adv } = setup();
  const a = await mk('a@x.com', 'A'), b = await mk('b@x.com', 'B');
  const cr = (await s.meetCreate(a)).body; await s.meetJoin(b, { ref: cr.link });
  await s.meetSpot(a, { id: cr.id, lat: 41.72, lon: 44.82 });
  await s.meetPos(a, { id: cr.id, lat: 41.72, lon: 44.82 });
  assert.equal((await s.meetPos(b, { id: cr.id, lat: 41.9, lon: 44.9 })).body.meet.status, 'active'); // ერთი ჯერ არ მისულა
  assert.equal((await s.meetPos(b, { id: cr.id, lat: 41.7201, lon: 44.8201 })).body.meet.status, 'ended');
  const cr2 = (await s.meetCreate(a)).body; await s.meetJoin(b, { ref: cr2.link });
  adv(31 * 60000);
  const gone = (await s.meetCurrent(a)).body.meet;
  assert.equal(gone.endReason, 'timeout');
  assert.equal((await s.meetCurrent(a)).body.meet, null);
});
