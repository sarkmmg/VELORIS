/* Remote ტაბი: დაწყვილება (Mail + TM-XXXX კოდი / QR), სერვერული სინქრონიზაცია (core.js → TM.pair). */

function syncSharedEmailUI() {
  const emailInput = document.getElementById('syncEmailInput');
  if (emailInput && document.activeElement !== emailInput && appState.sharedSyncEmail) {
    emailInput.value = appState.sharedSyncEmail;
  }

  const typedOrSavedEmail = normalizeEmail(emailInput?.value || appState.sharedSyncEmail || '');
  const googleEmail = normalizeEmail(appState.googleUser?.email || '');
  const isMatched = !!(typedOrSavedEmail && googleEmail && typedOrSavedEmail === googleEmail);

  const promptBox = document.getElementById('mailMatchPromptBox');
  if (promptBox) promptBox.classList.toggle('hidden', !isMatched);

  const badge = document.getElementById('syncStatusBadge');
  const dashStatus = document.getElementById('dashPairStatus');
  const phoneBadge = document.getElementById('remotePhoneIconBadge');
  const remoteTab = document.getElementById('tab-remote');

  if (appState.mailCodeVerified && isMatched) {
    if (badge) {
      badge.textContent = '● სინქრონიზებულია';
      badge.className = 'px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-600/20 text-emerald-300 border border-emerald-500/40';
    }
    if (dashStatus) {
      dashStatus.textContent = `● ${typedOrSavedEmail} (${getOrCreatePairCode()})`;
      dashStatus.className = 'text-[11px] text-emerald-400 truncate font-bold';
    }
    if (phoneBadge) {
      phoneBadge.className = 'inline-flex items-center justify-center rounded-md px-1 bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-400 transition';
    }
    if (remoteTab) remoteTab.classList.add('text-emerald-300');
  } else {
    if (badge) {
      badge.textContent = isMatched ? 'Mail დაემთხვა — შეიყვანე კოდი' : 'მოლოდინში';
      badge.className = isMatched
        ? 'px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-600/20 text-amber-300 border border-amber-500/40'
        : 'px-2 py-0.5 rounded-md text-[10px] font-bold bg-zinc-800 text-zinc-400';
    }
    if (dashStatus) {
      dashStatus.textContent = 'დაემთხვევა Mail-ი და კოდი';
      dashStatus.className = 'text-[11px] text-zinc-400 truncate';
    }
    if (phoneBadge) {
      phoneBadge.className = 'inline-flex items-center justify-center rounded-md px-1 transition';
    }
    if (remoteTab) remoteTab.classList.remove('text-emerald-300');
  }

  try { ensureCarPairing(); } catch (e) {}
}

function saveSharedSyncEmail() {
  const inp = document.getElementById('syncEmailInput');
  const cleaned = normalizeEmail(inp?.value || '');
  if (!cleaned || !cleaned.includes('@')) {
    showToast('⚠️ შეიყვანე სწორი Mail მისამართი');
    return;
  }
  appState.sharedSyncEmail = cleaned;
  appState.mailCodeVerified = false;
  saveGoogleSession();
  syncSharedEmailUI();
  showToast(`✉️ საერთო Mail შენახულია: ${cleaned}`);
}

async function verifyMailAndCarCode() {
  const codeInp = document.getElementById('mailMatchedCodeInput');
  const enteredCode = normalizePairInput(codeInp?.value || '');

  // ტელეფონის რეჟიმი: კოდი და Mail სერვერზე მოწმდება
  if (appState.remoteMode === 'mobile') {
    const target = enteredCode || normalizePairInput(appState.pairCode);
    if (!target) { showToast('⚠️ შეიყვანე მანქანის ეკრანზე არსებული კოდი'); return; }
    await joinCarAsController(target);
    return;
  }

  const carCode = getOrCreatePairCode();

  if (!enteredCode) {
    showToast('⚠️ შეიყვანე მანქანის ბრაუზერში არსებული კოდი');
    return;
  }
  if (enteredCode !== carCode) {
    showToast(`❌ კოდი არ ემთხვევა (${carCode})`);
    return;
  }

  appState.mailCodeVerified = true;
  try { localStorage.setItem('teslamedia_pair_code_v1', carCode); } catch (e) {}
  saveGoogleSession();
  syncSharedEmailUI();
  showToast(`✅ Mail და კოდი (${carCode}) დადასტურდა!`);
}

