'use strict';

/**
 * სოციალური ფუნქციები: საჩივრები/FAQ, საერთო ჩატი, მეგობრები (კოდით), პირადი შეტყობინებები,
 * ერთად მოსმენა, შეხვედრა (ორმხრივი ლოკაციის გაზიარება). ლოგიკა HTTP-ის გარეშე.
 */

const crypto = require('crypto');
const HOUR = 3600000, DAY = 86400000;
const str = (v, len) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, len);
const isUid = (v) => /^[a-f0-9]{24}$/.test(String(v));
const bad = (status, error) => ({ status, body: { ok: false, error } });
const ok = (extra) => ({ status: 200, body: { ok: true, ...extra } });

const DEFAULT_FAQ = [
  { q: 'როგორ დავაწყვილო ტელეფონი და მანქანა?', a: 'მანქანაში გახსენი QR და ტელეფონით დაასკანირე. სტუმარს ეკრანზე აჩვენე სტუმრის QR.' },
  { q: 'რატომ ვერ ვუყურებ ვიდეოს მოძრაობისას?', a: 'მოძრაობისას ვიდეოს ყურება შეზღუდულია უსაფრთხოებისთვის. მუსიკა (ხმა) მუშაობს.' },
  { q: 'როგორ შევცვალო ფერი ან თემა?', a: 'პარამეტრები → აქცენტის ფერი. ფერის საკუთარი არჩევანიც შეგიძლია.' },
  { q: 'ვინ ხედავს ჩემს მდებარეობას?', a: 'მხოლოდ ისინი, ვისთვისაც გაზიარება ჩართე (ადმინისტრატორი თანხმობით ან შეხვედრის მეორე მხარე). ნებისმიერ დროს გამორთავ.' }
];

