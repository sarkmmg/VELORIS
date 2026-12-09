const express = require('express');
const path = require('path');
const fs = require('fs');

const store = require('./lib/store');
const auth = require('./lib/auth');
const rateLimit = require('./lib/ratelimit');
const pairLib = require('./lib/pair');
const telemetryLib = require('./lib/telemetry');
const maplinkLib = require('./lib/maplink');
const youtubeLib = require('./lib/youtube');
const playlistsLib = require('./lib/playlists');
const cloudLib = require('./lib/cloud');

// Load .env without external dependencies
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf8').split('\n').forEach((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  });
}

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '2mb' }));
app.use('/api/', rateLimit({ windowMs: 60_000, max: 180 }));
app.use(express.static(path.join(__dirname, 'public')));

// --- 1. Public Runtime Config (No Secrets) ---
app.get('/api/config', (req, res) => {
  res.json({
    brand: 'VELORIS OS',
    version: '2.0.0',
    googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || '',
    firebase: {
      apiKey: process.env.FIREBASE_API_KEY || '',
      authDomain: process.env.FIREBASE_AUTH_DOMAIN || '',
      databaseURL: process.env.FIREBASE_DB_URL || '',
      projectId: process.env.FIREBASE_PROJECT_ID || ''
    }
  });
});

// --- 2. Pairing, Remote Commands & Bidirectional Google Auto-Sync ---
app.post('/api/pair/create', (req, res) => {
  const { carGoogleEmail } = req.body || {};
  res.json(pairLib.createSession(carGoogleEmail || null));
});

app.post('/api/pair/confirm', (req, res) => {
  const { code, phoneGoogleEmail } = req.body || {};
  const result = pairLib.confirmPair(code, phoneGoogleEmail || null);
  if (!result.ok) return res.status(404).json(result);
  res.json(result);
});

app.get('/api/pair/status/:code', (req, res) => {
  const session = pairLib.getSession(req.params.code);
  if (!session) return res.status(404).json({ ok: false, error: 'სესია ვერ მოიძებნა' });
  res.json({ ok: true, session });
});

app.post('/api/pair/command/:code', (req, res) => {
  const result = pairLib.pushCommand(req.params.code, req.body || {});
  if (!result.ok) return res.status(404).json(result);
  res.json(result);
});

// --- 3. Vehicle Telemetry (Android APK / Firebase / Teslemetry) ---
app.get('/api/telemetry/:code', (req, res) => {
  res.json({ ok: true, telemetry: telemetryLib.getTelemetry(req.params.code) });
});

app.post('/api/telemetry/:code', (req, res) => {
  const telemetry = telemetryLib.updateTelemetry(req.params.code, req.body || {});
  res.json({ ok: true, telemetry });
});

// --- 4. MapLink (Send Google/Apple Maps Coordinates to Car) ---
app.post('/api/maplink/parse', (req, res) => {
  const parsed = maplinkLib.parseMapLink((req.body && req.body.url) || '');
  res.json({ ok: true, destination: parsed });
});

// --- 5. YouTube, YT Music & MCU1 Audio-Only ---
app.get('/api/youtube/playlist', (req, res) => {
  res.json({ ok: true, tracks: playlistsLib.getMusicTracks() });
});

app.get('/api/youtube/audio', async (req, res) => {
  const id = req.query.id;
  if (!youtubeLib.isValidId(id)) {
    return res.status(400).json({ ok: false, error: 'Invalid YouTube Video ID' });
  }
  const streamInfo = await youtubeLib.resolveAudioStream(id);
  res.json({ ok: true, ...streamInfo });
});

// --- 6. Live TV / IPTV & User Playlists ---
app.get('/api/tv/channels', (req, res) => {
  res.json({ ok: true, channels: playlistsLib.getTvChannels() });
});

app.post('/api/playlists/add', (req, res) => {
  const item = playlistsLib.addItem(req.body || {});
  res.json({ ok: true, item });
});

// --- 7. Cloud Media Library ---
app.get('/api/cloud/files', (req, res) => {
  res.json({ ok: true, files: cloudLib.listFiles() });
});

app.post('/api/cloud/files', (req, res) => {
  const file = cloudLib.addFile(req.body || {});
  res.json({ ok: true, file });
});

// --- 8. PIN & Admin Diagnostics ---
app.post('/api/auth/pin', (req, res) => {
  const ok = auth.verifyPin((req.body && req.body.pin) || '');
  if (!ok) return res.status(401).json({ ok: false, error: 'არასწორი PIN კოდი' });
  res.json({ ok: true, token: auth.issueAdminToken() });
});

app.get('/api/admin/stats', auth.requireAdmin, (req, res) => {
  res.json({
    ok: true,
    uptimeSec: Math.round(process.uptime()),
    activePairs: pairLib.countSessions(),
    cloudFiles: cloudLib.listFiles().length,
    tvChannels: playlistsLib.getTvChannels().length,
    storePath: store.STORE_FILE
  });
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, brand: 'VELORIS OS', version: '2.0.0', ts: Date.now() });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log('[VELORIS OS v2.0] Ready at http://localhost:' + PORT);
  });
}

module.exports = app;