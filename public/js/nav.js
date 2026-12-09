/* ნავიგაცია: რუკა, ძიების ავტოშევსება, მარშრუტი (ტრაფიკით Mapbox-ით), ETA/დარჩენილი მანძილი,
   გავლილი გზის წაშლა, პინის დასმა, ფავორიტები იკონებით, კურსორი და ზუმი (პარამეტრებიდან, დამახსოვრებით). */

const NAV_FAV_KEY = 'teslamedia_nav_favs_v1';
const NAV_ICONS = ['🏠', '🏢', '🏫', '🎓', '🛒', '⚡', '⛽', '🍴', '☕', '🏥', '🏖️', '⛰️', '🅿️', '✈️', '🏋️', '🎡', '🛍️', '🍺', '❤️', '⭐'];
const NAV_CURSORS = {
  arrow: '<svg viewBox="0 0 40 40" width="40" height="40"><path d="M20 3 33 35 20 28 7 35z" fill="#ef4444" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/></svg>',
  triangle: '<svg viewBox="0 0 40 40" width="40" height="40"><path d="M20 5 34 33H6z" fill="#38bdf8" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/></svg>',
  dot: '<svg viewBox="0 0 40 40" width="40" height="40"><circle cx="20" cy="20" r="16" fill="rgba(239,68,68,.25)"/><circle cx="20" cy="20" r="9" fill="#ef4444" stroke="#fff" stroke-width="3"/></svg>',
  car: '<svg viewBox="0 0 40 40" width="40" height="40"><rect x="10" y="4" width="20" height="32" rx="9" fill="#e5e7eb" stroke="#09090b" stroke-width="2"/><rect x="13" y="10" width="14" height="7" rx="3" fill="#09090b"/><rect x="13" y="26" width="14" height="5" rx="2.5" fill="#09090b"/><path d="M20 1l4 5h-8z" fill="#ef4444"/></svg>'
};
const CONGESTION_COLORS = { low: '#38bdf8', unknown: '#38bdf8', moderate: '#f59e0b', heavy: '#ef4444', severe: '#991b1b' };

let activeDestination = null;       // { q, lat, lon } — ტელეფონს გადაეცემა
let navFavs = [];
let navEditMode = false;
let navPinMode = false;
let navPin = null;                  // { lat, lon, name }
let navFollow = true;
let navAlts = [];                    // ალტერნატიული მარშრუტები
let navAltIdx = 0;
let navStepSpoken = {};
let navPreviewUntil = 0;            // მარშრუტის მიმოხილვის დრო: ამ დროს რუკა მანქანას არ მისდევს
let navLastBearing = 0;
let navRoute = null;                // { coords, cum, cumT, total, duration, congestion, traffic }
let navDest = null;                 // { name, lat, lon }
let navIdx = 0;
let navOffCount = 0;
let navLastReroute = 0;
let navFitting = false;
let navPinMarker = null;
let navLayers = null;
let navFavDraft = null;
let navFavIcon = NAV_ICONS[0];

