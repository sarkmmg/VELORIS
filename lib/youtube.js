'use strict';

/**
 * YouTube ძიება სერვერზე (CORS-ისა და ბრაუზერის შეზღუდვების გვერდისავლით).
 * სტრატეგიები თანმიმდევრობით, თითოეული try/catch-ში (Zero-Crash):
 *   1) YouTube Data API v3 (თუ YOUTUBE_API_KEY არის)  — კვოტის ამოწურვისას გადადის შემდეგზე
 *   2) პირდაპირი YouTube HTML პარსინგი (ytInitialData)
 * გარე ბიბლიოთეკა არ სჭირდება — Node 18+ ჩაშენებული fetch საკმარისია.
 */

const MAX_RESULTS = 24;
const VIDEO_ID_RE = /^[\w-]{11}$/;
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX = 200;
const FETCH_TIMEOUT_MS = 6000;

const BROWSER_HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  'accept-language': 'ka,en-US;q=0.8,en;q=0.6',
  // EU consent-გვერდის გვერდის ავლა
  cookie: 'CONSENT=YES+cb; SOCS=CAI'
};

function thumbFor(id) {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

function toItem(id, title, channel) {
  return { id, title: String(title || '').trim(), channel: String(channel || '').trim(), thumb: thumbFor(id) };
}

function dedupe(items) {
  const seen = new Set();
  const out = [];
  for (const it of items) {
    if (!it || !VIDEO_ID_RE.test(it.id) || !it.title || seen.has(it.id)) continue;
    seen.add(it.id);
    out.push(it);
    if (out.length >= MAX_RESULTS) break;
  }
  return out;
}

async function fetchWithTimeout(fetchImpl, url, init = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// HTML-ის რეჟიმში "მეტი" = იგივე ძიება სხვა დალაგებით (შედეგები განსხვავებულია, კლიენტი დუბლიკატებს ფილტრავს)
const HTML_PAGES = ['EgIQAQ%253D%253D', 'CAISAhAB', 'CAMSAhAB', 'CAESAhAB'];

function htmlPageIndex(pageToken) {
  const m = /^h:(\d)$/.exec(pageToken || '');
  return m ? Math.min(Number(m[1]), HTML_PAGES.length - 1) : 0;
}

/** 1) YouTube Data API v3 */
async function searchViaApi({ q, music, apiKey, fetchImpl, pageToken }) {
  const params = new URLSearchParams({
    part: 'snippet', type: 'video', maxResults: String(MAX_RESULTS),
    videoEmbeddable: 'true', safeSearch: 'none', q, key: apiKey
  });
  if (music) params.set('videoCategoryId', '10');
  if (pageToken) params.set('pageToken', pageToken);
  const res = await fetchWithTimeout(fetchImpl, `https://www.googleapis.com/youtube/v3/search?${params}`);
  if (!res.ok) throw new Error(`youtube api ${res.status}`);
  const data = await res.json();
  const items = dedupe((data.items || []).map(it => toItem(it.id && it.id.videoId, it.snippet && it.snippet.title, it.snippet && it.snippet.channelTitle)));
  return { items, nextPageToken: data.nextPageToken || '' };
}

/** ytInitialData JSON-ის ამოღება HTML-იდან */
function extractInitialData(html) {
  const marker = html.indexOf('ytInitialData');
  if (marker === -1) return null;
  const start = html.indexOf('{', marker);
  if (start === -1) return null;
  // ბალანსირებული ფრჩხილების სკანირება (სტრიქონებისა და escape-ების გათვალისწინებით)
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(html.slice(start, i + 1)); } catch (e) { return null; }
      }
    }
  }
  return null;
}

function textOf(node) {
  if (!node) return '';
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map(r => r.text || '').join('');
  return '';
}

/** JSON-ში videoRenderer ობიექტების პოვნა (გაუსაძლისი სიღრმისგან დაცვით) */
function collectVideoRenderers(root) {
  const found = [];
  const stack = [{ node: root, depth: 0 }];
  while (stack.length && found.length < 80) {
    const { node, depth } = stack.pop();
    if (!node || typeof node !== 'object' || depth > 14) continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push({ node: node[i], depth: depth + 1 });
      continue;
    }
    if (node.videoRenderer && node.videoRenderer.videoId) found.push(node.videoRenderer);
    const keys = Object.keys(node);
    for (let i = keys.length - 1; i >= 0; i--) {
      if (keys[i] !== 'videoRenderer') stack.push({ node: node[keys[i]], depth: depth + 1 });
    }
  }
  return found;
}

