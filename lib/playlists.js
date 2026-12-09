'use strict';

/**
 * პლეილისტები და მიქსები: ძიება + ტრეკების სია.
 *  - ძიება: YouTube HTML (უფასო, კვოტის გარეშე) → სარეზერვოდ Data API (search type=playlist)
 *  - ტრეკები: Data API playlistItems (1 ერთეული) → სარეზერვოდ HTML (playlist / watch?list=RD… გვერდი)
 *  - მიქსი = "RD"+videoId ტიპის პლეილისტი (YouTube-ის ავტომატური რადიო/მიქსი)
 */

const { extractInitialData, textOf, toItem, dedupe, fetchWithTimeout, BROWSER_HEADERS } = require('./youtube');

const PLAYLIST_ID_RE = /^[\w-]{12,64}$/;
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX = 300;
const MAX_PLAYLISTS = 14;
const MAX_TRACKS = 50;
const INNERTUBE_VERSION = '2.20241120.01.00';
const PLAYLIST_FILTER = 'EgIQAw%253D%253D';

/** JSON-ში მოცემული გასაღებით ობიექტების პოვნა */
function collectByKey(root, keyName, limit = 60) {
  const found = [];
  const stack = [{ node: root, depth: 0 }];
  while (stack.length && found.length < limit) {
    const { node, depth } = stack.pop();
    if (!node || typeof node !== 'object' || depth > 16) continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push({ node: node[i], depth: depth + 1 });
      continue;
    }
    const keys = Object.keys(node);
    for (let i = keys.length - 1; i >= 0; i--) {
      const k = keys[i];
      if (k === keyName && node[k] && typeof node[k] === 'object') found.push(node[k]);
      else stack.push({ node: node[k], depth: depth + 1 });
    }
  }
  return found;
}

function bestThumb(list) {
  const arr = Array.isArray(list) ? list : [];
  const last = arr[arr.length - 1];
  return last && typeof last.url === 'string' && last.url.startsWith('http') ? last.url : '';
}

function cleanOwner(name) {
  return String(name || '').replace(/\s*-\s*Topic$/i, '').trim();
}

/** ძიების HTML-იდან პლეილისტები (ძველი playlistRenderer და ახალი lockupViewModel) */
function parsePlaylistSearchHtml(html) {
  const data = extractInitialData(html);
  if (!data) return [];
  const out = [];
  const seen = new Set();
  const push = (pl) => {
    if (!pl.id || !PLAYLIST_ID_RE.test(pl.id) || !pl.title || seen.has(pl.id)) return;
    seen.add(pl.id);
    out.push(pl);
  };

  for (const r of collectByKey(data, 'playlistRenderer')) {
    const thumbs = (r.thumbnails && r.thumbnails[0] && r.thumbnails[0].thumbnails) || (r.thumbnail && r.thumbnail.thumbnails) || [];
    const firstVid = (r.videos || []).map(v => v.childVideoRenderer && v.childVideoRenderer.videoId).find(Boolean);
    push({
      id: r.playlistId,
      title: textOf(r.title),
      owner: cleanOwner(textOf(r.shortBylineText) || textOf(r.longBylineText)),
      count: parseInt(String(r.videoCount || '').replace(/\D/g, ''), 10) || 0,
      thumb: bestThumb(thumbs) || (firstVid ? `https://i.ytimg.com/vi/${firstVid}/hqdefault.jpg` : '')
    });
  }

  for (const l of collectByKey(data, 'lockupViewModel')) {
    if (!/PLAYLIST/i.test(String(l.contentType || '')) || !l.contentId) continue;
    const meta = (l.metadata && l.metadata.lockupMetadataViewModel) || {};
    const rows = (meta.metadata && meta.metadata.contentMetadataViewModel && meta.metadata.contentMetadataViewModel.metadataRows) || [];
    const parts = rows.flatMap(r => (r.metadataParts || []).map(p => p.text && p.text.content)).filter(Boolean);
    const img = collectByKey(l, 'sources', 4)[0];
    push({
      id: l.contentId,
      title: (meta.title && meta.title.content) || '',
      owner: cleanOwner(parts[0] || ''),
      count: parseInt(String((collectByKey(l, 'thumbnailBadgeViewModel', 2)[0] || {}).text || '').replace(/\D/g, ''), 10) || 0,
      thumb: bestThumb(img)
    });
  }
  return out.slice(0, MAX_PLAYLISTS);
}

