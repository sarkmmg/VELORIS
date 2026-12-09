/* ნავიგაციის დამატებები: ნაბიჯ-ნაბიჯ მიმართულებები ქართულად, ხმოვანი გაფრთხილება,
   ალტერნატიული მარშრუტები, თავიდან აცილება (გადასახდელი/მაგისტრალი), დამტენი სადგურები, პარკინგის ადგილი. */

const NAV_STEP_FAR_M = 350;      // პირველი გაფრთხილება
const NAV_STEP_NEAR_M = 70;      // მეორე გაფრთხილება
const PARK_KEY = 'teslamedia_parked_v1';

// ───────────── ნაბიჯები და ხმა ─────────────
let navVoiceKa = null;
let navAudioCtx = null;

function navPickVoice() {
  try {
    if (!('speechSynthesis' in window)) return null;
    const v = speechSynthesis.getVoices() || [];
    navVoiceKa = v.find((x) => /^ka/i.test(x.lang)) || null;
  } catch (e) { navVoiceKa = null; }
  return navVoiceKa;
}

function navBeep() {
  try {
    navAudioCtx = navAudioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = navAudioCtx.createOscillator(), g = navAudioCtx.createGain();
    o.frequency.value = 880; g.gain.value = 0.08;
    o.connect(g); g.connect(navAudioCtx.destination);
    o.start(); o.stop(navAudioCtx.currentTime + 0.18);
  } catch (e) {}
}

/** ქართული ხმა თუ არის ბრაუზერში, წინააღმდეგ შემთხვევაში მხოლოდ სიგნალი (ტექსტი ეკრანზე ჩანს) */
function navSpeak(text) {
  if (appState.settings.navVoice === false) return;
  const v = navVoiceKa || navPickVoice();
  if (v && 'speechSynthesis' in window) {
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = v.lang; u.voice = v; u.rate = 1;
      speechSynthesis.speak(u);
      return;
    } catch (e) {}
  }
  navBeep();
}

function navGuideReset() {
  navStepSpoken = {};
  const el = document.getElementById('navStep');
  if (el) el.classList.add('hidden');
  const al = document.getElementById('navAlts');
  if (al) { al.classList.add('hidden'); al.innerHTML = ''; }
}

function navNextStep(along) {
  if (!navRoute || !navRoute.steps) return null;
  for (let i = 0; i < navRoute.steps.length; i++) {
    if (navRoute.steps[i].startM > along + 5) return { i, step: navRoute.steps[i], dist: navRoute.steps[i].startM - along };
  }
  return null;
}

function navGuide(along, remM) {
  const el = document.getElementById('navStep');
  if (!el) return;
  // ალტერნატივებს ვმალავთ, როცა გზას გავყევით
  if (navAlts.length > 1 && along > 300) { navAlts = [navRoute]; navAltIdx = 0; navRenderAlts(); }
  const nx = navNextStep(along);
  if (!nx) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const near = nx.step.type === 'arrive' ? Math.min(nx.dist, remM) : nx.dist;
  document.getElementById('navStepIcon').textContent = navStepIcon(nx.step);
  document.getElementById('navStepText').textContent = nx.step.text;
  document.getElementById('navStepDist').textContent = navFmtDist(near);
  const key = nx.i;
  const st = navStepSpoken[key] || (navStepSpoken[key] = {});
  if (near <= NAV_STEP_NEAR_M && !st.near) { st.near = st.far = true; navSpeak(nx.step.text); }
  else if (near <= NAV_STEP_FAR_M && !st.far) { st.far = true; navSpeak(`${Math.round(near / 50) * 50} მეტრში, ${nx.step.text}`); }
}

// ───────────── ალტერნატიული მარშრუტები ─────────────
function navDrawAltLines(group) {
  if (!navAlts || navAlts.length < 2) return;
  navAlts.forEach((r, i) => {
    if (i === navAltIdx) return;
    const line = L.polyline(r.coords, { color: '#a1a1aa', weight: 6, opacity: 0.55, dashArray: '2 10' }).addTo(group);
    line.on('click', () => navSelectAlt(i));
  });
}

function navSelectAlt(i) {
  if (!navAlts[i] || !smoothMap) return;
  navAltIdx = i; navRoute = navAlts[i]; navIdx = 0; navStepSpoken = {};
  const c = window._lastCoords;
  if (c) navDrawRoute(c.lat, c.lon);
  navUpdateCard(0, 0);
  if (c) navGuide(0, navRoute.total);
}

function navRenderAlts() {
  const box = document.getElementById('navAlts');
  if (!box) return;
  if (!navAlts || navAlts.length < 2) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  const fastest = Math.min(...navAlts.map((r) => r.duration));
  box.classList.remove('hidden');
  box.innerHTML = navAlts.map((r, i) => `<button type="button" class="nav-alt ${i === navAltIdx ? 'on' : ''}" onclick="navSelectAlt(${i})">${i === navAltIdx ? '● ' : ''}${navFmtDur(r.duration)} · ${navFmtDist(r.total)}${r.duration === fastest ? ' ⚡' : ''}</button>`).join('');
}

