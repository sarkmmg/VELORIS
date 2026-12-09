/* ტელეფონის აპი: მანქანის მართვა, QR სკანერი, ძიება, ნავიგაცია, კავშირის მართვა. */

let phoneKind = 'youtube';
let phoneResults = [];
let phoneSeeking = false;
let phoneNextToken = '';
let phoneQuery = '';

const PHONE_PANES = ['control', 'search', 'nav', 'connect'];

function switchPhonePane(name) {
  if (!PHONE_PANES.includes(name)) name = 'control';
  PHONE_PANES.forEach((p) => {
    document.getElementById(`pane-${p}`)?.classList.toggle('hidden', p !== name);
    const b = document.getElementById(`pnav-${p}`);
    if (b) b.classList.toggle('active', p === name);
  });
  try { sessionStorage.setItem('teslamedia_phone_pane', name); } catch (e) {}
  if (name === 'connect' && typeof updateInstallUI === 'function') updateInstallUI();
  window.scrollTo(0, 0);
}

function phoneConnected() {
  return !!(window.TM && TM.pair.role() === 'controller');
}

function phoneSend(type, payload) {
  if (!phoneConnected()) { showToast('⚠️ ჯერ დააკავშირე მანქანა'); switchPhonePane('connect'); return Promise.resolve(false); }
  if (navigator.vibrate) navigator.vibrate(12);
  return TM.pair.send(type, payload).then(() => true).catch((err) => { showToast('⚠️ ' + (err.message || 'ვერ გაიგზავნა')); return false; });
}

function renderPhoneStatus() {
  if (!document.getElementById('view-phone')) return;
  const st = appState.carState;
  const connected = phoneConnected();
  const online = connected && appState.carOnline !== false;
  const t = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };

  t('phoneConnTitle', !connected ? 'მანქანასთან კავშირი არ არის' : (online ? '🟢 მანქანა დაკავშირებულია' : '🟠 მანქანა ოფლაინია'));
  t('phoneConnSub', connected ? `კოდი: ${TM.pair.code()}${TM.pair.email() ? ' · ' + TM.pair.email() : ''}` : 'დაასკანერე მანქანის QR');
  t('connectStatus', connected ? (online ? `✅ დაკავშირებულია (${TM.pair.code()})` : '🟠 მანქანა ოფლაინია') : 'მანქანასთან დაკავშირება');
  document.getElementById('phoneConnBtn')?.classList.toggle('hidden', connected);
  document.getElementById('phoneDisconnectBtn')?.classList.toggle('hidden', !connected);
  const dot = document.getElementById('phoneStatusDot');
  if (dot) dot.className = `phone-only w-2.5 h-2.5 rounded-full shrink-0 ${connected ? (online ? 'bg-emerald-500' : 'bg-amber-500') : 'bg-zinc-600'}`;

  if (!st) return;
  t('phoneNowTitle', st.title || 'არაფერი');
  t('phonePlayBtn', st.isPlaying ? '⏸' : '▶');
  const time = document.getElementById('phoneNowTime');
  if (time) time.innerHTML = `<span>${formatSec(st.positionSec || 0)}</span><span>${formatSec(st.durationSec || 0)}</span>`;
  t('phoneLikeBtn', st.liked ? '❤️' : '🤍');
  const th = document.getElementById('phoneThumb');
  if (th) {
    const has = !!st.thumb;
    if (has && th.getAttribute('src') !== st.thumb) th.src = st.thumb;
    th.classList.toggle('hidden', !has);
    document.getElementById('phoneThumbEmpty')?.classList.toggle('hidden', has);
  }
  const seek = document.getElementById('phoneSeek');
  if (seek && !phoneSeeking) seek.value = st.durationSec ? Math.min(100, (st.positionSec / st.durationSec) * 100) : 0;
  const tel = st.telemetry || {};
  const mph = appState.settings.speedUnit === 'mph';
  const conv = (v) => (mph ? Math.round(v * 0.621371) : v);
  t('phoneSpeed', conv(tel.speedKmh || 0));
  t('phoneSpeedUnit', mph ? 'MPH' : 'KM/H');
  t('phoneLimit', tel.limitKmh ? conv(tel.limitKmh) : '–');
  t('phoneDest', st.destination ? `${st.destination}${st.navEta ? ` · ${st.navEta}` : ''}` : 'მარშრუტი არაა');
  t('phoneRoad', st.navInfo ? `🏁 ${st.navInfo}${st.navEta ? ` · ჩასვლა ${st.navEta}` : ''}` : tel.road || '');
  document.getElementById('phoneSpeed')?.classList.toggle('text-red-400', !!tel.overspeed);
}

