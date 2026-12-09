/* მანქანის პანელი: Firebase RTDB, Teslemetry და Android BLE + VELORIS 1-სლოტიანი შეცდომების დაფა და TPMS */
const VEHICLE_POLL_MS = 20000;
const VEHICLE_STALE_MIN = 15;
let vehicleTimer = null, vehicleDemo = false, vehicleLast = null;

function num(v) { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; }
function pick(obj, keys) { for (const k of keys) { if (obj && obj[k] !== undefined && obj[k] !== null) return obj[k]; } return null; }
function boolPick(obj, keys) { const v = pick(obj, keys); return v === true || v === 1 || v === 'true'; }

function normalizeAlerts(a) {
  if (!a) return [];
  const list = Array.isArray(a) ? a : (typeof a === 'object' ? Object.values(a) : [a]);
  return list.map((x) => (typeof x === 'string' ? x : (x && (x.text || x.message || x.name)) || '')).map((x) => String(x).trim()).filter(Boolean).slice(0, 12);
}

function normalizeVehicle(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const ch = raw.charging || raw.charge || {};
  const tires = raw.tires || raw.tpms || {};
  const rangeMi = num(pick(raw, ['rangeMi', 'range_mi', 'batteryRangeMi']));
  const rangeKm = num(pick(raw, ['rangeKm', 'range_km', 'range', 'batteryRange'])) ?? (rangeMi !== null ? rangeMi * 1.609344 : null);
  const odoMi = num(pick(raw, ['odometerMi', 'odometer_mi']));
  const odoKm = num(pick(raw, ['odometerKm', 'odometer_km', 'odometer'])) ?? (odoMi !== null ? odoMi * 1.609344 : null);
  const tire = (k, alt) => num(pick(tires, [k, alt])) ?? num(pick(raw, [`tire_${k}`, `tpms_${k}`]));
  let updated = num(pick(raw, ['updatedAt', 'updated_at', 'timestamp', 'ts']));
  if (updated !== null && updated < 1e12) updated *= 1000;
  return {
    battery: num(pick(raw, ['battery', 'batteryLevel', 'battery_level', 'soc'])),
    rangeKm, odometerKm: odoKm,
    gear: String(pick(raw, ['gear', 'shiftState', 'shift_state']) || '').trim().toUpperCase(),
    charging: {
      state: String(pick(ch, ['state', 'status']) || pick(raw, ['chargingState', 'charging_state']) || ''),
      powerKw: num(pick(ch, ['powerKw', 'power', 'charger_power'])),
      minutesToFull: num(pick(ch, ['minutesToFull', 'minutes_to_full', 'minutes_to_full_charge'])),
      limit: num(pick(ch, ['limit', 'chargeLimit', 'charge_limit_soc']))
    },
    insideTemp: num(pick(raw, ['insideTemp', 'inside_temp', 'cabinTemp'])),
    outsideTemp: num(pick(raw, ['outsideTemp', 'outside_temp'])),
    locked: pick(raw, ['locked', 'isLocked']),
    sentry: pick(raw, ['sentry', 'sentryMode', 'sentry_mode']),
    frunkOpen: boolPick(raw, ['frunkOpen', 'frunk_open', 'ft']),
    trunkOpen: boolPick(raw, ['trunkOpen', 'trunk_open', 'rt']),
    chargePortOpen: boolPick(raw, ['chargePortOpen', 'charge_port_open', 'chargePortDoorOpen']),
    tires: { fl: tire('fl', 'front_left'), fr: tire('fr', 'front_right'), rl: tire('rl', 'rear_left'), rr: tire('rr', 'rear_right') },
    software: String(pick(raw, ['software', 'softwareVersion', 'car_version']) || ''),
    washerLow: boolPick(raw, ['washerFluidLow', 'washer_fluid_low', 'washerLow']),
    alerts: normalizeAlerts(pick(raw, ['alerts', 'errors', 'warnings'])),
    updatedAt: updated
  };
}

function demoVehicle() {
  return normalizeVehicle({
    battery: 18, rangeKm: 82, odometerKm: 12450, gear: 'D',
    charging: { state: 'Disconnected', powerKw: 0, minutesToFull: 0, limit: 80 },
    insideTemp: 21, outsideTemp: 5, locked: true, sentry: false,
    frunkOpen: false, trunkOpen: true, chargePortOpen: false, washerLow: true,
    tires: { fl: 2.9, fr: 2.9, rl: 2.8, rr: 2.1 }, software: '2026.8.2', updatedAt: Date.now()
  });
}

