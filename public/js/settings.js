/* პარამეტრები: შენახვა/ჩატვირთვა + VELORIS TPMS/ბატარეა/MCU + სინქრონი */
function openSettingsModal() { document.getElementById('settingsModal')?.classList.remove('hidden'); applyUiRole(); }
function closeSettingsModal() { document.getElementById('settingsModal')?.classList.add('hidden'); }

function readSettingsForm() {
  const s = appState.settings;
  const el = (id) => document.getElementById(id);
  if (!el('setSpeedUnit')) return;
  s.toleranceType = el('setToleranceType')?.value || 'kmh';
  s.toleranceValue = Math.min(100, Math.max(0, Number(el('setToleranceValue')?.value) || 0));
  s.speedUnit = el('setSpeedUnit')?.value || 'kmh';
  s.autoNext = !!el('setAutoNext')?.checked;
  s.pipSize = el('setPipSize')?.value || '300px';
  s.brightness = Number(el('setBrightness')?.value) || 100;
  s.swipeSensitivity = Math.min(200, Math.max(20, Number(el('setSwipeSensitivity')?.value) || 70));
  s.autoDriveSpeedKmh = Math.min(100, Math.max(5, Number(el('setAutoDriveSpeed')?.value) || 20));
  s.driveNever = !!el('setDriveNever')?.checked;
  s.autoplayOnOpen = !!el('setAutoplayOnOpen')?.checked;
  s.driveAudioOnly = !!el('setDriveAudioOnly')?.checked;
  s.navCursor = el('setNavCursor')?.value || 'arrow';
  s.navZoom = Math.min(19, Math.max(13, Number(el('setNavZoom')?.value) || 17));
  s.apiKey = (el('setApiKey')?.value || '').trim();
  // VELORIS ახალი პარამეტრები
  s.minTireBar = Math.min(3.5, Math.max(1.5, Number(el('setMinTireBar')?.value) || 2.5));
  s.lowBattThreshold = Math.min(40, Math.max(5, Number(el('setLowBattThreshold')?.value) || 20));
  s.alertRotateSec = Math.min(10, Math.max(2.5, Number(el('setAlertRotateSec')?.value) || 4.5));
  s.tpmsOnlyOnError = el('setTpmsOnlyOnError') ? !!el('setTpmsOnlyOnError').checked : true;
  s.mcuOverride = el('setMcuOverride')?.value || 'auto';
  try { localStorage.setItem('veloris_mcu_override', s.mcuOverride); } catch (e) {}
}

function onDriveNeverChange(cb) {
  if (cb.checked) showToast('⚠️ მოძრაობისას ვიდეოს ყურება სახიფათოა — გამოიყენეთ საკუთარი პასუხისმგებლობით');
  saveAppSettings();
}

function fillSettingsForm() {
  const s = appState.settings;
  const set = (id, v, prop = 'value') => { const e = document.getElementById(id); if (e) e[prop] = v; };
  set('setToleranceType', s.toleranceType);
  set('setToleranceValue', s.toleranceValue);
  set('setSpeedUnit', s.speedUnit);
  set('setAutoNext', s.autoNext, 'checked');
  set('setPipSize', s.pipSize);
  set('setBrightness', s.brightness);
  set('setSwipeSensitivity', s.swipeSensitivity);
  set('setAutoDriveSpeed', s.autoDriveSpeedKmh);
  set('setDriveNever', !!s.driveNever, 'checked');
  set('setAutoplayOnOpen', s.autoplayOnOpen, 'checked');
  set('setDriveAudioOnly', s.driveAudioOnly, 'checked');
  set('setNavCursor', s.navCursor || 'arrow');
  set('setNavZoom', s.navZoom || 17);
  set('setApiKey', s.apiKey || '');
  set('setMinTireBar', s.minTireBar || 2.5);
  set('setLowBattThreshold', s.lowBattThreshold || 20);
  set('setAlertRotateSec', s.alertRotateSec || 4.5);
  set('setTpmsOnlyOnError', s.tpmsOnlyOnError !== false, 'checked');
  set('setMcuOverride', s.mcuOverride || 'auto');
}

function applySettingsEffects() {
  const s = appState.settings;
  const preview = document.getElementById('tolerancePreview');
  if (preview) preview.textContent = s.toleranceType === 'percent' ? `+${s.toleranceValue}%` : `+${s.toleranceValue} კმ/სთ`;
  const brightLabel = document.getElementById('brightnessValLabel');
  if (brightLabel) brightLabel.textContent = `${s.brightness}%`;
  const swipeLabel = document.getElementById('swipeSensLabel');
  if (swipeLabel) swipeLabel.textContent = s.swipeSensitivity;
  const minBarLbl = document.getElementById('minTireBarLabel');
  if (minBarLbl) minBarLbl.textContent = s.speedUnit === 'mph' ? `${Math.round((s.minTireBar || 2.5) * 14.5038)} PSI` : `${Number(s.minTireBar || 2.5).toFixed(1)} BAR`;
  const lowBattLbl = document.getElementById('lowBattLabel');
  if (lowBattLbl) lowBattLbl.textContent = `${s.lowBattThreshold || 20}%`;
  const rotLbl = document.getElementById('alertRotateLabel');
  if (rotLbl) rotLbl.textContent = `${s.alertRotateSec || 4.5} წმ`;

  const main = document.querySelector('main');
  if (main) main.style.filter = s.brightness === 100 ? '' : `brightness(${s.brightness}%)`;
  try { evaluateSpeedAndAlert(); } catch (e) {}
  try { if (typeof applyNavSettings === 'function') applyNavSettings(); } catch (e) {}
  try { if (typeof renderHomeVehicle === 'function' && window.vehicleLast) renderHomeVehicle(window.vehicleLast); } catch (e) {}
  try { if (window.VelorisCore) window.VelorisCore.applyHardware(); } catch (e) {}
  updatePlayerPresentation();
  if (typeof renderPhoneStatus === 'function') renderPhoneStatus();
}

function saveAppSettings() {
  if (!applyingRemoteSettings) readSettingsForm();
  try { localStorage.setItem('teslamedia_settings_v2', JSON.stringify(appState.settings)); } catch (e) {}
  applySettingsEffects();
  pushSyncedSettings();
}

function loadSavedSettings() {
  try {
    const raw = localStorage.getItem('teslamedia_settings_v2');
    if (raw) appState.settings = { ...appState.settings, ...JSON.parse(raw) };
  } catch (e) {}
  fillSettingsForm();
  applySettingsEffects();
}