function phoneSeek(percent) {
  phoneSeeking = false;
  const st = appState.carState;
  if (!st || !st.durationSec) return;
  phoneSend('SEEK', { seconds: Math.floor((Number(percent) / 100) * st.durationSec) });
}

function phoneSeekBy(delta) {
  const st = appState.carState;
  if (!st || !st.durationSec) return;
  phoneSend('SEEK', { seconds: Math.max(0, Math.min(st.durationSec - 1, (st.positionSec || 0) + delta)) });
}

function phoneLike() { phoneSend('LIKE'); }

// ───────────── ნავიგაცია ─────────────
function phoneRecents() {
  try { return JSON.parse(localStorage.getItem('teslamedia_recent_dest') || '[]'); } catch (e) { return []; }
}
function renderPhoneRecents() {
  const box = document.getElementById('phoneRecents');
  if (!box) return;
  box.innerHTML = phoneRecents().map((q, i) => `<button type="button" onclick="phoneNavigateRecent(${i})" class="px-3 py-1.5 rounded-xl bg-zinc-800 active:bg-zinc-700 text-[11px] font-semibold text-zinc-200 max-w-full truncate">📍 ${q.replace(/</g, '&lt;')}</button>`).join('');
}
function phoneNavigateRecent(i) {
  const q = phoneRecents()[i];
  if (q) { document.getElementById('phoneNavInput').value = q; phoneNavigate(); }
}

let phoneNavPick = null;   // ავტოშევსებით არჩეული ადგილი (ზუსტი კოორდინატებით)
async function phoneNavigate() {
  const q = (document.getElementById('phoneNavInput')?.value || '').trim();
  if (!q) return;
  let payload = { q };
  if (phoneNavPick && phoneNavPick.name === q) payload = { q, lat: phoneNavPick.lat, lon: phoneNavPick.lon };
  else if (typeof navResolveText === 'function' && (isUrlLike(q) || parseCoordsInput(q))) {
    const p = await navResolveText(q);
    if (p) payload = { q: p.name, lat: p.lat, lon: p.lon };
  }
  if (await phoneSend('NAVIGATE', payload)) {
    showToast('🧭 მისამართი გაიგზავნა მანქანაში');
    try { localStorage.setItem('teslamedia_recent_dest', JSON.stringify([q, ...phoneRecents().filter((x) => x !== q)].slice(0, 6))); } catch (e) {}
    renderPhoneRecents();
  }
}

function initPhoneNavSuggest() {
  if (typeof navAttachSuggest !== 'function') return;
  navAttachSuggest(document.getElementById('phoneNavInput'), document.getElementById('phoneNavSuggest'), (p) => {
    phoneNavPick = p;
    document.getElementById('phoneNavInput').value = p.name;
    phoneNavigate();
  });
}

function phoneClearRoute() { phoneSend('CLEAR_ROUTE'); }

// ───────────── ძიება ─────────────
function setPhoneKind(kind) {
  phoneKind = kind;
  const on = 'flex-1 py-2 rounded-xl bg-red-600 text-white', off = 'flex-1 py-2 rounded-xl text-zinc-300';
  const v = document.getElementById('phoneKindVideo');
  const m = document.getElementById('phoneKindMusic');
  if (v) v.className = kind === 'youtube' ? on : off;
  if (m) m.className = kind === 'music' ? on : off;
}

function renderPhoneResults() {
  const box = document.getElementById('phoneResults');
  box.innerHTML = phoneResults.map((it, i) => `
    <button type="button" onclick="phonePlayResult(${i})" class="w-full flex items-center gap-3 text-left p-2 rounded-2xl bg-zinc-900 active:bg-zinc-800 border border-zinc-800">
      <img src="${getSafeThumb(it.id, it.thumb)}" alt="" loading="lazy" class="w-24 h-14 rounded-xl object-cover bg-zinc-950 shrink-0" />
      <span class="min-w-0"><span class="block text-xs font-bold text-white line-clamp-2">${it.title}</span><span class="block text-[10px] text-zinc-500 truncate mt-0.5">${it.channel}</span></span>
    </button>`).join('');
  document.getElementById('phoneMoreBtn')?.classList.toggle('hidden', !phoneNextToken);
}

