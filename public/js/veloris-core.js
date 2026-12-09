/* VELORIS Core: 3-დონიანი MCU ამომცნობი (Settings -> WebGL -> მოდელი/წელი), Portrait/Landscape/Fullscreen ადაპტაცია და Google Auto-Sync */
(function (global) {
  'use strict';

  function detectHardwareMCU() {
    try {
      var ua = navigator.userAgent || '';
      if (/QtCarBrowser/i.test(ua)) return { mcu: 'mcu1', confidence: 'high', src: 'qt' };
      var c = document.createElement('canvas');
      var gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (gl) {
        var dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          var r = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '').toLowerCase();
          if (r.indexOf('tegra') !== -1 || r.indexOf('nvidia') !== -1) return { mcu: 'mcu1', confidence: 'high', src: 'webgl' };
          if (r.indexOf('amd') !== -1 || r.indexOf('radeon') !== -1 || r.indexOf('navi') !== -1) return { mcu: 'mcu3', confidence: 'high', src: 'webgl' };
          if (r.indexOf('intel') !== -1) return { mcu: 'mcu2', confidence: 'medium', src: 'webgl' };
        }
      }
    } catch (e) {
      return { mcu: 'mcu1', confidence: 'low', src: 'err' };
    }
    return null;
  }

  function detectModelYearMCU() {
    var info = (global.appState && global.appState.settings && global.appState.settings.vehicleInfo) || {};
    var model = String(info.model || '').toLowerCase();
    var year = parseInt(info.year, 10) || 0;
    if (model.indexOf('cyber') !== -1) return { mcu: 'mcu3', src: 'model_year' };
    if (model.indexOf('s') !== -1 || model.indexOf('x') !== -1) {
      if (year > 0 && year < 2018) return { mcu: 'mcu1', src: 'model_year' };
      if (year >= 2018 && year <= 2020) return { mcu: 'mcu2', src: 'model_year' };
      if (year >= 2021) return { mcu: 'mcu3', src: 'model_year' };
    }
    if (model.indexOf('3') !== -1 || model.indexOf('y') !== -1) {
      return year >= 2022 ? { mcu: 'mcu3', src: 'model_year' } : { mcu: 'mcu2', src: 'model_year' };
    }
    return { mcu: 'mcu2', src: 'default' };
  }

  function isLegacyPortrait() {
    if (window.innerHeight > window.innerWidth && window.innerWidth >= 600) return true;
    var info = (global.appState && global.appState.settings && global.appState.settings.vehicleInfo) || {};
    var m = String(info.model || '').toLowerCase();
    var y = parseInt(info.year, 10) || 9999;
    return (m.indexOf('s') !== -1 || m.indexOf('x') !== -1) && y < 2021;
  }

  function applyVelorisHardware() {
    var s = (global.appState && global.appState.settings) || {};
    var override = s.mcuOverride || localStorage.getItem('veloris_mcu_override') || 'auto';
    var res = override !== 'auto'
      ? { mcu: override, src: 'manual' }
      : (function () {
          var hw = detectHardwareMCU();
          return (hw && hw.confidence === 'high') ? hw : detectModelYearMCU();
        })();

    document.documentElement.setAttribute('data-mcu', res.mcu);
    document.documentElement.setAttribute('data-screen-layout', isLegacyPortrait() ? 'portrait-tesla' : 'landscape-tesla');
    document.body.classList.remove('mcu-1', 'mcu-2', 'mcu-3');
    document.body.classList.add(res.mcu.replace('mcu', 'mcu-'));

    var badge = document.getElementById('velorisMcuBadge');
    if (badge) badge.textContent = res.mcu.toUpperCase();

    // თუ MCU1 დაფიქსირდა მანქანის ბრაუზერში, შევთავაზოთ ან გადავიყვანოთ /lite.html-ზე
    var isCar = document.body.classList.contains('role-car');
    if (isCar && res.mcu === 'mcu1' && override === 'mcu1' && location.pathname.indexOf('lite.html') === -1) {
      location.href = '/lite.html';
    }
    return res;
  }

  // MCU2 & MCU3 Fullscreen (Park P)
  function openTeslaFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen && document.exitFullscreen();
      return;
    }
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(function () {
        // Tesla-ს ოფიციალური Fullscreen მექანიზმი Park რეჟიმში
        location.href = 'https://www.youtube.com/redirect?q=' + encodeURIComponent(location.href);
      });
    } else {
      location.href = 'https://www.youtube.com/redirect?q=' + encodeURIComponent(location.href);
    }
  }

  // Google ანგარიშის ორმხრივი ავტო-სინქრონიზაცია დაწყვილებისას (Car <-> Phone)
  function syncPairedGoogleEmail(emailFromPeer) {
    if (!emailFromPeer || !global.appState) return;
    var clean = String(emailFromPeer).trim().toLowerCase();
    if (!clean || clean.indexOf('@') === -1) return;
    var changed = false;
    if (!global.appState.sharedSyncEmail) {
      global.appState.sharedSyncEmail = clean;
      changed = true;
    }
    if (!global.appState.googleUser) {
      global.appState.googleUser = { email: clean, name: clean.split('@')[0], given_name: clean.split('@')[0], syncedByPair: true };
      changed = true;
    }
    if (changed) {
      if (typeof global.saveGoogleSession === 'function') global.saveGoogleSession();
      if (typeof global.applyGoogleAccountUI === 'function') global.applyGoogleAccountUI();
      if (typeof global.showToast === 'function') global.showToast('✨ Google ანგარიში ავტომატურად დასინქრონდა: ' + clean);
    }
  }

  window.addEventListener('resize', applyVelorisHardware);
  window.addEventListener('DOMContentLoaded', function () {
    setTimeout(applyVelorisHardware, 200);
  });

  global.VelorisCore = {
    applyHardware: applyVelorisHardware,
    openTeslaFullscreen: openTeslaFullscreen,
    syncPairedGoogleEmail: syncPairedGoogleEmail
  };
})(window);