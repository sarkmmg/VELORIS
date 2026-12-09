'use strict';

/**
 * Teslemetry-ის (Tesla Fleet API-ს თავსებადი) ტელემეტრიის პროქსი.
 * ტოკენს ბრაუზერი აგზავნის სათაურში x-tesla-token; სერვერი არსად ინახავს და არ ლოგავს.
 * პასუხი ბრუნდება ფორმატში, რომელსაც public/js/vehicle.js normalizeVehicle იგებს.
 */

const BASE = 'https://api.teslemetry.com';

const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Fleet vehicle_data → ბრტყელი გასაღებები (snake_case); მილები რჩება მილებად, normalizeVehicle გადაიყვანს */
function flatten(resp) {
  const r = (resp && resp.response) || resp || {};
  const cs = r.charge_state || {}, cl = r.climate_state || {}, vs = r.vehicle_state || {}, ds = r.drive_state || {};
  return {
    battery_level: n(cs.battery_level),
    range_mi: n(cs.battery_range) !== null ? cs.battery_range : n(cs.est_battery_range),
    odometer_mi: n(vs.odometer),
    charging: { state: cs.charging_state || '', powerKw: n(cs.charger_power), minutesToFull: n(cs.minutes_to_full_charge), limit: n(cs.charge_limit_soc) },
    inside_temp: n(cl.inside_temp),
    outside_temp: n(cl.outside_temp),
    locked: typeof vs.locked === 'boolean' ? vs.locked : null,
    sentry_mode: typeof vs.sentry_mode === 'boolean' ? vs.sentry_mode : null,
    tpms_fl: n(vs.tpms_pressure_fl), tpms_fr: n(vs.tpms_pressure_fr), tpms_rl: n(vs.tpms_pressure_rl), tpms_rr: n(vs.tpms_pressure_rr),
    car_version: String(vs.car_version || '').split(' ')[0],
    timestamp: n(ds.timestamp) || n(vs.timestamp) || Date.now()
  };
}

function createTeslemetryHandler({ fetchImpl = fetch } = {}) {
  async function call(path, token) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), 12000) : null;
    try {
      return await fetchImpl(`${BASE}${path}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal: ctl ? ctl.signal : undefined });
    } finally { if (t) clearTimeout(t); }
  }
  return async function handler(req, res) {
    const token = String(req.headers['x-tesla-token'] || '').trim();
    if (!/^[A-Za-z0-9._~+\-/=]{16,4096}$/.test(token)) return res.status(401).json({ ok: false, error: 'bad_token' });
    let vin = String((req.query && req.query.vin) || '').trim().toUpperCase();
    if (vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return res.status(400).json({ ok: false, error: 'bad_vin' });
    try {
      if (!vin) {
        const lr = await call('/api/1/vehicles', token);
        if (lr.status === 401 || lr.status === 403) return res.status(401).json({ ok: false, error: 'bad_token' });
        if (!lr.ok) return res.status(502).json({ ok: false, error: 'upstream', status: lr.status });
        const lj = await lr.json();
        const first = ((lj && lj.response) || [])[0];
        vin = first && first.vin;
        if (!vin) return res.status(404).json({ ok: false, error: 'no_vehicle' });
      }
      const r = await call(`/api/1/vehicles/${vin}/vehicle_data`, token);
      if (r.status === 401 || r.status === 403) return res.status(401).json({ ok: false, error: 'bad_token' });
      if (r.status === 408) return res.json({ ok: false, error: 'asleep', vin });
      if (!r.ok) return res.status(502).json({ ok: false, error: 'upstream', status: r.status });
      res.json({ ok: true, vin, data: flatten(await r.json()) });
    } catch (e) {
      res.status(502).json({ ok: false, error: 'network' });
    }
  };
}

module.exports = { createTeslemetryHandler, flatten };