function phoneSearchEmptyCheck(inp) {
  if (inp.value.trim() || !isGuestMode()) return;
  phoneResults = []; phoneNextToken = '';
  const r = document.getElementById('phoneResults'); if (r) r.innerHTML = '';
  document.getElementById('phoneMoreBtn')?.classList.add('hidden');
  document.getElementById('phoneGuestHome')?.classList.remove('hidden');
}

async function phoneSearch() {
  const q = (document.getElementById('phoneSearchInput')?.value || '').trim();
  if (!q) return;
  phoneQuery = q;
  document.getElementById('phoneGuestHome')?.classList.add('hidden');
  const box = document.getElementById('phoneResults');
  box.innerHTML = '<div class="text-xs text-zinc-400 py-3 text-center">იძებნება...</div>';
  const { items, error, nextPageToken } = await fetchYouTubeVideos({ query: q, isMusic: phoneKind === 'music' });
  phoneResults = items;
  phoneNextToken = nextPageToken || '';
  if (!phoneResults.length) { box.innerHTML = `<div class="text-xs text-zinc-400 py-3 text-center">ვერაფერი მოიძებნა${error ? `: ${error}` : ''}</div>`; return; }
  renderPhoneResults();
}

// ტელეფონის მიკროფონი: mode 'phone' = აქვე ძებნა, 'car' = ნათქვამი ტექსტი მანქანას უგზავნის (მანქანის ძიების პანელი იხსნება)
let phoneRec = null;
async function phoneVoice(mode) {
  if (phoneRec) { try { phoneRec.stop(); } catch (e) {} return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { showToast('⚠️ ამ ბრაუზერში ხმის ამოცნობა არ არის (სცადე Chrome)'); return; }
  const perm = await requestMicPermission();
  if (perm === 'denied') { showToast('⚠️ მიკროფონის ნებართვა დაბლოკილია — ჩართე ბრაუზერის პარამეტრებში'); return; }
  const rec = new SR();
  rec.lang = 'ka-GE';
  rec.interimResults = true;
  let text = '';
  const btn = document.getElementById(mode === 'car' ? 'phoneCarMicBtn' : 'phoneMicBtn');
  phoneRec = rec;
  btn?.classList.add('listening');
  showToast('🎤 გისმენ...');
  rec.onresult = (e) => {
    text = Array.from(e.results).map((r) => r[0].transcript).join('').trim();
    const inp = document.getElementById('phoneSearchInput');
    if (inp) inp.value = text;
  };
  rec.onerror = (e) => showToast(e && e.error === 'not-allowed' ? '⚠️ მიკროფონის ნებართვა არ არის მიცემული' : '⚠️ ხმა ვერ ამოვიცანი');
  rec.onend = () => {
    phoneRec = null;
    btn?.classList.remove('listening');
    if (!text) return;
    if (mode === 'car') { phoneSend('SEARCH', { q: text }); showToast(`📲 მანქანას გაეგზავნა: ${text}`); }
    else phoneSearch();
  };
  try { rec.start(); } catch (e) { phoneRec = null; btn?.classList.remove('listening'); }
}

async function phoneSearchMore() {
  if (!phoneNextToken) return;
  const { items, nextPageToken } = await fetchYouTubeVideos({ query: phoneQuery, isMusic: phoneKind === 'music', pageToken: phoneNextToken });
  const seen = new Set(phoneResults.map((i) => i.id));
  phoneResults = phoneResults.concat(items.filter((i) => !seen.has(i.id)));
  phoneNextToken = items.length ? (nextPageToken || '') : '';
  renderPhoneResults();
}

async function phonePlayResult(i) {
  // რიგი = არჩეული და მომდევნო 29 შედეგი (სერვერის ლიმიტი 30)
  const slice = phoneResults.slice(i, i + 30).map((t) => ({ id: t.id, title: t.title, channel: t.channel, thumb: t.thumb }));
  if (await phoneSend('PLAY_TRACK', { queue: slice, index: 0, context: phoneKind, positionSec: 0, play: true })) {
    showToast('▶ ჩაირთო მანქანაში');
    switchPhonePane('control');
  }
}

// ───────────── სტუმრის რეჟიმი: YouTube Music ძიებით და შემოთავაზებებით ─────────────
const GUEST_SHELVES = [
  { title: '🔥 პოპულარული ახლა', q: 'top hits 2026 official audio' },
  { title: '🇬🇪 ქართული ჰიტები', q: 'ქართული მუსიკა ჰიტები' },
  { title: '😌 დასასვენებელი', q: 'chill relax music mix' },
  { title: '🚗 გზაზე', q: 'road trip driving songs' },
  { title: '💃 ცეკვა და ენერგია', q: 'dance party hits' },
  { title: '🎸 როკი', q: 'classic rock hits' }
];
let guestShelves = [];

function isGuestMode() { try { return sessionStorage.getItem('teslamedia_guest') === '1'; } catch (e) { return false; } }

function phoneGuestInit() {
  document.body.classList.add('guest-mode');
  setPhoneKind('music');
  document.getElementById('phoneKindVideo')?.classList.add('hidden');
  document.getElementById('pnav-nav')?.classList.add('hidden');
  document.getElementById('phoneGuestHome')?.classList.remove('hidden');
  phoneGuestLoad();
}

async function phoneGuestLoad() {
  const box = document.getElementById('phoneGuestHome'); if (!box) return;
  box.innerHTML = '<div class="text-xs text-zinc-400 py-3 text-center">შემოთავაზებები იტვირთება...</div>';
  const res = await Promise.all(GUEST_SHELVES.map((s) => fetchYouTubeVideos({ query: s.q, isMusic: true }).then((r) => ({ ...s, items: (r.items || []).slice(0, 12) })).catch(() => ({ ...s, items: [] }))));
  guestShelves = res.filter((s) => s.items.length);
  phoneGuestRender();
}

function phoneGuestRender() {
  const box = document.getElementById('phoneGuestHome'); if (!box) return;
  if (!guestShelves.length) { box.innerHTML = '<div class="text-xs text-zinc-400 py-3 text-center">შემოთავაზებები ვერ ჩაიტვირთა, გამოიყენე ძიება</div>'; return; }
  box.innerHTML = guestShelves.map((s, si) => `
    <div><div class="text-sm font-extrabold text-white mb-2">${s.title}</div>
    <div class="flex gap-2 overflow-x-auto pb-1" style="scrollbar-width:none">${s.items.map((it, i) => `
      <button type="button" onclick="phoneGuestPlay(${si},${i})" class="shrink-0 w-36 text-left">
        <img src="${getSafeThumb(it.id, it.thumb)}" alt="" loading="lazy" class="w-36 h-36 rounded-2xl object-cover bg-zinc-950" />
        <span class="block text-[11px] font-bold text-white line-clamp-2 mt-1">${escHtml(it.title)}</span><span class="block text-[10px] text-zinc-500 truncate">${escHtml(it.channel)}</span>
      </button>`).join('')}</div></div>`).join('');
}

async function phoneGuestPlay(si, i) {
  const s = guestShelves[si]; if (!s) return;
  const queue = s.items.slice(i, i + 30).map((t) => ({ id: t.id, title: t.title, channel: t.channel, thumb: t.thumb }));
  if (await phoneSend('PLAY_TRACK', { queue, index: 0, context: 'music', positionSec: 0, play: true })) {
    showToast('▶ ჩაირთო მანქანაში');
    switchPhonePane('control');
  }
}

// ───────────── კავშირი ─────────────
async function phoneManualConnect() {
  const code = normalizePairInput(document.getElementById('manualPairCodeInput')?.value || '');
  const mail = normalizeEmail(document.getElementById('syncEmailInput')?.value || '');
  if (!code || code.length < 3) { showToast('⚠️ შეიყვანე მანქანის კოდი'); return; }
  if (mail.includes('@')) { appState.sharedSyncEmail = mail; saveGoogleSession(); }
  if (await joinCarAsController(code)) switchPhonePane('control');
}

function phoneDisconnect() {
  try { TM.pair.leave(); } catch (e) {}
  appState.carState = null;
  appState.mailCodeVerified = false;
  renderPhoneStatus();
  showToast('🔌 გათიშულია');
  switchPhonePane('connect');
}

// ───────────── QR სკანერი ─────────────
let scanStream = null, scanRaf = 0, scanBusy = false, scanTorchOn = false;

function setScanStatus(msg) { const e = document.getElementById('qrScannerStatus'); if (e) e.textContent = msg; }

async function openPhoneScanner() {
  const ov = document.getElementById('qrOverlay');
  if (!ov) return;
  ov.classList.remove('hidden');
  scanBusy = false;
  setScanStatus('კამერის მზადება...');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setScanStatus('⚠️ კამერა მიუწვდომელია (საჭიროა https). გამოიყენე „ფოტოდან“ ან „კოდი“.');
    return;
  }
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false
    });
    const video = document.getElementById('qrScannerVideo');
    video.srcObject = scanStream;
    await video.play();
    const track = scanStream.getVideoTracks()[0];
    const caps = (track && track.getCapabilities) ? track.getCapabilities() : {};
    document.getElementById('qrTorchBtn')?.classList.toggle('hidden', !caps.torch);
    setScanStatus('მიუშვირე კამერა მანქანის QR კოდს');

    const detector = ('BarcodeDetector' in window) ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
    const canvas = document.getElementById('qrScannerCanvas');
    let last = 0;
    const tick = async (now = 0) => {
      if (!scanStream) return;
      if (!scanBusy && now - last >= 120) {
        last = now;
        const raw = await decodeQrFromVideoFrame(video, canvas, detector);
        if (raw) await handleScannedQr(raw);
      }
      scanRaf = requestAnimationFrame(tick);
    };
    scanRaf = requestAnimationFrame(tick);
  } catch (e) {
    setScanStatus(e && e.name === 'NotAllowedError'
      ? '⚠️ კამერის ნებართვა უარყოფილია — ჩართე ბრაუზერის პარამეტრებში ან გამოიყენე „კოდი“.'
      : '⚠️ კამერა ვერ ჩაირთო. გამოიყენე „ფოტოდან“ ან „კოდი“.');
  }
}

