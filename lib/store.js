// Atomic JSON persistent store (zero external DB dependencies)
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const STORE_FILE = path.join(DATA_DIR, 'veloris-store.json');

let cache = null;

function ensureStore() {
  if (cache) return cache;
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(STORE_FILE)) {
      cache = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
      return cache;
    }
  } catch (err) {
    console.warn('[Store] Fallback to fresh memory store:', err.message);
  }
  cache = { cloudFiles: [], customTracks: [], customChannels: [] };
  return cache;
}

function saveStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = STORE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), 'utf8');
    fs.renameSync(tmp, STORE_FILE);
  } catch (err) {
    console.error('[Store] Save failed:', err.message);
  }
}

function get(key, fallback) {
  const data = ensureStore();
  return data[key] !== undefined ? data[key] : fallback;
}

function set(key, value) {
  const data = ensureStore();
  data[key] = value;
  saveStore();
  return value;
}

module.exports = { get, set, STORE_FILE };