'use strict';

/**
 * მომხმარებლები, მდებარეობა, შეტყობინებები, ქულები/ბლოკი, ლიდერბორდი (ლოგიკა HTTP-ის გარეშე).
 * ყველაფერი ინახება store-ში (იხ. lib/store.js):
 *   users/{uid}, inbox/{uid}/{id}, broadcasts/{id}, violations/{id}, appeals/{id}, lb/{metric}/{uid}, audit/{id}, config
 */

const ONLINE_MS = 3 * 60 * 1000;
const METRICS = {
  z100: { label: '0-100 კმ/სთ', min: 1800, max: 90000 },
  z200: { label: '0-200 კმ/სთ', min: 4500, max: 240000 },
  r100200: { label: '100-200 კმ/სთ', min: 2500, max: 180000 }
};

const DEFAULT_CONFIG = {
  // შეზღუდვები: ნაგულისხმევად გამორთულია და მომხმარებლებს არაფერი ეჩვენებათ
  restrictions: { enabled: false, autoBan: false, ptsStart: 100, warnAt: 50, banAtPts: 0, banHours: 24 },
  detection: { enabled: false, autoApply: false, toleranceKmh: 20, minReports: 3, absoluteMaxKmh: 160, ptsPerViolation: 5, cooldownMin: 5 },
  location: { intervalSec: 15, ttlMin: 1440 },
  banner: { text: '', level: 'info', until: 0 },
  leaderboard: { enabled: true },
  // სოციალური ფუნქციები: ჩატი ნაგულისხმევად გამორთულია
  social: { chat: false, chatSlowSec: 3, friends: true, meet: true, listen: true, feedback: true }
};

const num = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
const str = (v, len) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, len);
const bool = (v, def) => (typeof v === 'boolean' ? v : def);

function sanitizeConfig(input, base) {
  const c = JSON.parse(JSON.stringify(base || DEFAULT_CONFIG));
  const i = input && typeof input === 'object' ? input : {};
  const r = i.restrictions || {}, d = i.detection || {}, l = i.location || {}, b = i.banner || {}, lb = i.leaderboard || {};
  c.restrictions = {
    enabled: bool(r.enabled, c.restrictions.enabled), autoBan: bool(r.autoBan, c.restrictions.autoBan),
    ptsStart: num(r.ptsStart, 1, 1000, c.restrictions.ptsStart), warnAt: num(r.warnAt, 0, 1000, c.restrictions.warnAt),
    banAtPts: num(r.banAtPts, -1000, 1000, c.restrictions.banAtPts), banHours: num(r.banHours, 0, 24 * 365, c.restrictions.banHours)
  };
  c.detection = {
    enabled: bool(d.enabled, c.detection.enabled), autoApply: bool(d.autoApply, c.detection.autoApply),
    toleranceKmh: num(d.toleranceKmh, 0, 100, c.detection.toleranceKmh), minReports: num(d.minReports, 1, 20, c.detection.minReports),
    absoluteMaxKmh: num(d.absoluteMaxKmh, 80, 400, c.detection.absoluteMaxKmh), ptsPerViolation: num(d.ptsPerViolation, 0, 500, c.detection.ptsPerViolation),
    cooldownMin: num(d.cooldownMin, 1, 1440, c.detection.cooldownMin)
  };
  c.location = { intervalSec: num(l.intervalSec, 5, 300, c.location.intervalSec), ttlMin: num(l.ttlMin, 10, 10080, c.location.ttlMin) };
  c.banner = { text: str(b.text !== undefined ? b.text : c.banner.text, 200), level: ['info', 'warn'].includes(b.level) ? b.level : c.banner.level, until: num(b.until !== undefined ? b.until : c.banner.until, 0, 4102444800000, 0) };
  c.leaderboard = { enabled: bool(lb.enabled, c.leaderboard.enabled) };
  const so = i.social || {}, cs = c.social;
  c.social = { chat: bool(so.chat, cs.chat), chatSlowSec: num(so.chatSlowSec, 0, 60, cs.chatSlowSec), friends: bool(so.friends, cs.friends), meet: bool(so.meet, cs.meet), listen: bool(so.listen, cs.listen), feedback: bool(so.feedback, cs.feedback) };
  return c;
}

