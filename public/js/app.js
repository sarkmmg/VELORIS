// VELORIS OS v2.0 Main In-Car SPA Controller
window.VelorisUI = {
  toast: function (msg) {
    var el = document.getElementById('v-toast');
    if (!el) return;
    el.innerText = msg;
    el.style.display = 'block';
    clearTimeout(window._vt);
    window._vt = setTimeout(function () { el.style.display = 'none'; }, 3200);
  }
};

(async function () {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(function () {});
  }

  var currentGear = 'P';
  var currentTelemetry = null;
  var activePairCode = null;
  var lastCmdTs = 0;

  // 1. Apply 3-Tier MCU Detection
  var mcuInfo = window.VelorisMCU.apply({ model: 'model_3', year: 2022 });
  var mcuBadge = document.getElementById('mcu-badge');
  if (mcuBadge) mcuBadge.innerText = mcuInfo.mcu.toUpperCase();

  // 2. Load Public Config & Init Google Maps
  var cfg = await fetch('/api/config').then(function (r) { return r.json(); }).catch(function () { return {}; });
  window.VelorisMaps.init(cfg.googleMapsApiKey, 'veloris-map');

  // 3. Create Car Pairing Session (Generates Code for Mobile Scanner)
  var pairRes = await window.VelorisBridge.createCarSession(null);
  if (pairRes && pairRes.session) {
    activePairCode = pairRes.session.code;
    var codeEl = document.getElementById('car-pair-code');
    if (codeEl) codeEl.innerText = activePairCode;
  }

  // 4. Diagnostics & Conditional TPMS Renderers
  function renderAlertSlot(alertObj, idx, total) {
    var slot = document.getElementById('alert-slot');
    if (!slot) return;
    if (!alertObj) {
      slot.className = 'v-alert-slot v-alert-ok';
      slot.innerHTML = '<span>🟢 ყველა სისტემა გამართულია</span><span style="font-size:11px;opacity:.7">0 Alerts</span>';
      return;
    }
    slot.className = 'v-alert-slot ' + (alertObj.severity === 'danger' ? 'v-alert-danger' : 'v-alert-amber');
    var actionBtn = alertObj.action === 'FIND_CHARGER'
      ? '<button class="v-btn v-btn-cyan" onclick="event.stopPropagation(); VelorisMaps.findNearestCharger()">📍 უახლოესი დამტენი</button>'
      : '';
    slot.innerHTML = '<div><strong>' + alertObj.icon + ' ' + alertObj.title + '</strong><div style="font-size:12px;opacity:.8">' + alertObj.desc + '</div></div>' +
                     '<div style="display:flex;align-items:center;gap:10px;">' + actionBtn + '<span style="font-size:12px;font-weight:700">' + (idx + 1) + ' / ' + total + ' ↗</span></div>' +
                     (total > 1 ? '<div id="alert-progress-bar" class="v-alert-progress" style="width:0%"></div>' : '');
  }

  function renderTpms(show, tires, minBar) {
    var box = document.getElementById('tpms-panel');
    if (!box) return;
    box.style.display = show ? 'block' : 'none';
    if (!show || !tires) return;
    box.innerHTML = '<div style="font-size:12px;font-weight:700;color:var(--crimson);margin-bottom:8px;">🛞 TPMS გაფრთხილება (&lt; ' + minBar.toFixed(1) + ' BAR)</div>' +
      '<div class="tpms-grid">' +
      ['fl', 'fr', 'rl', 'rr'].map(function (k) {
        var isLow = tires[k] < minBar;
        return '<div class="tpms-tire ' + (isLow ? 'low' : '') + '"><div style="font-size:10px;color:var(--text-muted)">' + k.toUpperCase() + '</div><div style="font-size:18px;font-weight:700">' + tires[k].toFixed(1) + ' BAR</div></div>';
      }).join('') + '</div>';
  }

  async function refreshTelemetry() {
    var res = await window.VelorisBridge.fetchTelemetry(activePairCode || 'DEFAULT');
    if (!res || !res.telemetry) return;
    currentTelemetry = res.telemetry;
    currentGear = currentTelemetry.gear || 'P';
    document.getElementById('kpi-speed').innerText = currentTelemetry.speedKmh + ' კმ/სთ';
    document.getElementById('kpi-batt').innerText = currentTelemetry.batteryPct + '%';
    window.VelorisDiagnostics.evaluate(currentTelemetry, renderAlertSlot, renderTpms);
  }

  await refreshTelemetry();

  // 5. Load Music, TV & Cloud Lists
  var tracksRes = await fetch('/api/youtube/playlist').then(function (r) { return r.json(); }).catch(function () { return { tracks: [] }; });
  var tvRes = await fetch('/api/tv/channels').then(function (r) { return r.json(); }).catch(function () { return { channels: [] }; });
  var cloudRes = await fetch('/api/cloud/files').then(function (r) { return r.json(); }).catch(function () { return { files: [] }; });

  var mediaListEl = document.getElementById('media-quick-list');
  if (mediaListEl) {
    mediaListEl.innerHTML = tracksRes.tracks.map(function (t) {
      return '<button class="v-btn" style="text-align:left;" onclick="VelorisPlayer.playYouTube(\'' + t.id + '\', \'' + t.title.replace(/'/g, '') + '\', \'' + currentGear + '\')">▶ ' + t.title + '</button>';
    }).join('');
  }

  var tvListEl = document.getElementById('tv-list');
  if (tvListEl) {
    tvListEl.innerHTML = tvRes.channels.map(function (c) {
      return '<div class="v-kpi" style="display:flex;justify-content:space-between;align-items:center;"><div><strong>📺 ' + c.name + '</strong><div style="font-size:11px;color:var(--text-muted)">' + c.category + '</div></div><a class="v-btn v-btn-cyan" href="' + c.url + '" target="_blank" rel="noopener">გახსნა</a></div>';
    }).join('');
  }

  var cloudListEl = document.getElementById('cloud-list');
  if (cloudListEl) {
    cloudListEl.innerHTML = cloudRes.files.map(function (f) {
      return '<div class="v-kpi"><strong>☁️ ' + f.name + '</strong><div style="font-size:11px;color:var(--text-muted)">' + f.folder + ' • ' + f.sizeMb + ' MB</div></div>';
    }).join('');
  }

  // 6. Poll Pair Status for Bidirectional Google Auto-Sync & Mobile Commands
  setInterval(async function () {
    if (!activePairCode) return;
    var st = await window.VelorisBridge.getPairStatus(activePairCode).catch(function () { return null; });
    if (!st || !st.session) return;
    if (st.session.status === 'paired') {
      var pStatus = document.getElementById('car-pair-status');
      if (pStatus && pStatus.dataset.done !== '1') {
        pStatus.dataset.done = '1';
        pStatus.innerText = st.session.syncedEmail
          ? '🔗 დაკავშირდა + Google Auto-Sync: ' + st.session.syncedEmail
          : '🔗 მობილური დაკავშირებულია';
        window.VelorisUI.toast(pStatus.innerText);
      }
    }
    if (st.session.lastCommand && st.session.lastCommand.ts > lastCmdTs) {
      lastCmdTs = st.session.lastCommand.ts;
      var cmd = st.session.lastCommand;
      if (cmd.type === 'YOUTUBE') window.VelorisPlayer.playYouTube(cmd.payload, 'მობილურიდან გაგზავნილი', currentGear);
      if (cmd.type === 'MAPLINK') window.VelorisMaps.focusLocation(cmd.payload.lat, cmd.payload.lng, cmd.payload.label);
    }
  }, 2500);

  // 7. View Switcher, Modal & Settings Helpers
  window.switchView = function (viewId, btn) {
    ['maps', 'media', 'tv', 'cloud', 'settings'].forEach(function (id) {
      var el = document.getElementById('view-' + id);
      if (el) el.style.display = (id === viewId) ? 'flex' : 'none';
    });
    document.querySelectorAll('.v-dock button').forEach(function (b) { b.classList.remove('active'); });
    if (btn) btn.classList.add('active');
  };

  window.openTeslaFullscreen = function () {
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(function () {
        location.href = 'https://www.youtube.com/redirect?q=' + encodeURIComponent(location.href);
      });
    }
  };

  window.openAlertsModal = function () {
    var list = window.VelorisDiagnostics.getAlerts();
    if (!list.length) return;
    window.VelorisDiagnostics.setPaused(true);
    document.getElementById('modal-body').innerHTML = list.map(function (a) {
      return '<div class="v-kpi"><strong>' + a.icon + ' ' + a.title + '</strong><div style="font-size:12px;color:var(--text-muted);margin-top:4px;">' + a.desc + '</div></div>';
    }).join('');
    document.getElementById('alerts-modal').classList.add('open');
  };

  window.closeAlertsModal = function () {
    document.getElementById('alerts-modal').classList.remove('open');
    window.VelorisDiagnostics.setPaused(false);
  };

  window.updateMinPressure = function (val) {
    window.VelorisDiagnostics.setMinBar(val);
    document.getElementById('lbl-min-bar').innerText = parseFloat(val).toFixed(1) + ' BAR';
    if (currentTelemetry) window.VelorisDiagnostics.evaluate(currentTelemetry, renderAlertSlot, renderTpms);
  };

  window.simulateLowAlerts = function () {
    currentTelemetry = {
      ...currentTelemetry,
      batteryPct: 15, rangeKm: 68, trunkOpen: true,
      tiresBar: { fl: 2.9, fr: 2.9, rl: 2.8, rr: 2.0 }
    };
    document.getElementById('kpi-batt').innerText = '15%';
    window.VelorisDiagnostics.evaluate(currentTelemetry, renderAlertSlot, renderTpms);
    window.VelorisUI.toast('🚨 ჩაირთო 3 შეცდომის სიმულაცია');
  };
})();