function closePhoneScanner() {
  if (scanRaf) { cancelAnimationFrame(scanRaf); scanRaf = 0; }
  if (scanStream) { scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; }
  scanTorchOn = false;
  const v = document.getElementById('qrScannerVideo');
  if (v) v.srcObject = null;
  document.getElementById('qrOverlay')?.classList.add('hidden');
}

async function togglePhoneTorch() {
  const track = scanStream && scanStream.getVideoTracks()[0];
  if (!track) return;
  try {
    scanTorchOn = !scanTorchOn;
    await track.applyConstraints({ advanced: [{ torch: scanTorchOn }] });
  } catch (e) { scanTorchOn = false; }
}

async function handleScannedQr(raw) {
  const { code, key } = parseScannedPairing(raw);
  if (!/^TM-\d{3,6}$/.test(code)) { setScanStatus('ეს QR არ არის TeslaMedia-ს — სცადე თავიდან'); return; }
  scanBusy = true;
  if (navigator.vibrate) navigator.vibrate(60);
  setScanStatus(`ვუკავშირდები ${code}...`);
  const ok = await joinCarAsController(code, key);
  if (ok) {
    closePhoneScanner();
    switchPhonePane('control');
  } else {
    setScanStatus('⚠️ ვერ დავუკავშირდი — სცადე თავიდან ან შეიყვანე კოდი ხელით');
    setTimeout(() => { scanBusy = false; }, 1800);
  }
}

