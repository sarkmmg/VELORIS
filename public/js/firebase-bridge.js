// Firebase RTDB + REST Fallback Bridge (Android APK <-> Tesla Browser)
window.VelorisBridge = (function () {
  async function createCarSession(carGoogleEmail) {
    var res = await fetch('/api/pair/create', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ carGoogleEmail: carGoogleEmail || null })
    });
    return res.json();
  }

  async function confirmFromMobile(code, phoneGoogleEmail) {
    var res = await fetch('/api/pair/confirm', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: code, phoneGoogleEmail: phoneGoogleEmail || null })
    });
    return res.json();
  }

  async function sendRemoteCommand(code, type, payload) {
    var res = await fetch('/api/pair/command/' + encodeURIComponent(code), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: type, payload: payload })
    });
    return res.json();
  }

  async function getPairStatus(code) {
    var res = await fetch('/api/pair/status/' + encodeURIComponent(code));
    return res.json();
  }

  async function fetchTelemetry(code) {
    var res = await fetch('/api/telemetry/' + encodeURIComponent(code || 'DEFAULT'));
    return res.json();
  }

  return {
    createCarSession: createCarSession,
    confirmFromMobile: confirmFromMobile,
    sendRemoteCommand: sendRemoteCommand,
    getPairStatus: getPairStatus,
    fetchTelemetry: fetchTelemetry
  };
})();