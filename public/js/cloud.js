// ანგარიში სერვერზე: hello, შეტყობინებები ადმინისგან, მდებარეობის გაზიარება (თანხმობით),
// ბლოკის ეკრანი (მხოლოდ თუ ადმინმა ჩართო), ლიდერბორდი და აჩქარების ტაიმერი.

const CLOUD = { hello: null, consent: 'unknown', lastLoc: 0, intervalSec: 15, timer: null, inboxTimer: null, lbTab: 'z100', lbShown: 10, lbData: null, asked: false };
const RUN_METRICS = {
  z100: { label: '0-100 კმ/სთ', from: 0, to: 100 },
  z200: { label: '0-200 კმ/სთ', from: 0, to: 200 },
  r100200: { label: '100-200 კმ/სთ', from: 100, to: 200 }
};

function cloudToken() {
  return appState.googleAccessToken && !appState.googleTokenExpired ? appState.googleAccessToken : '';
}

async function cloudFetch(path, body, method) {
  const tok = cloudToken();
  const headers = { 'Content-Type': 'application/json' };
  if (tok) headers.Authorization = `Bearer ${tok}`;
  try {
    const res = await fetch(path, { method: method || (body === undefined ? 'GET' : 'POST'), headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (res.status === 401) { appState.googleTokenExpired = true; if (typeof renderAccountExtras === 'function') renderAccountExtras(); }
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ...data };
  } catch (e) { return { status: 0, ok: false, error: 'network' }; }
}

const cloudRole = () => (document.body.classList.contains('role-phone') ? 'phone' : 'car');
const cloudSigned = () => !!(appState.googleUser && cloudToken());
const cloudSharing = () => CLOUD.consent === 'granted' && cloudSigned() && cloudRole() === 'car';

async function cloudHello() {
  if (!cloudSigned()) { cloudUi(); return; }
  const v = (typeof vehicleInfo === 'function' ? vehicleInfo() : {}) || {};
  const r = await cloudFetch('/api/me/hello', { ver: typeof APP_VERSION !== 'undefined' ? APP_VERSION : '', role: cloudRole(), device: navigator.userAgent.slice(0, 100), car: v.model ? { model: v.model, year: v.year } : undefined });
  if (!r.ok) return;
  CLOUD.hello = r;
  CLOUD.consent = r.consent;
  CLOUD.intervalSec = (r.config && r.config.intervalSec) || 15;
  cloudUi();
  if (r.ban) cloudShowBan(r.ban); else document.getElementById('banOverlay')?.classList.add('hidden');
  if (r.consent === 'unknown' && cloudRole() === 'car' && !CLOUD.asked) { CLOUD.asked = true; openConsentModal(); }
  cloudInbox();
}

async function cloudInbox() {
  if (!cloudSigned()) return;
  const r = await cloudFetch('/api/me/inbox');
  if (!r.ok || typeof notify !== 'function') return;
  r.items.slice().reverse().forEach((it) => notify(it.type === 'news' ? 'news' : 'admin', it.title, it.text, `cloud-${it.id}`));
}

function cloudStart() {
  clearInterval(CLOUD.timer); clearInterval(CLOUD.inboxTimer);
  CLOUD.timer = setInterval(cloudHello, 5 * 60 * 1000);
  CLOUD.inboxTimer = setInterval(cloudInbox, 2 * 60 * 1000);
  setTimeout(cloudHello, 1500);
}

// ───────────── მდებარეობის გაზიარება ─────────────
function cloudOnPosition(lat, lon, speedKmh, heading, ts) {
  if (typeof runFeedPosition === 'function') runFeedPosition(speedKmh, ts || Date.now());
  if (!cloudSharing()) return;
  const now = Date.now();
  if (now - CLOUD.lastLoc < Math.max(5, CLOUD.intervalSec) * 1000) return;
  CLOUD.lastLoc = now;
  cloudFetch('/api/me/loc', { lat, lon, speed: speedKmh, heading, limit: appState.roadSpeedLimit || null, run: !!(RUN && RUN.active) }).then((r) => {
    if (r && r.error === 'no_consent') { CLOUD.consent = 'unknown'; cloudUi(); }
    if (r && r.ban) cloudShowBan(r.ban);
  });
}

function openConsentModal() {
  const st = document.getElementById('consentState');
  if (st) st.textContent = CLOUD.consent === 'granted' ? '✅ გაზიარება ჩართულია' : CLOUD.consent === 'declined' ? '⛔ გაზიარება გამორთულია' : 'ჯერ არ აგირჩევია';
  document.getElementById('consentModal')?.classList.remove('hidden');
}
function closeConsentModal() { document.getElementById('consentModal')?.classList.add('hidden'); }

async function cloudSetConsent(granted) {
  if (!cloudSigned()) { showToast('ჯერ Google-ით შედი'); return; }
  const r = await cloudFetch('/api/me/consent', { granted });
  if (r.ok) { CLOUD.consent = r.consent; closeConsentModal(); cloudUi(); showToast(granted ? '📍 მდებარეობის გაზიარება ჩაირთო' : '📍 გაზიარება გამოირთო, მდებარეობა წაიშალა'); }
}
function consentAccept() { cloudSetConsent(true); }
function consentDecline() { cloudSetConsent(false); }

function cloudUi() {
  document.getElementById('adminBtn')?.classList.toggle('hidden', !(CLOUD.hello && CLOUD.hello.isAdmin && cloudSigned()));
  const dot = document.getElementById('locDot');
  if (dot) dot.classList.toggle('hidden', !cloudSharing());
  const box = document.getElementById('cloudAccountBox');
  if (!box) return;
  const h = CLOUD.hello;
  box.classList.toggle('hidden', !cloudSigned());
  const set = (id, t) => { const e = document.getElementById(id); if (e) e.textContent = t; };
  set('cloudLocState', CLOUD.consent === 'granted' ? 'ჩართულია' : 'გამორთულია');
  const lb = document.getElementById('cloudLbOpt'); if (lb) lb.checked = !!(h && h.lbOptIn);
  const nm = document.getElementById('cloudLbName'); if (nm && h && !nm.value) nm.value = h.displayName || '';
  const pts = document.getElementById('cloudPoints');
  if (pts) { const show = h && h.config && h.config.restrictions && h.points !== undefined; pts.classList.toggle('hidden', !show); if (show) pts.textContent = `⭐ შენი ქულები: ${h.points}${h.warn ? ' — ყურადღება!' : ''}`; }
  document.getElementById('cloudAdminLink')?.classList.toggle('hidden', !(h && h.isAdmin));
  const ban = document.getElementById('cloudBanner');
  if (ban) { const b = h && h.config && h.config.banner; ban.classList.toggle('hidden', !b); if (b) { ban.textContent = b.text; ban.className = `text-[11px] rounded-xl px-3 py-2 ${b.level === 'warn' ? 'bg-amber-500/15 text-amber-300' : 'bg-zinc-800 text-zinc-300'}`; } }
}

async function cloudSaveLb() {
  const opt = !!document.getElementById('cloudLbOpt')?.checked;
  const name = (document.getElementById('cloudLbName')?.value || '').trim();
  const r = await cloudFetch('/api/me/leaderboard', { optIn: opt, displayName: name });
  if (r.ok) { if (CLOUD.hello) { CLOUD.hello.lbOptIn = r.lbOptIn; CLOUD.hello.displayName = r.displayName; } showToast(opt ? '🏆 ლიდერბორდზე მონაწილეობ' : 'ლიდერბორდიდან გამოვედი'); }
}

// ───────────── ბლოკი (ჩანს მხოლოდ თუ ადმინმა ჩართო შეზღუდვები) ─────────────
function cloudShowBan(ban) {
  const ov = document.getElementById('banOverlay');
  if (!ov) return;
  const until = ban.until ? new Date(ban.until).toLocaleString('ka-GE') : 'სამუდამოდ';
  const e = document.getElementById('banInfo');
  if (e) e.textContent = `წვდომა შეზღუდულია: ${until}.${ban.reason ? ' მიზეზი: ' + ban.reason : ''}`;
  ov.classList.remove('hidden');
}
async function cloudSendAppeal() {
  const t = document.getElementById('banAppealText');
  const r = await cloudFetch('/api/me/appeal', { text: t ? t.value : '' });
  showToast(r.ok ? '✅ გასაჩივრება გაიგზავნა' : r.error === 'rate_limited' ? 'დღეში 3-ჯერ შეგიძლია' : 'დაწერე მიზეზი');
  if (r.ok && t) t.value = '';
}

// ───────────── ლიდერბორდი ─────────────
function fmtMs(ms) { return `${(ms / 1000).toFixed(2)} წმ`; }

async function openLeaderModal() {
  document.getElementById('leaderModal')?.classList.remove('hidden');
  CLOUD.lbShown = 10;
  await leaderLoad();
}
function closeLeaderModal() { document.getElementById('leaderModal')?.classList.add('hidden'); }
async function leaderLoad() {
  const r = await cloudFetch('/api/leaderboard');
  CLOUD.lbData = r.ok ? r : null;
  leaderRender();
}
function leaderTab(k) { CLOUD.lbTab = k; CLOUD.lbShown = 10; leaderRender(); }
function leaderMore() { CLOUD.lbShown = CLOUD.lbShown >= 30 ? 10 : CLOUD.lbShown + 10; leaderRender(); }

function leaderAvatar(e, cls) {
  return e.picture ? `<img src="${escHtml(e.picture)}" alt="" class="${cls} rounded-full object-cover" referrerpolicy="no-referrer" />` : `<span class="${cls} rounded-full bg-zinc-800 flex items-center justify-center">👤</span>`;
}

function leaderRender() {
  const d = CLOUD.lbData;
  const hero = document.getElementById('leaderHero'), list = document.getElementById('leaderList'), tabs = document.getElementById('leaderTabs'), more = document.getElementById('leaderMoreBtn');
  if (!list) return;
  if (!d || d.disabled) { list.innerHTML = `<div class="text-xs text-zinc-500 py-6 text-center">${d && d.disabled ? 'ლიდერბორდი დროებით გამორთულია' : 'ვერ ჩაიტვირთა'}</div>`; hero.innerHTML = ''; return; }
  const keys = Object.keys(RUN_METRICS);
  tabs.innerHTML = keys.map((k) => `<button type="button" data-k="${k}" onclick="leaderTab('${k}')" class="x-chip ${CLOUD.lbTab === k ? 'on' : ''}">${RUN_METRICS[k].label}</button>`).join('');
  if (d.champion) {
    const c = d.champion;
    hero.innerHTML = `<div class="lb-hero"><div class="lb-crown">👑 ჩემპიონი — სამივე კატეგორიაში პირველი</div><div class="flex items-center gap-4">${leaderAvatar(c, 'w-20 h-20 text-3xl lb-av')}<div class="min-w-0"><div class="text-2xl font-extrabold text-white truncate">${escHtml(c.name)}</div><div class="text-sm text-amber-200">${escHtml(c.car || 'Tesla')}</div></div></div><div class="grid grid-cols-3 gap-2 mt-3">${keys.map((k) => `<div class="lb-time"><div class="text-[10px] text-amber-200/80">${RUN_METRICS[k].label}</div><div class="text-lg font-extrabold text-white">${fmtMs(c.times[k])}</div></div>`).join('')}</div></div>`;
  } else {
    hero.innerHTML = `<div class="grid grid-cols-1 sm:grid-cols-3 gap-2">${keys.map((k) => { const f = (d.metrics[k] || [])[0]; return `<div class="lb-lead"><div class="text-[10px] text-amber-200/80">${RUN_METRICS[k].label}</div>${f ? `<div class="flex items-center gap-2 mt-1">${leaderAvatar(f, 'w-9 h-9')}<div class="min-w-0"><div class="text-xs font-bold text-white truncate">👑 ${escHtml(f.name)}</div><div class="text-[11px] text-zinc-400 truncate">${escHtml(f.car)}</div></div></div><div class="text-base font-extrabold text-amber-300 mt-1">${fmtMs(f.ms)}</div>` : '<div class="text-xs text-zinc-500 mt-2">ჯერ არავის</div>'}</div>`; }).join('')}</div>`;
  }
  const rows = (d.metrics[CLOUD.lbTab] || []).slice(0, CLOUD.lbShown);
  list.innerHTML = rows.length ? rows.map((e) => `<div class="lb-row ${e.rank === 1 ? 'first' : ''}"><span class="lb-rank">${e.rank === 1 ? '🥇' : e.rank === 2 ? '🥈' : e.rank === 3 ? '🥉' : e.rank}</span>${leaderAvatar(e, 'w-8 h-8')}<div class="min-w-0 flex-1"><div class="text-xs font-bold text-white truncate">${escHtml(e.name)}</div><div class="text-[11px] text-zinc-400 truncate">${escHtml(e.car)}</div></div><span class="text-sm font-extrabold ${e.rank === 1 ? 'text-amber-300' : 'text-white'}">${fmtMs(e.ms)}</span></div>`).join('') : '<div class="text-xs text-zinc-500 py-6 text-center">ამ კატეგორიაში ჯერ შედეგი არ არის</div>';
  const total = (d.metrics[CLOUD.lbTab] || []).length;
  if (more) { more.classList.toggle('hidden', total <= 10); more.textContent = CLOUD.lbShown >= 30 || CLOUD.lbShown >= total ? 'ნაკლები (ტოპ 10)' : `მეტი (ტოპ ${Math.min(30, CLOUD.lbShown + 10)})`; }
}

// ───────────── აჩქარების ტაიმერი ─────────────
// სუფთა მდგომარეობის მანქანა (ტესტირებადია): runCreate(metric) → runFeed(state, kmh, tsMs)
function runCreate(metric) { return { metric, phase: 'arm', pts: [], t0: null, result: null, reason: '' }; }

function runFeed(s, v, t) {
  if (s.phase === 'done' || s.phase === 'abort') return s;
  const m = RUN_METRICS[s.metric];
  const last = s.pts[s.pts.length - 1];
  if (last && t - last.t > 2500) { s.phase = 'abort'; s.reason = 'GPS სიგნალი გაწყდა'; return s; }
  if (last && t <= last.t) return s;
  s.pts.push({ v, t });
  if (s.pts.length > 400) s.pts.shift();
  if (s.phase === 'arm') {
    if (m.from === 0) {
      if (v <= 3) { s.still = { v, t }; s.first = null; s.phase = 'ready'; }
    } else if (v < m.from - 2) { s.phase = 'ready'; }
    return s;
  }
  if (s.phase === 'ready') {
    if (m.from === 0) {
      if (v <= 3) { s.still = { v, t }; return s; }
      s.first = { v, t }; s.phase = 'run1';
    } else if (last && last.v < m.from && v >= m.from) {
      s.t0 = last.t + ((m.from - last.v) / (v - last.v)) * (t - last.t);
      s.phase = 'run';
    }
    return s;
  }
  if (s.phase === 'run1') { // მეორე მოძრავი ნიმუში: ვიანგარიშებთ დაწყების მომენტს აჩქარებიდან
    const a = (v - s.first.v) / ((t - s.first.t) / 1000); // კმ/სთ წამში
    let t0 = a > 0 ? s.first.t - (s.first.v / a) * 1000 : s.first.t;
    const lo = s.still ? s.still.t : s.first.t - 1500;
    s.t0 = Math.min(s.first.t, Math.max(lo, t0));
    s.phase = 'run';
  }
  if (s.phase === 'run') {
    const prev = s.pts[s.pts.length - 2];
    s.max = Math.max(s.max || 0, v);
    if (v < s.max - 6) { s.phase = 'abort'; s.reason = 'სიჩქარე დაეცა — გაზომვა შეწყდა'; return s; }
    if (prev && prev.v < m.to && v >= m.to) {
      const tc = prev.t + ((m.to - prev.v) / (v - prev.v)) * (t - prev.t);
      s.result = Math.round(tc - s.t0);
      s.phase = 'done';
    } else if (t - s.t0 > 90000) { s.phase = 'abort'; s.reason = 'დრო ამოიწურა'; }
  }
  return s;
}

let RUN = { active: false, state: null };

function openRunModal() {
  if (!cloudSigned()) { showToast('ჯერ Google-ით შედი'); return; }
  document.getElementById('runModal')?.classList.remove('hidden');
  runRenderPick();
}
function closeRunModal() { RUN = { active: false, state: null }; document.getElementById('runModal')?.classList.add('hidden'); }
function runRenderPick() {
  const e = document.getElementById('runBody'); if (!e) return;
  e.innerHTML = `<div class="text-[11px] text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl p-3 leading-relaxed">⚠️ გაზომვა მხოლოდ დახურულ ტრასაზე ან კერძო ტერიტორიაზე, უსაფრთხო პირობებში. საჯარო გზაზე სიჩქარის გადაჭარბება აკრძალულია და საფრთხეს ქმნის. TeslaMedia არ მოგიწოდებს დარღვევისკენ.</div>
  <div class="grid grid-cols-3 gap-2 mt-3">${Object.keys(RUN_METRICS).map((k) => `<button type="button" data-k="${k}" onclick="runStart('${k}')" class="x-chip text-center">${RUN_METRICS[k].label}</button>`).join('')}</div>
  <div class="text-[11px] text-zinc-500 mt-3">GPS ~1 ჰც სიხშირით მუშაობს, ამიტომ სიზუსტე დაახლოებით ±0.2–0.3 წმ-ია.</div>`;
}
function runStart(k) {
  RUN = { active: true, state: runCreate(k) };
  runRenderLive();
}
function runFeedPosition(kmh, ts) {
  if (!RUN.active || !RUN.state) return;
  runFeed(RUN.state, kmh, ts);
  runRenderLive();
  const s = RUN.state;
  if (s.phase === 'done') runFinish();
}
function runRenderLive() {
  const e = document.getElementById('runBody'); const s = RUN.state; if (!e || !s) return;
  const m = RUN_METRICS[s.metric];
  const msg = { arm: m.from === 0 ? 'გააჩერე მანქანა (≤ 3 კმ/სთ)' : `დაიკავე სიჩქარე ${m.from} კმ/სთ-ზე დაბლა`, ready: m.from === 0 ? '✅ მზად ხარ — დაიწყე აჩქარება' : `✅ მზად ხარ — გადალახე ${m.from} კმ/სთ`, run1: '⏱ გაზომვა დაიწყო…', run: '⏱ მიდის გაზომვა…', abort: `⛔ ${s.reason}` }[s.phase] || '';
  const cur = s.pts.length ? Math.round(s.pts[s.pts.length - 1].v) : 0;
  e.innerHTML = `<div class="text-center space-y-2"><div class="text-xs text-zinc-400">${m.label}</div><div class="text-6xl font-extrabold text-white">${cur}<span class="text-lg text-zinc-400"> კმ/სთ</span></div><div class="text-sm font-bold ${s.phase === 'abort' ? 'text-red-400' : 'text-emerald-300'}">${msg}</div>
  <button type="button" onclick="runRenderPick()" class="mt-2 px-4 py-2 rounded-xl bg-zinc-800 text-xs font-bold text-white">${s.phase === 'abort' ? 'თავიდან' : 'გაუქმება'}</button></div>`;
  if (s.phase === 'abort') RUN.active = false;
}
async function runFinish() {
  const s = RUN.state; RUN.active = false;
  const e = document.getElementById('runBody'); if (!e) return;
  let best = null; try { const b = JSON.parse(localStorage.getItem('teslamedia_runbest') || '{}'); best = b[s.metric]; if (!best || s.result < best) { b[s.metric] = s.result; localStorage.setItem('teslamedia_runbest', JSON.stringify(b)); } } catch (er) {}
  const v = (typeof vehicleInfo === 'function' ? vehicleInfo() : {}) || {};
  let note = '';
  if (CLOUD.hello && CLOUD.hello.lbOptIn) {
    const r = await cloudFetch('/api/me/run', { metric: s.metric, ms: s.result, car: v.model ? { model: v.model, year: v.year } : undefined });
    note = r.ok ? (r.improved ? `🏆 ახალი პირადი რეკორდი! ადგილი: ${r.rank}` : `შენი საუკეთესო: ${fmtMs(r.best)} (ადგილი ${r.rank})`) : (r.error === 'implausible' ? 'შედეგი არადამაჯერებელია, არ ჩაიწერა' : 'ვერ გაიგზავნა');
  } else note = 'ლიდერბორდზე გასაგზავნად ჩართე მონაწილეობა ანგარიშის ფანჯარაში';
  e.innerHTML = `<div class="text-center space-y-2"><div class="text-xs text-zinc-400">${RUN_METRICS[s.metric].label}</div><div class="text-5xl font-extrabold text-amber-300">${fmtMs(s.result)}</div><div class="text-xs text-zinc-300">${note}</div><button type="button" onclick="runRenderPick()" class="mt-2 px-4 py-2 rounded-xl bg-zinc-800 text-xs font-bold text-white">ახალი გაზომვა</button></div>`;
}

if (typeof module !== 'undefined') module.exports = { runCreate, runFeed, RUN_METRICS };