// ───────────── პარამეტრები ─────────────
function toggleNavOpts() {
  const p = document.getElementById('navOpts'); if (!p) return;
  const s = appState.settings;
  document.getElementById('optAvoidTolls').checked = !!s.navAvoidTolls;
  document.getElementById('optAvoidMotorway').checked = !!s.navAvoidMotorway;
  document.getElementById('optVoice').checked = s.navVoice !== false;
  p.classList.toggle('hidden');
}
function navOptChange() {
  const prevT = !!appState.settings.navAvoidTolls, prevM = !!appState.settings.navAvoidMotorway;
  navSaveSetting('navAvoidTolls', document.getElementById('optAvoidTolls').checked);
  navSaveSetting('navAvoidMotorway', document.getElementById('optAvoidMotorway').checked);
  navSaveSetting('navVoice', document.getElementById('optVoice').checked);
  navUpdateToolbar();
  const changed = prevT !== !!appState.settings.navAvoidTolls || prevM !== !!appState.settings.navAvoidMotorway;
  if (changed && navDest) { showToast('↻ მარშრუტი თავიდან გამოითვალა'); navigateTo(navDest, { silent: true }); }
}
function toggleNavVoice() {
  navSaveSetting('navVoice', appState.settings.navVoice === false);
  navUpdateToolbar();
  showToast(appState.settings.navVoice === false ? '🔇 ხმოვანი მითითებები გამორთულია' : (navPickVoice() ? '🔊 ქართული ხმოვანი მითითებები ჩართულია' : '🔔 ქართული ხმა ამ ბრაუზერში არ არის, გაფრთხილებისას გაისმის სიგნალი'));
  if (appState.settings.navVoice !== false) navSpeak('ხმოვანი მითითებები ჩართულია');
}
function navUpdateToolbarPlus() {
  document.getElementById('navVoiceBtn')?.classList.toggle('nav-btn-on', appState.settings.navVoice !== false);
  document.getElementById('navOptsBtn')?.classList.toggle('nav-btn-on', !!(appState.settings.navAvoidTolls || appState.settings.navAvoidMotorway));
  document.getElementById('navChargersBtn')?.classList.toggle('nav-btn-on', navChargersOn);
}

// ───────────── ⚡ დამტენი სადგურები (OpenStreetMap / Overpass) ─────────────
let navChargersOn = false;
let navChargerLayer = null;
let navChargerKey = '';
let navChargerTimer = 0;

function toggleChargers() {
  if (!smoothMap) return;
  navChargersOn = !navChargersOn;
  if (!navChargersOn) {
    if (navChargerLayer) { smoothMap.removeLayer(navChargerLayer); navChargerLayer = null; }
    navChargerKey = '';
    navUpdateToolbarPlus();
    return;
  }
  navUpdateToolbarPlus();
  loadChargers();
}

function chargerInfo(tags) {
  const t = tags || {};
  const sockets = [];
  if (t['socket:tesla_supercharger']) sockets.push('Tesla Supercharger');
  if (t['socket:tesla_destination']) sockets.push('Tesla Destination');
  if (t['socket:type2'] || t['socket:type2_combo']) sockets.push(t['socket:type2_combo'] ? 'CCS' : 'Type 2');
  if (t['socket:chademo']) sockets.push('CHAdeMO');
  if (t['socket:type2_cable']) sockets.push('Type 2');
  const tesla = !!(t['socket:tesla_supercharger'] || t['socket:tesla_destination'] || /tesla/i.test((t.operator || '') + (t.brand || '') + (t.name || '')));
  const name = t.name || t.operator || t.brand || 'დამტენი სადგური';
  return { name, tesla, sockets: [...new Set(sockets)], capacity: t.capacity || '', fee: t.fee, hours: t.opening_hours || '', operator: t.operator || '' };
}

async function loadChargers() {
  if (!navChargersOn || !smoothMap) return;
  if (smoothMap.getZoom() < 11) { showToast('⚡ დამტენების სანახავად რუკა მიუახლოვე'); return; }
  const b = smoothMap.getBounds();
  const r = (x) => Math.round(x * 20) / 20;
  const key = [r(b.getSouth()), r(b.getWest()), r(b.getNorth()), r(b.getEast())].join(',');
  if (key === navChargerKey) return;
  navChargerKey = key;
  const q = `[out:json][timeout:20];node["amenity"="charging_station"](${b.getSouth().toFixed(4)},${b.getWest().toFixed(4)},${b.getNorth().toFixed(4)},${b.getEast().toFixed(4)});out 80;`;
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 15000);
    const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: `data=${encodeURIComponent(q)}`, headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: ctl.signal });
    clearTimeout(to);
    if (!res.ok) throw new Error(String(res.status));
    const j = await res.json();
    navDrawChargers((j.elements || []).filter((e) => typeof e.lat === 'number'));
  } catch (e) {
    navChargerKey = '';
    showToast('⚠️ დამტენების სია ვერ ჩაიტვირთა');
  }
}

