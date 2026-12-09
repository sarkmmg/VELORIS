/* VELORIS ჭკვიანი შეცდომების დაფა (1-სლოტიანი კარუსელი), Auto-Resize & Scrollable ფანჯარა და პირობითი SVG TPMS */
(function (global) {
  'use strict';

  var alerts = [];
  var activeIdx = 0;
  var paused = false;
  var progress = 0;
  var timer = null;
  var manualTpmsOpen = false;

  function esc(s) {
    return typeof global.escHtml === 'function' ? global.escHtml(s) : String(s || '').replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function getSettings() {
    var s = (global.appState && global.appState.settings) || {};
    return {
      minBar: Number(s.minTireBar) || 2.5,
      tpmsOnlyOnError: s.tpmsOnlyOnError !== false,
      lowBatt: Number(s.lowBattThreshold) || 20,
      rotateMs: Math.max(2500, (Number(s.alertRotateSec) || 4.5) * 1000),
      mph: s.speedUnit === 'mph'
    };
  }

  function fmtTire(bar, mph) {
    if (bar === null || bar === undefined) return '--';
    return mph ? Math.round(bar * 14.5038) + ' PSI' : bar.toFixed(1) + ' BAR';
  }

  function buildTpmsSvgHtml(tires, minBar, mph) {
    var low = function (k) { return tires[k] !== null && tires[k] !== undefined && tires[k] < minBar; };
    var col = function (k) { return low(k) ? '#EF4444' : '#10B981'; };
    return '<div class="v-tpms-box">' +
      '<div class="flex items-center justify-between mb-2">' +
        '<span class="text-[11px] font-bold text-zinc-300">🛞 საბურავების წნევა (მინ. ' + fmtTire(minBar, mph) + ')</span>' +
        '<span class="text-[10px] font-bold ' + ((low('fl')||low('fr')||low('rl')||low('rr')) ? 'text-red-400' : 'text-emerald-400') + '">' + ((low('fl')||low('fr')||low('rl')||low('rr')) ? '⚠️ დაბალი წნევა' : '✓ ნორმა') + '</span>' +
      '</div>' +
      '<div class="v-tpms-grid">' +
        '<div class="v-tpms-col">' +
          '<div class="v-tire-pill ' + (low('fl') ? 'low' : '') + '"><div class="lbl">წინა მარცხ.</div><div class="val">' + fmtTire(tires.fl, mph) + '</div></div>' +
          '<div class="v-tire-pill ' + (low('rl') ? 'low' : '') + '"><div class="lbl">უკანა მარცხ.</div><div class="val">' + fmtTire(tires.rl, mph) + '</div></div>' +
        '</div>' +
        '<svg viewBox="0 0 110 170" class="w-full h-32 mx-auto" fill="none">' +
          '<rect x="28" y="16" width="54" height="138" rx="20" fill="#111827" stroke="#475569" stroke-width="2"/>' +
          '<path d="M35 48 C37 36, 73 36, 75 48 L70 70 L40 70 Z" fill="#1E293B" stroke="#00D1FF" stroke-opacity="0.5"/>' +
          '<rect x="39" y="74" width="32" height="40" rx="6" fill="#0B1120" stroke="#334155"/>' +
          '<rect x="8" y="34" width="14" height="34" rx="5" fill="' + col('fl') + '" fill-opacity="0.35" stroke="' + col('fl') + '" stroke-width="2"/>' +
          '<rect x="88" y="34" width="14" height="34" rx="5" fill="' + col('fr') + '" fill-opacity="0.35" stroke="' + col('fr') + '" stroke-width="2"/>' +
          '<rect x="8" y="104" width="14" height="34" rx="5" fill="' + col('rl') + '" fill-opacity="0.35" stroke="' + col('rl') + '" stroke-width="2"/>' +
          '<rect x="88" y="104" width="14" height="34" rx="5" fill="' + col('rr') + '" fill-opacity="0.35" stroke="' + col('rr') + '" stroke-width="2"/>' +
        '</svg>' +
        '<div class="v-tpms-col">' +
          '<div class="v-tire-pill ' + (low('fr') ? 'low' : '') + '"><div class="lbl">წინა მარჯვ.</div><div class="val">' + fmtTire(tires.fr, mph) + '</div></div>' +
          '<div class="v-tire-pill ' + (low('rr') ? 'low' : '') + '"><div class="lbl">უკანა მარჯვ.</div><div class="val">' + fmtTire(tires.rr, mph) + '</div></div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function findNearestChargerAction() {
    closeModal();
    if (typeof global.switchTab === 'function') global.switchTab('home');
    if (typeof global.toggleChargers === 'function') {
      if (typeof global.navChargersOn !== 'undefined' && !global.navChargersOn) global.toggleChargers();
      else if (typeof global.loadChargers === 'function') global.loadChargers();
    }
    if (typeof global.showToast === 'function') global.showToast('⚡ რუკაზე ჩაირთო უახლოესი დამტენი სადგურები!');
  }

  function renderSlot() {
    var box = document.getElementById('homeAlerts');
    if (!box) return;
    box.classList.remove('hidden');

    if (!alerts.length) {
      box.innerHTML = '<div class="v-ticker-slot v-ticker-ok"><span class="text-xs font-bold">🟢 ყველა სისტემა გამართულია</span><span class="text-[10px] opacity-75">0 შეცდომა</span></div>';
      return;
    }

    var a = alerts[activeIdx] || alerts[0];
    var cls = a.severity === 'amber' ? 'v-ticker-amber' : a.severity === 'cyan' ? 'v-ticker-cyan' : 'v-ticker-danger';
    var countTag = alerts.length > 1 ? '<span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/30 shrink-0">' + (activeIdx + 1) + ' / ' + alerts.length + ' ↗</span>' : '<span class="text-[10px] opacity-75 shrink-0">სრულად ↗</span>';
    var actionBtn = a.action === 'CHARGER'
      ? '<button type="button" onclick="event.stopPropagation(); VelorisDiagnostics.findCharger()" class="px-2.5 py-1 rounded-lg bg-amber-400 text-zinc-950 text-[11px] font-extrabold shrink-0">📍 დამტენი</button>'
      : '';

    box.innerHTML =
      '<div class="v-ticker-slot ' + cls + '" onclick="VelorisDiagnostics.openModal()" onmouseenter="VelorisDiagnostics.setPaused(true)" onmouseleave="VelorisDiagnostics.setPaused(false)">' +
        '<div class="flex items-center gap-2 min-w-0">' +
          '<span class="text-base shrink-0">' + a.icon + '</span>' +
          '<span class="text-xs font-bold truncate">' + esc(a.text) + '</span>' +
        '</div>' +
        '<div class="flex items-center gap-1.5 shrink-0">' + actionBtn + countTag + '</div>' +
        (alerts.length > 1 ? '<div id="vTickerProg" class="v-ticker-prog" style="width:' + progress + '%"></div>' : '') +
      '</div>';
  }

  function startTimer() {
    clearInterval(timer);
    if (alerts.length <= 1) return;
    var cfg = getSettings();
    var step = 100;
    timer = setInterval(function () {
      if (paused) return;
      progress += (step / cfg.rotateMs) * 100;
      var bar = document.getElementById('vTickerProg');
      if (bar) bar.style.width = Math.min(100, progress) + '%';
      if (progress >= 100) {
        progress = 0;
        activeIdx = (activeIdx + 1) % alerts.length;
        renderSlot();
      }
    }, step);
  }

  function openModal() {
    if (!alerts.length) return;
    var m = document.getElementById('velorisAlertsModal');
    var list = document.getElementById('velorisAlertsList');
    var sub = document.getElementById('velorisAlertsSub');
    if (!m || !list) return;
    paused = true;
    if (sub) sub.textContent = 'სულ ' + alerts.length + ' აქტიური შეტყობინება';
    list.innerHTML = alerts.map(function (a, i) {
      var cls = a.severity === 'amber' ? 'v-ticker-amber' : a.severity === 'cyan' ? 'v-ticker-cyan' : 'v-ticker-danger';
      var btn = a.action === 'CHARGER'
        ? '<button type="button" onclick="VelorisDiagnostics.findCharger()" class="px-3 py-1.5 rounded-xl bg-amber-400 text-zinc-950 text-xs font-extrabold shrink-0">📍 უახლოესი დამტენი</button>'
        : '';
      return '<div class="rounded-2xl p-3.5 flex items-center justify-between gap-3 ' + cls + '">' +
        '<div class="flex items-center gap-2.5"><span class="text-lg">' + a.icon + '</span><div><div class="text-[10px] opacity-70 font-mono">#' + (i + 1) + '</div><div class="text-xs font-bold">' + esc(a.text) + '</div></div></div>' +
        btn +
      '</div>';
    }).join('');
    m.classList.remove('hidden');
  }

  function closeModal() {
    var m = document.getElementById('velorisAlertsModal');
    if (m) m.classList.add('hidden');
    paused = false;
  }

  function update(vehicle, computedAlerts) {
    var cfg = getSettings();
    alerts = computedAlerts || [];
    if (activeIdx >= alerts.length) activeIdx = 0;
    progress = 0;
    renderSlot();
    startTimer();

    // პირობითი TPMS ვიზუალიზაცია მთავარზე (მხოლოდ შეცდომისას, თუ სეთინგში ასეა)
    var tpmsSlot = document.getElementById('homeTpmsVisual');
    if (tpmsSlot && vehicle && vehicle.tires) {
      var hasLow = ['fl', 'fr', 'rl', 'rr'].some(function (k) {
        return vehicle.tires[k] !== null && vehicle.tires[k] !== undefined && vehicle.tires[k] < cfg.minBar;
      });
      var show = hasLow || !cfg.tpmsOnlyOnError || manualTpmsOpen;
      tpmsSlot.classList.toggle('hidden', !show);
      if (show) tpmsSlot.innerHTML = buildTpmsSvgHtml(vehicle.tires, cfg.minBar, cfg.mph);
    }

    // სრული TPMS შასი მანქანის გვერდზე (vehicle.html)
    var vehTpmsSlot = document.getElementById('vehTpmsVisual');
    if (vehTpmsSlot && vehicle && vehicle.tires) {
      vehTpmsSlot.innerHTML = buildTpmsSvgHtml(vehicle.tires, cfg.minBar, cfg.mph);
    }
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeModal();
  });

  global.VelorisDiagnostics = {
    update: update,
    openModal: openModal,
    closeModal: closeModal,
    setPaused: function (v) { paused = !!v; },
    findCharger: findNearestChargerAction,
    toggleManualTpms: function () {
      manualTpmsOpen = !manualTpmsOpen;
      if (typeof global.renderHomeVehicle === 'function' && global.vehicleLast) global.renderHomeVehicle(global.vehicleLast);
    }
  };
})(window);