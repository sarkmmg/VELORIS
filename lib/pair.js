'use strict';

/**
 * TeslaMedia Remote Sync — მანქანის ბრაუზერისა და ტელეფონის დაწყვილება.
 *
 * მოდელი: "ოთახი" (room) = მანქანის ეკრანზე ნაჩვენები კოდი (TM-XXXX) + საერთო Mail.
 *  - მანქანა (car)         → register(code, email)  → იღებს token-ს, poll-ით იღებს ბრძანებებს
 *  - ტელეფონი (controller) → join(code, email)      → იღებს token-ს, აგზავნის ბრძანებებს
 * ორივეს ერთი და იგივე Mail უნდა ჰქონდეს, რომ კოდის გამოცნობა არ იკმაროს.
 * ყველა მონაცემი მეხსიერებაშია (Render-ის გადატვირთვაზე ოთახები იწმინდება — კლიენტი თავად თავიდან დარეგისტრირდება).
 */

const crypto = require('crypto');
const { createLimiter } = require('./ratelimit');
const { sanitize: sanitizeVehicle } = require('./vehicleTelemetry');
const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;

const CODE_RE = /^TM-[0-9A-Z]{4,8}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEVICE_RE = /^[\w.-]{3,64}$/;

const ROOM_TTL_MS = 6 * 60 * 60 * 1000;     // უმოქმედობის ვადა
const COMMAND_TTL_MS = 60 * 1000;           // ძველი ბრძანება აღარ სრულდება
const MAX_ROOMS = 5000;
const MAX_CONTROLLERS = 5;
const MAX_QUEUE = 50;
const MAX_POLL_WAIT_MS = 25000;

const COMMAND_TYPES = new Set([
  'PLAY_PAUSE', 'PLAY', 'PAUSE', 'NEXT', 'PREV', 'STOP', 'SEEK', 'SEARCH', 'LIKE',
  'PLAY_TRACK', 'NAVIGATE', 'CLEAR_ROUTE'
]);

const VIDEO_ID_RE = /^[\w-]{11}$/;
const MAX_TRACKS = 30;

/** სინქრონიზებადი პარამეტრები (მოწყობილობა-სპეციფიკური — სიკაშკაშე, PiP ზომა, API key — არ სინქრონდება) */
const SETTINGS_SCHEMA = {
  speedUnit: (v) => (v === 'kmh' || v === 'mph' ? v : undefined),
  toleranceType: (v) => (v === 'kmh' || v === 'percent' ? v : undefined),
  toleranceValue: (v) => numIn(v, 0, 100),
  autoNext: (v) => (typeof v === 'boolean' ? v : undefined),
  swipeSensitivity: (v) => numIn(v, 20, 200),
  driveAudioOnly: (v) => (typeof v === 'boolean' ? v : undefined),
  autoplayOnOpen: (v) => (typeof v === 'boolean' ? v : undefined),
  autoDriveSpeedKmh: (v) => numIn(v, 5, 100)
};