/** პლეილისტის/მიქსის HTML-იდან ტრეკები */
function parsePlaylistTracksHtml(html) {
  const data = extractInitialData(html);
  if (!data) return { title: '', items: [] };
  const renderers = collectByKey(data, 'playlistVideoRenderer', 120).concat(collectByKey(data, 'playlistPanelVideoRenderer', 120));
  const items = dedupe(renderers.map(r => toItem(
    r.videoId,
    textOf(r.title),
    cleanOwner(textOf(r.shortBylineText) || textOf(r.longBylineText))
  ))).slice(0, MAX_TRACKS);
  const header = collectByKey(data, 'playlistHeaderRenderer', 1)[0];
  const micro = collectByKey(data, 'microformatDataRenderer', 1)[0];
  const panel = collectByKey(data, 'playlist', 3).find(p => p && typeof p.title === 'string');
  const title = (header && textOf(header.title)) || (micro && micro.title) || (panel && panel.title) || '';
  return { title: String(title).trim(), items };
}

function createPlaylistService(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const getApiKey = options.getApiKey || (() => process.env.YOUTUBE_API_KEY || '');
  const log = options.log || ((...a) => console.warn('[yt-playlist]', ...a));
  const cache = new Map();
  let apiBlockedUntil = 0;

  const fromCache = (key) => {
    const hit = cache.get(key);
    return hit && Date.now() - hit.at < CACHE_TTL_MS ? hit.value : null;
  };
  const toCache = (key, value) => {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(key, { value, at: Date.now() });
  };
  const apiUsable = () => !!getApiKey() && Date.now() >= apiBlockedUntil;
  const guardApi = async (fn) => {
    try { return await fn(); } catch (err) { apiBlockedUntil = Date.now() + 10 * 60 * 1000; throw err; }
  };
  const getJson = async (url) => {
    const res = await fetchWithTimeout(fetchImpl, url);
    if (!res.ok) throw new Error(`youtube api ${res.status}`);
    return res.json();
  };

  async function searchViaHtml(q) {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=${PLAYLIST_FILTER}&hl=en`;
    const res = await fetchWithTimeout(fetchImpl, url, { headers: BROWSER_HEADERS });
    if (!res.ok) throw new Error(`youtube html ${res.status}`);
    const items = parsePlaylistSearchHtml(await res.text());
    if (!items.length) throw new Error('playlist html: no results parsed');
    return items;
  }

  async function searchViaApi(q) {
    const params = new URLSearchParams({ part: 'snippet', type: 'playlist', maxResults: String(MAX_PLAYLISTS), q, key: getApiKey() });
    const data = await getJson(`https://www.googleapis.com/youtube/v3/search?${params}`);
    return (data.items || []).map(it => ({
      id: it.id && it.id.playlistId,
      title: it.snippet && it.snippet.title,
      owner: cleanOwner(it.snippet && it.snippet.channelTitle),
      count: 0,
      thumb: it.snippet && it.snippet.thumbnails && (it.snippet.thumbnails.high || it.snippet.thumbnails.medium || {}).url || ''
    })).filter(p => p.id && p.title);
  }

  async function tracksViaApi(id) {
    const p1 = new URLSearchParams({ part: 'snippet', maxResults: String(MAX_TRACKS), playlistId: id, key: getApiKey() });
    const p2 = new URLSearchParams({ part: 'snippet', id, key: getApiKey() });
    const [list, meta] = await Promise.all([
      getJson(`https://www.googleapis.com/youtube/v3/playlistItems?${p1}`),
      getJson(`https://www.googleapis.com/youtube/v3/playlists?${p2}`).catch(() => ({}))
    ]);
    const items = dedupe((list.items || []).map(it => {
      const sn = it.snippet || {};
      return toItem(sn.resourceId && sn.resourceId.videoId, sn.title === 'Private video' || sn.title === 'Deleted video' ? '' : sn.title, cleanOwner(sn.videoOwnerChannelTitle || sn.channelTitle));
    }));
    const title = meta.items && meta.items[0] && meta.items[0].snippet && meta.items[0].snippet.title;
    return { title: title || '', items };
  }

  async function tracksViaHtml(id) {
    const isMix = /^RD/.test(id);
    const seed = isMix ? id.slice(2, 13) : '';
    const url = isMix
      ? `https://www.youtube.com/watch?v=${encodeURIComponent(seed)}&list=${encodeURIComponent(id)}&hl=en`
      : `https://www.youtube.com/playlist?list=${encodeURIComponent(id)}&hl=en`;
    const res = await fetchWithTimeout(fetchImpl, url, { headers: BROWSER_HEADERS });
    if (!res.ok) throw new Error(`youtube html ${res.status}`);
    const out = parsePlaylistTracksHtml(await res.text());
    if (!out.items.length) throw new Error('playlist html: no tracks parsed');
    return out;
  }

  /** YouTube-ის შიდა API (InnerTube): HTML-ზე უფრო საიმედოა, როცა გვერდი ბოტად გვთვლის */
  async function postInnerTube(endpoint, body) {
    const res = await fetchWithTimeout(fetchImpl, `https://www.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`, {
      method: 'POST',
      headers: { ...BROWSER_HEADERS, 'content-type': 'application/json', origin: 'https://www.youtube.com', 'x-youtube-client-name': '1', 'x-youtube-client-version': INNERTUBE_VERSION },
      body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: INNERTUBE_VERSION, hl: 'en', gl: 'US' } }, ...body })
    });
    if (!res.ok) throw new Error(`innertube ${endpoint} ${res.status}`);
    return res.json();
  }

  async function tracksViaInnerTube(id) {
    const isMix = /^RD/.test(id);
    const data = isMix
      ? await postInnerTube('next', { videoId: id.slice(2, 13), playlistId: id })
      : await postInnerTube('browse', { browseId: `VL${id}` });
    const renderers = collectByKey(data, 'playlistVideoRenderer', 120).concat(collectByKey(data, 'playlistPanelVideoRenderer', 120));
    const items = dedupe(renderers.map(r => toItem(r.videoId, textOf(r.title), cleanOwner(textOf(r.shortBylineText) || textOf(r.longBylineText)))));
    if (!items.length) throw new Error('innertube: no tracks parsed');
    const header = collectByKey(data, 'playlistHeaderRenderer', 1)[0];
    const panel = collectByKey(data, 'playlist', 3).find(p => p && typeof p.title === 'string');
    return { title: String((header && textOf(header.title)) || (panel && panel.title) || '').trim(), items: items.slice(0, MAX_TRACKS) };
  }

  return {
    async searchPlaylists({ q }) {
      const key = `s:${q.toLowerCase()}`;
      const hit = fromCache(key);
      if (hit) return hit;
      if (typeof fetchImpl !== 'function') throw new Error('fetch არ არის ხელმისაწვდომი (საჭიროა Node 18+)');
      const strategies = [['html', () => searchViaHtml(q)]];
      if (apiUsable()) strategies.push(['api', () => guardApi(() => searchViaApi(q))]);
      for (const [source, run] of strategies) {
        try {
          const items = await run();
          if (items.length) { const value = { items, source }; toCache(key, value); return value; }
        } catch (err) { log(`${source} (playlist search):`, err && err.message ? err.message : err); }
      }
      return { items: [], source: 'none' };
    },

    async getPlaylist({ id }) {
      if (!PLAYLIST_ID_RE.test(id)) return { id, title: '', items: [], source: 'none' };
      const key = `p:${id}`;
      const hit = fromCache(key);
      if (hit) return hit;
      if (typeof fetchImpl !== 'function') throw new Error('fetch არ არის ხელმისაწვდომი (საჭიროა Node 18+)');
      const strategies = [];
      if (apiUsable() && !/^RD/.test(id)) strategies.push(['api', () => guardApi(() => tracksViaApi(id))]);
      strategies.push(['html', () => tracksViaHtml(id)]);
      strategies.push(['innertube', () => tracksViaInnerTube(id)]);
      for (const [source, run] of strategies) {
        try {
          const { title, items } = await run();
          if (items.length) { const value = { id, title, items, source }; toCache(key, value); return value; }
        } catch (err) { log(`${source} (playlist ${id}):`, err && err.message ? err.message : err); }
      }
      return { id, title: '', items: [], source: 'none' };
    }
  };
}