function teslemetryOn() { return !!String(appState.settings.teslemetryToken || '').trim(); }
function pairVehicleReceived(v) {
  try { appState.pairVehicle = normalizeVehicle(v); appState.pairVehicleAt = Date.now(); } catch (e) { return; }
  if (typeof refreshVehicle === 'function') refreshVehicle(false);
}
function pairVehicleOn() { return !!appState.pairVehicle && Date.now() - (appState.pairVehicleAt || 0) < 15 * 60 * 1000; }
function serverTelOn() { return typeof cloudSigned === 'function' && cloudSigned(); }
function vehicleSourceOn() { return teslemetryOn() || !!vehicleUrl() || serverTelOn() || pairVehicleOn(); }

function vehicleUrl() {
  const base = String(appState.settings.firebaseUrl || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[\w.-]+\.(firebaseio\.com|firebasedatabase\.app)$/i.test(base)) return '';
  const path = String(appState.settings.firebasePath || 'telemetry').replace(/^\/+|\/+$/g, '').replace(/[^\w\-/]/g, '');
  return `${base}/${path || 'telemetry'}.json`;
}

async function fetchVehicleData() {
  if (vehicleDemo) return { data: demoVehicle(), error: '' };
  if (pairVehicleOn() && !teslemetryOn()) return { data: appState.pairVehicle, error: '' };
  if (navigator.onLine === false && vehicleSourceOn()) return { data: null, error: 'offline' };
  if (teslemetryOn()) {
    try {
      const vin = String(appState.settings.teslemetryVin || '').trim();
      const res = await fetch(`/api/tesla/data${vin ? `?vin=${encodeURIComponent(vin)}` : ''}`, { cache: 'no-store', headers: { 'x-tesla-token': appState.settings.teslemetryToken } });
      const j = await res.json().catch(() => ({}));
      if (j.ok && j.data) return { data: normalizeVehicle(j.data), error: '' };
      return { data: null, error: j.error === 'bad_token' ? 'tokenbad' : j.error === 'asleep' ? 'asleep' : j.error === 'no_vehicle' ? 'novehicle' : 'tmhttp' };
    } catch (e) { return { data: null, error: 'network' }; }
  }
  const url = vehicleUrl();
  if (!url && serverTelOn()) {
    const vin = String(appState.settings.teslemetryVin || (appState.settings.vehicleInfo && appState.settings.vehicleInfo.vin) || '').trim().toUpperCase();
    const r = await cloudFetch(`/api/tesla/data${/^[A-HJ-NPR-Z0-9]{17}$/.test(vin) ? `?vin=${vin}` : ''}`);
    if (r.ok && r.data) return { data: normalizeVehicle(r.data), error: '' };
    if (r.status === 401) return { data: null, error: 'tokenbad' };
    return { data: null, error: r.status === 0 ? 'network' : r.error === 'no_vehicle' ? 'novehicle' : 'empty' };
  }
  if (!url) return { data: null, error: 'setup' };
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (res.status === 401 || res.status === 403) return { data: null, error: 'denied' };
    if (!res.ok) return { data: null, error: 'http' };
    const raw = await res.json();
    if (!raw) return { data: null, error: 'empty' };
    return { data: normalizeVehicle(raw), error: '' };
  } catch (e) { return { data: null, error: 'network' }; }
}

const VEH_ERRORS = {
  setup: 'ჩაწერე Firebase-ის მისამართი', offline: 'ინტერნეტ კავშირი არ არის',
  denied: 'Firebase-ის წაკითხვა დაბლოკილია', http: 'Firebase შეცდომა',
  empty: 'მონაცემები ცარიელია', network: 'კავშირი ვერ დამყარდა',
  tokenbad: 'Teslemetry ტოკენი არასწორია', asleep: 'მანქანა ძილშია',
  novehicle: 'მანქანა ვერ მოიძებნა', tmhttp: 'Teslemetry შეცდომა'
};

function setText(id, v) { const e = document.getElementById(id); if (e) e.textContent = v; }
const TIRE_NAMES = { fl: 'წინა მარცხენა', fr: 'წინა მარჯვენა', rl: 'უკანა მარცხენა', rr: 'უკანა მარჯვენა' };

