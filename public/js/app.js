/* აპლიკაციის საწყისი წერტილი: view-ების ჩატვირთვა, ტაბების გადართვა, ინიციალიზაცია, Service Worker. იტვირთება ბოლოს. */

function switchTab(tabName) {
  appState.activeTab = tabName;
  ['home', 'youtube', 'music', 'tv', 'phone', 'vehicle', 'remote'].forEach((t) => {
    const view = document.getElementById(`view-${t}`);
    if (view) view.classList.toggle('hidden', t !== tabName);

    const btn = document.getElementById(`tab-${t}`);
    if (btn) {
      btn.classList.toggle('active', t === tabName);
      btn.classList.toggle('synced', t === 'remote' && !!appState.mailCodeVerified);
    }
  });

  if (tabName !== 'remote') stopQrScanner();
  if (tabName === 'home' && smoothMap) {
    setTimeout(() => smoothMap.invalidateSize(), 150);
  }
  if (tabName === 'phone') renderPhoneStatus();
  setTimeout(() => { if (typeof hydrateVisiblePlaylistCards === 'function') hydrateVisiblePlaylistCards(); }, 250);
  if (tabName === 'vehicle') refreshVehicle(false);
  if (tabName === 'music') {
    refreshMusicShelves(false);
  }
  if (tabName === 'youtube' && !appState.ytItems.length) {
    loadYouTubeFeed(appState.ytCurrentQuery || 'ყველა');
  }

  updatePlayerPresentation();
  ensureStaticMusicBarFixed();
}

// ───────────── VIEW-ების ჩატვირთვა ─────────────
// index.html-ში <div data-include="views/xxx.html"> ჩანაცვლდება ფაილის შიგთავსით.
async function loadViews() {
  const role = (window.TM && TM.device.role()) || 'car';
  const slots = [...document.querySelectorAll('[data-include]')];
  await Promise.all(slots.map(async (slot) => {
    const url = slot.getAttribute('data-include');
    const only = slot.getAttribute('data-role');
    if (only && only !== role) { slot.remove(); return; }   // ტელეფონზე მანქანის ხედები არ იტვირთება და პირიქით
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      slot.outerHTML = await res.text();
    } catch (err) {
      console.error('[views] ვერ ჩაიტვირთა:', url, err);
      slot.textContent = `⚠️ ${url} ვერ ჩაიტვირთა`;
    }
  }));
}

// ფანჯრები (პარამეტრები, ანგარიში, QR) იხურება ცარელ (გამუქებულ) ადგილას დაჭერითაც, არა მხოლოდ X-ით
function initOutsideClose() {
  const modals = { settingsModal: 'closeSettingsModal', accountModal: 'closeAccountModal', pairQrModal: 'closePairQrModal', favModal: 'closeFavModal', favManageModal: 'closeFavManage', notifModal: 'closeNotifModal', tripsModal: 'closeTripsModal', vehicleModal: 'closeVehicleModal', leaderModal: 'closeLeaderModal', runModal: 'closeRunModal', consentModal: 'closeConsentModal', socialModal: 'closeSocialModal' };
  let downOn = null;
  document.addEventListener('pointerdown', (e) => { downOn = e.target; }, true);
  document.addEventListener('click', (e) => {
    const el = e.target;
    if (!el || !el.id || !modals[el.id] || downOn !== el) return;   // დაჭერაც და აშვებაც გარე ფონზე უნდა მოხდეს
    if (typeof window[modals[el.id]] === 'function') window[modals[el.id]]();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (typeof isKeyboardOpen === 'function' && isKeyboardOpen()) { closeKeyboard(); return; }
    Object.values(modals).forEach((fn) => { try { window[fn](); } catch (err) {} });
  });
}

function loadYouTubeIframeApi() {
  if (document.getElementById('yt-iframe-api')) return;
  const s = document.createElement('script');
  s.id = 'yt-iframe-api';
  s.src = 'https://www.youtube.com/iframe_api';
  s.async = true;
  document.head.appendChild(s);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

function initApp() {
  const role = applyUiRole();
  loadSavedSettings();
  loadTasteData();
  loadHistory();
  loadCachedGoogleTaste();
  loadGoogleSession();
  ensureDeviceIdentity();
  applyGoogleAccountUI();
  setRemoteMode('browser');

  const code = getOrCreatePairCode();
  appState.pairCode = code;
  renderPairQrUI(code);
  syncSharedEmailUI();

  if (role === 'phone') {
    // ტელეფონი = კონტროლერი: პლეერი/რუკა/GPS არ ირთვება, ყველაფერი მანქანას იმართება
    try { initGoogleOAuth(); } catch (e) {}
    setRemoteMode('mobile');
    switchTab('phone');
    switchPhonePane('connect');
    initPhoneController();
  } else {
    startHudClock();
    initKeyboardEvents();
    renderTvChannels();
    buildPersonalContainers();
    buildMusicVerticalShelves();
    loadYouTubeFeed('ყველა');
    loadGoogleTaste();

    try { initSmoothDigitalMap(); } catch (e) { console.error(e); }
    initNav();
    try { initGpsTelemetry(); } catch (e) {}
    try { initGoogleOAuth(); } catch (e) {}
    switchTab('home');
    ensureStaticMusicBarFixed();
    initMiniSwipe();
    initVehicle();
    initYtInfiniteScroll();
    try { initExtras(); } catch (e) { console.error(e); }
    try { if (typeof cloudStart === 'function') cloudStart(); } catch (e) { console.error(e); }
    try { if (typeof socialStart === 'function') socialStart(); } catch (e) { console.error(e); }
    keepScreenAwake();

    // YouTube iframe API ბოლოს იტვირთება, რომ onYouTubeIframeAPIReady უკვე განსაზღვრული იყოს
    loadYouTubeIframeApi();
  }
  initOutsideClose();
  registerServiceWorker();

  window.__appReady = true;
  document.dispatchEvent(new CustomEvent('app:ready'));
}

// deferred სკრიპტები DOMContentLoaded-მდე სრულდება, ამიტომ აქ ყველა ფუნქცია უკვე არსებობს
document.addEventListener('DOMContentLoaded', async () => {
  await loadViews();
  initApp();
});