function createPlaylistHandlers(service) {
  return {
    search: async (req, res) => {
      try {
        const q = String((req.query && req.query.q) || '').trim();
        if (!q || q.length > 200) return res.status(400).json({ items: [], error: 'bad_query' });
        const out = await service.searchPlaylists({ q });
        if (!out.items.length) return res.status(502).json({ items: [], error: 'search_failed' });
        res.json(out);
      } catch (err) {
        console.error('[yt-playlists] unexpected error:', err);
        if (!res.headersSent) res.status(500).json({ items: [], error: 'internal' });
      }
    },
    get: async (req, res) => {
      try {
        const id = String((req.query && req.query.id) || '').trim();
        if (!PLAYLIST_ID_RE.test(id)) return res.status(400).json({ items: [], error: 'bad_id' });
        const out = await service.getPlaylist({ id });
        if (!out.items.length) return res.status(502).json({ items: [], error: 'playlist_failed' });
        res.json(out);
      } catch (err) {
        console.error('[yt-playlist] unexpected error:', err);
        if (!res.headersSent) res.status(500).json({ items: [], error: 'internal' });
      }
    }
  };
}

module.exports = { createPlaylistService, createPlaylistHandlers, parsePlaylistSearchHtml, parsePlaylistTracksHtml, PLAYLIST_ID_RE };