function createCloud({ store, now = () => Date.now() }) {
  let cfgCache = null, cfgAt = 0;
  const lastLoc = new Map();        // uid → ms (შეტყობინებების სიხშირის შეზღუდვა)
  const streak = new Map();         // uid → თანმიმდევრული გადაჭარბებები
  const appealCount = new Map();    // uid → [ts]

  async function getConfig(force) {
    if (!force && cfgCache && now() - cfgAt < 30000) return cfgCache;
    const stored = await store.get('config');
    cfgCache = sanitizeConfig(stored, DEFAULT_CONFIG); cfgAt = now();
    return cfgCache;
  }
  async function setConfig(input) {
    const cur = await getConfig(true);
    const next = sanitizeConfig(input, cur);
    await store.set('config', next);
    cfgCache = next; cfgAt = now();
    return next;
  }

  const activeBan = (u) => (u && u.ban && (u.ban.until === 0 || u.ban.until > now()) ? u.ban : null);

  async function audit(admin, action, target, detail) {
    await store.push('audit', { ts: now(), admin: admin.email, action, target: target || '', detail: str(detail, 300) });
  }

  // ───────────── მომხმარებელი ─────────────
  async function hello(user, body, ua) {
    const cfg = await getConfig();
    const b = body || {};
    let u = (await store.get(`users/${user.uid}`)) || {};
    const patch = { email: user.email, name: user.name, picture: user.picture, lastSeen: now(), device: str(b.device || ua, 120), ver: str(b.ver, 20), role: b.role === 'phone' ? 'phone' : 'car' };
    if (!u.firstSeen) patch.firstSeen = now();
    if (u.points === undefined) patch.points = cfg.restrictions.ptsStart;
    if (b.car && typeof b.car === 'object') patch.car = { model: str(b.car.model, 40), year: num(b.car.year, 2000, 2100, 0) || null };
    await store.update(`users/${user.uid}`, patch);
    u = { ...u, ...patch };
    const consent = u.consentLoc ? 'granted' : (u.consentDeclined ? 'declined' : 'unknown');
    const out = {
      ok: true, uid: user.uid, isAdmin: user.isAdmin, consent,
      lbOptIn: !!u.lbOptIn, displayName: u.displayName || '',
      config: { intervalSec: cfg.location.intervalSec, banner: (cfg.banner.text && (!cfg.banner.until || cfg.banner.until > now())) ? { text: cfg.banner.text, level: cfg.banner.level } : null, leaderboard: cfg.leaderboard.enabled, restrictions: cfg.restrictions.enabled, social: cfg.social }
    };
    if (cfg.restrictions.enabled) {
      out.points = u.points;
      out.warn = u.points <= cfg.restrictions.warnAt;
      const ban = activeBan(u);
      if (ban) out.ban = { until: ban.until, reason: ban.reason || '' };
    }
    return out;
  }

  async function setConsent(user, granted) {
    if (granted) await store.update(`users/${user.uid}`, { consentLoc: now(), consentDeclined: null });
    else { await store.update(`users/${user.uid}`, { consentLoc: null, consentDeclined: now(), loc: null }); streak.delete(user.uid); }
    return { ok: true, consent: granted ? 'granted' : 'declined' };
  }

  async function reportLocation(user, body) {
    const b = body || {};
    const lat = Number(b.lat), lon = Number(b.lon);
    if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) || (lat === 0 && lon === 0)) return { status: 400, body: { ok: false, error: 'bad_location' } };
    const t = now();
    if (t - (lastLoc.get(user.uid) || 0) < 4000) return { status: 200, body: { ok: true, skipped: true } };
    const u = (await store.get(`users/${user.uid}`)) || {};
    if (!u.consentLoc) return { status: 403, body: { ok: false, error: 'no_consent' } };
    lastLoc.set(user.uid, t);
    const speed = num(b.speed, 0, 500, 0), limit = b.limit == null ? null : num(b.limit, 5, 200, null);
    const run = b.run === true;
    const loc = { lat: +lat.toFixed(5), lon: +lon.toFixed(5), speed: Math.round(speed), heading: b.heading == null ? null : Math.round(num(b.heading, 0, 360, 0)), ts: t };
    const patch = { loc, lastSeen: t };
    if (run) patch.maxRunSpeed = Math.max(Number(u.maxRunSpeed) || 0, Math.round(speed));
    await store.update(`users/${user.uid}`, patch);
    const cfg = await getConfig();
    if (cfg.detection.enabled && !run) await detectViolation(user, u, cfg, { speed, limit, lat, lon });
    else streak.delete(user.uid);
    const out = { ok: true };
    if (cfg.restrictions.enabled) { const ban = activeBan(u); if (ban) out.ban = { until: ban.until, reason: ban.reason || '' }; }
    return { status: 200, body: out };
  }

  async function detectViolation(user, u, cfg, s) {
    const d = cfg.detection;
    const over = (s.limit && s.speed > s.limit + d.toleranceKmh) ? 'speed' : (s.speed >= d.absoluteMaxKmh ? 'extreme' : '');
    if (!over) { streak.delete(user.uid); return; }
    const n = (streak.get(user.uid) || 0) + 1;
    streak.set(user.uid, n);
    if (over === 'speed' && n < d.minReports) return;
    if (u.lastViolationAt && now() - u.lastViolationAt < d.cooldownMin * 60000) return;
    streak.delete(user.uid);
    const v = { uid: user.uid, email: user.email, name: user.name, ts: now(), kind: over, speed: Math.round(s.speed), limit: s.limit, lat: +s.lat.toFixed(5), lon: +s.lon.toFixed(5), pts: d.ptsPerViolation, status: 'pending' };
    const id = await store.push('violations', v);
    await store.update(`users/${user.uid}`, { lastViolationAt: now() });
    if (d.autoApply) await resolveViolation({ email: 'auto' }, id, 'confirm', true);
  }

  async function inbox(user) {
    const t = now();
    const mine = (await store.get(`inbox/${user.uid}`)) || {};
    const bc = (await store.get('broadcasts')) || {};
    const items = [];
    Object.entries(mine).forEach(([id, v]) => items.push({ id, type: v.type || 'admin', title: v.title, text: v.text || '', ts: v.ts }));
    Object.entries(bc).forEach(([id, v]) => { if (!v.expires || v.expires > t) items.push({ id, type: v.type || 'news', title: v.title, text: v.text || '', ts: v.ts }); });
    items.sort((a, b) => b.ts - a.ts);
    return { ok: true, items: items.slice(0, 50) };
  }

  async function appeal(user, text) {
    const t = now();
    const list = (appealCount.get(user.uid) || []).filter((x) => t - x < 86400000);
    if (list.length >= 3) return { status: 429, body: { ok: false, error: 'rate_limited' } };
    const msg = str(text, 600);
    if (msg.length < 3) return { status: 400, body: { ok: false, error: 'bad_text' } };
    list.push(t); appealCount.set(user.uid, list);
    await store.push('appeals', { uid: user.uid, email: user.email, name: user.name, text: msg, ts: t, status: 'open' });
    return { status: 200, body: { ok: true } };
  }

  // ───────────── ლიდერბორდი ─────────────
  async function setLeaderboardProfile(user, body) {
    const b = body || {};
    const patch = { lbOptIn: b.optIn === true };
    if (b.displayName !== undefined) patch.displayName = str(b.displayName, 30);
    await store.update(`users/${user.uid}`, patch);
    return { ok: true, lbOptIn: patch.lbOptIn, displayName: patch.displayName };
  }

  async function submitRun(user, body) {
    const b = body || {};
    const m = METRICS[b.metric];
    if (!m) return { status: 400, body: { ok: false, error: 'bad_metric' } };
    const cfg = await getConfig();
    if (!cfg.leaderboard.enabled) return { status: 403, body: { ok: false, error: 'disabled' } };
    const ms = Math.round(Number(b.ms));
    if (!Number.isFinite(ms) || ms < m.min || ms > m.max) return { status: 400, body: { ok: false, error: 'implausible' } };
    const u = (await store.get(`users/${user.uid}`)) || {};
    if (!u.lbOptIn) return { status: 403, body: { ok: false, error: 'no_optin' } };
    if (activeBan(u) && cfg.restrictions.enabled) return { status: 403, body: { ok: false, error: 'banned' } };
    const cur = await store.get(`lb/${b.metric}/${user.uid}`);
    const car = b.car && typeof b.car === 'object' ? str(`${b.car.model || ''}${b.car.year ? ' · ' + b.car.year : ''}`, 50) : '';
    const entry = { ms, ts: now(), name: u.displayName || user.name || 'მომხმარებელი', picture: user.picture, car };
    let improved = false;
    if (!cur || ms < cur.ms) { await store.set(`lb/${b.metric}/${user.uid}`, entry); improved = true; }
    else await store.update(`lb/${b.metric}/${user.uid}`, { name: entry.name, picture: entry.picture, car: car || cur.car });
    const all = (await store.get(`lb/${b.metric}`)) || {};
    const sorted = Object.entries(all).sort((x, y) => x[1].ms - y[1].ms);
    const rank = sorted.findIndex(([k]) => k === user.uid) + 1;
    return { status: 200, body: { ok: true, improved, best: improved ? ms : cur.ms, rank } };
  }

  async function leaderboard(limit = 30) {
    const out = { ok: true, metrics: {}, labels: {} };
    for (const k of Object.keys(METRICS)) {
      const all = (await store.get(`lb/${k}`)) || {};
      out.metrics[k] = Object.entries(all).sort((x, y) => x[1].ms - y[1].ms).slice(0, limit).map(([uid, v], i) => ({ rank: i + 1, uid8: uid.slice(0, 8), name: v.name, picture: v.picture || '', car: v.car || '', ms: v.ms, ts: v.ts }));
      out.labels[k] = METRICS[k].label;
    }
    // ჩემპიონი: ერთი და იგივე ადამიანი პირველია სამივეში
    const firsts = Object.keys(METRICS).map((k) => out.metrics[k][0]);
    if (firsts.every(Boolean) && firsts.every((f) => f.uid8 === firsts[0].uid8)) {
      out.champion = { name: firsts[0].name, picture: firsts[0].picture, car: firsts[0].car, times: Object.fromEntries(Object.keys(METRICS).map((k, i) => [k, firsts[i].ms])) };
    }
    return out;
  }

  // ───────────── ქულები, ბლოკი, დარღვევები (ადმინი) ─────────────
  async function applyPoints(uid, delta, reason, adminUser, notify) {
    const cfg = await getConfig();
    const u = (await store.get(`users/${uid}`)) || {};
    const cur = u.points === undefined ? cfg.restrictions.ptsStart : u.points;
    const points = Math.max(-1000, Math.min(1000, cur + delta));
    await store.update(`users/${uid}`, { points });
    await audit(adminUser, 'points', u.email || uid, `${delta > 0 ? '+' : ''}${delta} → ${points}. ${str(reason, 120)}`);
    if (notify) await store.push(`inbox/${uid}`, { type: 'admin', title: delta < 0 ? `ქულა დაგაკლდა (${delta})` : `ქულა დაგემატა (+${delta})`, text: str(reason, 200), ts: now() });
    if (cfg.restrictions.autoBan && points <= cfg.restrictions.banAtPts && !activeBan(u)) {
      await setBan({ email: 'auto' }, uid, cfg.restrictions.banHours, 'ქულები ამოიწურა');
    }
    return { points };
  }

  async function setBan(adminUser, uid, hours, reason) {
    const u = (await store.get(`users/${uid}`)) || {};
    if (hours === null || hours === undefined) {
      await store.update(`users/${uid}`, { ban: null });
      await audit(adminUser, 'unban', u.email || uid, '');
      return { ban: null };
    }
    const h = Number(hours);
    const ban = { until: h === 0 ? 0 : now() + Math.min(h, 24 * 3650) * 3600000, reason: str(reason, 200), ts: now(), by: adminUser.email };
    await store.update(`users/${uid}`, { ban });
    await audit(adminUser, 'ban', u.email || uid, `${h === 0 ? 'სამუდამოდ' : h + ' სთ'}. ${str(reason, 120)}`);
    return { ban };
  }

  async function resolveViolation(adminUser, id, action, silent) {
    const v = await store.get(`violations/${id}`);
    if (!v) return { status: 404, body: { ok: false, error: 'not_found' } };
    if (v.status !== 'pending') return { status: 200, body: { ok: true, status: v.status } };
    if (action === 'confirm') {
      await store.update(`violations/${id}`, { status: 'confirmed', by: adminUser.email, resolvedAt: now() });
      if (v.pts) await applyPoints(v.uid, -Math.abs(v.pts), `დარღვევა: ${v.speed} კმ/სთ${v.limit ? ` (ლიმიტი ${v.limit})` : ''}`, adminUser, true);
    } else {
      await store.update(`violations/${id}`, { status: 'dismissed', by: adminUser.email, resolvedAt: now() });
      if (!silent) await audit(adminUser, 'dismiss_violation', v.email, id);
    }
    return { status: 200, body: { ok: true, status: action === 'confirm' ? 'confirmed' : 'dismissed' } };
  }

  // ───────────── ადმინი: წაკითხვა და გაგზავნა ─────────────
  async function listUsers() {
    const cfg = await getConfig();
    const all = (await store.get('users')) || {};
    const t = now();
    const ttl = cfg.location.ttlMin * 60000;
    return Object.entries(all).map(([uid, u]) => ({
      uid, email: u.email, name: u.name, picture: u.picture, device: u.device, ver: u.ver, role: u.role, car: u.car || null,
      firstSeen: u.firstSeen, lastSeen: u.lastSeen, online: !!u.lastSeen && t - u.lastSeen < ONLINE_MS,
      consent: !!u.consentLoc, loc: u.consentLoc && u.loc && t - u.loc.ts < ttl ? u.loc : null,
      points: u.points === undefined ? cfg.restrictions.ptsStart : u.points, ban: activeBan(u), maxRunSpeed: u.maxRunSpeed || 0
    })).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
  }

  async function sendMessage(adminUser, body) {
    const b = body || {};
    const title = str(b.title, 80), text = str(b.text, 400);
    if (!title) return { status: 400, body: { ok: false, error: 'bad_title' } };
    const type = b.type === 'news' ? 'news' : 'admin';
    if (b.uid === 'all') {
      const days = num(b.expiresDays, 0, 365, 7);
      const id = await store.push('broadcasts', { type: 'news', title, text, ts: now(), expires: days ? now() + days * 86400000 : 0 });
      await audit(adminUser, 'broadcast', 'all', title);
      return { status: 200, body: { ok: true, id } };
    }
    const uid = str(b.uid, 40);
    if (!/^[a-f0-9]{24}$/.test(uid) || !(await store.get(`users/${uid}/email`))) return { status: 404, body: { ok: false, error: 'user_not_found' } };
    const id = await store.push(`inbox/${uid}`, { type, title, text, ts: now() });
    await audit(adminUser, 'message', (await store.get(`users/${uid}/email`)) || uid, title);
    return { status: 200, body: { ok: true, id } };
  }

  async function listRecent(path, limit) {
    const all = (await store.get(path)) || {};
    return Object.entries(all).map(([id, v]) => ({ id, ...v })).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, limit);
  }

  async function stats() {
    const users = await listUsers();
    const viol = (await store.get('violations')) || {};
    const appeals = (await store.get('appeals')) || {};
    return {
      ok: true, storage: store.kind, users: users.length, online: users.filter((u) => u.online).length,
      sharing: users.filter((u) => u.loc).length, banned: users.filter((u) => u.ban).length,
      pendingViolations: Object.values(viol).filter((v) => v.status === 'pending').length,
      openAppeals: Object.values(appeals).filter((a) => a.status === 'open').length
    };
  }

  async function deleteLeaderboardEntry(adminUser, metric, uid) {
    if (!METRICS[metric] || !/^[a-f0-9]{24}$/.test(String(uid))) return { status: 400, body: { ok: false, error: 'bad_args' } };
    await store.remove(`lb/${metric}/${uid}`);
    await audit(adminUser, 'lb_delete', uid, metric);
    return { status: 200, body: { ok: true } };
  }

  return {
    METRICS, getConfig, setConfig, hello, setConsent, reportLocation, inbox, appeal,
    setLeaderboardProfile, submitRun, leaderboard,
    applyPoints, setBan, resolveViolation, listUsers, sendMessage, listRecent, stats, deleteLeaderboardEntry, audit,
    _store: store
  };
}

module.exports = { createCloud, DEFAULT_CONFIG, sanitizeConfig, METRICS };
