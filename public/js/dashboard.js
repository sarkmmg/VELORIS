/* Home / Dashboard: GPS ტელემეტრია, გზის ლიმიტი, overspeed გაფრთხილება, Drive Mode, რუკა და ნავიგაცია. */

// ───────────── TELEMETRY (ტელემეტრია) ─────────────
// გზის ლიმიტის წამოღება Overpass API-დან (throttle: 12 წმ / ~65 მ)
async function fetchRoadSpeedLimit(lat, lon, force = false) {
  const now = Date.now();
  if (!force && now - appState.lastRoadFetchTime < 12000) return;

  if (!force && appState.lastRoadCoords) {
    const dLat = Math.abs(lat - appState.lastRoadCoords.lat);
    const dLon = Math.abs(lon - appState.lastRoadCoords.lon);
    if (dLat < 0.0006 && dLon < 0.0006) return;
  }

  appState.lastRoadFetchTime = now;
  appState.lastRoadCoords = { lat, lon };

  const query = `[out:json][timeout:6];way(around:35,${lat},${lon})["highway"];out tags 3;`;
  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: 'data=' + encodeURIComponent(query)
    });
    if (!res.ok) throw new Error('Overpass error');
    const data = await res.json();
    const ways = data.elements || [];

    let detectedLimit = null;
    let detectedRoadName = '';

    for (const w of ways) {
      const tags = w.tags || {};
      if (!detectedRoadName && (tags['name:ka'] || tags.name || tags.ref)) {
        detectedRoadName = tags['name:ka'] || tags.name || tags.ref;
      }
      if (tags.maxspeed) {
        const parsed = parseInt(tags.maxspeed, 10);
        if (!isNaN(parsed) && parsed > 0) {
          detectedLimit = String(tags.maxspeed).includes('mph') ? Math.round(parsed * 1.60934) : parsed;
          break;
        }
      }
    }

    // maxspeed არ არის მითითებული → ვარაუდი გზის ტიპის მიხედვით
    if (!detectedLimit && ways.length > 0) {
      const hw = (ways[0].tags && ways[0].tags.highway) || '';
      if (hw === 'motorway') detectedLimit = 110;
      else if (hw === 'trunk') detectedLimit = 90;
      else if (hw === 'primary' || hw === 'secondary') detectedLimit = 60;
      else if (hw === 'tertiary' || hw === 'unclassified') detectedLimit = 50;
      else if (hw === 'residential') detectedLimit = 40;
      else if (hw === 'living_street') detectedLimit = 20;
      else detectedLimit = 60;
    }

    if (detectedLimit) appState.currentRoadLimitKmh = detectedLimit;
    if (detectedRoadName) {
      appState.currentRoadName = detectedRoadName;
      const nameEl = document.getElementById('roadNameDisplay');
      if (nameEl) nameEl.textContent = detectedRoadName;
    }

    evaluateSpeedAndAlert();
  } catch (e) {}
}

// ლიმიტი + დაშვება (კმ/სთ ან %)
function getEffectiveLimitKmh() {
  const base = appState.currentRoadLimitKmh || 60;
  const val = Number(appState.settings.toleranceValue) || 0;
  if (appState.settings.toleranceType === 'percent') {
    return base + (base * val) / 100;
  }
  return base + val;
}

function evaluateSpeedAndAlert() {
  if (!document.getElementById('speedLimitSign')) return; // ტელეფონის ინტერფეისზე HUD არ არსებობს
  const isMph = appState.settings.speedUnit === 'mph';
  const baseLimitKmh = appState.currentRoadLimitKmh || 60;
  const effectiveLimitKmh = getEffectiveLimitKmh();

  const displayLimit = isMph ? Math.round(baseLimitKmh * 0.621371) : baseLimitKmh;
  document.getElementById('speedLimitSign').textContent = displayLimit;
  document.getElementById('speedUnitLabel').textContent = isMph ? 'MPH' : 'KM/H';

  const tolVal = Number(appState.settings.toleranceValue) || 0;
  const tolBadge = document.getElementById('toleranceBadge');
  if (appState.settings.toleranceType === 'percent') {
    tolBadge.textContent = `+${tolVal}%`;
  } else {
    const dispTol = isMph ? Math.round(tolVal * 0.621371) : tolVal;
    tolBadge.textContent = `+${dispTol}`;
  }

  // ტესტ-რეჟიმში სიჩქარე ხელოვნურად ლიმიტს +12-ით აღემატება
  const activeKmh = appState.overspeedTestActive
    ? Math.round(effectiveLimitKmh + 12)
    : appState.currentSpeedKmh;

  const displaySpeed = isMph ? Math.round(activeKmh * 0.621371) : activeKmh;
  document.getElementById('speedValue').textContent = displaySpeed;
  const hs = document.getElementById('hdrSpeed');
  if (hs) { hs.textContent = displaySpeed; document.getElementById('hdrSpeedUnit').textContent = isMph ? 'mph' : 'km/h'; document.getElementById('hdrSpeedBox').classList.toggle('hdr-speed-over', activeKmh > effectiveLimitKmh); }

  const isOverspeed = activeKmh > effectiveLimitKmh;
  document.getElementById('speedLimitSign').classList.toggle('overspeed-sign-active', isOverspeed);
  document.getElementById('telemetryHudCard').classList.toggle('overspeed-hud-active', isOverspeed);
  document.getElementById('speedValue').classList.toggle('overspeed-number-active', isOverspeed);
  document.getElementById('overspeedWarningText').classList.toggle('hidden', !isOverspeed);
  document.getElementById('overspeedEdgeGlow').classList.toggle('active', isOverspeed);

  // Drive Mode: ხელით ჩართული ან ავტომატურად ≥ 20 კმ/სთ-ზე
  const driveAt = Number(appState.settings.autoDriveSpeedKmh) || 20;
  const shouldDriveMode = appState.driveModeManual || activeKmh >= driveAt;
  document.body.classList.toggle('drive-mode', shouldDriveMode);

  // მოძრაობისას ვიდეო იმალება (Tesla ბლოკავს/იჭედება), ხმა გრძელდება მინი-ბარიდან
  const audioActive = !!appState.settings.driveAudioOnly && !appState.settings.driveNever && activeKmh >= driveAt;
  if (audioActive !== appState.driveAudioActive) {
    appState.driveAudioActive = audioActive;
    updatePlayerPresentation();
  }
}