// ───────────── დამხმარე ─────────────
const navEsc = (s) => (typeof escHtml === 'function' ? escHtml(s) : String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

function navHaversine(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}

function navFmtDist(m) {
  const mi = appState.settings.speedUnit === 'mph';
  if (mi) return m < 160 ? `${Math.round(m * 3.28084)} ft` : `${(m / 1609.344).toFixed(1)} mi`;
  return m < 950 ? `${Math.round(m / 10) * 10} მ` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} კმ`;
}

function navFmtDur(sec) {
  const m = Math.max(1, Math.round(sec / 60));
  return m < 60 ? `${m} წთ` : `${Math.floor(m / 60)} სთ ${m % 60} წთ`;
}

function navFmtClock(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** ტექსტიდან კოორდინატების ამოღება: "41.69, 44.80", Google Maps ლინკი (@lat,lon / !3d..!4d.. / ?q=lat,lon) */
function parseCoordsInput(str) {
  const s = String(str || '').trim();
  if (!s) return null;
  const ok = (la, lo) => { la = Number(la); lo = Number(lo); return Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 ? { lat: la, lon: lo } : null; };
  let m = s.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (m) return ok(m[1], m[2]);
  m = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (m) return ok(m[1], m[2]);
  m = s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (m) return ok(m[1], m[2]);
  m = s.match(/[?&](?:q|ll|query|destination|daddr|center)=(-?\d+(?:\.\d+)?)(?:,|%2C)(-?\d+(?:\.\d+)?)/i);
  if (m) return ok(m[1], m[2]);
  return null;
}

const isUrlLike = (s) => /^(https?:\/\/|maps\.app\.goo\.gl|goo\.gl\/maps|www\.google\.[a-z.]+\/maps)/i.test(String(s || '').trim());

/** ლინკის (მათ შორის მოკლე maps.app.goo.gl) გაშიფვრა სერვერზე → { lat, lon, name } */
async function resolveMapLink(url) {
  const direct = parseCoordsInput(url);
  if (direct) return { ...direct, name: '' };
  try {
    const res = await fetch(`/api/map-link?url=${encodeURIComponent(url)}`);
    if (!res.ok) return null;
    const j = await res.json();
    if (j && Number.isFinite(j.lat) && Number.isFinite(j.lon)) return { lat: j.lat, lon: j.lon, name: j.name || '' };
    if (j && j.name) { const found = await navSearchPlaces(j.name, 1); return found[0] || null; }
  } catch (e) {}
  return null;
}

// ───────────── ძიება / ავტოშევსება ─────────────
function navBias() {
  if (window._lastCoords) return { lat: window._lastCoords.lat, lon: window._lastCoords.lon };
  if (smoothMap) { const c = smoothMap.getCenter(); return { lat: c.lat, lon: c.lng }; }
  return { lat: 41.7151, lon: 44.8271 };
}

function navPhotonLabel(p) {
  const street = [p.street, p.housenumber].filter(Boolean).join(' ');
  const name = p.name || street || p.city || p.state || '';
  const sub = [p.name && street ? street : '', p.district, p.city && p.city !== p.name ? p.city : '', p.state, p.country].filter(Boolean);
  return { name, sub: [...new Set(sub)].join(', ') };
}

async function navSearchPlaces(q, limit = 7) {
  q = String(q || '').trim();
  if (!q) return [];
  const out = [];
  const lower = q.toLowerCase();
  navFavs.filter((f) => f.name.toLowerCase().includes(lower)).forEach((f) => out.push({ name: f.name, sub: 'ფავორიტი', lat: f.lat, lon: f.lon, icon: f.icon }));
  const b = navBias();
  try {
    const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=${limit}&lat=${b.lat}&lon=${b.lon}`);
    if (res.ok) {
      const j = await res.json();
      (j.features || []).forEach((f) => {
        const [lon, lat] = f.geometry.coordinates;
        const l = navPhotonLabel(f.properties || {});
        if (l.name) out.push({ name: l.name, sub: l.sub, lat, lon, icon: '📍' });
      });
    }
  } catch (e) {}
  if (out.length <= navFavs.length) {                 // Photon ვერ მიუწვდა → Nominatim
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=${limit}&accept-language=ka&q=${encodeURIComponent(q)}&viewbox=${b.lon - 1},${b.lat + 1},${b.lon + 1},${b.lat - 1}`);
      if (res.ok) {
        const list = await res.json();
        list.forEach((r) => {
          const parts = String(r.display_name || '').split(',').map((x) => x.trim());
          out.push({ name: r.name || parts[0], sub: parts.slice(1, 4).join(', '), lat: parseFloat(r.lat), lon: parseFloat(r.lon), icon: '📍' });
        });
      }
    } catch (e) {}
  }
  const seen = new Set();
  return out.filter((p) => { const k = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, limit + 2);
}

/** input-ზე ავტოშევსების მიმაგრება: ჩამოსაშლელი სია + არჩევა */
function navAttachSuggest(input, box, onPick) {
  if (!input || !box || input.dataset.sugg) return;
  input.dataset.sugg = '1';
  let timer = 0, seq = 0, items = [];
  const hide = () => { box.classList.add('hidden'); box.innerHTML = ''; };
  const render = () => {
    if (!items.length) { hide(); return; }
    box.innerHTML = items.map((p, i) => `<button type="button" class="nav-sug" data-i="${i}"><span class="nav-sug-ic">${navEsc(p.icon || '📍')}</span><span class="min-w-0"><b>${navEsc(p.name)}</b><small>${navEsc(p.sub || '')}</small></span></button>`).join('');
    box.classList.remove('hidden');
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2 || isUrlLike(q) || parseCoordsInput(q)) { hide(); return; }
    timer = setTimeout(async () => {
      const my = ++seq;
      const r = await navSearchPlaces(q);
      if (my !== seq) return;
      items = r; render();
    }, 320);
  });
  box.addEventListener('pointerdown', (e) => e.preventDefault());
  box.addEventListener('click', (e) => {
    const b = e.target.closest('.nav-sug');
    if (!b) return;
    const p = items[Number(b.dataset.i)];
    hide();
    if (p) onPick(p);
  });
  document.addEventListener('pointerdown', (e) => { if (!box.contains(e.target) && e.target !== input) hide(); }, true);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  input._navHide = hide;
}

/** ტექსტიდან ადგილის დადგენა: ლინკი → კოორდინატები → ძიების პირველი შედეგი */
async function navResolveText(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (isUrlLike(t) || parseCoordsInput(t)) {
    const r = await resolveMapLink(t);
    if (r) return { name: r.name || `${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}`, lat: r.lat, lon: r.lon };
    return null;
  }
  const list = await navSearchPlaces(t, 1);
  return list[0] || null;
}

async function searchMapLocation() {
  const inp = document.getElementById('mapSearchInput');
  const q = (inp?.value || '').trim();
  if (!q) return;
  inp?._navHide && inp._navHide();
  showToast('🔎 ვეძებ...');
  const place = await navResolveText(q);
  if (!place) { showToast('⚠️ ადგილი ვერ მოიძებნა'); return; }
  await navigateTo(place);
}

async function quickNavigateTo(q) { const p = await navResolveText(q); if (p) await navigateTo(p); else showToast('⚠️ ადგილი ვერ მოიძებნა'); }

// ტელეფონიდან მოსული ბრძანება: ზუსტი კოორდინატებით ან ტექსტით
async function navigateToQuery(q, lat, lon) {
  q = String(q || '').trim();
  if (!q && !Number.isFinite(lat)) return;
  switchTab('home');
  const inp = document.getElementById('mapSearchInput');
  if (inp) inp.value = q;
  if (Number.isFinite(lat) && Number.isFinite(lon)) { await navigateTo({ name: q || `${lat.toFixed(5)}, ${lon.toFixed(5)}`, lat, lon }); return; }
  await searchMapLocation();
}

// ───────────── მარშრუტი ─────────────
function navParseRoute(r, traffic) {
  const leg = r.legs && r.legs[0];
  const ann = (leg && leg.annotation) || {};
  const steps = [];
  let acc = 0;
  ((leg && leg.steps) || []).forEach((st) => {
    steps.push({ startM: acc, dist: st.distance || 0, text: navStepText(st), mod: (st.maneuver && st.maneuver.modifier) || '', type: (st.maneuver && st.maneuver.type) || '', name: st.name || '' });
    acc += st.distance || 0;
  });
  return { coords: r.geometry.coordinates.map((c) => [c[1], c[0]]), distance: r.distance, duration: r.duration, congestion: ann.congestion || null, durs: ann.duration || null, traffic, steps };
}

/** ყველა შემოთავაზებული მარშრუტი (ძირითადი + ალტერნატივები) */
async function fetchRoutes(from, to) {
  const coordsStr = `${from[1]},${from[0]};${to[1]},${to[0]}`;
  const avoid = [];
  if (appState.settings.navAvoidTolls) avoid.push('toll');
  if (appState.settings.navAvoidMotorway) avoid.push('motorway');
  if (typeof MAPBOX_TOKEN !== 'undefined' && MAPBOX_TOKEN) {
    try {
      const url = `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${coordsStr}?geometries=geojson&overview=full&steps=true&alternatives=true&annotations=congestion,duration,distance${avoid.length ? `&exclude=${avoid.join(',')}` : ''}&access_token=${MAPBOX_TOKEN}`;
      const res = await fetch(url);
      if (res.ok) {
        const j = await res.json();
        if (j.routes && j.routes.length) return j.routes.slice(0, 3).map((r) => navParseRoute(r, true));
      }
    } catch (e) {}
  }
  const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson&steps=true&alternatives=true`);
  const j = await res.json();
  if (!j.routes || !j.routes.length) return [];
  return j.routes.slice(0, 3).map((r) => navParseRoute(r, false));
}