function navDrawChargers(list) {
  if (navChargerLayer) smoothMap.removeLayer(navChargerLayer);
  navChargerLayer = L.layerGroup().addTo(smoothMap);
  list.forEach((e) => {
    const i = chargerInfo(e.tags);
    const icon = L.divIcon({ className: 'nav-charger-icon', html: `<div class="nav-charger ${i.tesla ? 'tesla' : ''}">⚡</div>`, iconSize: [30, 30], iconAnchor: [15, 15] });
    const safeName = navEsc(i.name).replace(/'/g, '');
    const html = `<div class="nav-pop"><b>${navEsc(i.name)}</b>${i.tesla ? '<div class="nav-pop-x">🔴 Tesla</div>' : ''}${i.sockets.length ? `<div class="nav-pop-x">🔌 ${navEsc(i.sockets.join(', '))}</div>` : ''}${i.capacity ? `<div class="nav-pop-x">პორტები: ${navEsc(i.capacity)}</div>` : ''}${i.hours ? `<div class="nav-pop-x">🕒 ${navEsc(i.hours)}</div>` : ''}${i.fee === 'no' ? '<div class="nav-pop-x">უფასოა</div>' : ''}<button type="button" class="nav-pop-btn" onclick="navGoCharger(${e.lat},${e.lon},'${safeName}')">🧭 წასვლა</button></div>`;
    L.marker([e.lat, e.lon], { icon }).bindPopup(html).addTo(navChargerLayer);
  });
  if (!list.length) showToast('⚡ ამ არეალში დამტენი სადგური ვერ ვიპოვე');
}

function navGoCharger(lat, lon, name) {
  smoothMap.closePopup();
  navigateTo({ name: `⚡ ${name}`, lat, lon });
}

// ───────────── 🅿️ სად გავაჩერე ─────────────
let navParked = null;
let navParkMarker = null;

function navParkLoad() { try { navParked = JSON.parse(localStorage.getItem(PARK_KEY) || 'null'); } catch (e) { navParked = null; } navParkDraw(); }
function navParkSave() { try { localStorage.setItem(PARK_KEY, JSON.stringify(navParked)); } catch (e) {} }

function navParkDraw() {
  if (!smoothMap) return;
  if (navParkMarker) { smoothMap.removeLayer(navParkMarker); navParkMarker = null; }
  if (!navParked) return;
  const icon = L.divIcon({ className: 'nav-park-icon', html: '<div class="nav-park">🅿️</div>', iconSize: [30, 30], iconAnchor: [15, 15] });
  const when = new Date(navParked.ts).toLocaleString('ka-GE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const html = `<div class="nav-pop"><b>🅿️ ჩემი მანქანა</b><div class="nav-pop-x">${when}</div><button type="button" class="nav-pop-btn" onclick="navGoParked()">🧭 წასვლა</button><button type="button" class="nav-pop-btn" onclick="navSetParked()">აქ გადმოტანა</button><button type="button" class="nav-pop-btn" onclick="navClearParked()">წაშლა</button></div>`;
  navParkMarker = L.marker([navParked.lat, navParked.lon], { icon }).bindPopup(html).addTo(smoothMap);
}

/** ავტომატურად იძახება მგზავრობის დასრულებისას (extras.js), ან ხელით ღილაკით */
function navSetParked(lat, lon, silent) {
  const c = window._lastCoords;
  const la = typeof lat === 'number' ? lat : (c && c.lat), lo = typeof lon === 'number' ? lon : (c && c.lon);
  if (la === undefined || lo === undefined) { if (!silent) showToast('📍 GPS ჯერ არ არის'); return; }
  navParked = { lat: la, lon: lo, ts: Date.now() };
  navParkSave(); navParkDraw();
  if (smoothMap) smoothMap.closePopup();
  if (!silent) showToast('🅿️ პარკინგის ადგილი დამახსოვრებულია');
}
function navClearParked() { navParked = null; navParkSave(); navParkDraw(); showToast('🅿️ პარკინგის ადგილი წაიშალა'); }
function navGoParked() { if (navParked) { smoothMap.closePopup(); navigateTo({ name: '🅿️ ჩემი მანქანა', lat: navParked.lat, lon: navParked.lon }); } }
function toggleParked() {
  if (!navParked) { navSetParked(); return; }
  navFollow = false;
  document.getElementById('navRecenterBtn')?.classList.remove('hidden');
  smoothMap.setView([navParked.lat, navParked.lon], Math.max(smoothMap.getZoom(), 16), { animate: true });
  if (navParkMarker) navParkMarker.openPopup();
}

function initNavPlus() {
  navParkLoad();
  navPickVoice();
  try { if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = navPickVoice; } catch (e) {}
  if (smoothMap) smoothMap.on('moveend', () => { if (!navChargersOn) return; clearTimeout(navChargerTimer); navChargerTimer = setTimeout(loadChargers, 900); });
  document.addEventListener('pointerdown', (e) => {
    const p = document.getElementById('navOpts');
    if (p && !p.classList.contains('hidden') && !p.contains(e.target) && !e.target.closest('#navOptsBtn')) p.classList.add('hidden');
  });
  navUpdateToolbarPlus();
}