// QR ფოტოდან (თუ კამერა მიუწვდომელია)
async function scanQrFromFile(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  try {
    const bmp = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    let raw = '';
    if ('BarcodeDetector' in window) {
      try { const r = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(canvas); if (r[0]) raw = r[0].rawValue; } catch (e) {}
    }
    if (!raw && typeof window.jsQR === 'function') {
      const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const res = window.jsQR(d.data, d.width, d.height, { inversionAttempts: 'attemptBoth' });
      if (res) raw = res.data;
    }
    if (raw) { scanBusy = false; await handleScannedQr(raw); } else setScanStatus('QR ვერ ვიპოვე ფოტოზე');
  } catch (e) { setScanStatus('ფოტო ვერ წავიკითხე'); }
}

// ───────────── ინიციალიზაცია ─────────────
// ───────────── გაზიარება სხვა აპიდან (Share Target): YouTube ან Google Maps ლინკი → მანქანა ─────────────
const SHARE_KEY = 'teslamedia_pending_share';

function parseSharedContent(title, text, url) {
  const all = [url, text, title].filter(Boolean).join(' ');
  const yt = all.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^\s]*&)?v=|shorts\/|live\/|embed\/)|music\.youtube\.com\/watch\?(?:[^\s]*&)?v=)([A-Za-z0-9_-]{11})/);
  if (yt) {
    const isMusic = /music\.youtube\.com/.test(all);
    const cleanTitle = String(title || '').replace(/https?:\/\/\S+/g, '').trim().slice(0, 120);
    return { kind: 'video', id: yt[1], title: cleanTitle || 'გაზიარებული ვიდეო', context: isMusic ? 'music' : 'youtube' };
  }
  const link = (all.match(/https?:\/\/\S+/g) || []).find((u) => isUrlLike(u));
  if (link) return { kind: 'place', url: link.replace(/[)\].,]+$/, '') };
  const coords = typeof parseCoordsInput === 'function' ? parseCoordsInput(String(text || title || '')) : null;
  if (coords) return { kind: 'place', url: `${coords.lat},${coords.lon}` };
  return null;
}

