'use strict';

/**
 * TeslaMedia — სერვერი (Node.js + Express)
 *  - public/ სტატიკური ფაილები (index.html, js/core.js)
 *  - /api/yt-search, /api/search  → YouTube ძიების პროქსი
 *  - /api/pair/*                  → მობილური ↔ მანქანის ბრაუზერის დაწყვილება და მართვა
 * გაშვება: node server.js   (არასავალდებულო: YOUTUBE_API_KEY, PORT, CORS_ORIGIN)
 */

const path = require('path');
const express = require('express');
const { createPairStore, createPairHandlers } = require('./lib/pair');
const { createYoutubeSearch, createSearchHandler } = require('./lib/youtube');
const { createLimiter } = require('./lib/ratelimit');
const { createMapLinkHandler } = require('./lib/maplink');
const { createPlaylistService, createPlaylistHandlers } = require('./lib/playlists');
const { createStore } = require('./lib/store');
const { createTeslemetryHandler } = require('./lib/teslemetry');
const { createAuth, uidOf } = require('./lib/auth');
const { createCloud } = require('./lib/cloud');
const { registerCloudRoutes } = require('./lib/cloudRoutes');
const { createSocial } = require('./lib/social');
const { createVehicleTelemetry } = require('./lib/vehicleTelemetry');

// Zero-Crash: გაუთვალისწინებელმა შეცდომამ პროცესი არ უნდა დააგდოს
process.on('uncaughtException', (err) => console.error('[uncaughtException]', err));
process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));

function createApp(opts = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render-ის პროქსის უკან req.ip სწორად იყოს

  // CORS მხოლოდ მაშინ, თუ CORS_ORIGIN არის მითითებული (ერთი წყაროდან გაცემისას საჭირო არაა)
  const corsOrigin = process.env.CORS_ORIGIN;
  if (corsOrigin) {
    app.use('/api', (req, res, next) => {
      res.set({
        'Access-Control-Allow-Origin': corsOrigin,
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Pair-Token, X-Pair-Code',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
      });
      if (req.method === 'OPTIONS') return res.sendStatus(204);
      next();
    });
  }

  app.use(express.json({ limit: '64kb' }));
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  app.get('/healthz', (req, res) => res.json({ ok: true, uptime: Math.round(process.uptime()) }));

  // ─── YouTube ძიება ───
  const searchLimiter = createLimiter({ windowMs: 60 * 1000, max: 60 });
  const limitSearch = (req, res, next) => {
    if (!searchLimiter.hit(req.ip)) return res.status(429).json({ items: [], error: 'rate_limited' });
    next();
  };
  const searchHandler = createSearchHandler(createYoutubeSearch());
  app.get('/api/yt-search', limitSearch, searchHandler);
  app.get('/api/search', limitSearch, searchHandler);

  // ─── პლეილისტები და მიქსები ───
  const playlists = createPlaylistHandlers(createPlaylistService());
  app.get('/api/map-link', limitSearch, createMapLinkHandler());
  app.get('/api/yt-playlists', limitSearch, playlists.search);
  app.get('/api/yt-playlist', limitSearch, playlists.get);
  // ტელემეტრია: x-tesla-token → Teslemetry; სხვა შემთხვევაში Bearer Google token → Android აპიდან მიღებული მონაცემი
  let vehicleTel = null;
  const teslemetry = createTeslemetryHandler({ fetchImpl: opts.fetchImpl || fetch });
  app.get('/api/tesla/data', limitSearch, (req, res, next) => {
    if (req.headers['x-tesla-token']) return teslemetry(req, res);
    auth.requireUser(req, res, () => vehicleTel.read(req, res).catch(next));
  });

  // ─── დაწყვილება / Remote Control ───
  const store = createPairStore({
    // QR/კოდით დაწყვილებული BLE აპის ტელემეტრია ბაზაშიც ინახება (მფლობელი = ოთახის Mail-ის uid)
    onVehicle: async (email, vin, data) => {
      const uid = uidOf(email);
      const owner = await dataStore.get(`vehicleOwner/${vin}`);
      if (owner && owner !== uid) return;
      if (!owner) await dataStore.set(`vehicleOwner/${vin}`, uid);
      await dataStore.set(`vehicles/${vin}/telemetry`, data);
      await dataStore.set(`userVehicle/${uid}`, vin);
    }
  });
  const pair = createPairHandlers(store);
  const sweepTimer = setInterval(() => store.sweep(), 5 * 60 * 1000);
  if (sweepTimer.unref) sweepTimer.unref();

  const commandLimiter = createLimiter({ windowMs: 10 * 1000, max: 30 });
  const limitCommands = (req, res, next) => {
    if (!commandLimiter.hit(req.ip)) return res.status(429).json({ ok: false, error: 'rate_limited' });
    next();
  };

  app.post('/api/pair/register', pair.register);
  app.post('/api/pair/join', pair.join);
  app.get('/api/pair/status', pair.status);
  app.post('/api/pair/command', limitCommands, pair.command);
  app.get('/api/pair/poll', pair.poll);
  app.get('/api/pair/state', pair.getState);
  app.post('/api/pair/state', pair.setState);
  app.post('/api/pair/settings', pair.setSettings);
  app.post('/api/pair/vehicle', limitCommands, pair.setVehicle);
  app.post('/api/pair/leave', pair.leave);

  // ─── ანგარიშები, ადმინი, ლიდერბორდი ───
  const dataStore = opts.dataStore || createStore();
  const cloud = createCloud({ store: dataStore });
  const auth = createAuth({ fetchImpl: opts.fetchImpl || fetch });
  const social = createSocial({ store: dataStore, cloud });
  vehicleTel = createVehicleTelemetry({ store: dataStore });
  const telLimiter = createLimiter({ windowMs: 10 * 1000, max: 30 });
  const limitTel = (req, res, next) => (telLimiter.hit(req.ip) ? next() : res.status(429).json({ ok: false, error: 'rate_limited' }));
  app.post('/api/me/vehicle/telemetry', limitTel, auth.requireUser, (req, res, next) => vehicleTel.ingest(req, res).catch(next));
  registerCloudRoutes(app, { auth, cloud, social, limiter: createLimiter({ windowMs: 10 * 1000, max: 60 }) });

  app.use('/api', (req, res) => res.status(404).json({ ok: false, error: 'not_found' }));

  // ─── სტატიკა ───
  app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'], maxAge: '5m' }));

  // JSON-ის არასწორი body და სხვა შეცდომები
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error('[express]', err);
    if (res.headersSent) return;
    res.status(status).json({ ok: false, error: status === 400 ? 'bad_request' : 'internal' });
  });

  return app;
}

module.exports = { createApp };

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => {
    console.log(`TeslaMedia გაშვებულია: http://localhost:${port}`);
    if (!process.env.YOUTUBE_API_KEY) console.log('YOUTUBE_API_KEY არ არის — ძიება HTML პარსინგით იმუშავებს');
  });
}