async function fetchRoute(from, to) {
  const list = await fetchRoutes(from, to);
  return list[0] || null;
}

// ───────────── მიმართულებების ტექსტი ქართულად (Mapbox/OSRM ქართულს არ იძლევა) ─────────────
const NAV_DIR_KA = { left: 'მარცხნივ', right: 'მარჯვნივ', 'slight left': 'ოდნავ მარცხნივ', 'slight right': 'ოდნავ მარჯვნივ', 'sharp left': 'მკვეთრად მარცხნივ', 'sharp right': 'მკვეთრად მარჯვნივ', straight: 'პირდაპირ' };
function navStepText(st) {
  const m = st.maneuver || {}, t = m.type || '', mod = m.modifier || '';
  const dir = NAV_DIR_KA[mod] || '';
  const on = st.name ? ` — ${st.name}` : '';
  switch (t) {
    case 'depart': return `დაიწყე მოძრაობა${on}`;
    case 'arrive': return 'მიხვედი დანიშნულების ადგილას';
    case 'roundabout': case 'rotary': case 'roundabout turn': case 'exit roundabout':
      return m.exit ? `წრეზე გადი ${m.exit}-ე გასასვლელით${on}` : `წრეზე გადი${on}`;
    case 'merge': return `შეუერთდი მოძრაობას ${dir}${on}`.replace('  ', ' ');
    case 'on ramp': return `გადადი გზაგამტარზე ${dir}${on}`.replace('  ', ' ');
    case 'off ramp': return `გადი გასასვლელით ${dir}${on}`.replace('  ', ' ');
    case 'fork': return dir ? `გზაგასაყარზე აიღე ${dir}${on}` : `გააგრძელე გზაგასაყარზე${on}`;
    case 'end of road': return dir ? `გზის ბოლოს მოუხვიე ${dir}${on}` : `გზის ბოლოს გააგრძელე${on}`;
    default:
      if (mod === 'uturn') return 'შეტრიალდი';
      if (!dir || mod === 'straight') return `გააგრძელე პირდაპირ${on}`;
      return `მოუხვიე ${dir}${on}`;
  }
}
function navStepIcon(st) {
  const mod = st.mod || '';
  if (st.type === 'arrive') return '🏁';
  if (st.type === 'depart') return '⬆️';
  if (/roundabout|rotary/.test(st.type)) return '🔄';
  if (mod === 'uturn') return '↩️';
  if (mod === 'left' || mod === 'sharp left') return '⬅️';
  if (mod === 'right' || mod === 'sharp right') return '➡️';
  if (mod === 'slight left') return '↖️';
  if (mod === 'slight right') return '↗️';
  return '⬆️';
}

function navBuildRoute(r) {
  const cum = [0], cumT = [0];
  for (let i = 1; i < r.coords.length; i++) {
    const d = navHaversine(r.coords[i - 1], r.coords[i]);
    cum.push(cum[i - 1] + d);
    cumT.push(cumT[i - 1] + (r.durs && r.durs[i - 1] !== undefined ? r.durs[i - 1] : 0));
  }
  const total = cum[cum.length - 1] || r.distance || 1;
  const hasDurs = !!(r.durs && r.durs.length);
  const scale = r.distance ? total / r.distance : 1;           // ნაბიჯების მანძილი ჩვენს გეომეტრიას ვუთავსებთ
  const steps = (r.steps || []).map((s) => ({ ...s, startM: s.startM * scale }));
  return { coords: r.coords, cum, cumT: hasDurs ? cumT : null, total, duration: r.duration, congestion: r.congestion, traffic: r.traffic, steps };
}

function navDestIcon() {
  return L.divIcon({ className: 'nav-dest-icon', html: '<div class="nav-dest-pin"><span>🏁</span></div>', iconSize: [34, 42], iconAnchor: [17, 40] });
}

async function navigateTo(place, opts = {}) {
  if (!smoothMap) return;
  const from = window._lastCoords ? [window._lastCoords.lat, window._lastCoords.lon] : (() => { const c = smoothMap.getCenter(); return [c.lat, c.lng]; })();
  if (!window._lastCoords && !opts.silent) showToast('📍 GPS ჯერ არ არის — მარშრუტი რუკის ცენტრიდან ითვლება');
  navDest = { name: place.name, lat: place.lat, lon: place.lon };
  activeDestination = { q: place.name, lat: place.lat, lon: place.lon };
  if (!opts.silent) { const inp = document.getElementById('mapSearchInput'); if (inp) inp.value = place.name; }
  if (destinationMarker) smoothMap.removeLayer(destinationMarker);
  destinationMarker = L.marker([place.lat, place.lon], { icon: navDestIcon() }).addTo(smoothMap);
  clearPin(true);
  let list = [];
  try { list = await fetchRoutes(from, [place.lat, place.lon]); } catch (e) {}
  if (!list.length) { showToast('⚠️ მარშრუტი ვერ ავაგე'); smoothMap.setView([place.lat, place.lon], 15); return; }
  navAlts = list.map(navBuildRoute);
  navAltIdx = 0;
  navRoute = navAlts[0];
  navStepSpoken = {};
  navIdx = 0; navOffCount = 0; navLastReroute = Date.now();
  navDrawRoute(from[0], from[1]);
  navUpdateCard(0, 0);
  if (!opts.silent) {
    // მარშრუტს 4 წმ ვაჩვენებთ მთლიანად, მერე რუკა ისევ მანქანას მისდევს (მიყოლა არ ითიშება)
    navFitting = true; navFollow = true; navPreviewUntil = Date.now() + 4000;
    if (smoothMap.setBearing) smoothMap.setBearing(0);
    const b = L.latLngBounds(navRoute.coords.map((c) => L.latLng(c[0], c[1])));
    smoothMap.fitBounds(b, { padding: [50, 50], maxZoom: 17 });
    setTimeout(() => { navFitting = false; }, 900);
    setTimeout(() => { if (navFollow && window._lastCoords) centerMapOnUser(); }, 4100);
    document.getElementById('navRecenterBtn')?.classList.toggle('hidden', !!window._lastCoords);
  }
  navTick(from[0], from[1], null);
}

