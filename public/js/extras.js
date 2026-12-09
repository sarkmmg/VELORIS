/* დამატებითი მოდული: შეტყობინებები (🔔), MCU რეჟიმი, VIN + მანქანის ავატარი, მგზავრობის ჟურნალი,
   ენერგიის ხარჯის კალკულატორი, მთავარზე რუკა/ვიდეო არჩევანი, სტუმრის QR. */

const APP_VERSION = '2.1.0';
const APP_CHANGELOG = [
  { v: '2.1.0', items: [
    '🔔 შეტყობინებების ცენტრი და ისტორია',
    '🚗 VIN დეკოდერი და მანქანის ავატარი, MCU 1/2/3 რეჟიმი',
    '⚡ მგზავრობის ჟურნალი და ხარჯის კალკულატორი',
    '🗺️ მთავარზე რუკა/ვიდეო არჩევანი, 🧭 რუკის ბრუნვა, 🚦 საცობების გადამრთველი',
    '👥 სტუმრის დროებითი QR'
  ] }
];

function xGet(key, def) { try { const r = localStorage.getItem(key); return r ? JSON.parse(r) : def; } catch (e) { return def; } }
function xPut(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
function xSetSetting(key, val) {
  appState.settings[key] = val;
  xPut('teslamedia_settings_v2', appState.settings);
}
const xEsc = (s) => (typeof escHtml === 'function' ? escHtml(s) : String(s == null ? '' : s));

// ───────────── 🔔 შეტყობინებები ─────────────
const NOTIF_KEY = 'teslamedia_notifs_v1';
const NOTIF_MAX = 200;
let notifs = [];

function notifLoad() { notifs = xGet(NOTIF_KEY, []); if (!Array.isArray(notifs)) notifs = []; notifPurge(); }
function notifSave() { xPut(NOTIF_KEY, notifs.slice(0, NOTIF_MAX)); }

/** წაკითხული შეტყობინებები იშლება არჩეული ვადის შემდეგ (წაუკითხავი რჩება) */
function notifPurge() {
  const days = Number(appState.settings.notifKeepDays) || 7;
  const limit = Date.now() - days * 86400000;
  const before = notifs.length;
  notifs = notifs.filter((n) => !n.read || (n.readAt || n.ts) > limit);
  if (notifs.length !== before) notifSave();
}

/** type: update | feature | car;  dedupeKey: იგივე შეტყობინება დღეში ერთხელ */
function notify(type, title, text, dedupeKey) {
  const day = new Date().toISOString().slice(0, 10);
  const key = dedupeKey ? `${dedupeKey}|${type === 'car' ? day : ''}` : '';
  if (key && notifs.some((n) => n.key === key)) return;
  notifs.unshift({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), type, title, text: text || '', ts: Date.now(), read: false, key });
  notifs = notifs.slice(0, NOTIF_MAX);
  notifSave(); notifRender();
  if (type === 'car') showToast(`🔔 ${title}`);
}

function notifUnread() { return notifs.filter((n) => !n.read).length; }

