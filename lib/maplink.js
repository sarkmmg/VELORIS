'use strict';

/**
 * Google Maps ლინკის გაშიფვრა (მათ შორის მოკლე maps.app.goo.gl): კოორდინატები ან ადგილის სახელი.
 * უსაფრთხოება: მხოლოდ დაშვებული ჰოსტები, redirect-ები ხელით და ლიმიტით (SSRF-ის წინააღმდეგ).
 */

const ALLOWED = [/^maps\.app\.goo\.gl$/i, /^goo\.gl$/i, /^g\.co$/i, /^(www\.)?google\.[a-z.]+$/i, /^maps\.google\.[a-z.]+$/i];
const MAX_HOPS = 5;
const TIMEOUT_MS = 5000;

function allowedUrl(u) {
  try {
    const url = new URL(u);
    if (url.protocol !== 'https:') return null;
    if (!ALLOWED.some((re) => re.test(url.hostname))) return null;
    if (/(^|\.)google\./i.test(url.hostname) && !/^\/(maps|url)/i.test(url.pathname) && !/^\/maps/i.test(url.pathname)) return null;
    return url;
  } catch (e) { return null; }
}

const okLL = (la, lo) => Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180;

function parseMapsUrl(raw) {
  const s = String(raw || '');
  let m = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (m && okLL(+m[1], +m[2])) return { lat: +m[1], lon: +m[2], name: placeName(s) };
  m = s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (m && okLL(+m[1], +m[2])) return { lat: +m[1], lon: +m[2], name: placeName(s) };
  m = s.match(/[?&](?:q|ll|query|destination|daddr|center)=(-?\d+(?:\.\d+)?)(?:,|%2C)(-?\d+(?:\.\d+)?)/i);
  if (m && okLL(+m[1], +m[2])) return { lat: +m[1], lon: +m[2], name: '' };
  const name = placeName(s) || queryName(s);
  return name ? { name } : null;
}

function placeName(s) {
  const m = s.match(/\/maps\/place\/([^/@?]+)/);
  if (!m) return '';
  try { return decodeURIComponent(m[1].replace(/\+/g, ' ')).slice(0, 120); } catch (e) { return ''; }
}
function queryName(s) {
  const m = s.match(/[?&]q=([^&]+)/);
  if (!m) return '';
  try { return decodeURIComponent(m[1].replace(/\+/g, ' ')).slice(0, 120); } catch (e) { return ''; }
}

async function resolveMapLink(input, fetchImpl = fetch) {
  let url = allowedUrl(input);
  if (!url) return null;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const direct = parseMapsUrl(url.href);
    if (direct && Number.isFinite(direct.lat)) return direct;
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    let res;
    try { res = await fetchImpl(url.href, { redirect: 'manual', signal: ctl.signal, headers: { 'user-agent': 'Mozilla/5.0' } }); }
    catch (e) { return direct; } finally { clearTimeout(t); }
    const loc = res.headers && res.headers.get && res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      const next = allowedUrl(new URL(loc, url).href);
      if (!next) { return parseMapsUrl(new URL(loc, url).href); }
      url = next;
      continue;
    }
    return direct;
  }
  return null;
}

function createMapLinkHandler(fetchImpl) {
  return async (req, res) => {
    try {
      const r = await resolveMapLink(String(req.query.url || '').slice(0, 500), fetchImpl);
      if (!r) return res.status(404).json({ ok: false, error: 'not_resolved' });
      res.json({ ok: true, ...r });
    } catch (e) { res.status(500).json({ ok: false, error: 'server' }); }
  };
}

module.exports = { parseMapsUrl, resolveMapLink, createMapLinkHandler, allowedUrl };