function haversine(a, b) {
  const R = 6371000, r = (x) => x * Math.PI / 180;
  const dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function createSocial({ store, cloud, now = () => Date.now() }) {
  const last = new Map(); // `${key}:${uid}` → ts (სიხშირის შეზღუდვა)
  const tooFast = (key, uid, ms) => { const k = `${key}:${uid}`, t = now(); if (t - (last.get(k) || 0) < ms) return true; last.set(k, t); if (last.size > 5000) last.clear(); return false; };

  const userName = async (uid) => { const u = (await store.get(`users/${uid}`)) || {}; return { name: u.displayName || u.name || 'მომხმარებელი', picture: u.picture || '', lastSeen: u.lastSeen || 0, car: u.car || null }; };
  const feature = async (name) => (await cloud.getConfig()).social[name];

  async function readBuckets(base, size, n, since) {
    const cur = Math.floor(now() / size), out = [];
    for (let i = 0; i < n; i++) {
      const b = (cur - i).toString(36);
      const data = (await store.get(`${base}/${b}`)) || {};
      Object.entries(data).forEach(([id, v]) => { if (!since || v.ts > since) out.push({ id, ...v }); });
    }
    return out.sort((a, b) => a.ts - b.ts);
  }
  const bucketPath = (base, size) => `${base}/${Math.floor(now() / size).toString(36)}`;

  // ───────────── საჩივრები / შეთავაზებები / FAQ ─────────────
  async function submitFeedback(user, body) {
    if (!(await feature('feedback'))) return bad(403, 'disabled');
    const b = body || {};
    const kind = ['complaint', 'suggestion', 'question'].includes(b.kind) ? b.kind : 'suggestion';
    const text = str(b.text, 800);
    if (text.length < 5) return bad(400, 'bad_text');
    if (tooFast('fb', user.uid, 20000)) return bad(429, 'rate_limited');
    const today = (await store.get(`feedbackBy/${user.uid}`)) || {};
    if (Object.values(today).filter((x) => now() - x.ts < DAY).length >= 5) return bad(429, 'rate_limited');
    const rec = { uid: user.uid, email: user.email, name: user.name, kind, text, ts: now(), status: 'open' };
    const id = await store.push('feedback', rec);
    await store.set(`feedbackBy/${user.uid}/${id}`, rec);
    return ok({ id });
  }
  async function myFeedback(user) {
    const all = (await store.get(`feedbackBy/${user.uid}`)) || {};
    return ok({ items: Object.entries(all).map(([id, v]) => ({ id, kind: v.kind, text: v.text, ts: v.ts, status: v.status, reply: v.reply || '', replyTs: v.replyTs || 0 })).sort((a, b) => b.ts - a.ts).slice(0, 20) });
  }
  async function faqList() {
    const all = (await store.get('faq')) || {};
    const items = Object.entries(all).map(([id, v]) => ({ id, q: v.q, a: v.a, order: v.order || 0 })).sort((a, b) => a.order - b.order);
    return ok({ items: items.length ? items : DEFAULT_FAQ.map((x, i) => ({ id: `d${i}`, ...x, order: i })) });
  }
  async function faqSave(admin, body) {
    const b = body || {};
    const q = str(b.q, 200), a = str(b.a, 1000);
    if (!q || !a) return bad(400, 'bad_args');
    const id = b.id && /^[0-9a-z]{6,}$/.test(String(b.id)) ? String(b.id) : null;
    const rec = { q, a, order: Math.round(Number(b.order) || 0) };
    let key = id;
    if (key) await store.set(`faq/${key}`, rec); else key = await store.push('faq', rec);
    await cloud.audit(admin, 'faq_save', key, q);
    return ok({ id: key });
  }
  async function faqDelete(admin, id) {
    if (!/^[0-9a-z]{6,}$/.test(String(id))) return bad(400, 'bad_args');
    await store.remove(`faq/${id}`);
    await cloud.audit(admin, 'faq_delete', id, '');
    return ok();
  }
  async function feedbackAdminList() {
    const all = (await store.get('feedback')) || {};
    return ok({ items: Object.entries(all).map(([id, v]) => ({ id, ...v })).sort((a, b) => b.ts - a.ts).slice(0, 100) });
  }
  async function feedbackReply(admin, body) {
    const b = body || {};
    const id = String(b.id || ''), reply = str(b.reply, 800);
    const rec = await store.get(`feedback/${id}`);
    if (!rec || !reply) return bad(404, 'not_found');
    const patch = { status: b.close ? 'closed' : 'answered', reply, replyTs: now() };
    await store.update(`feedback/${id}`, patch);
    await store.update(`feedbackBy/${rec.uid}/${id}`, patch);
    await store.push(`inbox/${rec.uid}`, { type: 'admin', title: 'პასუხი შენს შეტყობინებაზე', text: reply.slice(0, 200), ts: now() });
    await cloud.audit(admin, 'feedback_reply', rec.email, id);
    return ok();
  }

  // ───────────── საერთო ჩატი ─────────────
  async function chatRead(since) {
    const cfg = await cloud.getConfig();
    if (!cfg.social.chat) return ok({ enabled: false, items: [] });
    const items = await readBuckets('chat', HOUR, 3, Number(since) || 0);
    return ok({ enabled: true, slowSec: cfg.social.chatSlowSec, items: items.slice(-60).map((m) => ({ id: m.id, uid8: m.uid.slice(0, 8), name: m.name, picture: m.picture, text: m.text, ts: m.ts })) });
  }
  async function chatPost(user, body) {
    const cfg = await cloud.getConfig();
    if (!cfg.social.chat) return bad(403, 'disabled');
    const text = str(body && body.text, 300);
    if (!text) return bad(400, 'bad_text');
    const u = (await store.get(`users/${user.uid}`)) || {};
    const mute = await store.get(`mutes/${user.uid}`);
    if (mute && (mute.until === 0 || mute.until > now())) return bad(403, 'muted');
    if (tooFast('chat', user.uid, Math.max(500, cfg.social.chatSlowSec * 1000))) return bad(429, 'slow_mode');
    const id = await store.push(bucketPath('chat', HOUR), { uid: user.uid, name: u.displayName || user.name || 'მომხმარებელი', picture: user.picture || '', text, ts: now() });
    // ძველი ბაკეტების გაწმენდა (ხანდახან)
    if (Math.random() < 0.02) {
      const all = (await store.get('chat')) || {};
      const cur = Math.floor(now() / HOUR);
      for (const k of Object.keys(all)) if (cur - parseInt(k, 36) > 48) await store.remove(`chat/${k}`);
    }
    return ok({ id });
  }
  async function chatDelete(admin, bucketId) {
    const { id } = bucketId || {};
    if (!/^[0-9a-z]{6,}$/.test(String(id || ''))) return bad(400, 'bad_args');
    const all = (await store.get('chat')) || {};
    for (const [bk, msgs] of Object.entries(all)) if (msgs && msgs[id]) { await store.remove(`chat/${bk}/${id}`); await cloud.audit(admin, 'chat_delete', msgs[id].uid, msgs[id].text.slice(0, 80)); return ok(); }
    return bad(404, 'not_found');
  }
  async function chatMute(admin, body) {
    const b = body || {};
    if (!isUid(b.uid)) return bad(400, 'bad_args');
    if (b.hours === null || b.hours === undefined) { await store.remove(`mutes/${b.uid}`); await cloud.audit(admin, 'unmute', b.uid, ''); return ok(); }
    const h = Number(b.hours);
    if (!(h >= 0)) return bad(400, 'bad_args');
    await store.set(`mutes/${b.uid}`, { until: h === 0 ? 0 : now() + h * HOUR, by: admin.email });
    await cloud.audit(admin, 'mute', b.uid, `${h} სთ`);
    return ok();
  }
  async function chatAdminList() {
    const items = await readBuckets('chat', HOUR, 24, 0);
    return ok({ items: items.slice(-100).reverse().map((m) => ({ id: m.id, uid: m.uid, name: m.name, text: m.text, ts: m.ts })) });
  }

  // ───────────── მეგობრები ─────────────
  async function ensureCode(uid) {
    const u = (await store.get(`users/${uid}`)) || {};
    if (u.friendCode) return u.friendCode;
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 5; attempt++) {
      const h = crypto.createHash('sha256').update(`${uid}:${attempt}:tm`).digest();
      let code = '';
      for (let i = 0; i < 8; i++) code += alphabet[h[i] % alphabet.length];
      const taken = await store.get(`codes/${code}`);
      if (!taken || taken === uid) { await store.set(`codes/${code}`, uid); await store.update(`users/${uid}`, { friendCode: code }); return code; }
    }
    throw new Error('code_failed');
  }

  async function friendsList(user) {
    const code = await ensureCode(user.uid);
    const f = (await store.get(`friends/${user.uid}`)) || {};
    const unread = (await store.get(`unread/${user.uid}`)) || {};
    const t = now();
    const items = [];
    for (const [uid, rec] of Object.entries(f)) {
      const info = await userName(uid);
      const ls = await store.get(`listen/${uid}`);
      items.push({ uid, status: rec.status, name: info.name, picture: info.picture, car: info.car, online: t - info.lastSeen < 3 * 60000, unread: unread[uid] || 0, listening: !!(ls && t - ls.ts < 20000 && rec.status === 'friend') });
    }
    return ok({ code, items: items.sort((a, b) => (a.status === 'in' ? -1 : 0) - (b.status === 'in' ? -1 : 0) || a.name.localeCompare(b.name)) });
  }
  async function friendRequest(user, body) {
    if (!(await feature('friends'))) return bad(403, 'disabled');
    const code = str(body && body.code, 12).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 8) return bad(400, 'bad_code');
    if (tooFast('freq', user.uid, 3000)) return bad(429, 'rate_limited');
    const target = await store.get(`codes/${code}`);
    if (!target) return bad(404, 'not_found');
    if (target === user.uid) return bad(400, 'self');
    if (await store.get(`blocks/${target}/${user.uid}`)) return bad(404, 'not_found'); // დაბლოკილს არ ვუმხელთ
    const mine = (await store.get(`friends/${user.uid}`)) || {};
    if (Object.keys(mine).length >= 100) return bad(400, 'limit');
    const ex = mine[target];
    if (ex && ex.status === 'friend') return ok({ status: 'friend' });
    if (ex && ex.status === 'in') { return friendAccept(user, { uid: target }); }
    await store.set(`friends/${user.uid}/${target}`, { status: 'out', ts: now() });
    await store.set(`friends/${target}/${user.uid}`, { status: 'in', ts: now() });
    const me = await userName(user.uid);
    await store.push(`inbox/${target}`, { type: 'admin', title: '👥 მეგობრობის მოთხოვნა', text: `${me.name} გთხოვს მეგობრებში დამატებას`, ts: now() });
    return ok({ status: 'out' });
  }
  async function friendAccept(user, body) {
    const uid = String(body && body.uid);
    if (!isUid(uid)) return bad(400, 'bad_args');
    const rec = await store.get(`friends/${user.uid}/${uid}`);
    if (!rec || rec.status !== 'in') return bad(404, 'not_found');
    await store.set(`friends/${user.uid}/${uid}`, { status: 'friend', ts: now() });
    await store.set(`friends/${uid}/${user.uid}`, { status: 'friend', ts: now() });
    return ok({ status: 'friend' });
  }
  async function friendRemove(user, body) {
    const uid = String(body && body.uid);
    if (!isUid(uid)) return bad(400, 'bad_args');
    await store.remove(`friends/${user.uid}/${uid}`);
    await store.remove(`friends/${uid}/${user.uid}`);
    if (body.block) await store.set(`blocks/${user.uid}/${uid}`, now());
    return ok();
  }
  const areFriends = async (a, b) => { const r = await store.get(`friends/${a}/${b}`); return !!(r && r.status === 'friend'); };
  const pairKey = (a, b) => [a, b].sort().join('_');

  // ───────────── პირადი შეტყობინებები და გაზიარება ─────────────
  async function dmSend(user, body) {
    const b = body || {};
    const to = String(b.to);
    if (!isUid(to) || !(await areFriends(user.uid, to))) return bad(403, 'not_friends');
    if (tooFast('dm', user.uid, 700)) return bad(429, 'rate_limited');
    const msg = { from: user.uid, ts: now() };
    if (b.track && typeof b.track === 'object' && /^[\w-]{11}$/.test(String(b.track.id))) {
      msg.kind = 'track'; msg.track = { id: String(b.track.id), title: str(b.track.title, 120), channel: str(b.track.channel, 80), video: !!b.track.video };
      msg.text = str(b.text, 200);
    } else if (/^[a-f0-9]{24}\.[a-f0-9]{16}$/.test(String(b.meet || ''))) {
      msg.kind = 'meet'; msg.meet = String(b.meet); msg.text = 'შეხვედრაზე გიწვევს';
    } else {
      msg.kind = 'text'; msg.text = str(b.text, 500);
      if (!msg.text) return bad(400, 'bad_text');
    }
    const id = await store.push(bucketPath(`dm/${pairKey(user.uid, to)}`, DAY), msg);
    const cur = Number((await store.get(`unread/${to}/${user.uid}`)) || 0);
    await store.set(`unread/${to}/${user.uid}`, cur + 1);
    return ok({ id });
  }
  async function dmRead(user, query) {
    const w = String((query && query.with) || '');
    if (!isUid(w) || !(await areFriends(user.uid, w))) return bad(403, 'not_friends');
    const items = await readBuckets(`dm/${pairKey(user.uid, w)}`, DAY, 3, Number(query.since) || 0);
    await store.remove(`unread/${user.uid}/${w}`);
    return ok({ items: items.slice(-60).map((m) => ({ id: m.id, mine: m.from === user.uid, kind: m.kind, text: m.text || '', track: m.track || null, meet: m.meet || null, ts: m.ts })) });
  }

  // ───────────── ერთად მოსმენა ─────────────
  async function listenPublish(user, body) {
    if (!(await feature('listen'))) return bad(403, 'disabled');
    const b = body || {};
    if (b.stop) { await store.remove(`listen/${user.uid}`); return ok(); }
    const tr = b.track;
    if (!tr || !/^[\w-]{11}$/.test(String(tr.id))) return bad(400, 'bad_track');
    const prev = (await store.get(`listen/${user.uid}`)) || {};
    await store.set(`listen/${user.uid}`, {
      track: { id: String(tr.id), title: str(tr.title, 120), channel: str(tr.channel, 80), video: !!tr.video },
      pos: Math.max(0, Number(b.pos) || 0), playing: !!b.playing, ts: now(), guests: prev.guests || {}
    });
    return ok({ guests: Object.keys(prev.guests || {}).length });
  }
  async function listenJoin(user, body) {
    if (!(await feature('listen'))) return bad(403, 'disabled');
    const host = String(body && body.host);
    if (!isUid(host) || !(await areFriends(user.uid, host))) return bad(403, 'not_friends');
    const ls = await store.get(`listen/${host}`);
    if (!ls || now() - ls.ts > 20000) return bad(404, 'not_active');
    await store.set(`listen/${host}/guests/${user.uid}`, now());
    return ok();
  }
  async function listenState(user, query) {
    const host = String((query && query.host) || '');
    if (!isUid(host) || !(await areFriends(user.uid, host))) return bad(403, 'not_friends');
    const ls = await store.get(`listen/${host}`);
    if (!ls || now() - ls.ts > 30000) return ok({ active: false });
    return ok({ active: true, track: ls.track, pos: ls.pos, playing: ls.playing, ts: ls.ts, serverNow: now() });
  }
  async function listenLeave(user, body) {
    const host = String(body && body.host);
    if (isUid(host)) await store.remove(`listen/${host}/guests/${user.uid}`);
    return ok();
  }

  // ───────────── შეხვედრა (ორმხრივი ლოკაციის გაზიარება) ─────────────
  const ARRIVE_M = 60;
  const meetView = (m, uid) => {
    const other = m.a === uid ? 'b' : 'a';
    const op = m.pos && m[other] ? m.pos[m[other]] : null;
    return {
      id: m.id, status: m.status, endReason: m.endReason || '', spot: m.spot || null,
      other: m[other] ? { name: m.names[other] || 'მეორე მხარე', picture: m.pics[other] || '', pos: op && now() - op.ts < 120000 ? op : null } : null,
      mine: m.pos && m.pos[uid] ? m.pos[uid] : null, serverNow: now()
    };
  };
  async function meetLoad(id) {
    const m = await store.get(`meet/${id}`);
    if (!m) return null;
    m.id = id;
    const t = now();
    if (m.status === 'pending' && t - m.created > 2 * HOUR) { m.status = 'ended'; m.endReason = 'expired'; }
    if (m.status === 'active' && t - (m.lastPos || m.created) > 30 * 60000) { m.status = 'ended'; m.endReason = 'timeout'; }
    return m;
  }
  async function meetSave(m) {
    const { id, ...rec } = m;
    await store.set(`meet/${id}`, rec);
    if (m.status === 'ended') for (const k of ['a', 'b']) if (m[k] && (await store.get(`meetBy/${m[k]}`)) === id) await store.remove(`meetBy/${m[k]}`);
  }
  async function meetCreate(user) {
    if (!(await feature('meet'))) return bad(403, 'disabled');
    const cur = await store.get(`meetBy/${user.uid}`);
    if (cur) { const m = await meetLoad(cur); if (m && m.status !== 'ended') return bad(409, 'already'); }
    const me = await userName(user.uid);
    const token = crypto.randomBytes(8).toString('hex');
    const id = await store.push('meet', { a: user.uid, b: null, status: 'pending', token, spot: null, created: now(), names: { a: me.name }, pics: { a: me.picture }, pos: {} });
    await store.set(`meetBy/${user.uid}`, id);
    return ok({ id, link: `${id}.${token}` });
  }
  async function meetJoin(user, body) {
    const ref = String((body && body.ref) || '');
    const [id, token] = ref.split('.');
    if (!id || !token) return bad(400, 'bad_ref');
    const m = await meetLoad(id);
    if (!m || m.token !== token || m.status !== 'pending') return bad(404, 'not_found');
    if (m.a === user.uid) return bad(400, 'self');
    const cur = await store.get(`meetBy/${user.uid}`);
    if (cur) { const o = await meetLoad(cur); if (o && o.status !== 'ended') return bad(409, 'already'); }
    const me = await userName(user.uid);
    m.b = user.uid; m.status = 'active'; m.names.b = me.name; m.pics.b = me.picture; m.lastPos = now();
    await meetSave(m);
    await store.set(`meetBy/${user.uid}`, id);
    return ok({ id });
  }
  async function meetCurrent(user) {
    const id = await store.get(`meetBy/${user.uid}`);
    if (!id) return ok({ meet: null });
    const m = await meetLoad(id);
    if (!m) { await store.remove(`meetBy/${user.uid}`); return ok({ meet: null }); }
    if (m.status === 'ended') await meetSave(m);
    return ok({ meet: meetView(m, user.uid), link: m.a === user.uid && m.status === 'pending' ? `${id}.${m.token}` : undefined });
  }
  async function meetPos(user, body) {
    const b = body || {};
    const m = await meetLoad(String(b.id || ''));
    if (!m || (m.a !== user.uid && m.b !== user.uid)) return bad(404, 'not_found');
    if (m.status === 'active' && b.lat != null) {
      const lat = Number(b.lat), lon = Number(b.lon);
      if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
        m.pos = m.pos || {};
        m.pos[user.uid] = { lat: +lat.toFixed(5), lon: +lon.toFixed(5), speed: Math.round(Math.min(300, Math.max(0, Number(b.speed) || 0))), ts: now() };
        m.lastPos = now();
        const pa = m.pos[m.a], pb = m.pos[m.b];
        if (pa && pb && now() - pa.ts < 120000 && now() - pb.ts < 120000) {
          const met = m.spot ? (haversine(pa, m.spot) < ARRIVE_M && haversine(pb, m.spot) < ARRIVE_M) : haversine(pa, pb) < ARRIVE_M;
          if (met) { m.status = 'ended'; m.endReason = 'met'; }
        }
      }
    }
    await meetSave(m);
    return ok({ meet: meetView(m, user.uid) });
  }
  async function meetSpot(user, body) {
    const b = body || {};
    const m = await meetLoad(String(b.id || ''));
    if (!m || m.status !== 'active' || (m.a !== user.uid && m.b !== user.uid)) return bad(404, 'not_found');
    if (b.clear) m.spot = null;
    else {
      const lat = Number(b.lat), lon = Number(b.lon);
      if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) return bad(400, 'bad_location');
      m.spot = { lat: +lat.toFixed(5), lon: +lon.toFixed(5), name: str(b.name, 80) || 'შეხვედრის ადგილი', by: m.a === user.uid ? m.names.a : m.names.b, ts: now() };
    }
    await meetSave(m);
    return ok({ meet: meetView(m, user.uid) });
  }
  async function meetEnd(user, body) {
    const m = await meetLoad(String((body && body.id) || ''));
    if (!m || (m.a !== user.uid && m.b !== user.uid)) return bad(404, 'not_found');
    if (m.status !== 'ended') { m.status = 'ended'; m.endReason = 'cancelled'; m.endedBy = user.uid; }
    await meetSave(m);
    return ok();
  }

  return {
    submitFeedback, myFeedback, faqList, faqSave, faqDelete, feedbackAdminList, feedbackReply,
    chatRead, chatPost, chatDelete, chatMute, chatAdminList,
    ensureCode, friendsList, friendRequest, friendAccept, friendRemove, dmSend, dmRead,
    listenPublish, listenJoin, listenState, listenLeave,
    meetCreate, meetJoin, meetCurrent, meetPos, meetSpot, meetEnd, haversine
  };
}

module.exports = { createSocial, haversine, DEFAULT_FAQ };
