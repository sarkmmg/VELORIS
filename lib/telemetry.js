// Vehicle Telemetry Normalizer (Android APK / Firebase / Teslemetry)
const store = new Map();

const DEFAULT_TELEMETRY = {
  model: 'model_3',
  year: 2022,
  speedKmh: 0,
  gear: 'P',
  charging: false,
  chargeLimitPct: 80,
  batteryPct: 84,
  rangeKm: 412,
  powerKw: 0,
  cabinTempC: 21.5,
  trunkOpen: false,
  tiresBar: { fl: 2.9, fr: 2.9, rl: 2.9, rr: 2.8 },
  tiresTempC: { fl: 31, fr: 31, rl: 32, rr: 32 },
  updatedAt: Date.now()
};

function updateTelemetry(code, payload) {
  const key = String(code || 'DEFAULT').toUpperCase();
  const prev = store.get(key) || { ...DEFAULT_TELEMETRY };
  const next = {
    ...prev,
    ...payload,
    tiresBar: { ...prev.tiresBar, ...(payload.tiresBar || {}) },
    tiresTempC: { ...prev.tiresTempC, ...(payload.tiresTempC || {}) },
    updatedAt: Date.now()
  };
  store.set(key, next);
  return next;
}

function getTelemetry(code) {
  const key = String(code || 'DEFAULT').toUpperCase();
  return store.get(key) || { ...DEFAULT_TELEMETRY };
}

module.exports = { updateTelemetry, getTelemetry, DEFAULT_TELEMETRY };