function navDrawRoute(lat, lon) {
  if (!navRoute || !smoothMap) return;
  if (navLayers) smoothMap.removeLayer(navLayers);
  navLayers = L.layerGroup().addTo(smoothMap);
  if (typeof navDrawAltLines === 'function') navDrawAltLines(navLayers);
  const p = navProject(lat, lon);
  const start = navRoute.coords[Math.min(p.idx, navRoute.coords.length - 2)];
  const rest = navRoute.coords.slice(p.idx + 1);
  const pts = [[lat, lon], ...rest];
  // გავლილი გზა აღარ ჩანს: ვხატავთ მხოლოდ მიმდინარე წერტილიდან დანიშნულებამდე
  if (!navRoute.congestion || appState.settings.navTraffic === false) {
    L.polyline(pts, { color: '#38bdf8', weight: 7, opacity: 0.95, lineJoin: 'round' }).addTo(navLayers);
    return;
  }
  let curKey = null, seg = [[lat, lon]];
  for (let i = p.idx; i < navRoute.coords.length - 1; i++) {
    const key = navRoute.congestion[i] || 'unknown';
    const a = i === p.idx ? [lat, lon] : navRoute.coords[i];
    if (curKey !== null && key !== curKey) {
      L.polyline(seg, { color: CONGESTION_COLORS[curKey] || '#38bdf8', weight: 7, opacity: 0.95, lineJoin: 'round' }).addTo(navLayers);
      seg = [a];
    }
    curKey = key;
    seg.push(navRoute.coords[i + 1]);
  }
  if (seg.length > 1) L.polyline(seg, { color: CONGESTION_COLORS[curKey] || '#38bdf8', weight: 7, opacity: 0.95, lineJoin: 'round' }).addTo(navLayers);
}

/** მდებარეობის პროექცია მარშრუტზე: უახლოესი სეგმენტი, გავლილი მანძილი, გადახრა */
function navProject(lat, lon) {
  const c = navRoute.coords, n = c.length;
  const kx = Math.cos(lat * Math.PI / 180) * 111320, ky = 110540;
  const scan = (from, to) => {
    let best = { idx: from, t: 0, dist: Infinity };
    for (let j = from; j < Math.min(n - 1, to); j++) {
      const ax = (c[j][1] - lon) * kx, ay = (c[j][0] - lat) * ky;
      const bx = (c[j + 1][1] - lon) * kx, by = (c[j + 1][0] - lat) * ky;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      let t = l2 ? -(ax * dx + ay * dy) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < best.dist) best = { idx: j, t, dist: d };
    }
    return best;
  };
  let b = scan(Math.max(0, navIdx - 3), navIdx + 400);
  if (b.dist > 90) { const full = scan(0, n); if (full.dist < b.dist) b = full; }
  const segLen = navRoute.cum[b.idx + 1] - navRoute.cum[b.idx];
  b.along = navRoute.cum[b.idx] + b.t * segLen;
  b.alongT = navRoute.cumT ? navRoute.cumT[b.idx] + b.t * (navRoute.cumT[b.idx + 1] - navRoute.cumT[b.idx]) : null;
  return b;
}

function navTick(lat, lon, heading) {
  if (!navRoute || !navDest) return;
  const p = navProject(lat, lon);
  navIdx = p.idx;
  const remM = Math.max(0, navRoute.total - p.along);
  let remS;
  if (navRoute.cumT) remS = Math.max(0, navRoute.cumT[navRoute.cumT.length - 1] - p.alongT);
  else remS = navRoute.duration * (remM / navRoute.total);
  if (navRoute.cumT && navRoute.cumT[navRoute.cumT.length - 1] <= 0) remS = navRoute.duration * (remM / navRoute.total);

  if (remM < 35) { showToast(`🏁 მივედით: ${navDest.name}`); clearRoute(); return; }

  // გზიდან გადახვევა → ახალი მარშრუტი მიმდინარე წერტილიდან
  if (p.dist > 70) {
    navOffCount++;
    if (navOffCount >= 3 && Date.now() - navLastReroute > 15000) {
      navLastReroute = Date.now(); navOffCount = 0;
      showToast('↻ მარშრუტი თავიდან გამოითვალა');
      navigateTo(navDest, { silent: true });
      return;
    }
  } else navOffCount = 0;

  navDrawRoute(lat, lon);
  navUpdateCard(remM, remS);
  if (typeof navGuide === 'function') navGuide(p.along, remM);
}

function navUpdateCard(remM, remS) {
  const card = document.getElementById('navCard');
  if (!card) return;
  if (!navRoute || !navDest) { card.classList.add('hidden'); return; }
  const m = remM || navRoute.total, s = remS || navRoute.duration;
  card.classList.remove('hidden');
  document.getElementById('navCardDest').textContent = navDest.name;
  document.getElementById('navCardEta').textContent = navFmtClock(Date.now() + s * 1000);
  document.getElementById('navCardDur').textContent = navFmtDur(s);
  document.getElementById('navCardDist').textContent = navFmtDist(m);
  const tr = document.getElementById('navCardTraffic');
  if (tr) {
    let worst = 'low';
    if (navRoute.congestion) {
      const rank = { low: 0, unknown: 0, moderate: 1, heavy: 2, severe: 3 };
      const slice = navRoute.congestion.slice(navIdx);
      slice.forEach((k) => { if ((rank[k] || 0) > (rank[worst] || 0)) worst = k; });
    }
    tr.classList.toggle('hidden', appState.settings.navTraffic === false);
    if (!navRoute.traffic) { tr.textContent = 'ტრაფიკი: მიუწვდომელია'; tr.className = 'nav-chip'; }
    else if (worst === 'low') { tr.textContent = '🟢 ტრაფიკი თავისუფალია'; tr.className = 'nav-chip nav-chip-ok'; }
    else if (worst === 'moderate') { tr.textContent = '🟠 ზომიერი ტრაფიკი'; tr.className = 'nav-chip nav-chip-warn'; }
    else { tr.textContent = '🔴 გადატვირთული გზა'; tr.className = 'nav-chip nav-chip-bad'; }
  }
  if (typeof navRenderAlts === 'function') navRenderAlts();
  activeDestination = { ...(activeDestination || {}), q: navDest.name, lat: navDest.lat, lon: navDest.lon, eta: navFmtClock(Date.now() + s * 1000), info: `${navFmtDur(s)} · ${navFmtDist(m)}` };
}