function notifRender() {
  const badge = document.getElementById('notifBadge');
  const c = notifUnread();
  if (badge) { badge.textContent = c > 99 ? '99+' : String(c); badge.classList.toggle('hidden', !c); }
  const list = document.getElementById('notifList');
  if (!list) return;
  const icon = { update: '⬆️', feature: '✨', car: '🚗', admin: '✉️', news: '📣' };
  const fmt = (ts) => new Date(ts).toLocaleString('ka-GE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const flt = window._notifFilter || 'all';
  const rows = notifs.filter((n) => flt === 'all' || n.type === flt);
  list.innerHTML = rows.length ? rows.map((n) => `
    <div class="notif-row ${n.read ? '' : 'unread'}" onclick="notifToggle('${n.id}')">
      <span class="notif-ic">${icon[n.type] || '🔔'}</span>
      <div class="min-w-0 flex-1"><div class="notif-t">${xEsc(n.title)}</div>${n.text ? `<div class="notif-x">${xEsc(n.text)}</div>` : ''}</div>
      <div class="notif-d">${fmt(n.ts)}</div>
    </div>`).join('') : '<div class="text-xs text-zinc-400 py-6 text-center">შეტყობინებები არ არის</div>';
  document.querySelectorAll('#notifFilters [data-f]').forEach((b) => b.classList.toggle('on', b.dataset.f === flt));
}

function notifToggle(id) {
  const n = notifs.find((x) => x.id === id); if (!n) return;
  n.read = !n.read; n.readAt = n.read ? Date.now() : 0;
  notifSave(); notifRender();
}
function notifMarkAll() { notifs.forEach((n) => { if (!n.read) { n.read = true; n.readAt = Date.now(); } }); notifSave(); notifRender(); }
function notifClearRead() { notifs = notifs.filter((n) => !n.read); notifSave(); notifRender(); }
function notifFilter(f) { window._notifFilter = f; notifRender(); }
function openNotifModal() { notifPurge(); notifRender(); document.getElementById('notifModal')?.classList.remove('hidden'); }
function closeNotifModal() { document.getElementById('notifModal')?.classList.add('hidden'); }

/** განახლება / ახალი ფუნქციები: ვადარებთ ბოლოს ნანახ ვერსიას */
function notifCheckVersion() {
  let seen = '';
  try { seen = localStorage.getItem('teslamedia_seen_version') || ''; } catch (e) {}
  if (seen === APP_VERSION) return;
  if (seen) notify('update', `აპი განახლდა: v${APP_VERSION}`, 'ახალი ვერსია უკვე ჩატვირთულია', `ver-${APP_VERSION}`);
  const log = APP_CHANGELOG.find((c) => c.v === APP_VERSION);
  if (log) notify('feature', `რა არის ახალი (v${APP_VERSION})`, log.items.join('\n'), `feat-${APP_VERSION}`);
  try { localStorage.setItem('teslamedia_seen_version', APP_VERSION); } catch (e) {}
}

/** მანქანის შეცდომები (vehicle.js → renderHomeVehicle) */
function notifCarAlerts(alerts) {
  (alerts || []).forEach((a) => notify('car', a.text, '', `car-${a.text}`));
}

// ───────────── თემები (აქცენტის ფერი) ─────────────
const THEMES = {
  red: ['#dc2626', '#ef4444'], blue: ['#2563eb', '#3b82f6'], green: ['#16a34a', '#22c55e'], teal: ['#0d9488', '#14b8a6'],
  purple: ['#9333ea', '#a855f7'], pink: ['#db2777', '#ec4899'], amber: ['#d97706', '#f59e0b']
};
function hexToRgba(h, a) { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return '#' + [f(0), f(8), f(4)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function customThemeColors() {
  const s = appState.settings;
  const h = Number.isFinite(+s.themeH) ? +s.themeH : 0, sat = Number.isFinite(+s.themeS) ? +s.themeS : 80, l = Number.isFinite(+s.themeL) ? +s.themeL : 50;
  return [hslToHex(h, sat, l), hslToHex(h, sat, Math.min(75, l + 10))];
}
function setCustomTheme() {
  const g = (id, d) => { const e = document.getElementById(id); return e ? Number(e.value) : d; };
  xSetSetting('themeH', g('themeH', 0)); xSetSetting('themeS', g('themeS', 80)); xSetSetting('themeL', g('themeL', 50));
  xSetSetting('theme', 'custom'); applyTheme();
}
function applyTheme() {
  const key = THEMES[appState.settings.theme] || appState.settings.theme === 'custom' ? appState.settings.theme : 'red';
  const [a, b] = key === 'custom' ? customThemeColors() : THEMES[key];
  const prev = document.getElementById('themeCustomSw'); if (prev) prev.style.setProperty('--c', customThemeColors()[0]);
  ['themeH', 'themeS', 'themeL'].forEach((id, i) => { const e = document.getElementById(id); if (e && document.activeElement !== e) e.value = [appState.settings.themeH ?? 0, appState.settings.themeS ?? 80, appState.settings.themeL ?? 50][i]; });
  const st = document.documentElement.style;
  st.setProperty('--accent', a); st.setProperty('--accent-2', b); st.setProperty('--accent-glow', hexToRgba(a, 0.4));
  document.body.classList.toggle('themed', key !== 'red');
  document.querySelectorAll('#themeChoice [data-theme]').forEach((x) => x.classList.toggle('on', x.dataset.theme === key));
  const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', '#09090b');
}
function setTheme(key) { xSetSetting('theme', key); applyTheme(); showToast('🎨 ფერი შეიცვალა'); }

// ───────────── MCU 1/2/3 ─────────────
function applyMcu() {
  const m = [1, 2, 3].includes(Number(appState.settings.mcu)) ? Number(appState.settings.mcu) : 3;
  document.body.classList.remove('mcu-1', 'mcu-2', 'mcu-3');
  document.body.classList.add(`mcu-${m}`);
  if (typeof smoothMap !== 'undefined' && smoothMap && smoothMap.options) {
    smoothMap.options.zoomAnimation = m === 3;     // ძველ MCU-ზე მარტივი ზუმი
    smoothMap.options.fadeAnimation = m === 3;
    smoothMap.options.markerZoomAnimation = m === 3;
  }
  document.querySelectorAll('#mcuChoice [data-mcu]').forEach((b) => b.classList.toggle('on', Number(b.dataset.mcu) === m));
}
function setMcu(m) { xSetSetting('mcu', m); applyMcu(); showToast(`🖥️ MCU ${m} რეჟიმი ჩართულია`); }

// ───────────── VIN და მანქანის ავატარი ─────────────
const VIN_WMI = {
  '5YJ': 'Tesla, Fremont (აშშ)', '7SA': 'Tesla, აშშ', '7G2': 'Tesla Cybertruck, ოსტინი (აშშ)',
  'LRW': 'Tesla, შანხაი (ჩინეთი)', 'XP7': 'Tesla, გრიუნჰაიდე (გერმანია)', 'SFZ': 'Tesla Roadster'
};
const VIN_MODEL = { S: 'Model S', '3': 'Model 3', X: 'Model X', Y: 'Model Y', R: 'Roadster', C: 'Cybertruck' };
const VIN_PLANT = { F: 'Fremont', C: 'შანხაი', B: 'გრიუნჰაიდე (ბერლინი)', A: 'ოსტინი', P: 'Palo Alto' };
const VIN_YEARS = 'ABCDEFGHJKLMNPRSTVWXY';
const VIN_PACK = { S: 95, '3': 75, X: 95, Y: 75, C: 123, R: 200 };   // დაახლოებითი, შეგიძლია შეცვალო

function vinCheckDigitOk(vin) {
  const map = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
  const w = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 17; i++) { const c = vin[i]; const v = /\d/.test(c) ? Number(c) : map[c]; if (v === undefined) return false; sum += v * w[i]; }
  const r = sum % 11;
  return vin[8] === (r === 10 ? 'X' : String(r));
}

/** ლოკალური დეკოდირება (ინტერნეტის გარეშეც მუშაობს) */
function vinDecodeLocal(raw) {
  const vin = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (vin.length !== 17 || /[IOQ]/.test(vin)) return { ok: false, error: 'VIN უნდა იყოს 17 სიმბოლო (I, O, Q გარეშე)' };
  const wmi = vin.slice(0, 3);
  const code = vin[3];
  const yi = VIN_YEARS.indexOf(vin[9]);
  const year = yi >= 0 ? 2010 + yi : (/[1-9]/.test(vin[9]) ? 2030 + Number(vin[9]) : null);
  return {
    ok: true, vin, wmi, modelCode: code,
    isTesla: !!VIN_WMI[wmi],
    maker: VIN_WMI[wmi] || '',
    model: VIN_MODEL[code] || '',
    year, plant: VIN_PLANT[vin[10]] || '',
    serial: vin.slice(11),
    checkOk: vinCheckDigitOk(vin)
  };
}

async function vinDecodeOnline(vin) {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
    const res = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${encodeURIComponent(vin)}?format=json`, { signal: ctl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const j = await res.json();
    const r = j && j.Results && j.Results[0];
    if (!r || !r.Make) return null;
    return { make: r.Make, model: r.Model, year: Number(r.ModelYear) || null, plantCity: r.PlantCity, plantCountry: r.PlantCountry, body: r.BodyClass, drive: r.DriveType, electric: r.ElectrificationLevel, trim: r.Trim };
  } catch (e) { return null; }
}

const CAR_COLORS = { white: '#e7e9ee', black: '#1b1b1f', silver: '#9aa0a8', gray: '#4b4f57', blue: '#1f3fa8', red: '#b3121c' };
let carSvgSeq = 0;

/** Tesla-ს გვერდითი პროფილი მოდელის მიხედვით (S, 3, X, Y, Cybertruck); ფერი = მანქანის ფერი */
function carAvatarSvg(modelCode, colorKey) {
  const c = CAR_COLORS[colorKey] || colorKey || CAR_COLORS.white;
  const id = `cg${++carSvgSeq}`;
  const dark = String(c) === CAR_COLORS.black;
  const glass = '#0b1220';
  const P = {
    S: { body: 'M10 88 L10 68 C10 63 15 60 24 58 L52 55 C72 38 102 31 142 31 L170 32 C192 35 207 46 224 55 L264 62 C280 65 290 72 290 82 L290 88 Z',
         glass: 'M58 55 C76 41 102 36 138 36 L168 37 C186 39 198 47 210 55 Z', pillar: 'M142 36 L142 55', seams: ['M96 56 L96 80', 'M170 56 L172 80'] },
    3: { body: 'M10 88 L10 66 C10 61 16 58 28 57 L58 55 C76 40 104 33 138 33 L164 34 C186 37 202 47 220 55 L262 62 C279 65 290 72 290 82 L290 88 Z',
         glass: 'M62 55 C78 42 104 38 136 38 L162 39 C180 42 192 49 204 55 Z', pillar: 'M138 38 L138 55', seams: ['M100 56 L100 80', 'M166 56 L168 80'] },
    Y: { body: 'M10 88 L10 62 C10 56 15 52 24 46 L46 36 C60 29 92 26 132 26 L160 27 C184 31 202 44 220 54 L264 62 C280 66 290 72 290 82 L290 88 Z',
         glass: 'M50 46 L62 37 C80 32 106 31 130 31 L158 32 C176 35 190 45 204 54 L50 54 Z', pillar: 'M134 31 L134 54', seams: ['M96 55 L96 80', 'M166 55 L168 80'] },
    X: { body: 'M10 88 L10 60 C10 49 22 39 40 33 C62 25 102 21 142 21 L170 23 C198 27 214 41 228 54 L266 62 C282 66 290 72 290 82 L290 88 Z',
         glass: 'M44 50 C54 40 66 33 90 30 C110 28 128 28 142 28 L168 29 C188 33 202 42 214 54 L44 54 Z', pillar: 'M146 28 L146 54', seams: ['M100 55 L100 80', 'M172 55 L174 80'] },
    C: { body: 'M10 88 L10 62 L84 34 L150 28 L226 52 L286 62 C290 66 290 74 290 82 L290 88 Z',
         glass: 'M88 40 L148 33 L212 52 L88 52 Z', pillar: 'M148 33 L148 52', seams: ['M110 54 L110 80', 'M178 54 L180 80'] }
  };
  const m = P[modelCode] || P['3'];
  const wheel = (cx) => `<circle cx="${cx}" cy="86" r="22" fill="#050507"/><circle cx="${cx}" cy="86" r="17" fill="#121214" stroke="#2b2b30" stroke-width="2"/><circle cx="${cx}" cy="86" r="11" fill="#b8bcc4"/><g stroke="#6b7280" stroke-width="2.2">${[0, 60, 120, 180, 240, 300].map((a) => `<line x1="${cx}" y1="86" x2="${(cx + 11 * Math.cos(a * Math.PI / 180)).toFixed(1)}" y2="${(86 + 11 * Math.sin(a * Math.PI / 180)).toFixed(1)}"/>`).join('')}</g><circle cx="${cx}" cy="86" r="3" fill="#2b2b30"/>`;
  return `<svg viewBox="0 0 300 112" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${modelCode}">
  <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}"/><stop offset=".55" stop-color="${c}"/><stop offset="1" stop-color="#000" stop-opacity=".18"/></linearGradient>
  <linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e293b"/><stop offset="1" stop-color="${glass}"/></linearGradient>
  <linearGradient id="${id}h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${dark ? '.22' : '.55'}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
  <ellipse cx="150" cy="104" rx="140" ry="6" fill="#000" opacity=".45"/>
  <path d="${m.body}" fill="url(#${id})" stroke="#000" stroke-opacity=".35" stroke-width="1"/>
  <path d="${m.body}" fill="url(#${id}h)" opacity=".7" style="clip-path:inset(0 0 55% 0)"/>
  <path d="${m.glass}" fill="url(#${id}g)" stroke="#000" stroke-opacity=".5"/>
  <path d="${m.pillar}" stroke="${c}" stroke-width="3"/>
  ${m.seams.map((d) => `<path d="${d}" stroke="#000" stroke-opacity=".28" stroke-width="1.2" fill="none"/>`).join('')}
  <path d="M60 70 H230" stroke="#000" stroke-opacity=".12" stroke-width="1"/>
  <rect x="262" y="63" width="22" height="3.5" rx="1.7" fill="#f8fafc" opacity=".95"/>
  <rect x="10" y="62" width="7" height="3" rx="1.5" fill="#ef4444"/>
  ${wheel(66)}${wheel(226)}
  </svg>`;
}

function vehicleInfoGet() { return appState.settings.vehicleInfo || null; }

function renderCarAvatars() {
  const info = vehicleInfo();
  const svg = carAvatarSvg(info.modelCode || '3', appState.settings.carColor || 'white');
  document.querySelectorAll('.car-avatar').forEach((el) => { el.innerHTML = svg; });
  const label = info.model ? `${info.model}${info.trim ? ' ' + info.trim : ''}${info.year ? ' · ' + info.year : ''}` : 'მანქანა';
  document.querySelectorAll('.car-avatar-label').forEach((el) => { el.textContent = label; });
}
function vehicleInfo() { return vehicleInfoGet() || {}; }

function setCarColor(k) { xSetSetting('carColor', k); renderCarAvatars(); carColorUi(); }
function carColorUi() {
  const cur = appState.settings.carColor || 'white';
  document.querySelectorAll('#carColorRow [data-c]').forEach((b) => b.classList.toggle('on', b.dataset.c === cur));
}
function setCarTrim(v) { const i = vehicleInfo(); xSetSetting('vehicleInfo', { ...i, trim: v }); renderCarAvatars(); vinRender(); }

async function vinDecodeAction() {
  const inp = document.getElementById('vinInput');
  const out = document.getElementById('vinResult');
  const loc = vinDecodeLocal(inp && inp.value);
  if (!loc.ok) { if (out) out.innerHTML = `<span class="text-red-400">${xEsc(loc.error)}</span>`; return; }
  if (out) out.textContent = '⏳ ვამოწმებ...';
  const on = await vinDecodeOnline(loc.vin);
  const info = {
    vin: loc.vin,
    modelCode: loc.modelCode in VIN_MODEL ? loc.modelCode : '3',
    model: loc.model || (on && on.model ? `${on.make} ${on.model}` : ''),
    year: (on && on.year) || loc.year,
    plant: loc.plant || (on && on.plantCity) || '',
    maker: loc.maker || (on && on.make) || '',
    isTesla: loc.isTesla || !!(on && /tesla/i.test(on.make || '')),
    checkOk: loc.checkOk,
    body: on && on.body || '', drive: on && on.drive || ''
  };
  xSetSetting('vehicleInfo', info);
  if (!appState.settings.batteryKwh) { xSetSetting('batteryKwh', VIN_PACK[info.modelCode] || 75); }
  vinRender();
  renderCarAvatars();
  showToast(info.isTesla ? `✅ ${info.model || 'Tesla'} ამოვიცანი` : '⚠️ ეს VIN Tesla-ს არ ჰგავს');
}

function vinRender() {
  const info = vehicleInfo();
  const inp = document.getElementById('vinInput'); if (inp && info.vin && !inp.value) inp.value = info.vin;
  const out = document.getElementById('vinResult'); if (!out) return;
  if (!info.vin) { out.textContent = 'ჩაწერე 17-ნიშნა VIN, ზუსტი კომპლექტაცია, ფერი და დისკები VIN-ში არ წერია.'; return; }
  const rows = [['მოდელი', `${info.model || '—'}${info.trim ? ' ' + info.trim : ''}`], ['წელი', info.year || '—'], ['ქარხანა', info.plant || '—'], ['მწარმოებელი', info.maker || '—'], ['კონტროლის ციფრი', info.checkOk ? '✓ სწორია' : '⚠️ არ ემთხვევა (ჩინეთში/ბერლინში ნაწარმოებზე ხშირად ასეა)']];
  out.innerHTML = rows.map(([a, b]) => `<div class="flex justify-between gap-3 py-1 border-b border-zinc-800/70"><span class="text-zinc-400">${a}</span><b class="text-white text-right">${xEsc(b)}</b></div>`).join('');
}

function openVehicleModal() {
  const m = document.getElementById('vehicleModal'); if (!m) return;
  vinRender(); renderCarAvatars(); applyMcu(); carColorUi();
  const trimSel = document.getElementById('carTrim'); if (trimSel) trimSel.value = vehicleInfo().trim || '';
  const s = appState.settings;
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
  set('setBatteryKwh', s.batteryKwh || 75); set('setKwhPrice', s.kwhPrice || 0.3); set('setWhKm', s.whPerKm || 160);
  m.classList.remove('hidden');
}
function closeVehicleModal() { document.getElementById('vehicleModal')?.classList.add('hidden'); }
function saveVehicleNumbers() {
  const n = (id, def) => { const v = parseFloat(String(document.getElementById(id)?.value).replace(',', '.')); return Number.isFinite(v) && v > 0 ? v : def; };
  xSetSetting('batteryKwh', n('setBatteryKwh', 75));
  xSetSetting('kwhPrice', n('setKwhPrice', 0.3));
  xSetSetting('whPerKm', n('setWhKm', 160));
  showToast('✓ შენახულია');
}

// ───────────── მგზავრობის ჟურნალი და ხარჯი ─────────────
const TRIP_KEY = 'teslamedia_trips_v1';
const TRIP_ACTIVE_KEY = 'teslamedia_trip_active_v1';
let trips = [];
let tripActive = null;

function tripLoad() { trips = xGet(TRIP_KEY, []); if (!Array.isArray(trips)) trips = []; tripActive = xGet(TRIP_ACTIVE_KEY, null); tripPurge(); }
function tripSave() { xPut(TRIP_KEY, trips); }
function tripPurge() {
  const days = Number(appState.settings.tripKeepDays) || 90;
  const lim = Date.now() - days * 86400000;
  const n = trips.length; trips = trips.filter((t) => t.end > lim);
  if (n !== trips.length) tripSave();
}
function haversineKm(a, b) {
  const R = 6371, d = Math.PI / 180;
  const dLat = (b[0] - a[0]) * d, dLon = (b[1] - a[1]) * d;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * d) * Math.cos(b[0] * d) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function currentBattery() { return (typeof vehicleLast !== 'undefined' && vehicleLast && vehicleLast.battery !== null && vehicleLast.battery !== undefined) ? vehicleLast.battery : null; }
function energyOf(distKm, battStart, battEnd) {
  const pack = Number(appState.settings.batteryKwh) || 75;
  if (battStart !== null && battEnd !== null && battStart - battEnd > 0.5) return { kwh: (battStart - battEnd) / 100 * pack, measured: true };
  return { kwh: distKm * (Number(appState.settings.whPerKm) || 160) / 1000, measured: false };
}

/** GPS-იდან (dashboard.js) */
function tripOnPosition(lat, lon, speedKmh) {
  const now = Date.now();
  if (speedKmh >= 5) {
    if (!tripActive) tripActive = { start: now, dist: 0, max: 0, last: [lat, lon], lastMove: now, battStart: currentBattery() };
    else {
      const d = haversineKm(tripActive.last, [lat, lon]);
      if (d < 0.5) tripActive.dist += d;                 // GPS-ის "ნახტომებს" არ ვითვლით
      tripActive.last = [lat, lon];
    }
    tripActive.max = Math.max(tripActive.max, speedKmh);
    tripActive.lastMove = now;
    tripActive.sumMs = (tripActive.sumMs || 0);
    xPut(TRIP_ACTIVE_KEY, tripActive);
  } else if (tripActive && now - tripActive.lastMove > 5 * 60000) {
    tripFinish();
  }
}
function tripFinish(manual) {
  if (!tripActive) { if (manual) showToast('ამჟამად აქტიური მგზავრობა არ არის'); return; }
  const t = tripActive; tripActive = null; xPut(TRIP_ACTIVE_KEY, null);
  if (t.last && typeof navSetParked === 'function') navSetParked(t.last[0], t.last[1], true);
  if (t.dist < 0.3) { tripRender(); return; }
  const battEnd = currentBattery();
  const e = energyOf(t.dist, t.battStart, battEnd);
  const price = Number(appState.settings.kwhPrice) || 0.3;
  const durH = Math.max(1 / 60, (t.lastMove - t.start) / 3600000);
  trips.unshift({ id: t.start.toString(36), start: t.start, end: t.lastMove, km: +t.dist.toFixed(2), max: Math.round(t.max), avg: Math.round(t.dist / durH), kwh: +e.kwh.toFixed(2), measured: e.measured, cost: +(e.kwh * price).toFixed(2) });
  tripSave(); tripRender();
  if (manual) showToast('✓ მგზავრობა შენახულია');
}
function tripDelete(id) { trips = trips.filter((t) => t.id !== id); tripSave(); tripRender(); }
function tripClearAll() { if (!window.confirm('წავშალო მთელი მგზავრობის ისტორია?')) return; trips = []; tripSave(); tripRender(); }

function tripSum(since) {
  const list = trips.filter((t) => t.end >= since);
  return { n: list.length, km: list.reduce((a, t) => a + t.km, 0), kwh: list.reduce((a, t) => a + t.kwh, 0), cost: list.reduce((a, t) => a + t.cost, 0) };
}
function tripRender() {
  const box = document.getElementById('tripList'); if (!box) return;
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const periods = [['დღეს', day.getTime()], ['7 დღე', Date.now() - 7 * 86400000], ['30 დღე', Date.now() - 30 * 86400000]];
  const sum = document.getElementById('tripSummary');
  if (sum) sum.innerHTML = periods.map(([l, s]) => { const x = tripSum(s); return `<div class="trip-sum"><div class="l">${l}</div><div class="v">${x.km.toFixed(1)} კმ</div><div class="s">${x.kwh.toFixed(1)} კვტ.სთ · ${x.cost.toFixed(2)} ₾</div></div>`; }).join('');
  const act = document.getElementById('tripActiveInfo');
  if (act) act.textContent = tripActive ? `🟢 მიმდინარე: ${tripActive.dist.toFixed(1)} კმ, მაქს. ${Math.round(tripActive.max)} კმ/სთ` : '⚪ აქტიური მგზავრობა არ არის (იწყება 5 კმ/სთ-ზე ზემოთ, მთავრდება 5 წუთის გაჩერებით)';
  const f = (ts) => new Date(ts).toLocaleString('ka-GE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  box.innerHTML = trips.length ? trips.slice(0, 60).map((t) => `
    <div class="trip-row"><div class="min-w-0 flex-1"><div class="t">${f(t.start)} · ${t.km.toFixed(1)} კმ</div><div class="x">საშ. ${t.avg} · მაქს. ${t.max} კმ/სთ · ${t.kwh.toFixed(1)} კვტ.სთ${t.measured ? '' : ' (დაახლ.)'}</div></div>
    <div class="trip-cost">${t.cost.toFixed(2)} ₾</div><button type="button" class="trip-del" onclick="tripDelete('${t.id}')">✕</button></div>`).join('') : '<div class="text-xs text-zinc-400 py-4 text-center">მგზავრობები ჯერ არ ჩაწერილა</div>';
  calcEnergy();
}
function openTripsModal() { tripPurge(); tripRender(); document.getElementById('tripsModal')?.classList.remove('hidden'); }
function closeTripsModal() { document.getElementById('tripsModal')?.classList.add('hidden'); }

/** ხარჯის კალკულატორი: კმ × კვტ.სთ/100კმ × ტარიფი */
function calcEnergy() {
  const v = (id, def) => { const x = parseFloat(String(document.getElementById(id)?.value || '').replace(',', '.')); return Number.isFinite(x) ? x : def; };
  const km = v('calcKm', 0);
  const wh = v('calcWh', Number(appState.settings.whPerKm) || 160);
  const price = v('calcPrice', Number(appState.settings.kwhPrice) || 0.3);
  const kwh = km * wh / 1000;
  const out = document.getElementById('calcOut');
  if (out) out.textContent = km > 0 ? `${kwh.toFixed(1)} კვტ.სთ · ${(kwh * price).toFixed(2)} ₾ (100 კმ ≈ ${(100 * wh / 1000 * price).toFixed(2)} ₾)` : '—';
}

// ───────────── მთავარი: რუკა ან ვიდეო ─────────────
function homeVideoInMap() { return appState.settings.homeWindow === 'video' && appState.activeTab === 'home' && !!document.getElementById('homeMapBox'); }
function toggleNavMenu() { document.getElementById('navMenu')?.classList.toggle('hidden'); }
function placeNavSide() {
  const side = document.getElementById('navSide'); const host = document.getElementById('homeMapBox');
  if (!side || !host) return;
  if (side.parentElement !== document.body) document.body.appendChild(side);   // ვიდეოს ზემოთ დარჩეს
  const show = appState.activeTab === 'home' && host.offsetParent !== null;
  side.style.display = show ? '' : 'none';
  if (!show) return;
  const r = host.getBoundingClientRect();
  side.style.top = `${r.top + 10}px`; side.style.right = `${Math.max(4, window.innerWidth - r.right + 10)}px`;
}
function placeVideoInMap() {
  placeNavSide();
  const box = document.getElementById('playerFrameBox'); const host = document.getElementById('homeMapBox');
  if (!box || !host || !box.classList.contains('video-in-map')) return;
  const r = host.getBoundingClientRect();
  box.style.left = `${r.left}px`; box.style.top = `${r.top}px`;
  box.style.width = `${r.width}px`; box.style.height = `${r.height}px`;
}
function toggleHomeWindow() {
  const next = appState.settings.homeWindow === 'video' ? 'map' : 'video';
  xSetSetting('homeWindow', next);
  homeWindowUi();
  if (typeof updatePlayerPresentation === 'function') updatePlayerPresentation();
  if (next === 'map' && typeof smoothMap !== 'undefined' && smoothMap) setTimeout(() => smoothMap.invalidateSize(), 150);
  showToast(next === 'video' ? '🎬 მთავარზე ვიდეო ჩანს რუკის ადგილას (როცა უკრავს)' : '🗺️ მთავარზე რუკა ჩანს');
}
function homeWindowUi() {
  const b = document.getElementById('homeWinBtn');
  if (b) { const ic = b.querySelector('.ic'); if (ic) ic.textContent = appState.settings.homeWindow === 'video' ? '🎬' : '🗺️'; b.classList.toggle('nav-btn-on', appState.settings.homeWindow === 'video'); }
}

// ───────────── სტუმრის QR ─────────────
function guestPairUrl() {
  const code = (appState && appState.pairCode) || '';
  const url = typeof buildPairUrl === 'function' ? buildPairUrl(code) : '';
  return url ? `${url}&guest=1` : '';
}
function showGuestQr() {
  const img = document.getElementById('guestQrImg'); const box = document.getElementById('guestQrBox');
  if (!img || !box) return;
  const src = typeof buildQrDataUrl === 'function' ? buildQrDataUrl(guestPairUrl()) : '';
  if (!src) { showToast('⚠️ QR ვერ შეიქმნა'); return; }
  img.src = src; box.classList.remove('hidden');
}

// ───────────── ინიციალიზაცია ─────────────
function initExtras() {
  const role = document.body.classList.contains('role-phone') ? 'phone' : 'car';
  notifLoad();
  notifCheckVersion();
  notifRender();
  applyMcu();
  applyTheme();
  const sel = (id, v) => { const e = document.getElementById(id); if (e) e.value = String(v); };
  sel('setNotifKeep', appState.settings.notifKeepDays || 7);
  sel('setTripKeep', appState.settings.tripKeepDays || 90);
  homeWindowUi();
  if (role === 'car') {
    tripLoad(); tripRender(); renderCarAvatars();
    window.addEventListener('resize', placeVideoInMap);
    window.addEventListener('scroll', placeVideoInMap, { passive: true });
    setInterval(placeVideoInMap, 900);
  }
  setInterval(notifPurge, 3600000);
}
