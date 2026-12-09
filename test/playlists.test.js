'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePlaylistSearchHtml, parsePlaylistTracksHtml, createPlaylistService, createPlaylistHandlers } = require('../lib/playlists');

const wrap = (data) => `<html><script>var ytInitialData = ${JSON.stringify(data)};</script></html>`;

test('parsePlaylistSearchHtml: playlistRenderer და ახალი lockupViewModel', () => {
  const html = wrap({ a: [
    { playlistRenderer: { playlistId: 'PLabcdefghijklmn', title: { simpleText: 'Chill Hits' }, shortBylineText: { runs: [{ text: 'Artur - Topic' }] }, videoCount: '128', thumbnails: [{ thumbnails: [{ url: 'https://i.ytimg.com/a.jpg' }, { url: 'https://i.ytimg.com/b.jpg' }] }] } },
    { lockupViewModel: { contentId: 'PLzzzzzzzzzzzzzz', contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST',
      metadata: { lockupMetadataViewModel: { title: { content: 'Drive Mix' }, metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: 'DJ X' } }] }] } } } } } },
    { lockupViewModel: { contentId: 'dQw4w9WgXcQ', contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', metadata: {} } },
    { playlistRenderer: { playlistId: 'PLabcdefghijklmn', title: { simpleText: 'dup' } } }
  ] });
  const items = parsePlaylistSearchHtml(html);
  assert.deepEqual(items.map(i => i.id), ['PLabcdefghijklmn', 'PLzzzzzzzzzzzzzz']);
  assert.equal(items[0].owner, 'Artur');
  assert.equal(items[0].count, 128);
  assert.equal(items[0].thumb, 'https://i.ytimg.com/b.jpg');
  assert.equal(items[1].title, 'Drive Mix');
  assert.equal(items[1].owner, 'DJ X');
});

test('parsePlaylistTracksHtml: playlistVideoRenderer და playlistPanelVideoRenderer (მიქსი)', () => {
  const html = wrap({ header: { playlistHeaderRenderer: { title: { simpleText: 'My list' } } }, list: [
    { playlistVideoRenderer: { videoId: 'aaaaaaaaaaa', title: { runs: [{ text: 'One' }] }, shortBylineText: { runs: [{ text: 'A' }] } } },
    { playlistPanelVideoRenderer: { videoId: 'bbbbbbbbbbb', title: { simpleText: 'Two' }, longBylineText: { runs: [{ text: 'B - Topic' }] } } },
    { playlistVideoRenderer: { videoId: 'aaaaaaaaaaa', title: { simpleText: 'dup' } } }
  ] });
  const out = parsePlaylistTracksHtml(html);
  assert.equal(out.title, 'My list');
  assert.deepEqual(out.items.map(i => i.id), ['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  assert.equal(out.items[1].channel, 'B');
});

test('service: HTML ძიება, მიქსის გვერდი watch?list=RD… და ქეში', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    const body = /results/.test(url)
      ? wrap({ x: [{ playlistRenderer: { playlistId: 'PLabcdefghijklmn', title: { simpleText: 'T' } } }] })
      : wrap({ x: [{ playlistPanelVideoRenderer: { videoId: 'ccccccccccc', title: { simpleText: 'Mix song' } } }] });
    return { ok: true, status: 200, text: async () => body, json: async () => ({}) };
  };
  const svc = createPlaylistService({ fetchImpl, getApiKey: () => '', log: () => {} });
  const s = await svc.searchPlaylists({ q: 'drive' });
  assert.equal(s.items.length, 1);
  await svc.searchPlaylists({ q: 'drive' });
  const mix = await svc.getPlaylist({ id: 'RDdQw4w9WgXcQ' });
  assert.equal(mix.items[0].id, 'ccccccccccc');
  assert.ok(calls.some(u => u.includes('watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ')));
  assert.equal(calls.filter(u => /results/.test(u)).length, 1); // მეორე ძიება ქეშიდან
});

test('handlers: ცუდი შეყვანა → 400, ცარიელი → 502', async () => {
  const svc = { searchPlaylists: async () => ({ items: [] }), getPlaylist: async () => ({ items: [] }) };
  const h = createPlaylistHandlers(svc);
  const mk = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
  let r = mk(); await h.search({ query: {} }, r); assert.equal(r.code, 400);
  r = mk(); await h.search({ query: { q: 'x' } }, r); assert.equal(r.code, 502);
  r = mk(); await h.get({ query: { id: '../x' } }, r); assert.equal(r.code, 400);
  r = mk(); await h.get({ query: { id: 'PLabcdefghijklmn' } }, r); assert.equal(r.code, 502);
});

test('getPlaylist: HTML ჩავარდა → InnerTube-ით ტრეკები იტვირთება', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push(String(url));
    if (String(url).includes('/youtubei/v1/browse')) {
      assert.equal(JSON.parse(init.body).browseId, 'VLPLabcdefghijklmn');
      return { ok: true, json: async () => ({ list: [{ playlistVideoRenderer: { videoId: 'ddddddddddd', title: { simpleText: 'Via IT' }, shortBylineText: { runs: [{ text: 'X' }] } } }] }) };
    }
    return { ok: false, status: 429, text: async () => '' };
  };
  const svc = createPlaylistService({ fetchImpl, getApiKey: () => '', log: () => {} });
  const out = await svc.getPlaylist({ id: 'PLabcdefghijklmn' });
  assert.equal(out.source, 'innertube');
  assert.equal(out.items[0].id, 'ddddddddddd');
});