function parseResultsHtml(html) {
  const data = extractInitialData(html);
  let items = [];
  if (data) {
    items = collectVideoRenderers(data).map(v =>
      toItem(v.videoId, textOf(v.title), textOf(v.ownerText) || textOf(v.longBylineText)));
  }
  if (!items.length) {
    // სარეზერვო regex (თუ JSON სტრუქტურა შეიცვალა)
    const re = /"videoRenderer":\{"videoId":"([\w-]{11})"[\s\S]{0,1500}?"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/g;
    let m;
    while ((m = re.exec(html)) && items.length < 60) {
      let title = m[2];
      try { title = JSON.parse(`"${m[2]}"`); } catch (e) {}
      items.push(toItem(m[1], title, ''));
    }
  }
  return dedupe(items);
}

/** 2) პირდაპირი HTML პარსინგი */
async function searchViaHtml({ q, fetchImpl, pageToken }) {
  const idx = htmlPageIndex(pageToken);
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=${HTML_PAGES[idx]}&hl=en`;
  const res = await fetchWithTimeout(fetchImpl, url, { headers: BROWSER_HEADERS });
  if (!res.ok) throw new Error(`youtube html ${res.status}`);
  const items = parseResultsHtml(await res.text());
  if (!items.length) throw new Error('youtube html: no results parsed');
  return { items, nextPageToken: idx + 1 < HTML_PAGES.length ? `h:${idx + 1}` : '' };
}

function createYoutubeSearch(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const getApiKey = options.getApiKey || (() => process.env.YOUTUBE_API_KEY || '');
  const log = options.log || ((...a) => console.warn('[yt-search]', ...a));
  const cache = new Map();
  let apiBlockedUntil = 0; // კვოტის/გასაღების შეცდომის შემდეგ API დროებით გამოვრთოთ

  return async function search({ q, music = false, pageToken = '' }) {
    const key = `${music ? 'm' : 'v'}:${pageToken}:${q.toLowerCase()}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return { items: hit.items, nextPageToken: hit.nextPageToken, source: hit.source, cached: true };

    if (typeof fetchImpl !== 'function') throw new Error('fetch არ არის ხელმისაწვდომი (საჭიროა Node 18+)');

    const strategies = [];
    const apiKey = getApiKey();
    const htmlToken = pageToken.startsWith('h:');
    if (apiKey && !htmlToken && Date.now() >= apiBlockedUntil) {
      strategies.push(['api', async () => {
        try {
          return await searchViaApi({ q, music, apiKey, fetchImpl, pageToken });
        } catch (err) {
          apiBlockedUntil = Date.now() + 10 * 60 * 1000;
          throw err;
        }
      }]);
    }
    strategies.push(['html', () => searchViaHtml({ q, fetchImpl, pageToken: htmlToken ? pageToken : '' })]);

    for (const [source, run] of strategies) {
      try {
        const { items, nextPageToken } = await run();
        if (items.length) {
          if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
          cache.set(key, { items, nextPageToken, source, at: Date.now() });
          return { items, nextPageToken, source, cached: false };
        }
      } catch (err) {
        log(`${source} ვერ მუშაობს:`, err && err.message ? err.message : err);
      }
    }
    return { items: [], nextPageToken: '', source: 'none', cached: false };
  };
}

function createSearchHandler(search) {
  return async (req, res) => {
    try {
      const q = String((req.query && req.query.q) || '').trim();
      if (!q || q.length > 200) {
        return res.status(400).json({ items: [], error: 'bad_query' });
      }
      const music = req.query.music === '1' || req.query.music === 'true';
      const pageToken = /^[\w-]{1,200}$/.test(String(req.query.pageToken || '')) ? String(req.query.pageToken) : '';
      const out = await search({ q, music, pageToken });
      if (!out.items.length) return res.status(502).json({ items: [], error: 'search_failed' });
      res.set && res.set('Cache-Control', 'public, max-age=60');
      res.json(out);
    } catch (err) {
      console.error('[yt-search] unexpected error:', err);
      if (!res.headersSent) res.status(500).json({ items: [], error: 'internal' });
    }
  };
}

module.exports = {
  createYoutubeSearch, createSearchHandler, parseResultsHtml, extractInitialData,
  // საერთო დამხმარეები (lib/playlists.js)
  textOf, toItem, dedupe, fetchWithTimeout, BROWSER_HEADERS, VIDEO_ID_RE
};
