/* მოწყობილობის როლი (მანქანა/ტელეფონი), პარამეტრების სინქრონი, მინი-პლეერის სვაიპი, მანქანის მხარის ბრძანებები (ნავიგაცია). */

// ეს პარამეტრები ერთნაირია მანქანასა და ტელეფონზე (pipSize/brightness/apiKey ლოკალურია)
const SYNCED_SETTING_KEYS = ['speedUnit', 'toleranceType', 'toleranceValue', 'autoNext', 'swipeSensitivity', 'driveAudioOnly', 'autoplayOnOpen', 'autoDriveSpeedKmh', 'driveNever'];
let applyingRemoteSettings = false;
let pushSettingsTimer = null;

function currentRole() {
  return (window.TM && TM.device.role()) || 'car';
}

function pickSynced(settings) {
  const out = {};
  SYNCED_SETTING_KEYS.forEach((k) => { if (settings[k] !== undefined) out[k] = settings[k]; });
  return out;
}

function pushSyncedSettings() {
  if (applyingRemoteSettings || !window.TM || !TM.pair.role()) return;
  clearTimeout(pushSettingsTimer);
  pushSettingsTimer = setTimeout(() => {
    TM.pair.pushSettings(pickSynced(appState.settings)).catch(() => {});
  }, 400);
}

function applyRemoteSettings(data) {
  if (!data) return;
  applyingRemoteSettings = true;
  try {
    SYNCED_SETTING_KEYS.forEach((k) => { if (data[k] !== undefined) appState.settings[k] = data[k]; });
    try { localStorage.setItem('teslamedia_settings_v2', JSON.stringify(appState.settings)); } catch (e) {}
    fillSettingsForm();
    applySettingsEffects();
    document.getElementById('syncSettingsNote')?.classList.remove('hidden');
    showToast('⚙️ პარამეტრები განახლდა (სინქრონი)');
  } finally {
    applyingRemoteSettings = false;
  }
}

// ───────────── UI რეჟიმი ─────────────
function applyUiRole() {
  const role = currentRole();
  document.body.classList.toggle('role-phone', role === 'phone');
  document.body.classList.toggle('role-car', role === 'car');
  const label = document.getElementById('uiModeLabel');
  if (label) {
    const m = TM.device.mode();
    label.textContent = m === 'auto' ? `ავტო (${role === 'phone' ? 'ტელეფონი' : 'მანქანა'})` : (m === 'phone' ? 'ტელეფონი' : 'მანქანა');
  }
  return role;
}

function cycleUiMode() {
  const order = ['auto', 'car', 'phone'];
  const next = order[(order.indexOf(TM.device.mode()) + 1) % order.length];
  TM.device.setMode(next);
  showToast('🔁 ინტერფეისი იცვლება...');
  setTimeout(() => location.reload(), 500);
}

// ───────────── მინი-პლეერის სვაიპი ─────────────
// მარჯვნიდან მარცხნივ = შემდეგი, მარცხნიდან მარჯვნივ = წინა. მგრძნობელობა: settings.swipeSensitivity
function swipeThresholdPx() {
  const sens = Number(appState.settings.swipeSensitivity) || 70;
  return Math.max(25, Math.min(140, 140 - sens * 0.8));
}

function attachSwipe(el, hintEl) {
  if (!el || el._swipeBound) return;
  el._swipeBound = true;
  let sx = 0, sy = 0, active = false, dx = 0;
  const interactive = (t) => !!t.closest('button, input, select, a');
  el.addEventListener('pointerdown', (e) => {
    if (interactive(e.target)) return;
    active = true; sx = e.clientX; sy = e.clientY; dx = 0;
  });
  el.addEventListener('pointermove', (e) => {
    if (!active) return;
    dx = e.clientX - sx;
    if (Math.abs(e.clientY - sy) > Math.abs(dx) * 1.5) { active = false; if (hintEl) hintEl.classList.remove('show'); return; }
    if (hintEl && Math.abs(dx) > 12) {
      hintEl.textContent = dx < 0 ? '⏭' : '⏮';
      hintEl.classList.toggle('show', Math.abs(dx) >= swipeThresholdPx() * 0.6);
    }
  });
  const end = () => {
    if (!active) return;
    active = false;
    if (hintEl) hintEl.classList.remove('show');
    if (Math.abs(dx) >= swipeThresholdPx()) { if (dx < 0) playNext(); else playPrevious(); }
    dx = 0;
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', () => { active = false; if (hintEl) hintEl.classList.remove('show'); });
}

function initMiniSwipe() {
  attachSwipe(document.getElementById('slimMusicBar'), document.getElementById('slimSwipeHint'));
  attachSwipe(document.getElementById('pipOverlayBar'), null);
}