function vehicleAlerts(v) {
  if (!v) return [];
  const out = [];
  const minBar = Number(appState.settings.minTireBar) || 2.5;
  const lowBatt = Number(appState.settings.lowBattThreshold) || 20;

  // Drive (D) რეჟიმის შემოწმება: თუ gear === 'D' ან (gear არ მოდის და სიჩქარე >= 3 კმ/სთ / Drive ჩართულია)
  const inDrive = v.gear ? v.gear === 'D' : (appState.currentSpeedKmh >= 3 || appState.driveModeManual);
  if (inDrive) {
    if (v.frunkOpen) out.push({ icon: '🚘', severity: 'danger', text: 'წინა საბარგული (Frunk) ღიაა!' });
    if (v.trunkOpen) out.push({ icon: '🚪', severity: 'danger', text: 'უკანა საბარგული (Trunk) ღიაა!' });
    if (v.chargePortOpen) out.push({ icon: '🔌', severity: 'amber', text: 'დამტენის პორტი ღიაა!' });
  }

  Object.keys(TIRE_NAMES).forEach((k) => {
    const x = v.tires[k];
    if (x !== null && x < minBar) {
      out.push({
        icon: '🛞', severity: 'danger',
        text: `საბურავი დაშვებულია: ${TIRE_NAMES[k]} — ${appState.settings.speedUnit === 'mph' ? `${(x * 14.5038).toFixed(0)} psi` : `${x.toFixed(1)} bar`}`
      });
    }
  });
  if (v.battery !== null && v.battery <= lowBatt) {
    out.push({ icon: '⚡', severity: 'amber', action: 'CHARGER', text: `ბატარეა დაბალია: ${Math.round(v.battery)}% — მოვძებნო უახლოესი დამტენი?` });
  }
  if (v.washerLow) out.push({ icon: '💧', severity: 'cyan', text: 'შუშის ამოსარეცხი სითხე იკლებს' });
  v.alerts.forEach((t) => out.push({ icon: '⚠️', severity: 'danger', text: t }));
  return out;
}

function renderHomeVehicle(v) {
  if (!document.getElementById('homeVeh')) return;
  const mph = appState.settings.speedUnit === 'mph';
  const chip = document.getElementById('homeVehChip');
  const dash = '--';
  if (!v) {
    setText('homeBatt', dash); setText('homeRange', dash); setText('homeOut', dash); setText('homeIn', dash); setText('homeOdo', dash);
    const bar = document.getElementById('homeBattBar'); if (bar) bar.style.width = '0%';
    document.getElementById('homeCharging')?.classList.add('hidden');
    if (window.VelorisDiagnostics) window.VelorisDiagnostics.update(null, []);
    if (chip) { chip.textContent = vehicleSourceOn() ? 'მონაცემები ვერ მივიღე' : 'დააკავშირე მანქანა →'; chip.className = 'px-2 py-0.5 rounded-lg text-[10px] font-bold bg-zinc-800 text-zinc-400'; }
    return;
  }
  const dist = (km) => (km === null ? dash : Math.round(mph ? km * 0.621371 : km));
  const batt = v.battery === null ? null : Math.max(0, Math.min(100, v.battery));
  setText('homeBatt', batt === null ? dash : Math.round(batt));
  setText('homeRange', dist(v.rangeKm));
  setText('homeRangeUnit', mph ? 'მილი' : 'კმ');
  const bar = document.getElementById('homeBattBar');
  if (bar) {
    bar.style.width = `${batt || 0}%`;
    bar.className = `absolute inset-y-0 left-0 rounded-full transition-all duration-700 ${batt !== null && batt <= 15 ? 'bg-red-500' : batt !== null && batt <= 30 ? 'bg-amber-400' : 'bg-emerald-500'}`;
  }
  const deg = (t) => (t === null ? dash : `${Math.round(t)}°`);
  setText('homeOut', deg(v.outsideTemp)); setText('homeIn', deg(v.insideTemp));
  setText('homeOdo', v.odometerKm === null ? dash : `${dist(v.odometerKm).toLocaleString('ka-GE')}`);
  const ch = document.getElementById('homeCharging');
  const st = v.charging.state.toLowerCase();
  const active = /charg/.test(st) && !/disconn|stopp|complete/.test(st);
  if (ch) {
    ch.classList.toggle('hidden', !active);
    if (active) ch.textContent = `⚡ იტენება${v.charging.powerKw ? ` · ${v.charging.powerKw} კვტ` : ''}${v.charging.minutesToFull ? ` · სრულამდე ${Math.floor(v.charging.minutesToFull / 60)} სთ ${Math.round(v.charging.minutesToFull % 60)} წთ` : ''}`;
  }
  const alerts = vehicleAlerts(v);
  if (typeof notifCarAlerts === 'function' && !vehicleDemo) notifCarAlerts(alerts);
  if (window.VelorisDiagnostics) window.VelorisDiagnostics.update(v, alerts);
  const ageMin = v.updatedAt ? Math.round((Date.now() - v.updatedAt) / 60000) : null;
  const stale = ageMin !== null && ageMin > VEHICLE_STALE_MIN;
  if (chip) {
    chip.textContent = vehicleDemo ? 'დემო' : (stale ? 'დაძველებულია' : '● ცოცხალი');
    chip.className = `px-2 py-0.5 rounded-lg text-[10px] font-bold ${vehicleDemo || stale ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'}`;
  }
}