function clearRoute() {
  activeDestination = null; navRoute = null; navDest = null; navIdx = 0; navAlts = []; navAltIdx = 0;
  if (typeof navGuideReset === 'function') navGuideReset();
  try {
    if (navLayers && smoothMap) { smoothMap.removeLayer(navLayers); navLayers = null; }
    if (routeLayer && smoothMap) { smoothMap.removeLayer(routeLayer); routeLayer = null; }
    if (destinationMarker && smoothMap) { smoothMap.removeLayer(destinationMarker); destinationMarker = null; }
  } catch (e) {}
  document.getElementById('navCard')?.classList.add('hidden');
  const inp = document.getElementById('mapSearchInput'); if (inp) inp.value = '';
}

// GPS ტიკი dashboard.js-იდან
let navPrevPos = null, navHeadingSrc = '—';
function navOnPosition(lat, lon, heading) {
  if (!smoothMap) return;
  // GPS heading ხშირად null-ია → ვითვლით წინა წერტილიდან
  if (heading !== null && heading !== undefined && !isNaN(heading)) navHeadingSrc = 'GPS';
  else if (navPrevPos) {
    const dy = (lat - navPrevPos.lat) * 111320, dx = (lon - navPrevPos.lon) * 111320 * Math.cos(lat * Math.PI / 180);
    if (Math.hypot(dx, dy) > 6) { heading = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360; navHeadingSrc = 'გამოთვლილი'; navPrevPos = { lat, lon }; }
    else heading = window._lastHeading;
  }
  if (!navPrevPos) navPrevPos = { lat, lon };
  else if (navHeadingSrc === 'GPS') navPrevPos = { lat, lon };
  if (userCarMarker) {
    userCarMarker.setLatLng([lat, lon]);
    if (heading !== null && heading !== undefined && !isNaN(heading)) {
      window._lastHeading = heading;
      navApplyCursorRotation(heading);
    }
  }
  if (navFollow && Date.now() > navPreviewUntil) {
    smoothMap.setView([lat, lon], smoothMap.getZoom(), { animate: true, duration: 0.6 });
    navApplyBearing(heading);
  }
  navTick(lat, lon, heading);
}

// ───────────── რუკის ბრუნვა: ისარი უძრავია, რუკა ბრუნავს მის გარშემო ─────────────
function navHeadingUp() { return appState.settings.navRotate === 'heading' && !!(smoothMap && smoothMap.setBearing); }

function navApplyCursorRotation(heading) {
  const el = userCarMarker && userCarMarker.getElement() && userCarMarker.getElement().querySelector('.nav-cursor');
  if (!el) return;
  const h = (heading !== null && heading !== undefined && !isNaN(heading)) ? heading : (window._lastHeading || 0);
  // მიმართულების რეჟიმში ისარი ყოველთვის ზემოთ იყურება (რუკა ბრუნავს), ჩრდილოეთის რეჟიმში ბრუნავს ისარი
  el.style.transform = navHeadingUp() ? 'rotate(0deg)' : `rotate(${h}deg)`;
}

function navApplyBearing(heading) {
  if (!smoothMap || !smoothMap.setBearing) return;
  if (!navHeadingUp()) { if (navLastBearing !== 0) { navLastBearing = 0; smoothMap.setBearing(0); } return; }
  if (heading === null || heading === undefined || isNaN(heading)) return;
  // leaflet-rotate-ში რუკა საპირისპირო ნიშნით ბრუნავს: სამიზნე = 360 − heading (flip-ით შეიძლება შებრუნება)
  const target = appState.settings.navFlip ? heading : (360 - heading) % 360;
  let d = ((target - navLastBearing + 540) % 360) - 180;        // უმოკლესი მიმართულებით
  if (Math.abs(d) < 3) return;                                  // მცირე რყევას არ მივყვებით
  navLastBearing = (navLastBearing + d * 0.6 + 360) % 360;
  smoothMap.setBearing(navLastBearing);
}

function navSaveSetting(key, val) {
  appState.settings[key] = val;
  try { localStorage.setItem('teslamedia_settings_v2', JSON.stringify(appState.settings)); } catch (e) {}
}

function toggleNavRotate() {
  const next = appState.settings.navRotate === 'heading' ? 'north' : 'heading';
  navSaveSetting('navRotate', next);
  navApplyBearing(window._lastHeading);
  navApplyCursorRotation(window._lastHeading);
  navUpdateToolbar();
  showToast(next === 'heading' ? '🧭 რუკა მიმართულებით ბრუნავს, ისარი უძრავია' : '🧭 რუკა ჩრდილოეთით არის');
}

function toggleNavTraffic() {
  navSaveSetting('navTraffic', appState.settings.navTraffic === false);
  if (navRoute && window._lastCoords) navDrawRoute(window._lastCoords.lat, window._lastCoords.lon);
  navUpdateToolbar();
  const src = !navRoute ? '' : (navRoute.congestion ? ' · მარშრუტი: Mapbox (საცობით)' : ' · მარშრუტი: OSRM (საცობის მონაცემის გარეშე)');
  showToast((appState.settings.navTraffic === false ? '🚦 საცობები გამორთულია' : '🚦 საცობები ჩართულია') + src);
}

function navUpdateToolbar() {
  document.getElementById('navTrafficBtn')?.classList.toggle('nav-btn-on', appState.settings.navTraffic !== false);
  document.getElementById('navRotateBtn')?.classList.toggle('nav-btn-on', appState.settings.navRotate === 'heading');
  navUpdateCardTraffic();
  if (typeof navUpdateToolbarPlus === 'function') navUpdateToolbarPlus();
}

function navUpdateCardTraffic() {
  const tr = document.getElementById('navCardTraffic');
  if (tr && appState.settings.navTraffic === false) tr.classList.add('hidden');
}

