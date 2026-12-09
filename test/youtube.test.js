'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseResultsHtml, createYoutubeSearch, createSearchHandler } = require('../lib/youtube');

// რეალური YouTube გვერდის სტრუქტურის შემამცირებელი ნიმუში (ytInitialData ჩაშენებულია <script>-ში)
function fixtureHtml() {
  const data = {
    contents: { twoColumnSearchResultsRenderer: { primaryContents: { sectionListRenderer: { contents: [
      { itemSectionRenderer: { contents: [
        { videoRenderer: { videoId: 'dQw4w9WgXcQ', title: { runs: [{ text: 'Song } with { braces' }, { text: ' "quoted"' }] }, ownerText: { runs: [{ text: 'Channel A' }] } } },
        { adSlotRenderer: { x: 1 } },
        { videoRenderer: { videoId: 'jfKfPfyJRdk', title: { simpleText: 'lofi radio' }, longBylineText: { runs: [{ text: 'Lofi Girl' }] } } },
        { videoRenderer: { videoId: 'dQw4w9WgXcQ', title: { simpleText: 'duplicate' } } },
        { videoRenderer: { videoId: 'short', title: { simpleText: 'bad id' } } }
      ] } }
    ] } } } }
  };
  return `<html><body><script nonce="x">var ytInitialData = ${JSON.stringify(data)};</script><script>other()</script></body></html>`;
}

test('parseResultsHtml: ამოიღებს ვიდეოებს, ფრჩხილებიან სათაურებს, აფილტრავს დუბლიკატებსა და ცუდ ID-ებს', () => {
  const items = parseResultsHtml(fixtureHtml());
  assert.deepEqual(items.map(i => i.id), ['dQw4w9WgXcQ', 'jfKfPfyJRdk']);
  assert.equal(items[0].title, 'Song } with { braces "quoted"');
  assert.equal(items[0].channel, 'Channel A');
  assert.equal(items[1].channel, 'Lofi Girl');
  assert.equal(items[0].thumb, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
});

test('parseResultsHtml: regex სარეზერვო, როცა ytInitialData არ იპარსება', () => {
  const html = 'junk "videoRenderer":{"videoId":"abcdefghijk","thumbnail":{},"title":{"runs":[{"text":"Fallback \\u0026 title"}]}} junk';
  const items = parseResultsHtml(html);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Fallback & title');
});

test('parseResultsHtml: ცარიელი/უცნაური შეყვანა არ ვარდება', () => {
  assert.deepEqual(parseResultsHtml(''), []);
  assert.deepEqual(parseResultsHtml('ytInitialData = {broken'), []);
});

test('search: API წარმატება, შემდეგ კეში', async () => {
  let calls = 0;
  const fetchImpl = async (url) => {
    calls++;
    assert.match(url, /googleapis\.com\/youtube\/v3\/search/);
    assert.match(url, /videoCategoryId=10/);
    return { ok: true, json: async () => ({ items: [{ id: { videoId: 'dQw4w9WgXcQ' }, snippet: { title: 'T', channelTitle: 'C' } }] }) };
  };
  const search = createYoutubeSearch({ fetchImpl, getApiKey: () => 'KEY', log: () => {} });
  const a = await search({ q: 'Test', music: true });
  const b = await search({ q: 'test', music: true });
  assert.equal(a.source, 'api');
  assert.equal(b.cached, true);
  assert.equal(calls, 1);
});

test('search: API-ს კვოტა ამოიწურა → HTML fallback; შემდეგ მოთხოვნაზე API 10 წუთით გამორთულია', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url.includes('googleapis') ? 'api' : 'html');
    if (url.includes('googleapis')) return { ok: false, status: 403 };
    return { ok: true, text: async () => fixtureHtml() };
  };
  const search = createYoutubeSearch({ fetchImpl, getApiKey: () => 'KEY', log: () => {} });
  const a = await search({ q: 'one' });
  assert.equal(a.source, 'html');
  await search({ q: 'two' });
  assert.deepEqual(seen, ['api', 'html', 'html']);
});

test('search: ყველაფერი ჩავარდა → ცარიელი შედეგი, გამონაკლისი არ გადის', async () => {
  const search = createYoutubeSearch({ fetchImpl: async () => { throw new Error('network'); }, getApiKey: () => '', log: () => {} });
  const out = await search({ q: 'x' });
  assert.deepEqual(out.items, []);
});

test('handler: 400 ცარიელ q-ზე, 502 ჩავარდნაზე, 200 წარმატებაზე', async () => {
  const mkRes = () => ({ code: 200, body: null, headersSent: false,
    status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, set() { return this; } });
  const ok = createSearchHandler(async () => ({ items: [{ id: 'dQw4w9WgXcQ', title: 't' }], source: 'api' }));
  const fail = createSearchHandler(async () => ({ items: [] }));
  const boom = createSearchHandler(async () => { throw new Error('x'); });

  let r = mkRes(); await ok({ query: {} }, r); assert.equal(r.code, 400);
  r = mkRes(); await ok({ query: { q: 'a'.repeat(201) } }, r); assert.equal(r.code, 400);
  r = mkRes(); await ok({ query: { q: 'song', music: '1' } }, r); assert.equal(r.code, 200); assert.equal(r.body.items.length, 1);
  r = mkRes(); await fail({ query: { q: 'song' } }, r); assert.equal(r.code, 502);
  const origErr = console.error; console.error = () => {};
  r = mkRes(); await boom({ query: { q: 'song' } }, r); assert.equal(r.code, 500);
  console.error = origErr;
});

test('გვერდები: HTML რეჟიმში "მეტი" სხვა დალაგებით, API-ში ნამდვილი pageToken', async () => {
  const urls = [];
  const htmlFetch = async (url) => { urls.push(url); return { ok: true, text: async () => fixtureHtml() }; };
  const search = createYoutubeSearch({ fetchImpl: htmlFetch, getApiKey: () => '', log: () => {} });
  const p1 = await search({ q: 'x' });
  assert.equal(p1.nextPageToken, 'h:1');
  const p2 = await search({ q: 'x', pageToken: p1.nextPageToken });
  assert.equal(p2.nextPageToken, 'h:2');
  assert.ok(urls[1].includes('sp=CAISAhAB'));
  const p4 = await search({ q: 'x', pageToken: 'h:3' });
  assert.equal(p4.nextPageToken, '');

  let apiUrl = '';
  const apiFetch = async (url) => { apiUrl = url; return { ok: true, json: async () => ({ nextPageToken: 'NEXT123', items: [{ id: { videoId: 'dQw4w9WgXcQ' }, snippet: { title: 'T', channelTitle: 'C' } }] }) }; };
  const apiSearch = createYoutubeSearch({ fetchImpl: apiFetch, getApiKey: () => 'KEY', log: () => {} });
  const a = await apiSearch({ q: 'y', pageToken: 'CAUQAA' });
  assert.ok(apiUrl.includes('pageToken=CAUQAA'));
  assert.equal(a.nextPageToken, 'NEXT123');
});
