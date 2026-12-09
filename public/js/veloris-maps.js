/* VELORIS Maps Override: Mapbox-ის ჩანაცვლება Tesla-ს სტილის Google Maps ფენით ისე, რომ nav.js და navplus.js 100%-ით შენარჩუნდეს */
(function (global) {
  'use strict';

  var GMAP_STYLES = [
    { id: 'dark',    name: 'Google Maps • ღამე (Tesla)', url: 'https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&hl=ka', dark: true },
    { id: 'traffic', name: 'Google Maps • საცობები',     url: 'https://mt{s}.google.com/vt/lyrs=m,traffic&x={x}&y={y}&z={z}&hl=ka', dark: true },
    { id: 'sat',     name: 'Google Maps • თანამგზავრი',   url: 'https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}&hl=ka', dark: false },
    { id: 'light',   name: 'Google Maps • დღე',           url: 'https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&hl=ka', dark: false }
  ];

  function applyGoogleTiles() {
    if (!global.smoothMap || typeof global.L === 'undefined') return;
    var s = (global.appState && global.appState.settings) || {};
    var wantId = s.navMapStyle || (s.navTraffic !== false ? 'traffic' : 'dark');
    var st = GMAP_STYLES.find(function (x) { return x.id === wantId; }) || GMAP_STYLES[0];

    if (global.navBaseLayer) {
      try { global.smoothMap.removeLayer(global.navBaseLayer); } catch (e) {}
    }
    global.navBaseLayer = global.L.tileLayer(st.url, {
      subdomains: ['0', '1', '2', '3'],
      maxZoom: 20,
      tileSize: 256
    }).addTo(global.smoothMap);
    global.navBaseLayer.bringToBack();

    var pane = global.smoothMap.getPane('tilePane');
    if (pane) pane.classList.toggle('veloris-gmap-dark', !!st.dark);
  }

  // გადავაწეროთ nav.js-ის Mapbox tile ფუნქციები Google Maps-ზე
  global.navSetBaseTiles = applyGoogleTiles;
  global.cycleNavMapStyle = function () {
    var s = (global.appState && global.appState.settings) || {};
    var idx = GMAP_STYLES.findIndex(function (x) { return x.id === s.navMapStyle; });
    var next = GMAP_STYLES[(idx + 1) % GMAP_STYLES.length];
    if (typeof global.navSaveSetting === 'function') global.navSaveSetting('navMapStyle', next.id);
    applyGoogleTiles();
    if (typeof global.showToast === 'function') global.showToast('🗺️ ' + next.name);
  };

  window.addEventListener('load', function () {
    setTimeout(applyGoogleTiles, 500);
  });
})(window);