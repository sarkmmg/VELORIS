'use strict';

/**
 * მანქანის ტელემეტრია Android BLE აპიდან:
 *  - POST /api/me/vehicle/telemetry  (Bearer Google token) → ინახება Firebase-ში: vehicles/<VIN>/telemetry
 *  - GET  /api/tesla/data            (Bearer Google token, x-tesla-token-ის გარეშე) → იგივე მონაცემი
 * Firebase-ის წესები დახურულია; აპი და ბრაუზერი მხოლოდ სერვერთან ურთიერთობს.
 */

const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
const num = (v, lo, hi) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : null; };
const str = (v, max) => String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u001f]/g, '').slice(0, max);

/** შემომავალი ობიექტი → გასაცემი ფორმატი (უცნობი ველები იჭრება) */
function sanitize(b, now = Date.now()) {
  const c = (b && b.charging) || {}, t = (b && b.tires) || {};
  let updatedAt = num(b && b.updatedAt, 1, 4e12);
  if (updatedAt !== null && updatedAt < 1e12) updatedAt *= 1000;
  return {
    battery: num(b.battery, 0, 100),
    rangeKm: num(b.rangeKm, 0, 2000),
    odometerKm: num(b.odometerKm, 0, 5e6),
    charging: { state: str(c.state, 24), powerKw: num(c.powerKw, -50, 1000), minutesToFull: num(c.minutesToFull, 0, 100000), limit: num(c.limit, 0, 100) },
    insideTemp: num(b.insideTemp, -60, 100),
    outsideTemp: num(b.outsideTemp, -90, 80),
    locked: typeof b.locked === 'boolean' ? b.locked : null,
    sentry: typeof b.sentry === 'boolean' ? b.sentry : null,
    tires: { fl: num(t.fl, 0, 10), fr: num(t.fr, 0, 10), rl: num(t.rl, 0, 10), rr: num(t.rr, 0, 10) },
    software: str(b.software, 32),
    updatedAt: updatedAt || now
  };
}

function createVehicleTelemetry({ store, now = () => Date.now() }) {
  const ok = (res, vin, data) => res.json({ ok: true, vin, ...data, data });

  async function ingest(req, res) {
    const body = req.body || {};
    const vin = String(body.vin || '').trim().toUpperCase();
    if (!VIN_RE.test(vin)) return res.status(400).json({ ok: false, error: 'bad_vin' });
    const uid = req.user.uid;
    const owner = await store.get(`vehicleOwner/${vin}`);
    if (owner && owner !== uid) return res.status(403).json({ ok: false, error: 'not_your_vehicle' });
    if (!owner) await store.set(`vehicleOwner/${vin}`, uid);
    const data = sanitize(body, now());
    await store.set(`vehicles/${vin}/telemetry`, data);
    await store.set(`userVehicle/${uid}`, vin);
    res.json({ ok: true, vin, updatedAt: data.updatedAt });
  }

  async function read(req, res) {
    const uid = req.user.uid;
    let vin = String((req.query && req.query.vin) || '').trim().toUpperCase();
    if (!vin) vin = (await store.get(`userVehicle/${uid}`)) || '';
    if (!VIN_RE.test(vin)) return res.status(404).json({ ok: false, error: 'no_vehicle' });
    const data = await store.get(`vehicles/${vin}/telemetry`);
    let owner = await store.get(`vehicleOwner/${vin}`);
    // აპი მონაცემს შეიძლება უშუალოდ Firebase-ში წერდეს: პირველი, ვინც VIN-ს მოითხოვს და მონაცემი არსებობს, მფლობელი ხდება
    if (!owner && data) { owner = uid; await store.set(`vehicleOwner/${vin}`, uid); }
    if (owner !== uid) return res.status(owner ? 403 : 404).json({ ok: false, error: owner ? 'not_your_vehicle' : 'no_vehicle' });
    if (!data) return res.status(404).json({ ok: false, error: 'empty' });
    await store.set(`userVehicle/${uid}`, vin);
    ok(res, vin, sanitize(data, now()));
  }

  return { ingest, read, sanitize };
}

module.exports = { createVehicleTelemetry, sanitize };