function phoneCaptureShare() {
  const params = new URLSearchParams(location.search);
  if (!(params.has('url') || params.has('text') || params.has('title'))) return;
  const item = parseSharedContent(params.get('title'), params.get('text'), params.get('url'));
  history.replaceState(null, '', location.pathname);
  if (!item) { showToast('⚠️ გაზიარებულ ტექსტში YouTube ან რუკის ლინკი ვერ ვიპოვე'); return; }
  try { sessionStorage.setItem(SHARE_KEY, JSON.stringify(item)); } catch (e) {}
}

async function phoneFlushShare() {
  let item = null;
  try { item = JSON.parse(sessionStorage.getItem(SHARE_KEY) || 'null'); } catch (e) {}
  if (!item) return;
  if (!phoneConnected()) { showToast('📲 დააკავშირე მანქანა და გაზიარებული გაიგზავნება'); return; }
  try { sessionStorage.removeItem(SHARE_KEY); } catch (e) {}
  if (item.kind === 'video') {
    if (await phoneSend('PLAY_TRACK', { queue: [{ id: item.id, title: item.title, channel: '' }], index: 0, context: item.context, positionSec: 0, play: true })) showToast('▶ გაზიარებული ჩაირთო მანქანაში');
  } else if (item.kind === 'place') {
    const p = typeof navResolveText === 'function' ? await navResolveText(item.url) : null;
    if (!p) { showToast('⚠️ ლინკიდან მისამართი ვერ ამოვიღე'); return; }
    if (await phoneSend('NAVIGATE', { q: p.name, lat: p.lat, lon: p.lon })) showToast('🧭 გაზიარებული მისამართი გაიგზავნა მანქანაში');
  }
}

async function initPhoneController() {
  phoneCaptureShare();
  initPhoneNavSuggest();
  const opts = {
    onState: (st, online) => { appState.carState = st; appState.carOnline = online; renderPhoneStatus(); },
    onSettings: applyRemoteSettings,
    onLost: () => { appState.mailCodeVerified = false; renderPhoneStatus(); showToast('🔌 კავშირი დაიკარგა'); }
  };
  renderPhoneRecents();
  setPhoneKind('youtube');

  // ბმული/QR კამერით გახსნილია: ?pair=TM-1234&k=...  → ავტომატური დაკავშირება
  const params = new URLSearchParams(location.search);
  const urlCode = normalizePairInput(params.get('pair') || '');
  const urlKey = /^[a-f0-9]{24}$/.test(params.get('k') || '') ? params.get('k') : '';
  if (urlCode && params.get('guest') === '1') {
    try { sessionStorage.setItem('teslamedia_guest', '1'); } catch (e) {}
    showToast('👥 სტუმრის რეჟიმი: კავშირი ბრაუზერის დახურვისას წაიშლება');
  }
  if (isGuestMode()) phoneGuestInit();
  if (urlCode) {
    history.replaceState(null, '', location.pathname);   // საიდუმლო key მისამართის ზოლში არ დარჩეს
    switchPhonePane('connect');
    setPhoneStatusBusy(urlCode);
    if (await joinCarAsController(urlCode, urlKey)) { switchPhonePane(isGuestMode() ? 'search' : 'control'); renderPhoneStatus(); phoneFlushShare(); return; }
  }

  const ok = await TM.pair.resumeController(opts);
  if (ok) appState.mailCodeVerified = true;
  renderPhoneStatus();
  let pane = 'control';
  try { pane = sessionStorage.getItem('teslamedia_phone_pane') || 'control'; } catch (e) {}
  switchPhonePane(ok ? pane : 'connect');
  phoneFlushShare();
}

function setPhoneStatusBusy(code) {
  const e = document.getElementById('connectStatus');
  if (e) e.textContent = `ვუკავშირდები ${code}...`;
}