function toggleDriveMode() {
  appState.driveModeManual = !appState.driveModeManual;
  const btn = document.getElementById('driveModeToggleBtn');
  btn.className = appState.driveModeManual
    ? 'px-2.5 py-1.5 rounded-xl bg-emerald-600/25 border border-emerald-400 text-emerald-300 text-xs font-bold transition'
    : 'px-2.5 py-1.5 rounded-xl bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs font-bold hover:bg-zinc-700 transition';
  evaluateSpeedAndAlert();
  showToast(appState.driveModeManual ? '🛡️ Drive Mode ჩართულია' : '🛡️ Drive Mode ავტომატურზეა');
}

function toggleOverspeedTest() {
  appState.overspeedTestActive = !appState.overspeedTestActive;
  const btn = document.getElementById('testOverspeedBtn');
  if (btn) {
    btn.textContent = appState.overspeedTestActive ? '⏹ ტესტის გათიშვა' : '🚨 ტესტი ჩართვა';
    btn.className = appState.overspeedTestActive
      ? 'px-3 py-1.5 rounded-xl bg-red-600 text-xs font-bold text-white transition'
      : 'px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-red-600 text-xs font-bold text-white transition';
  }
  evaluateSpeedAndAlert();
}

function initGpsTelemetry() {
  if (!('geolocation' in navigator)) {
    document.getElementById('gpsAccuracyText').textContent = 'GPS არ არის მხარდაჭერილი';
    return;
  }
  appState.gpsWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      const { speed, heading, accuracy, latitude, longitude } = pos.coords;
      const kmh = speed !== null && speed >= 0 ? Math.round(speed * 3.6) : 0;
      appState.currentSpeedKmh = kmh;
      if (kmh > appState.maxSpeedKmh) appState.maxSpeedKmh = kmh;

      const isMph = appState.settings.speedUnit === 'mph';
      const displayMax = isMph ? Math.round(appState.maxSpeedKmh * 0.621371) : appState.maxSpeedKmh;
      document.getElementById('speedUnitLabel').textContent = isMph ? 'MPH' : 'KM/H';
      document.getElementById('maxSpeedValue').innerHTML = `${displayMax} <span class="text-xs font-normal text-zinc-400">${isMph ? 'mph' : 'კმ/სთ'}</span>`;
      document.getElementById('gpsAccuracyText').textContent = `GPS სიზუსტე: ±${Math.round(accuracy)} მ`;

      if (heading !== null && !isNaN(heading)) {
        const dirs = ['ჩრდ (N)', 'ჩრდ-აღმ (NE)', 'აღმ (E)', 'სამხ-აღმ (SE)', 'სამხ (S)', 'სამხ-დას (SW)', 'დას (W)', 'ჩრდ-დას (NW)'];
        document.getElementById('headingValue').textContent = dirs[Math.round(heading / 45) % 8];
      }

      window._lastCoords = { lat: latitude, lon: longitude };

      if (typeof navOnPosition === 'function') navOnPosition(latitude, longitude, heading);
      if (typeof tripOnPosition === 'function') tripOnPosition(latitude, longitude, appState.currentSpeedKmh || 0);
      if (typeof cloudOnPosition === 'function') cloudOnPosition(latitude, longitude, speed !== null && speed >= 0 ? speed * 3.6 : 0, heading, pos.timestamp);

      fetchRoadSpeedLimit(latitude, longitude);
      evaluateSpeedAndAlert();
    },
    () => {
      document.getElementById('gpsAccuracyText').textContent = 'GPS ლოკაციის ნებართვა საჭიროა';
    },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
  );
}

function toggleGpsTracking() {
  const btn = document.getElementById('gpsToggleBtn');
  if (appState.gpsWatchId !== null) {
    navigator.geolocation.clearWatch(appState.gpsWatchId);
    appState.gpsWatchId = null;
    btn.textContent = '○ GPS';
    btn.className = 'px-3 py-1.5 rounded-xl bg-zinc-800 border border-zinc-700 text-zinc-400 text-xs font-bold';
  } else {
    initGpsTelemetry();
    btn.textContent = '● GPS';
    btn.className = 'px-3 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-400 text-xs font-bold';
  }
}

function resetMaxSpeed() {
  appState.maxSpeedKmh = 0;
  document.getElementById('maxSpeedValue').innerHTML = `0 <span class="text-xs font-normal text-zinc-400">${appState.settings.speedUnit === 'mph' ? 'mph' : 'კმ/სთ'}</span>`;
  showToast('მაქსიმალური სიჩქარე განულდა');
}

function startHudClock() {
  const update = () => {
    const now = new Date();
    document.getElementById('hudClockValue').textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  };
  update();
  setInterval(update, 10000);
}