function renderVehicle(v, error) {
  renderHomeVehicle(v);
  const chip = document.getElementById('vehStatusChip');
  const grid = document.getElementById('vehGrid');
  const setup = document.getElementById('vehSetup');
  const configured = vehicleSourceOn() || vehicleDemo;
  setup?.classList.toggle('hidden', configured && !error);
  document.getElementById('vehDemoBanner')?.classList.toggle('hidden', !vehicleDemo);
  if (!v) {
    grid?.classList.add('hidden');
    if (chip) { chip.textContent = VEH_ERRORS[error] || 'არ არის დაკავშირებული'; chip.className = 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-red-500/15 text-red-300'; }
    if (error && error !== 'setup') setup?.classList.remove('hidden');
    return;
  }
  grid?.classList.remove('hidden');
  const mph = appState.settings.speedUnit === 'mph';
  const dist = (km) => (km === null ? '--' : Math.round(mph ? km * 0.621371 : km));
  const unit = mph ? 'მილი' : 'კმ';
  const batt = v.battery === null ? null : Math.max(0, Math.min(100, v.battery));
  setText('vehBattery', batt === null ? '--' : Math.round(batt));
  setText('vehRange', dist(v.rangeKm)); setText('vehRangeUnit', unit);
  const bar = document.getElementById('vehBatteryBar');
  if (bar) {
    bar.style.width = `${batt || 0}%`;
    bar.className = `absolute inset-y-0 left-0 rounded-full transition-all duration-700 ${batt !== null && batt <= 15 ? 'bg-red-500' : batt !== null && batt <= 30 ? 'bg-amber-400' : 'bg-emerald-500'}`;
  }
  const lim = document.getElementById('vehChargeLimit');
  if (lim) { const has = v.charging.limit !== null; lim.classList.toggle('hidden', !has); if (has) lim.style.left = `${v.charging.limit}%`; }
  const chBox = document.getElementById('vehCharging');
  const st = v.charging.state.toLowerCase();
  const active = /charg/.test(st) && !/disconn|stopp|complete/.test(st);
  if (chBox) {
    chBox.classList.toggle('hidden', !(active || v.charging.powerKw));
    const parts = [active ? '⚡ იტენება' : '🔌 დატენვა'];
    if (v.charging.powerKw) parts.push(`${v.charging.powerKw} კვტ`);
    if (v.charging.minutesToFull) parts.push(`სრულამდე ${Math.floor(v.charging.minutesToFull / 60)} სთ ${Math.round(v.charging.minutesToFull % 60)} წთ`);
    if (v.charging.limit) parts.push(`ლიმიტი ${v.charging.limit}%`);
    chBox.textContent = parts.join(' · ');
  }
  const deg = (t) => (t === null ? '--' : `${Math.round(t)}°C`);
  const yn = (b) => (b === null || b === undefined ? '--' : (b ? 'დიახ' : 'არა'));
  setText('vehInside', deg(v.insideTemp)); setText('vehOutside', deg(v.outsideTemp));
  setText('vehLocked', yn(v.locked)); setText('vehSentry', yn(v.sentry));
  setText('vehOdo', v.odometerKm === null ? '--' : `${dist(v.odometerKm).toLocaleString('ka-GE')} ${unit}`);
  setText('vehSoftware', v.software || '--');
  const tp = (x) => (x === null ? '--' : (mph ? `${(x * 14.5038).toFixed(0)} psi` : `${x.toFixed(1)} bar`));
  setText('vehTireFl', tp(v.tires.fl)); setText('vehTireFr', tp(v.tires.fr));
  setText('vehTireRl', tp(v.tires.rl)); setText('vehTireRr', tp(v.tires.rr));
  const ageMin = v.updatedAt ? Math.round((Date.now() - v.updatedAt) / 60000) : null;
  const stale = ageMin !== null && ageMin > VEHICLE_STALE_MIN;
  setText('vehUpdated', ageMin === null ? '' : `ბოლო განახლება: ${ageMin < 1 ? 'ახლახან' : `${ageMin} წთ წინ`}`);
  if (chip) {
    chip.textContent = vehicleDemo ? 'დემო' : (stale ? 'დაძველებულია' : '● ცოცხალი');
    chip.className = `px-2.5 py-1 rounded-lg text-[11px] font-bold ${vehicleDemo || stale ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'}`;
  }
  updateHeaderBattery(v);
}

function updateHeaderBattery(v) {
  const el = document.getElementById('headerBattery');
  if (!el) return;
  if (!v || v.battery === null) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.textContent = `🔋 ${Math.round(v.battery)}%`;
}

async function refreshVehicle(force = false) {
  const { data, error } = await fetchVehicleData();
  vehicleLast = data;
  renderVehicle(data, error);
  if (force && error && error !== 'setup') showToast(`⚠️ ${VEH_ERRORS[error] || 'შეცდომა'}`);
}

function startVehiclePolling() {
  clearInterval(vehicleTimer);
  vehicleTimer = setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (appState.activeTab === 'vehicle' || vehicleSourceOn() || vehicleDemo) refreshVehicle(false);
  }, VEHICLE_POLL_MS);
}

