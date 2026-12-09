// Single-Slot Auto-Rotating Diagnostics Engine + Conditional TPMS
window.VelorisDiagnostics = (function () {
  var state = {
    minBar: parseFloat(localStorage.getItem('veloris_min_bar') || '2.5'),
    lowBatt: parseInt(localStorage.getItem('veloris_low_batt') || '20', 10),
    rotateMs: parseInt(localStorage.getItem('veloris_rotate_ms') || '4500', 10),
    alerts: [],
    idx: 0,
    paused: false,
    progress: 0,
    timer: null
  };

  function evaluate(tele, onSlot, onTpms) {
    var list = [];
    var tpmsErr = false;

    if (tele.tiresBar) {
      var low = [];
      ['fl', 'fr', 'rl', 'rr'].forEach(function (k) {
        if (tele.tiresBar[k] < state.minBar) {
          tpmsErr = true;
          low.push(k.toUpperCase() + ' (' + tele.tiresBar[k].toFixed(1) + ' BAR)');
        }
      });
      if (low.length) {
        list.push({ severity: 'danger', icon: '🛞', title: 'დაბალი წნევა: ' + low.join(', '), desc: 'დაყენებული მინ. ზღვარი: ' + state.minBar.toFixed(1) + ' BAR' });
      }
    }

    if (typeof tele.batteryPct === 'number' && tele.batteryPct <= state.lowBatt) {
      list.push({
        severity: 'amber', icon: '⚡',
        title: 'დაბალი ბატარეა: ' + tele.batteryPct + '% (' + (tele.rangeKm || 0) + ' კმ)',
        desc: 'გნებავთ მოვძებნო უახლოესი სწრაფი დამტენი Google Maps-ზე?',
        action: 'FIND_CHARGER'
      });
    }

    if (tele.trunkOpen) {
      list.push({ severity: 'amber', icon: '🚪', title: 'უკანა საბარგული ღიაა', desc: 'გადაამოწმეთ მოძრაობის დაწყებამდე.' });
    }

    state.alerts = list;
    if (state.idx >= list.length) state.idx = 0;
    state.progress = 0;
    if (onTpms) onTpms(tpmsErr, tele.tiresBar, state.minBar);
    render(onSlot);

    clearInterval(state.timer);
    if (list.length > 1) {
      var tick = 100;
      state.timer = setInterval(function () {
        if (state.paused) return;
        state.progress += (tick / state.rotateMs) * 100;
        var bar = document.getElementById('alert-progress-bar');
        if (bar) bar.style.width = Math.min(100, state.progress) + '%';
        if (state.progress >= 100) {
          state.progress = 0;
          state.idx = (state.idx + 1) % state.alerts.length;
          render(onSlot);
        }
      }, tick);
    }
  }

  function render(onSlot) {
    if (onSlot) onSlot(state.alerts[state.idx] || null, state.idx, state.alerts.length, state.alerts);
  }

  return {
    evaluate: evaluate,
    setPaused: function (v) { state.paused = v; },
    setMinBar: function (v) { state.minBar = parseFloat(v); localStorage.setItem('veloris_min_bar', v); },
    setLowBatt: function (v) { state.lowBatt = parseInt(v, 10); localStorage.setItem('veloris_low_batt', v); },
    setRotateMs: function (ms) { state.rotateMs = parseInt(ms, 10); localStorage.setItem('veloris_rotate_ms', ms); },
    getSettings: function () { return { minBar: state.minBar, lowBatt: state.lowBatt, rotateMs: state.rotateMs }; },
    getAlerts: function () { return state.alerts; }
  };
})();