// ───────────── რუკა, კურსორი, ზუმი ─────────────
function navCursorIcon() {
  const kind = NAV_CURSORS[appState.settings.navCursor] ? appState.settings.navCursor : 'arrow';
  const deg = Number.isFinite(window._lastHeading) ? window._lastHeading : 0;
  return L.divIcon({ className: 'tesla-car-marker', html: `<div class="nav-cursor" style="transform:rotate(${deg}deg)">${NAV_CURSORS[kind]}</div>`, iconSize: [40, 40], iconAnchor: [20, 20] });
}

function applyNavSettings() {
  navUpdateToolbar();
  if (userCarMarker && typeof L !== 'undefined') userCarMarker.setIcon(navCursorIcon());
  const z = document.getElementById('navZoomLabel'); if (z) z.textContent = Number(appState.settings.navZoom).toFixed(1);
}

let navBaseLayer = null;
// რუკის სტილები: პირველი (ბნელი) არის ნაგულისხმევი — ის, რაც პირველად იყო
const NAV_MAP_STYLES = [
  { id: 'dark', name: 'ბნელი', style: 'dark-v11' },
  { id: 'night', name: 'ღამის ნავიგაცია (საცობიანი გზები)', style: 'navigation-night-v1' },
  { id: 'streets', name: 'ქუჩები', style: 'streets-v12' },
  { id: 'sat', name: 'თანამგზავრი', style: 'satellite-streets-v12' },
  { id: 'light', name: 'ნათელი', style: 'light-v11' },
];
function cycleNavMapStyle() {
  const i = NAV_MAP_STYLES.findIndex((x) => x.id === appState.settings.navMapStyle);
  const next = NAV_MAP_STYLES[(i + 1) % NAV_MAP_STYLES.length];
  navSaveSetting('navMapStyle', next.id);
  navSetBaseTiles();
  showToast(`🗺 რუკა: ${next.name}`);
}
// რუკის საფუძველი არჩეული სტილით (ნაგულისხმევი: ბნელი)
function navSetBaseTiles() {
  if (!smoothMap || typeof L === 'undefined') return;
  const style = (NAV_MAP_STYLES.find((x) => x.id === appState.settings.navMapStyle) || NAV_MAP_STYLES[0]).style;
  const tileUrl = MAPBOX_TOKEN
    ? `https://api.mapbox.com/styles/v1/mapbox/${style}/tiles/256/{z}/{x}/{y}@2x?access_token=${MAPBOX_TOKEN}`
    : 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
  if (navBaseLayer) smoothMap.removeLayer(navBaseLayer);
  navBaseLayer = L.tileLayer(tileUrl, { maxZoom: 20, tileSize: 256 }).addTo(smoothMap);
  navBaseLayer.bringToBack();
  navBaseLayer.once('tileerror', () => {
    if (!navBaseLayer._failed) { navBaseLayer._failed = true; showToast('⚠️ Mapbox რუკა/საცობები ვერ ჩაიტვირთა (ტოკენი?) — ფონი გაჩერდა'); }
  });
}

function initSmoothDigitalMap() {
  if (typeof L === 'undefined') return;
  const mapEl = document.getElementById('smoothMap');
  if (!mapEl) return;
  const defaultCenter = [41.7151, 44.8271];
  smoothMap = L.map('smoothMap', { center: defaultCenter, zoom: Number(appState.settings.navZoom) || 17, rotate: true, bearing: 0, zoomSnap: 0.25, zoomDelta: 0.5 });
  navSetBaseTiles();
  userCarMarker = L.marker(defaultCenter, { icon: navCursorIcon(), zIndexOffset: 1000 }).addTo(smoothMap);

  smoothMap.on('dragstart', () => { navFollow = false; document.getElementById('navRecenterBtn')?.classList.remove('hidden'); });
  navUpdateToolbar();
  smoothMap.on('zoomend', () => {
    if (navFitting) return;                                   // მარშრუტზე ავტომატური მორგება ზუმს არ ინახავს
    const z = Math.round(smoothMap.getZoom() * 4) / 4;
    if (Math.abs(z - Number(appState.settings.navZoom)) > 0.01 && z >= 10) {
      appState.settings.navZoom = z;
      try { localStorage.setItem('teslamedia_settings_v2', JSON.stringify(appState.settings)); } catch (e) {}
      applyNavSettings();
      const sl = document.getElementById('setNavZoom'); if (sl) sl.value = String(Math.min(19, Math.max(13, z)));
    }
  });
  smoothMap.on('click', (e) => { if (navPinMode) setPin(e.latlng); });
  smoothMap.on('contextmenu', (e) => setPin(e.latlng));       // ხანგრძლივი დაჭერა = პინი

  navAttachSuggest(document.getElementById('mapSearchInput'), document.getElementById('mapSuggest'), (p) => navigateTo(p));
}

function digitalZoomStep(delta) {
  if (!smoothMap) return;
  smoothMap.setZoom(Math.max(10, Math.min(20, smoothMap.getZoom() + delta)), { animate: true });
}

function centerMapOnUser() {
  if (!smoothMap) return;
  if (window._lastCoords) {
    navFollow = true; navPreviewUntil = 0;
    smoothMap.setView([window._lastCoords.lat, window._lastCoords.lon], Number(appState.settings.navZoom) || smoothMap.getZoom(), { animate: true });
    navApplyBearing(window._lastHeading);
    document.getElementById('navRecenterBtn')?.classList.add('hidden');
  } else showToast('📍 ლოკაცია ჯერ არ დაფიქსირებულა');
}

// ───────────── პინის დასმა ─────────────
function toggleNavPinMode() {
  navPinMode = !navPinMode;
  document.getElementById('navPinBtn')?.classList.toggle('nav-btn-on', navPinMode);
  document.getElementById('smoothMap')?.classList.toggle('nav-pin-cursor', navPinMode);
  showToast(navPinMode ? '📌 შეეხე რუკას ადგილის მოსანიშნად' : '📌 პინის რეჟიმი გამოირთო');
}

function clearPin(silent) {
  if (navPinMarker && smoothMap) { smoothMap.removeLayer(navPinMarker); navPinMarker = null; }
  navPin = null;
  if (!silent) navPinMode = false;
}