function getOrCreatePairCode() {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = (window.TM && TM.device.role() === 'phone') ? normalizePairInput(params.get('pair') || '') : '';
    if (fromUrl) {
      localStorage.setItem('teslamedia_pair_code_v1', fromUrl);
      return fromUrl;
    }
    const saved = normalizePairInput(localStorage.getItem('teslamedia_pair_code_v1') || '');
    if (saved) return saved;
    const fresh = 'TM-' + Math.floor(1000 + Math.random() * 9000);
    localStorage.setItem('teslamedia_pair_code_v1', fresh);
    return fresh;
  } catch (e) {
    return 'TM-4821';
  }
}

function openPairQrModal() {
  document.getElementById('pairQrModal')?.classList.remove('hidden');
}

function closePairQrModal() {
  document.getElementById('pairQrModal')?.classList.add('hidden');
}

// ნამდვილი, სკანირებადი QR (js/qr.js)
function buildQrDataUrl(text) {
  try { return window.QR ? QR.dataUrl(text) : ''; } catch (e) { return ''; }
}

function buildPairUrl(code) {
  const key = (window.TM && TM.pair.role() === 'car') ? TM.pair.key() : '';
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}?pair=${encodeURIComponent(code)}${key ? `&k=${encodeURIComponent(key)}` : ''}`;
}

function renderPairQrUI(code) {
  const qrSrc = buildQrDataUrl(buildPairUrl(code));

  ['dashPairCodeText', 'modalPairCodeText', 'remoteViewPairCode', 'headerPairCodeBadge'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = code;
  });

  const manualInp = document.getElementById('manualPairCodeInput');
  if (manualInp) manualInp.value = code;

  ['dashQrImg', 'modalQrImg', 'remoteViewQrImg'].forEach(id => {
    const img = document.getElementById(id);
    if (img && qrSrc) img.src = qrSrc;
  });
}

function regeneratePairCode() {
  const nextCode = 'TM-' + Math.floor(1000 + Math.random() * 9000);
  appState.pairCode = nextCode;
  appState.mailCodeVerified = false;
  try { localStorage.setItem('teslamedia_pair_code_v1', nextCode); } catch (e) {}
  saveGoogleSession();
  renderPairQrUI(nextCode);
  syncSharedEmailUI();
  showToast(`📲 ახალი კოდი: ${nextCode}`);
}

let qrScanStream = null;
let qrScanRafId = null;

function setRemoteMode(mode) {
  const isMobile = mode === 'mobile' || currentRole() === 'phone';
  appState.remoteMode = isMobile ? 'mobile' : 'browser';
  if (window.TM) {
    if (isMobile) TM.pair.stopCar();   // ტელეფონის რეჟიმში ეს მოწყობილობა მანქანა აღარ არის
    else ensureCarPairing();
  }
  const browserBtn = document.getElementById('remoteModeBrowserBtn');
  const mobileBtn = document.getElementById('remoteModeMobileBtn');
  const browserPanel = document.getElementById('remoteBrowserPanel');
  const mobilePanel = document.getElementById('remoteMobilePanel');

  if (browserBtn && mobileBtn) {
    browserBtn.className = !isMobile
      ? 'flex-1 py-2 px-3 rounded-xl text-xs font-bold bg-red-600 text-white transition'
      : 'flex-1 py-2 px-3 rounded-xl text-xs font-bold text-zinc-300 hover:bg-zinc-800 transition';
    mobileBtn.className = isMobile
      ? 'flex-1 py-2 px-3 rounded-xl text-xs font-bold bg-red-600 text-white transition'
      : 'flex-1 py-2 px-3 rounded-xl text-xs font-bold text-zinc-300 hover:bg-zinc-800 transition';
  }

  if (browserPanel) browserPanel.classList.toggle('hidden', isMobile);
  if (mobilePanel) mobilePanel.classList.toggle('hidden', !isMobile);
  if (!isMobile) stopQrScanner();
}

// ───────────── REMOTE SYNC (სერვერული დაწყვილება — public/js/core.js → TM.pair) ─────────────
function isPlayingNow() {
  return !!(isPlayerReady && ytPlayer && typeof ytPlayer.getPlayerState === 'function'
    && typeof YT !== 'undefined' && ytPlayer.getPlayerState() === YT.PlayerState.PLAYING);
}

function getCarPlaybackState() {
  const track = appState.queue[appState.currentIndex] || null;
  let progress = 0;
  try {
    const dur = ytPlayer && ytPlayer.getDuration ? ytPlayer.getDuration() : 0;
    if (dur > 0) progress = Math.round(((ytPlayer.getCurrentTime() || 0) / dur) * 100);
  } catch (e) {}
  let positionSec = 0, durationSec = 0;
  try { positionSec = Math.floor(ytPlayer.getCurrentTime() || 0); durationSec = Math.floor(ytPlayer.getDuration() || 0); } catch (e) {}
  const base = appState.currentRoadLimitKmh || 0;
  return {
    videoId: track ? track.id : '',
    title: track ? track.title : '',
    thumb: track ? track.thumb : '',
    context: appState.mediaContext,
    isPlaying: isPlayingNow(),
    progress,
    index: appState.currentIndex,
    queueLength: appState.queue.length,
    positionSec,
    durationSec,
    liked: !!(track && appState.likedTracks[track.id]),
    destination: activeDestination ? activeDestination.q : '',
    navEta: activeDestination && activeDestination.eta ? activeDestination.eta : '',
    navInfo: activeDestination && activeDestination.info ? activeDestination.info : '',
    telemetry: {
      speedKmh: Math.round(appState.currentSpeedKmh || 0),
      limitKmh: Math.round(base),
      road: String(appState.currentRoadName || '').slice(0, 120),
      overspeed: !!document.getElementById('speedLimitSign')?.classList.contains('overspeed-sign-active'),
      moving: (appState.currentSpeedKmh || 0) >= 3
    }
  };
}

// მანქანა: ტელეფონიდან მოსული ბრძანების შესრულება
function handleRemoteCommand(cmd) {
  const payload = cmd.payload || {};
  switch (cmd.type) {
    case 'PLAY_PAUSE': togglePlayPause(); break;
    case 'PLAY': if (!isPlayingNow()) togglePlayPause(); break;
    case 'PAUSE': if (isPlayingNow()) togglePlayPause(); break;
    case 'NEXT': playNext(); break;
    case 'PREV': playPrevious(); break;
    case 'STOP': stopPlayback(); break;
    case 'SEEK':
      if (payload.seconds !== undefined) seekToSeconds(payload.seconds);
      else seekAudioBar(Number(payload.percent) || 0);
      break;
    case 'PLAY_TRACK': {
      // ტელეფონმა აირჩია სიმღერა/ვიდეო → იგივე ირთვება მანქანაში, იმავე წამიდან
      const list = (payload.queue || []).map(sanitizeTrack);
      if (!list.length) return;
      appState.mediaContext = payload.context === 'music' ? 'music' : 'youtube';
      appState.queue = list;
      playTrackAtIndex(Number(payload.index) || 0, Number(payload.positionSec) || 0, payload.play !== false);
      break;
    }
    case 'NAVIGATE': navigateToQuery(payload.q, payload.lat, payload.lon); break;
    case 'CLEAR_ROUTE': clearRoute(); break;
    case 'LIKE': toggleLikeCurrentTrack(); break;
    case 'SEARCH': {
      const inp = document.getElementById('globalSearchInput');
      if (inp && payload.q) { inp.value = payload.q; handleGlobalSearch(); }
      break;
    }
    default: return;
  }
  showToast(`📲 ტელეფონი: ${cmd.type}`);
}

// მანქანა: ოთახის რეგისტრაცია სერვერზე (კოდი + საერთო Mail), იდემპოტენტურია
function ensureCarPairing() {
  if (!window.TM || appState.remoteMode === 'mobile' || currentRole() === 'phone') return;
  const email = normalizeEmail(appState.sharedSyncEmail || appState.googleUser?.email || '');
  const code = getOrCreatePairCode();
  if (!code) return;
  TM.pair.startCar({
    code,
    email: email.includes('@') ? email : '',
    onRegistered: () => renderPairQrUI(code),   // QR-ში ჩაჯდება სერვერისგან მიღებული key
    onEmail: (mail) => {                        // ტელეფონი QR-ით დაუკავშირდა → მისი Google Mail ვრცელდება მანქანაზეც
      appState.sharedSyncEmail = mail;
      appState.mailCodeVerified = true;
      saveGoogleSession();
      syncSharedEmailUI();
    },
    getState: getCarPlaybackState,
    onCommand: handleRemoteCommand,
    getSettings: () => pickSynced(appState.settings),
    onSettings: applyRemoteSettings,
    onVehicle: function (v) { if (typeof pairVehicleReceived === 'function') pairVehicleReceived(v); },
    onPeers: (n) => {
      const had = appState.remotePeers > 0;
      appState.remotePeers = n;
      if (n > 0 && !had) showToast('📲 ტელეფონი დაკავშირდა');
      if (n === 0 && had) showToast('📴 ტელეფონი გამოითიშა');
      if ((n > 0 && !appState.mailCodeVerified) || (n === 0 && had && appState.mailCodeVerified)) {
        appState.mailCodeVerified = n > 0;
        saveGoogleSession();
        syncSharedEmailUI();
      }
      updatePeersBadge();
    },
    onConflict: () => regeneratePairCode()
  }).catch(() => {});
}

// ტელეფონი: მანქანასთან დაკავშირება
function renderRemoteNowPlaying(state, carOnline) {
  const el = document.getElementById('remoteNowPlaying');
  if (!el) return;
  el.classList.remove('hidden');
  el.textContent = !carOnline
    ? '⚠️ მანქანა ამჟამად ოფლაინია'
    : (state && state.title ? `${state.isPlaying ? '▶' : '⏸'} ${state.title}` : 'მანქანაზე არაფერი უკრავს');
}

async function joinCarAsController(code, key = '') {
  if (!window.TM) { showToast('⚠️ core.js ვერ ჩაიტვირთა'); return false; }
  const email = normalizeEmail(appState.sharedSyncEmail || appState.googleUser?.email || '');
  if (!key && (!email || !email.includes('@'))) { showToast('⚠️ ჯერ შეინახე საერთო Mail ან დაასკანერე QR'); return false; }
  try {
    const joined = await TM.pair.join(code, email.includes('@') ? email : '', {
      key,
      onState: (st, online) => { appState.carState = st; appState.carOnline = online; renderRemoteNowPlaying(st, online); if (typeof renderPhoneStatus === 'function') renderPhoneStatus(); },
      onSettings: applyRemoteSettings,
      onLost: () => {
        appState.mailCodeVerified = false;
        saveGoogleSession();
        syncSharedEmailUI();
        showToast('🔌 მანქანასთან კავშირი დაიკარგა');
      }
    });
    appState.pairCode = code;
    appState.mailCodeVerified = true;
    if (joined && joined.email && !appState.sharedSyncEmail) appState.sharedSyncEmail = joined.email;
    saveGoogleSession();
    syncSharedEmailUI();
    if (typeof renderPhoneStatus === 'function') renderPhoneStatus();
    showToast(`✅ დაუკავშირდი მანქანას (${code})`);
    if (typeof phoneFlushShare === 'function') setTimeout(phoneFlushShare, 600);
    return true;
  } catch (err) {
    showToast(err.status === 403 ? '❌ კოდი ან Mail არ ემთხვევა'
      : err.status === 429 ? '⏳ ძალიან ბევრი მცდელობა, სცადე მოგვიანებით'
      : '⚠️ სერვერთან კავშირი ვერ მოხერხდა');
    return false;
  }
}

// Remote ტაბის ღილაკები: ტელეფონის რეჟიმში ბრძანება მანქანაზე იგზავნება, სხვა შემთხვევაში ლოკალურად სრულდება
function remoteCmd(type, payload) {
  if (window.TM && TM.pair.role() === 'controller') {
    TM.pair.send(type, payload).catch((err) => showToast('⚠️ ' + (err.message || 'ბრძანება ვერ გაიგზავნა')));
    return;
  }
  const local = { PLAY_PAUSE: togglePlayPause, NEXT: playNext, PREV: playPrevious }[type];
  if (local) local();
}

function normalizePairInput(raw) {
  const cleaned = (raw || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) return '';
  if (/^\d{4}$/.test(cleaned)) return `TM-${cleaned}`;
  return cleaned;
}

function applyManualPairCode(rawCode) {
  const inputEl = document.getElementById('manualPairCodeInput');
  const candidate = normalizePairInput(typeof rawCode === 'string' ? rawCode : inputEl?.value);
  if (!candidate || candidate.length < 3) {
    showToast('⚠️ შეიყვანე სწორი კოდი');
    return;
  }
  appState.pairCode = candidate;
  try { localStorage.setItem('teslamedia_pair_code_v1', candidate); } catch (e) {}
  if (inputEl) inputEl.value = candidate;
  renderPairQrUI(candidate);
  showToast(`✅ კოდი შენახულია: ${candidate}`);
  if (appState.remoteMode === 'mobile') joinCarAsController(candidate);
}

// QR-იდან კოდი და საიდუმლო key: { code, key }
function parseScannedPairing(rawVal) {
  const text = (rawVal || '').trim();
  if (!text) return { code: '', key: '' };
  try {
    const u = new URL(text);
    const qp = u.searchParams.get('pair');
    if (qp) return { code: normalizePairInput(qp), key: /^[a-f0-9]{24}$/.test(u.searchParams.get('k') || '') ? u.searchParams.get('k') : '' };
  } catch (e) {}
  const match = text.match(/TM-\d{3,6}/i);
  return { code: match ? match[0].toUpperCase() : normalizePairInput(text), key: '' };
}

function extractPairCodeFromScannedValue(rawVal) {
  return parseScannedPairing(rawVal).code;
}

function updatePeersBadge() {
  const el = document.getElementById('carPeersBadge');
  if (!el) return;
  el.textContent = appState.remotePeers > 0 ? `📱 ტელეფონი დაკავშირებულია (${appState.remotePeers})` : '📱 ტელეფონი არ არის დაკავშირებული';
  el.className = appState.remotePeers > 0
    ? 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-600/20 text-emerald-300 border border-emerald-500/40'
    : 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-zinc-800 text-zinc-400';
}

async function decodeQrFromVideoFrame(video, canvas, barcodeDetector) {
  if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) return '';
  if (barcodeDetector) {
    try {
      const codes = await barcodeDetector.detect(video);
      if (codes && codes.length > 0 && codes[0].rawValue) return codes[0].rawValue;
    } catch (err) {}
  }
  if (typeof window.jsQR === 'function' && canvas) {
    try {
      const maxDim = 640;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      const w = Math.max(1, Math.round(video.videoWidth * scale));
      const h = Math.max(1, Math.round(video.videoHeight * scale));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(video, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        const res = window.jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'attemptBoth' });
        if (res && res.data) return res.data;
      }
    } catch (err) {}
  }
  return '';
}

async function startQrScanner() {
  const box = document.getElementById('qrScannerBox');
  const video = document.getElementById('qrScannerVideo');
  const canvas = document.getElementById('qrScannerCanvas');
  const statusEl = document.getElementById('qrScannerStatus');
  const startBtn = document.getElementById('startQrScanBtn');
  const stopBtn = document.getElementById('stopQrScanBtn');

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast('⚠️ კამერა მიუწვდომელია — შეიყვანე კოდი ხელით');
    return;
  }

  try {
    stopQrScanner();
    qrScanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    video.srcObject = qrScanStream;
    await video.play();
    if (box) box.classList.remove('hidden');
    if (startBtn) startBtn.classList.add('hidden');
    if (stopBtn) stopBtn.classList.remove('hidden');
    if (statusEl) statusEl.textContent = 'კამერა ჩართულია — მიუშვირე QR კოდს...';

    const barcodeDetector = ('BarcodeDetector' in window) ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
    let lastTick = 0;
    const tick = async (now = 0) => {
      if (!qrScanStream) return;
      if (now - lastTick >= 140) {
        lastTick = now;
        const raw = await decodeQrFromVideoFrame(video, canvas, barcodeDetector);
        if (raw) {
          const code = extractPairCodeFromScannedValue(raw);
          if (code) {
            stopQrScanner();
            applyManualPairCode(code);
            return;
          }
        }
      }
      qrScanRafId = requestAnimationFrame(tick);
    };
    qrScanRafId = requestAnimationFrame(tick);
  } catch (e) {
    showToast('⚠️ კამერა ვერ ჩაირთო — შეიყვანე კოდი ხელით');
  }
}

function stopQrScanner() {
  if (qrScanRafId) { cancelAnimationFrame(qrScanRafId); qrScanRafId = null; }
  if (qrScanStream) { qrScanStream.getTracks().forEach(t => t.stop()); qrScanStream = null; }
  const video = document.getElementById('qrScannerVideo');
  if (video) video.srcObject = null;
  document.getElementById('qrScannerBox')?.classList.add('hidden');
  document.getElementById('startQrScanBtn')?.classList.remove('hidden');
  document.getElementById('stopQrScanBtn')?.classList.add('hidden');
}
