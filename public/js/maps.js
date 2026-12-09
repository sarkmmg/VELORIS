// Tesla-Style Dark/Light Vector Google Maps Controller (Zero Mapbox, Zero alert())
window.VelorisMaps = (function () {
  var TESLA_DARK_STYLE = [
    { elementType: 'geometry', stylers: [{ color: '#12161F' }] },
    { elementType: 'labels.text.fill', stylers: [{ color: '#8E99AD' }] },
    { elementType: 'labels.text.stroke', stylers: [{ color: '#07090D' }] },
    { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#1F2937' }] },
    { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#2B384E' }] },
    { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#090D16' }] },
    { featureType: 'poi', stylers: [{ visibility: 'off' }] }
  ];

  var mapInstance = null;

  function init(apiKey, containerId) {
    var el = document.getElementById(containerId);
    if (!el) return;
    if (!apiKey) {
      el.innerHTML = '<div style="padding:24px;color:#8E99AD;font-size:13px;line-height:1.6;"><strong>🗺️ VELORIS Google Maps (Tesla Vector Style)</strong><br/>ცოცხალი რუკის გასააქტიურებლად ჩასვით <code>GOOGLE_MAPS_API_KEY</code> თქვენს <code>.env</code> ფაილში.</div>';
      return;
    }
    var s = document.createElement('script');
    s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(apiKey) + '&libraries=places&callback=__velorisMapReady';
    s.async = true;
    window.__velorisMapReady = function () {
      mapInstance = new google.maps.Map(el, {
        center: { lat: 41.7151, lng: 44.8271 },
        zoom: 13,
        styles: TESLA_DARK_STYLE,
        disableDefaultUI: true
      });
      new google.maps.TrafficLayer().setMap(mapInstance);
    };
    document.head.appendChild(s);
  }

  function focusLocation(lat, lng, label) {
    if (mapInstance && window.google) {
      mapInstance.panTo({ lat: lat, lng: lng });
      mapInstance.setZoom(15);
      new google.maps.Marker({ position: { lat: lat, lng: lng }, map: mapInstance, title: label || 'Destination' });
    }
    if (window.VelorisUI) window.VelorisUI.toast('📍 მარშრუტი: ' + (label || (lat + ', ' + lng)));
  }

  function findNearestCharger() {
    focusLocation(41.7095, 44.7652, 'E-Space Fast EV Charger (120 kW)');
  }

  return { init: init, focusLocation: focusLocation, findNearestCharger: findNearestCharger };
})();