function saveVehicleSource() {
  appState.settings.firebaseUrl = document.getElementById('vehFbUrl')?.value.trim() || '';
  appState.settings.firebasePath = document.getElementById('vehFbPath')?.value.trim() || 'telemetry';
  vehicleDemo = false;
  try { localStorage.setItem('teslamedia_settings_v2', JSON.stringify(appState.settings)); } catch (e) {}
  fillSettingsForm();
  if (!vehicleUrl()) { showToast('⚠️ მისამართი უნდა იყოს https://…firebaseio.com ან …firebasedatabase.app'); return; }
  refreshVehicle(true);
}

function clearVehicleSource() {
  appState.settings.firebaseUrl = '';
  appState.settings.teslemetryToken = '';
  vehicleDemo = false;
  try { localStorage.setItem('teslamedia_settings_v2', JSON.stringify(appState.settings)); } catch (e) {}
  fillSettingsForm();
  updateHeaderBattery(null);
  renderVehicle(null, 'setup');
}

function saveTeslemetry() {
  const tok = (document.getElementById('vehTmToken')?.value || '').trim();
  const vin = (document.getElementById('vehTmVin')?.value || '').trim().toUpperCase();
  if (tok.length < 16) { showToast('⚠️ ჩასვი Teslemetry-ს ტოკენი'); return; }
  appState.settings.teslemetryToken = tok;
  appState.settings.teslemetryVin = vin;
  vehicleDemo = false;
  try { localStorage.setItem('teslamedia_settings_v2', JSON.stringify(appState.settings)); } catch (e) {}
  refreshVehicle(true);
}

function toggleVehicleDemo() { vehicleDemo = !vehicleDemo; refreshVehicle(false); }

function initVehicle() {
  const u = document.getElementById('vehFbUrl'); if (u) u.value = appState.settings.firebaseUrl || '';
  const p = document.getElementById('vehFbPath'); if (p) p.value = appState.settings.firebasePath || 'telemetry';
  startVehiclePolling();
  const tt = document.getElementById('vehTmToken'); if (tt) tt.value = appState.settings.teslemetryToken || '';
  const tv = document.getElementById('vehTmVin'); if (tv) tv.value = appState.settings.teslemetryVin || '';
  if (vehicleSourceOn()) refreshVehicle(false);
  else renderVehicle(null, 'setup');
}