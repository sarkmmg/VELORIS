// 3-Tier MCU Detector: Settings Override -> WebGL GPU -> Model/Year Fallback
(function (global) {
  'use strict';
  var KEY = 'veloris_mcu_override';

  function detectHardware() {
    try {
      var ua = navigator.userAgent || '';
      if (/QtCarBrowser/i.test(ua)) return { mcu: 'mcu1', source: 'ua_qt', confidence: 'high' };
      var c = document.createElement('canvas');
      var gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (gl) {
        var dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          var r = (gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '').toLowerCase();
          if (r.indexOf('tegra') !== -1 || r.indexOf('nvidia') !== -1) return { mcu: 'mcu1', source: 'webgl', confidence: 'high' };
          if (r.indexOf('amd') !== -1 || r.indexOf('radeon') !== -1) return { mcu: 'mcu3', source: 'webgl', confidence: 'high' };
          if (r.indexOf('intel') !== -1) return { mcu: 'mcu2', source: 'webgl', confidence: 'medium' };
        }
      }
    } catch (e) {
      return { mcu: 'mcu1', source: 'webgl_err', confidence: 'low' };
    }
    return null;
  }

  function detectByModelYear(model, year) {
    var m = (model || '').toLowerCase();
    var y = parseInt(year, 10) || 0;
    if (m === 'cybertruck') return { mcu: 'mcu3', source: 'model_year' };
    if (m === 'model_s' || m === 'model_x') {
      if (y > 0 && y < 2018) return { mcu: 'mcu1', source: 'model_year' };
      if (y >= 2018 && y <= 2020) return { mcu: 'mcu2', source: 'model_year' };
      if (y >= 2021) return { mcu: 'mcu3', source: 'model_year' };
    }
    if (m === 'model_3' || m === 'model_y') {
      return y >= 2022 ? { mcu: 'mcu3', source: 'model_year' } : { mcu: 'mcu2', source: 'model_year' };
    }
    return { mcu: 'mcu2', source: 'default' };
  }

  function resolve(meta) {
    var manual = localStorage.getItem(KEY) || 'auto';
    var isPortrait = window.innerHeight > window.innerWidth && window.innerWidth >= 600;
    if (meta && (meta.model === 'model_s' || meta.model === 'model_x') && (meta.year || 9999) < 2021) {
      isPortrait = true;
    }
    if (manual !== 'auto') return { mcu: manual, source: 'manual', isPortrait: isPortrait };
    var hw = detectHardware();
    var res = (hw && hw.confidence === 'high') ? hw : detectByModelYear(meta && meta.model, meta && meta.year);
    res.isPortrait = isPortrait;
    return res;
  }

  function apply(meta) {
    var info = resolve(meta);
    document.documentElement.setAttribute('data-mcu', info.mcu);
    document.documentElement.setAttribute('data-screen-layout', info.isPortrait ? 'portrait-tesla' : 'landscape-tesla');
    if (info.mcu === 'mcu1' && location.pathname.indexOf('lite.html') === -1 && location.pathname.indexOf('mobile.html') === -1) {
      location.href = '/lite.html';
    }
    return info;
  }

  function setOverride(val) {
    localStorage.setItem(KEY, val);
    return apply(global.VELORIS_VEHICLE_META || {});
  }

  global.VelorisMCU = { resolve: resolve, apply: apply, setOverride: setOverride };
})(window);