function numIn(v, min, max) {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

function sanitizeSettingsPatch(patch) {
  const out = {};
  if (patch && typeof patch === 'object') {
    for (const key of Object.keys(SETTINGS_SCHEMA)) {
      if (!(key in patch)) continue;
      const v = SETTINGS_SCHEMA[key](patch[key]);
      if (v !== undefined) out[key] = v;
    }
  }
  if (!Object.keys(out).length) throw new PairError(400, 'bad_settings', 'პარამეტრები არასწორია');
  return out;
}

function cleanTrack(t) {
  if (!t || typeof t !== 'object' || !VIDEO_ID_RE.test(String(t.id || ''))) return null;
  return {
    id: String(t.id),
    title: String(t.title || '').slice(0, 200),
    channel: String(t.channel || '').slice(0, 100),
    thumb: /^https:\/\//.test(String(t.thumb || '')) ? String(t.thumb).slice(0, 300) : ''
  };
}

function normalizeCode(raw) {
  const c = String(raw == null ? '' : raw).trim().toUpperCase().replace(/\s+/g, '');
  if (/^\d{4}$/.test(c)) return 'TM-' + c;
  return c;
}

function normalizeEmail(raw) {
  return String(raw == null ? '' : raw).trim().toLowerCase();
}

const KEY_RE = /^[a-f0-9]{24}$/;
function newKey() {
  return crypto.randomBytes(12).toString('hex');
}
function sameKey(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function newToken() {
  return crypto.randomBytes(18).toString('hex');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

class PairError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

/** ბრძანების ვალიდაცია და გასუფთავება → { type, payload } ან გამონაკლისი */
function sanitizeCommand(cmd) {
  if (!cmd || typeof cmd !== 'object' || !COMMAND_TYPES.has(cmd.type)) {
    throw new PairError(400, 'bad_command', 'უცნობი ბრძანება');
  }
  const payload = {};
  const src = cmd.payload && typeof cmd.payload === 'object' ? cmd.payload : {};
  if (cmd.type === 'SEEK') {
    if (src.seconds !== undefined) {
      const sec = Number(src.seconds);
      if (!Number.isFinite(sec) || sec < 0) throw new PairError(400, 'bad_command', 'SEEK: seconds არასწორია');
      payload.seconds = Math.min(86400, sec);
    } else {
      const p = Number(src.percent);
      if (!Number.isFinite(p)) throw new PairError(400, 'bad_command', 'SEEK: percent ან seconds საჭიროა');
      payload.percent = Math.min(100, Math.max(0, p));
    }
  }
  if (cmd.type === 'PLAY_TRACK') {
    const queue = (Array.isArray(src.queue) ? src.queue : []).slice(0, MAX_TRACKS).map(cleanTrack).filter(Boolean);
    const index = Number.isInteger(src.index) ? src.index : 0;
    if (!queue.length || index < 0 || index >= queue.length) throw new PairError(400, 'bad_command', 'PLAY_TRACK: რიგი ან index არასწორია');
    payload.queue = queue;
    payload.index = index;
    payload.context = src.context === 'music' ? 'music' : 'youtube';
    payload.positionSec = Math.min(86400, Math.max(0, Number(src.positionSec) || 0));
    payload.play = src.play !== false;
  }
  if (cmd.type === 'NAVIGATE') {
    const q = String(src.q || '').trim().slice(0, 120);
    if (!q) throw new PairError(400, 'bad_command', 'NAVIGATE: q საჭიროა');
    payload.q = q;
    const la = Number(src.lat), lo = Number(src.lon);
    if (src.lat !== undefined && Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180) { payload.lat = la; payload.lon = lo; }
  }
  if (cmd.type === 'SEARCH') {
    const q = String(src.q || '').trim().slice(0, 120);
    if (!q) throw new PairError(400, 'bad_command', 'SEARCH: q საჭიროა');
    payload.q = q;
  }
  return { type: cmd.type, payload };
}

/** სტატუსის ობიექტი — მხოლოდ ცნობილი ველები, ზომის ლიმიტით */
function sanitizeState(state) {
  const s = state && typeof state === 'object' ? state : {};
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  return {
    videoId: str(s.videoId, 20),
    title: str(s.title, 200),
    thumb: str(s.thumb, 300),
    context: s.context === 'music' ? 'music' : 'youtube',
    isPlaying: !!s.isPlaying,
    progress: Math.min(100, Math.max(0, Number(s.progress) || 0)),
    index: Number.isInteger(s.index) ? s.index : -1,
    queueLength: Math.max(0, Math.min(10000, Number(s.queueLength) || 0)),
    positionSec: Math.min(86400, Math.max(0, Number(s.positionSec) || 0)),
    durationSec: Math.min(86400, Math.max(0, Number(s.durationSec) || 0)),
    liked: !!s.liked,
    destination: str(s.destination, 120),
    navEta: str(s.navEta, 12),
    navInfo: str(s.navInfo, 60),
    telemetry: {
      speedKmh: Math.min(400, Math.max(0, Math.round(Number(s.telemetry && s.telemetry.speedKmh) || 0))),
      limitKmh: Math.min(400, Math.max(0, Math.round(Number(s.telemetry && s.telemetry.limitKmh) || 0))),
      road: str(s.telemetry && s.telemetry.road, 80),
      overspeed: !!(s.telemetry && s.telemetry.overspeed),
      moving: !!(s.telemetry && s.telemetry.moving)
    }
  };
}

function createPairStore(options = {}) {
  const now = options.now || (() => Date.now());
  const rooms = new Map();
  // ტოკენის შეცდომები/არასწორი კოდები IP-ზე: 10 ჩავარდნა 10 წუთში → დროებითი ბლოკი
  const failLimiter = createLimiter({ windowMs: 10 * 60 * 1000, max: 10 });

  function getRoom(code) {
    const room = rooms.get(code);
    if (!room) return null;
    if (now() - room.lastSeen > ROOM_TTL_MS) {
      closeRoom(code);
      return null;
    }
    return room;
  }

  function closeRoom(code) {
    const room = rooms.get(code);
    if (!room) return;
    rooms.delete(code);
    for (const w of room.waiters) w.finish([]);
    room.waiters.clear();
  }

  function touch(room) { room.lastSeen = now(); }

  function roleOf(room, token) {
    if (safeEqual(room.carToken, token)) return 'car';
    for (const t of room.controllers.values()) if (safeEqual(t, token)) return 'controller';
    return null;
  }

  function authorize(codeRaw, token) {
    const code = normalizeCode(codeRaw);
    const room = CODE_RE.test(code) ? getRoom(code) : null;
    const role = room ? roleOf(room, token) : null;
    if (!room || !role) throw new PairError(401, 'unauthorized', 'არასწორი კოდი ან token');
    touch(room);
    if (role === 'car') room.carSeen = now();
    return { room, role };
  }

  function validateIdentity({ code, email, deviceId }, emailOptional = false) {
    const c = normalizeCode(code);
    const e = normalizeEmail(email);
    if (!CODE_RE.test(c)) throw new PairError(400, 'bad_code', 'კოდის ფორმატი: TM-1234');
    if (e || !emailOptional) {
      if (!EMAIL_RE.test(e) || e.length > 120) throw new PairError(400, 'bad_email', 'Mail არასწორია');
    }
    if (!DEVICE_RE.test(String(deviceId || ''))) throw new PairError(400, 'bad_device', 'deviceId არასწორია');
    return { code: c, email: e, deviceId: String(deviceId) };
  }

  return {
    _rooms: rooms,

    /** მანქანა ქმნის (ან ანახლებს) ოთახს */
    register(input) {
      // Mail არასავალდებულოა: QR-ით დაწყვილებისას ტელეფონი თავის Google Mail-ს ოთახს თვითონ მიაბამს
      const { code, email, deviceId } = validateIdentity(input, true);
      const existing = getRoom(code);

      if (existing) {
        if (existing.carDeviceId !== deviceId) {
          throw new PairError(409, 'code_taken', 'ეს კოდი უკვე გამოყენებულია');
        }
        if (!email || existing.email === email || !existing.email) {
          if (email && !existing.email) existing.email = email;
          touch(existing);
          existing.carSeen = now();
          return { code, token: existing.carToken, seq: existing.seq, settingsRev: existing.settings.rev, key: existing.key, email: existing.email || '' };
        }
        closeRoom(code); // იგივე მოწყობილობა, სხვა Mail → თავიდან
      }

      if (rooms.size >= MAX_ROOMS) throw new PairError(503, 'server_busy', 'სერვერი დაკავებულია');

      const room = {
        code, email: email || '',
        key: newKey(),            // QR-ში ჩასმული ერთჯერადი საიდუმლო: ფიზიკურ სიახლოვეს ადასტურებს
        carDeviceId: deviceId,
        carToken: newToken(),
        controllers: new Map(),   // deviceId → token
        seq: 0,
        commands: [],             // { seq, type, payload, at }
        waiters: new Set(),
        state: null,
        stateAt: 0,
        vehicle: null,            // Android BLE აპიდან მიღებული ტელემეტრია
        vrev: 0,
        settings: { rev: 0, data: {} },
        createdAt: now(),
        lastSeen: now(),
        carSeen: now()
      };
      rooms.set(code, room);
      return { code, token: room.carToken, seq: 0, settingsRev: 0, key: room.key, email: room.email };
    },

    /** ტელეფონი უერთდება ოთახს (კოდი + Mail უნდა დაემთხვეს) */
    join(input, ip = 'unknown') {
      if (failLimiter.exhausted(ip)) {
        throw new PairError(429, 'too_many_attempts', 'ძალიან ბევრი მცდელობა, სცადე მოგვიანებით');
      }
      const key = typeof input.key === 'string' && KEY_RE.test(input.key) ? input.key : '';
      const { code, email, deviceId } = validateIdentity(input, !!key);
      const room = getRoom(code);
      const keyOk = !!(room && key && sameKey(room.key, key));
      if (!room || !(keyOk || (email && room.email && room.email === email))) {
        failLimiter.hit(ip);
        throw new PairError(403, 'no_match', 'კოდი ან Mail არ ემთხვევა');
      }
      if (keyOk && email && room.email !== email) {
        room.email = email;     // QR-ით დაწყვილებისას ტელეფონის Google Mail ხდება ოთახის Mail
      }
      if (!room.controllers.has(deviceId) && room.controllers.size >= MAX_CONTROLLERS) {
        throw new PairError(409, 'too_many_controllers', 'ტელეფონების ლიმიტი ამოიწურა');
      }
      let token = room.controllers.get(deviceId);
      if (!token) {
        token = newToken();
        room.controllers.set(deviceId, token);
      }
      touch(room);
      failLimiter.reset(ip);
      for (const w of [...room.waiters]) w.finish(this._pending(room, w.since)); // მანქანა მაშინვე გაიგებს (ტელეფონი + Mail)
      return { code, token, email: room.email, carOnline: now() - room.carSeen < 60000, settings: { rev: room.settings.rev, data: room.settings.data } };
    },

    status(codeRaw, token) {
      const { room, role } = authorize(codeRaw, token);
      return { role, controllers: room.controllers.size, seq: room.seq, hasState: !!room.state, email: room.email };
    },

    /** კონტროლერი (ან მანქანა) აგზავნის ბრძანებას */
    pushCommand(codeRaw, token, cmd) {
      const { room } = authorize(codeRaw, token);
      const clean = sanitizeCommand(cmd);
      const t = now();
      room.commands = room.commands.filter(c => t - c.at < COMMAND_TTL_MS);
      room.seq += 1;
      room.commands.push({ seq: room.seq, type: clean.type, payload: clean.payload, at: t });
      if (room.commands.length > MAX_QUEUE) room.commands.splice(0, room.commands.length - MAX_QUEUE);
      for (const w of [...room.waiters]) w.finish(this._pending(room, w.since));
      return { seq: room.seq };
    },

    _pending(room, since) {
      const t = now();
      return room.commands
        .filter(c => c.seq > since && t - c.at < COMMAND_TTL_MS)
        .map(({ seq, type, payload }) => ({ seq, type, payload }));
    },

    /** მანქანა ელოდება ბრძანებებს (long-poll). resolve → { commands, seq, controllers } */
    poll(codeRaw, token, since = 0, waitMs = 20000, onAbort, srev = 0, vrev = 0) {
      const { room, role } = authorize(codeRaw, token);
      if (role !== 'car') throw new PairError(403, 'car_only', 'poll მხოლოდ მანქანისთვისაა');
      const sinceSeq = Math.max(0, Number(since) || 0);
      const sinceRev = Math.max(0, Number(srev) || 0);
      const wait = Math.min(MAX_POLL_WAIT_MS, Math.max(0, Number(waitMs) || 0));
      const sinceV = Math.max(0, Number(vrev) || 0);
      const result = (commands) => {
        const out = { commands, seq: room.seq, controllers: room.controllers.size, email: room.email };
        if (room.vrev > sinceV && room.vehicle) out.vehicle = { rev: room.vrev, vin: room.vehicleVin, ...room.vehicle };
        if (room.settings.rev > sinceRev) out.settings = { rev: room.settings.rev, data: room.settings.data };
        return out;
      };

      const ready = this._pending(room, sinceSeq);
      if (ready.length || room.settings.rev > sinceRev || room.vrev > sinceV || wait === 0) return Promise.resolve(result(ready));

      return new Promise((resolve) => {
        const waiter = {
          since: sinceSeq,
          finish: (cmds) => {
            clearTimeout(waiter.timer);
            room.waiters.delete(waiter);
            resolve(result(cmds));
          }
        };
        waiter.timer = setTimeout(() => waiter.finish([]), wait);
        room.waiters.add(waiter);
        if (typeof onAbort === 'function') onAbort(() => waiter.finish([]));
      });
    },

    /** მანქანა აქვეყნებს მიმდინარე დაკვრის სტატუსს */
    setState(codeRaw, token, state) {
      const { room, role } = authorize(codeRaw, token);
      if (role !== 'car') throw new PairError(403, 'car_only', 'სტატუსს მხოლოდ მანქანა აქვეყნებს');
      room.state = sanitizeState(state);
      room.stateAt = now();
      return { ok: true };
    },

    /** BLE აპი (ან მანქანა) აგზავნის ტელემეტრიას; ინახება ოთახში და (Mail-ის არსებობისას) ბაზაში */
    setVehicle(codeRaw, token, body) {
      const { room } = authorize(codeRaw, token);
      const vin = String((body && body.vin) || '').trim().toUpperCase();
      if (!VIN_RE.test(vin)) throw new PairError(400, 'bad_vin', 'VIN არასწორია');
      room.vehicle = sanitizeVehicle(body || {}, now());
      room.vehicleVin = vin;
      room.vrev += 1;
      for (const w of [...room.waiters]) w.finish(this._pending(room, w.since));
      if (typeof options.onVehicle === 'function' && room.email) {
        Promise.resolve(options.onVehicle(room.email, vin, room.vehicle)).catch((e) => console.error('[pair] onVehicle', e && e.message));
      }
      return { vin, rev: room.vrev };
    },

    getState(codeRaw, token) {
      const { room } = authorize(codeRaw, token);
      return {
        state: room.state,
        updatedAt: room.stateAt,
        carOnline: now() - room.carSeen < 60000,
        settings: { rev: room.settings.rev, data: room.settings.data }
      };
    },

    /** პარამეტრების სინქრონი: ორივე მხარე წერს, ბოლო ცვლილება იმარჯვებს (rev იზრდება) */
    pushSettings(codeRaw, token, patch) {
      const { room } = authorize(codeRaw, token);
      const clean = sanitizeSettingsPatch(patch);
      room.settings.data = { ...room.settings.data, ...clean };
      room.settings.rev += 1;
      for (const w of [...room.waiters]) w.finish(this._pending(room, w.since));
      return { rev: room.settings.rev, data: room.settings.data };
    },

    /** კონტროლერი ტოვებს ოთახს; მანქანა ხურავს მთლიან ოთახს */
    leave(codeRaw, token, deviceId) {
      const { room, role } = authorize(codeRaw, token);
      if (role === 'car') closeRoom(room.code);
      else {
        room.controllers.delete(String(deviceId || ''));
        for (const w of [...room.waiters]) w.finish(this._pending(room, w.since)); // მანქანა მაშინვე გაიგებს
      }
      return { ok: true };
    },

    sweep() {
      for (const code of [...rooms.keys()]) getRoom(code);
    }
  };
}

/** Express-თან თავსებადი handler-ები (req.body / req.query / req.headers / res.json / res.status) */
function createPairHandlers(store) {
  const tokenOf = (req) => String(
    (req.headers && req.headers['x-pair-token']) || (req.body && req.body.token) || (req.query && req.query.token) || ''
  );
  const codeOf = (req) => (req.body && req.body.code) || (req.query && req.query.code) || (req.headers && req.headers['x-pair-code']) || '';
  const ipOf = (req) => req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';

  const wrap = (fn) => async (req, res) => {
    try {
      const out = await fn(req, res);
      if (out !== undefined && !res.headersSent) res.json({ ok: true, ...out });
    } catch (err) {
      if (err instanceof PairError) {
        return res.status(err.status).json({ ok: false, error: err.code, message: err.message });
      }
      console.error('[pair] unexpected error:', err);
      res.status(500).json({ ok: false, error: 'internal' });
    }
  };

  return {
    register: wrap((req) => store.register({ code: codeOf(req), email: req.body && req.body.email, deviceId: req.body && req.body.deviceId })),
    join: wrap((req) => store.join({ code: codeOf(req), email: req.body && req.body.email, key: req.body && req.body.key, deviceId: req.body && req.body.deviceId }, ipOf(req))),
    status: wrap((req) => store.status(codeOf(req), tokenOf(req))),
    command: wrap((req) => store.pushCommand(codeOf(req), tokenOf(req), req.body && req.body.command)),
    poll: wrap((req) => store.poll(
      codeOf(req), tokenOf(req), req.query && req.query.since, (Number(req.query && req.query.wait) || 20) * 1000,
      (cancel) => { if (req.on) req.on('close', cancel); },
      req.query && req.query.srev,
      req.query && req.query.vrev
    )),
    setSettings: wrap((req) => store.pushSettings(codeOf(req), tokenOf(req), req.body && req.body.patch)),
    setVehicle: wrap((req) => store.setVehicle(codeOf(req), tokenOf(req), req.body)),
    setState: wrap((req) => store.setState(codeOf(req), tokenOf(req), req.body && req.body.state)),
    getState: wrap((req) => store.getState(codeOf(req), tokenOf(req))),
    leave: wrap((req) => store.leave(codeOf(req), tokenOf(req), req.body && req.body.deviceId))
  };
}

module.exports = { createPairStore, createPairHandlers, normalizeCode, normalizeEmail, sanitizeSettingsPatch, PairError, COMMAND_TYPES, SETTINGS_SCHEMA };