async function setPin(latlng) {
  if (!smoothMap) return;
  navPinMode = false;
  document.getElementById('navPinBtn')?.classList.remove('nav-btn-on');
  document.getElementById('smoothMap')?.classList.remove('nav-pin-cursor');
  clearPin(true);
  navPin = { lat: latlng.lat, lon: latlng.lng, name: `${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}` };
  const icon = L.divIcon({ className: 'nav-dest-icon', html: '<div class="nav-dest-pin nav-pin-drop"><span>📌</span></div>', iconSize: [34, 42], iconAnchor: [17, 40] });
  navPinMarker = L.marker(latlng, { icon }).addTo(smoothMap);
  const render = () => navPinMarker && navPinMarker.bindPopup(`<div class="nav-pop"><b>${navEsc(navPin.name)}</b><div><button onclick="navGoPin()">🧭 წასვლა</button><button onclick="navFavFromPin()">⭐ ფავორიტი</button><button onclick="clearPin()">✕</button></div></div>`, { closeButton: false, offset: [0, -34] }).openPopup();
  render();
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=ka&lat=${latlng.lat}&lon=${latlng.lng}`);
    if (res.ok) {
      const j = await res.json();
      const parts = String(j.display_name || '').split(',').map((x) => x.trim()).filter(Boolean);
      if (parts.length && navPin) { navPin.name = j.name || parts.slice(0, 2).join(', '); render(); }
    }
  } catch (e) {}
}

function navGoPin() { if (navPin) { const p = { ...navPin }; navigateTo(p); } }
function navFavFromPin() { if (navPin) openFavModal({ ...navPin }); }

// ───────────── ფავორიტები ─────────────
function loadNavFavs() {
  try { navFavs = JSON.parse(localStorage.getItem(NAV_FAV_KEY) || '[]').filter((f) => f && Number.isFinite(f.lat) && Number.isFinite(f.lon)); } catch (e) { navFavs = []; }
  renderNavFavs();
}
function saveNavFavs() { try { localStorage.setItem(NAV_FAV_KEY, JSON.stringify(navFavs)); } catch (e) {} renderNavFavs(); }

function renderNavFavs() {
  const bar = document.getElementById('navFavBar');
  if (!bar) return;
  const chips = navFavs.map((f, i) => `<button type="button" class="nav-fav" data-fav="${i}" title="${navEsc(f.name)}"><span class="nav-fav-ic">${navEsc(f.icon || '⭐')}</span><span class="nav-fav-name">${navEsc(f.name)}</span></button>`).join('');
  bar.innerHTML = `<button type="button" class="nav-fav nav-fav-add" onclick="openFavModal()"><span class="nav-fav-ic">＋</span><span class="nav-fav-name">ფავორიტი</span></button>${chips}${navFavs.length ? `<button type="button" class="nav-fav nav-fav-edit" onclick="openFavManage()" title="ფავორიტების მართვა (ან ხანგრძლივი დაჭერა ფავორიტზე)">✎</button>` : ''}`;
  navBindFavPress(bar);
}

// შეხება = გადასვლა, ხანგრძლივი დაჭერა = ფავორიტების მართვის ფანჯარა
let navFavBound = false;
function navBindFavPress(bar) {
  if (navFavBound) return;
  navFavBound = true;
  let timer = 0, fired = false;
  bar.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-fav]'); if (!b) return;
    fired = false;
    timer = setTimeout(() => { fired = true; openFavManage(); }, 600);
  });
  const cancel = () => clearTimeout(timer);
  bar.addEventListener('pointerleave', cancel);
  bar.addEventListener('pointercancel', cancel);
  bar.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-fav]')) e.preventDefault(); });
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fav]'); if (!b) return;
    cancel();
    if (fired) { fired = false; return; }
    goNavFav(Number(b.dataset.fav));
  });
}

function openFavManage() {
  const m = document.getElementById('favManageModal'); if (!m) return;
  renderFavManage();
  m.classList.remove('hidden');
}
function closeFavManage() { document.getElementById('favManageModal')?.classList.add('hidden'); }
function renderFavManage() {
  const box = document.getElementById('favManageList'); if (!box) return;
  box.innerHTML = navFavs.length ? navFavs.map((f, i) => `
    <div class="fav-row">
      <span class="fav-row-ic">${navEsc(f.icon || '⭐')}</span>
      <span class="fav-row-name">${navEsc(f.name)}</span>
      <button type="button" class="fav-row-btn" onclick="editNavFav(${i})">✎ რედაქტირება</button>
      <button type="button" class="fav-row-btn fav-row-del" onclick="removeNavFav(${i})">🗑</button>
    </div>`).join('') : '<div class="text-xs text-zinc-400 py-3">ფავორიტები ჯერ არ გაქვს</div>';
}
function removeNavFav(i) {
  const f = navFavs[i]; if (!f) return;
  if (!window.confirm(`წავშალო "${f.name}"?`)) return;
  navFavs.splice(i, 1); saveNavFavs(); renderFavManage();
  if (!navFavs.length) closeFavManage();
}
function editNavFav(i) {
  const f = navFavs[i]; if (!f) return;
  closeFavManage();
  openFavModal({ name: f.name, lat: f.lat, lon: f.lon }, i);
}

function toggleNavFavEdit() { navEditMode = !navEditMode; renderNavFavs(); }
function goNavFav(i) { const f = navFavs[i]; if (f) navigateTo({ name: f.name, lat: f.lat, lon: f.lon }); }
function deleteNavFav(i) { navFavs.splice(i, 1); if (!navFavs.length) navEditMode = false; saveNavFavs(); }

let navFavEditIdx = -1;
function openFavModal(draft, editIdx) {
  navFavEditIdx = Number.isInteger(editIdx) ? editIdx : -1;
  navFavDraft = draft ? { ...draft } : null;
  navFavIcon = navFavEditIdx >= 0 ? (navFavs[navFavEditIdx].icon || NAV_ICONS[0]) : NAV_ICONS[0];
  const ttl = document.getElementById('favModalTitle'); if (ttl) ttl.textContent = navFavEditIdx >= 0 ? '✎ ფავორიტის რედაქტირება' : '⭐ ფავორიტის დამატება';
  const m = document.getElementById('favModal'); if (!m) return;
  document.getElementById('favName').value = draft && draft.name && !/^-?\d+\.\d+,/.test(draft.name) ? draft.name : '';
  document.getElementById('favPlace').value = draft ? draft.name : '';
  document.getElementById('favIcons').innerHTML = NAV_ICONS.map((ic) => `<button type="button" class="fav-ic ${ic === navFavIcon ? 'on' : ''}" data-ic="${ic}">${ic}</button>`).join('');
  document.getElementById('favStatus').textContent = draft ? `✓ ადგილი არჩეულია (${draft.lat.toFixed(4)}, ${draft.lon.toFixed(4)})` : 'აირჩიე ადგილი: ჩაწერე, ჩააგდე ლინკი/კოორდინატები ან გამოიყენე ღილაკები';
  m.classList.remove('hidden');
  navAttachSuggest(document.getElementById('favPlace'), document.getElementById('favSuggest'), (p) => { navFavDraft = { name: p.name, lat: p.lat, lon: p.lon }; document.getElementById('favPlace').value = p.name; favStatusOk(); });
  document.getElementById('favIcons').onclick = (e) => {
    const b = e.target.closest('.fav-ic'); if (!b) return;
    navFavIcon = b.dataset.ic;
    document.querySelectorAll('#favIcons .fav-ic').forEach((x) => x.classList.toggle('on', x === b));
  };
}
function closeFavModal() { document.getElementById('favModal')?.classList.add('hidden'); }
function favStatusOk() { const s = document.getElementById('favStatus'); if (s && navFavDraft) s.textContent = `✓ ადგილი არჩეულია (${navFavDraft.lat.toFixed(4)}, ${navFavDraft.lon.toFixed(4)})`; }

function favUseCurrent() {
  if (!window._lastCoords) { showToast('📍 ლოკაცია ჯერ არ დაფიქსირებულა'); return; }
  navFavDraft = { name: 'ჩემი ლოკაცია', lat: window._lastCoords.lat, lon: window._lastCoords.lon };
  document.getElementById('favPlace').value = navFavDraft.name;
  if (!document.getElementById('favName').value) document.getElementById('favName').value = 'ჩემი ადგილი';
  favStatusOk();
}
function favUsePin() {
  if (!navPin) { showToast('📌 ჯერ დასვი პინი რუკაზე'); return; }
  navFavDraft = { ...navPin };
  document.getElementById('favPlace').value = navPin.name;
  favStatusOk();
}
async function favResolveText() {
  const t = document.getElementById('favPlace').value.trim();
  if (!t) return;
  const s = document.getElementById('favStatus'); s.textContent = '🔎 ვეძებ...';
  const p = await navResolveText(t);
  if (!p) { s.textContent = '⚠️ ვერ მოიძებნა. სცადე სხვა დასახელება, ლინკი ან კოორდინატები'; return; }
  navFavDraft = { name: p.name, lat: p.lat, lon: p.lon }; favStatusOk();
}
async function saveFav() {
  const placeText = document.getElementById('favPlace').value.trim();
  if (!navFavDraft || (placeText && navFavDraft.name !== placeText && (isUrlLike(placeText) || parseCoordsInput(placeText)))) await favResolveText();
  if (!navFavDraft) { showToast('⚠️ ჯერ აირჩიე ადგილი'); return; }
  const name = (document.getElementById('favName').value.trim() || navFavDraft.name || 'ადგილი').slice(0, 30);
  if (navFavEditIdx >= 0 && navFavs[navFavEditIdx]) {
    navFavs[navFavEditIdx] = { ...navFavs[navFavEditIdx], name, lat: navFavDraft.lat, lon: navFavDraft.lon, icon: navFavIcon };
    navFavEditIdx = -1;
    saveNavFavs(); closeFavModal(); openFavManage();
    showToast(`✓ შენახულია: ${name}`);
    return;
  }
  navFavs.push({ id: Date.now().toString(36), name, lat: navFavDraft.lat, lon: navFavDraft.lon, icon: navFavIcon });
  saveNavFavs();
  closeFavModal();
  showToast(`⭐ დაემატა: ${name}`);
}

function initNav() {
  loadNavFavs();
  applyNavSettings();
  if (typeof initNavPlus === 'function') initNavPlus();
}

function toggleNavFlip() {
  navSaveSetting('navFlip', !appState.settings.navFlip);
  navLastBearing = 0;
  navApplyBearing(window._lastHeading);
  showToast(appState.settings.navFlip ? '🔄 ბრუნვა: პირდაპირი' : '🔄 ბრუნვა: შებრუნებული (ნორმალური)');
}

function navDiag() {
  const m = smoothMap;
  const lines = [
    'ვერსია: v13',
    `leaflet-rotate: ${m && m.setBearing ? 'კი' : 'არა'} | bearing: ${m && m.getBearing ? Math.round(m.getBearing()) : '—'}`,
    `რეჟიმი: ${appState.settings.navRotate === 'heading' ? 'მიმართულებით' : 'ჩრდილოეთი'} | flip: ${appState.settings.navFlip ? 'კი' : 'არა'}`,
    `heading: ${Number.isFinite(window._lastHeading) ? Math.round(window._lastHeading) + '° (' + navHeadingSrc + ')' : 'არ არის'}`,
    `რუკის სტილი: ${appState.settings.navMapStyle || 'dark'}`,
    `Mapbox ტოკენი: ${typeof MAPBOX_TOKEN !== 'undefined' && MAPBOX_TOKEN ? 'კი' : 'არა'} | საცობი: ${appState.settings.navTraffic === false ? 'გამორთ.' : 'ჩართ.'}`,
    `მარშრუტი: ${!navRoute ? 'არ არის' : (navRoute.congestion ? 'Mapbox + საცობის მონაცემი' : 'OSRM (საცობის გარეშე)')}`,
  ];
  let box = document.getElementById('navDiagBox');
  if (!box) { box = document.createElement('div'); box.id = 'navDiagBox'; box.style.cssText = 'position:fixed;left:50%;top:20%;transform:translateX(-50%);z-index:99999;background:#18181b;color:#fff;border:1px solid #ef4444;border-radius:14px;padding:14px 18px;font-size:14px;line-height:1.7;max-width:90vw'; box.onclick = () => box.remove(); document.body.appendChild(box); }
  box.innerHTML = lines.join('<br>') + '<div style="color:#a1a1aa;font-size:11px;margin-top:6px">დახურვა: შეეხე</div>';
}
