/* რეკომენდაციები: უსასრულო, პერსონალიზებული ფიდი YouTube-ისთვის და YT Music-ისთვის.
   ინტერესების წყაროები: ისტორია, მოწონებულები, ხშირად მოსმენილი, Google-ის ლაიქები/გამოწერები/პლეილისტები.
   სია ბოლოს არ აქვს: ქვერიების ბრუნვა + გვერდები + მოდიფიკატორები. */

const HIST_KEY = 'teslamedia_history_v1';
const GTASTE_KEY = 'teslamedia_gtaste_v1';
const DISC_TOPICS = {
  youtube: ['ტრენდული ვიდეოები', 'ქართული გადაცემები', 'Tesla მიმოხილვა', 'ტექნოლოგიები სიახლეები', 'დოკუმენტური ფილმები', 'იუმორი კომედია', 'მოგზაურობა საქართველო', 'სპორტი მიმოხილვა', 'კულინარია რეცეპტები', 'ფილმების ტრეილერები', 'პოდკასტი ინტერვიუ', 'მეცნიერება ახსნილი', 'ავტომობილები ტესტი', 'ბუნება 4K', 'ისტორია დოკუმენტური', 'ახალი ამბები', 'გიტარა გაკვეთილი', 'ბავშვებისთვის მულტფილმები', 'კოსმოსი', 'ელექტრომობილები'],
  music: ['ქართული ჰიტები', 'პოპულარული ჰიტები', 'chill lofi', 'rock classics', 'jazz relax', '90s hits', 'acoustic covers', 'ახალი რელიზები', 'electronic drive', 'hip hop', 'ქართული ფოლკი', 'classical piano', 'soul rnb', 'indie', 'deep house', 'latin hits', 'country road trip', 'metal', 'reggae', 'ქართული როკი']
};
const DISC_MODS = ['', 'new', 'best', 'live', '2026', 'top', 'mix', 'playlist'];
const feeds = {};

function shuffleArr(a) { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }
const cleanChannel = (c) => String(c || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s*(Official|ოფიციალური).*$/i, '').trim();
function titleTerm(t) {
  const base = String(t || '').replace(/[(\[].*?[)\]]/g, '').replace(/official|video|audio|lyrics|clip|ვიდეო|კლიპი|hd|4k/gi, '').split(/[-–|:]/)[0].trim();
  return base.split(/\s+/).slice(0, 4).join(' ');
}

// ───────────── ისტორია ─────────────
function loadHistory() {
  try { appState.history = JSON.parse(localStorage.getItem(HIST_KEY) || '[]').filter((h) => h && h.track && h.track.id); } catch (e) { appState.history = []; }
}
function recordHistory(track, ctx) {
  if (!track || !track.id) return;
  const h = (appState.history || []).filter((x) => !(x.track.id === track.id && x.ctx === ctx));
  h.unshift({ track: sanitizeTrack(track), ctx: ctx === 'music' ? 'music' : 'youtube', at: Date.now() });
  appState.history = h.slice(0, 150);
  try { localStorage.setItem(HIST_KEY, JSON.stringify(appState.history)); } catch (e) {}
  renderPersonalShelves();
}
const historyTracks = (ctx) => (appState.history || []).filter((h) => h.ctx === ctx).map((h) => h.track);

// ───────────── Google-ის მონაცემები (ლაიქები, გამოწერები, პლეილისტები) ─────────────
async function gApi(path, params = {}) {
  const tok = appState.googleAccessToken;
  if (!tok) return null;
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${tok}` } });
  if (res.status === 401) { appState.googleTokenExpired = true; return null; }
  if (!res.ok) return null;
  return res.json();
}

function loadCachedGoogleTaste() {
  try {
    const c = JSON.parse(localStorage.getItem(GTASTE_KEY) || 'null');
    if (c) { appState.myPlaylists = c.playlists || []; appState.mySubs = c.subs || []; appState.gtasteAt = c.at || 0; }
  } catch (e) {}
}

async function loadGoogleTaste(force = false) {
  if (!appState.googleAccessToken) return;
  if (!force && Date.now() - (appState.gtasteAt || 0) < 6 * 3600 * 1000) return;
  try {
    const [pl, subs, likes] = await Promise.all([
      gApi('playlists', { part: 'snippet,contentDetails', mine: 'true', maxResults: '50' }),
      gApi('subscriptions', { part: 'snippet', mine: 'true', maxResults: '50', order: 'relevance' }),
      gApi('videos', { part: 'snippet', myRating: 'like', maxResults: '50' })
    ]);
    if (appState.googleTokenExpired) { showToast('🔑 Google სესია ამოიწურა — ანგარიშიდან თავიდან შედი, რომ რეკომენდაციები შენს ინტერესებზე იყოს'); return; }
    if (pl) appState.myPlaylists = (pl.items || []).map((p) => ({ id: p.id, title: p.snippet.title, owner: p.snippet.channelTitle || '', count: p.contentDetails ? p.contentDetails.itemCount : 0, thumb: (p.snippet.thumbnails && (p.snippet.thumbnails.medium || p.snippet.thumbnails.default) || {}).url || '' }));
    if (subs) appState.mySubs = (subs.items || []).map((s) => cleanChannel(s.snippet.title)).filter(Boolean);
    if (likes) (likes.items || []).forEach((v) => { appState.likedTracks[v.id] = sanitizeTrack({ id: v.id, title: v.snippet.title, channel: v.snippet.channelTitle, thumb: (v.snippet.thumbnails && (v.snippet.thumbnails.high || v.snippet.thumbnails.medium) || {}).url }); });
    appState.gtasteAt = Date.now();
    try { localStorage.setItem(GTASTE_KEY, JSON.stringify({ playlists: appState.myPlaylists, subs: appState.mySubs, at: appState.gtasteAt })); } catch (e) {}
    saveTasteData();
    renderPersonalShelves();
    Object.values(feeds).forEach((f) => { f.qlist = []; });   // ახალი ინტერესები → ახალი ქვერიები
  } catch (e) {}
}

// ───────────── ფიდი ─────────────
function personalTerms(ctx) {
  const out = new Map();
  const suffix = ctx === 'music' ? ' songs' : '';
  const add = (q, w) => { q = String(q || '').trim(); if (q.length < 3) return; const k = q.toLowerCase(); const o = out.get(k) || { q, w: 0 }; o.w += w; out.set(k, o); };
  historyTracks(ctx).slice(0, 25).forEach((t, i) => { add(cleanChannel(t.channel) + suffix, 3 - i * 0.08); add(titleTerm(t.title) + (ctx === 'music' ? ' mix' : ''), 2 - i * 0.05); });
  Object.values(appState.playCounts || {}).sort((a, b) => (b.count || 0) - (a.count || 0)).slice(0, 10).forEach((x) => add(cleanChannel(x.track.channel) + suffix, 2 + Math.min(x.count || 0, 5) * 0.3));
  Object.values(appState.likedTracks || {}).slice(-20).forEach((t) => { add(cleanChannel(t.channel) + suffix, 2.5); add(titleTerm(t.title) + (ctx === 'music' ? ' mix' : ''), 1.5); });
  if (ctx === 'youtube') (appState.mySubs || []).slice(0, 40).forEach((c) => add(c, 2));
  return [...out.values()].map((o) => ({ q: o.q, s: o.w * (0.6 + Math.random() * 0.8) })).sort((a, b) => b.s - a.s).map((o) => o.q);
}

function createFeed(ctx, fixedQueries) {
  return { ctx, fixed: fixedQueries || null, qlist: [], qi: 0, tokens: {}, seen: new Set(), mod: 0, busy: false };
}

function buildFeedQueries(feed) {
  const mod = DISC_MODS[feed.mod % DISC_MODS.length];
  const withMod = (q) => (mod ? `${q} ${mod}` : q);
  let list;
  if (feed.fixed) list = feed.fixed.map(withMod);
  else {
    const P = personalTerms(feed.ctx).slice(0, 24);
    const F = shuffleArr(DISC_TOPICS[feed.ctx]);
    list = [];
    while (P.length || F.length) {
      if (P.length) list.push(P.shift());
      if (P.length) list.push(P.shift());
      if (F.length) list.push(F.shift());
    }
    list = list.map(withMod);
  }
  feed.qlist = list; feed.qi = 0;
}

async function feedNext(feed, want = 16) {
  const fresh = [];
  let guard = 0, emptyRounds = 0;
  const recent = new Set(historyTracks(feed.ctx).slice(0, 20).map((t) => t.id));
  while (fresh.length < want && guard++ < 6) {
    if (!feed.qlist.length || feed.qi >= feed.qlist.length) buildFeedQueries(feed);
    const batch = [];
    for (let k = 0; k < 3 && feed.qi < feed.qlist.length; k++) { const q = feed.qlist[feed.qi++]; if (!batch.includes(q)) batch.push(q); }
    const results = await Promise.all(batch.map(async (q) => {
      const tok = feed.tokens[q];
      if (tok === 'END') return [];
      const r = await fetchYouTubeVideos({ query: q, isMusic: feed.ctx === 'music', pageToken: tok || '' });
      feed.tokens[q] = r.nextPageToken || 'END';
      return r.items || [];
    }));
    const before = fresh.length;
    const max = Math.max(0, ...results.map((r) => r.length));
    for (let i = 0; i < max; i++) results.forEach((r) => { const it = r[i]; if (it && !feed.seen.has(it.id) && !recent.has(it.id)) { feed.seen.add(it.id); fresh.push(it); } });
    if (fresh.length === before) { if (++emptyRounds >= 2) { feed.mod++; feed.qlist = []; emptyRounds = 0; } } else emptyRounds = 0;
  }
  return fresh;
}

// ───────────── თაროები (ისტორია / მოწონებული / Google პლეილისტები) ─────────────
function shelfBlockHtml({ key, title, ctx, shuffle = true }) {
  return `<div id="pshelf-${key}" class="bg-zinc-900/50 border border-zinc-800/70 rounded-3xl p-4 space-y-3 hidden">
    <div class="flex items-center justify-between gap-2">
      <button type="button" onclick="openShelfPanel('${key}','${ctx}')" class="text-left text-sm sm:text-base font-extrabold text-white tracking-tight hover:text-red-300">${title} <span class="text-zinc-500 text-xs">›</span></button>
      <div class="flex items-center gap-3 shrink-0">
        ${shuffle ? `<button type="button" onclick="shuffleShelf('${key}','${ctx}')" class="text-xs font-bold text-zinc-300 hover:text-white">🔀 შემთხვევითი</button>` : ''}
        <button type="button" onclick="openShelfPanel('${key}','${ctx}')" class="text-xs font-bold text-red-400 hover:text-red-300">ყველა →</button>
      </div>
    </div>
    <div id="pshelf-row-${key}" class="flex items-stretch gap-3.5 overflow-x-auto no-scrollbar pb-2"></div>
  </div>`;
}

const PERSONAL_SHELVES = [
  { key: 'yt_history', ctx: 'youtube', title: '🕘 ისტორია', get: () => historyTracks('youtube') },
  { key: 'yt_liked', ctx: 'youtube', title: '❤️ მოწონებული ვიდეოები', get: () => Object.values(appState.likedTracks || {}).reverse() },
  { key: 'm_history', ctx: 'music', title: '🕘 ისტორია', get: () => historyTracks('music') },
  { key: 'm_new_for_you', ctx: 'music', title: '✨ შენთვის შერჩეული', get: () => (appState.musicShelves.m_new_for_you || []) }
];

function buildPersonalContainers() {
  const yt = document.getElementById('ytPersonal');
  if (yt) yt.innerHTML = PERSONAL_SHELVES.filter((s) => s.ctx === 'youtube').map((s) => shelfBlockHtml(s)).join('') +
    `<div id="pshelf-g_playlists" class="hidden space-y-2"><h3 class="text-sm sm:text-base font-extrabold text-white">📚 შენი Google პლეილისტები</h3><div id="pshelf-row-g_playlists" class="pl-row"></div></div>`;
  const mu = document.getElementById('musicPersonal');
  if (mu) mu.innerHTML = PERSONAL_SHELVES.filter((s) => s.ctx === 'music').map((s) => shelfBlockHtml(s)).join('');
}

function renderPersonalShelves() {
  PERSONAL_SHELVES.forEach((s) => {
    const items = (s.get() || []).slice(0, 30);
    appState.musicShelves[s.key] = items;
    const block = document.getElementById(`pshelf-${s.key}`);
    const row = document.getElementById(`pshelf-row-${s.key}`);
    if (!block || !row) return;
    block.classList.toggle('hidden', !items.length);
    if (items.length) row.innerHTML = renderHorizontalCardsHtml(items, s.key, s.ctx);
  });
  const gp = document.getElementById('pshelf-row-g_playlists');
  if (gp) {
    const list = appState.myPlaylists || [];
    document.getElementById('pshelf-g_playlists')?.classList.toggle('hidden', !list.length);
    gp.innerHTML = list.map((p) => playlistCardHtml(p, 'youtube')).join('');
    observePlaylistCards(gp);
  }
}

// ───────────── სრული სიის პანელი + შემთხვევითი ჩართვა ─────────────
function shelfSource(key) {
  const def = (typeof MUSIC_SHELF_DEFINITIONS !== 'undefined') && MUSIC_SHELF_DEFINITIONS.find((d) => d.key === key);
  return def || null;
}

async function openShelfPanel(key, ctx) {
  const def = shelfSource(key);
  const p = PERSONAL_SHELVES.find((s) => s.key === key);
  const title = def ? def.title : (p ? p.title : key);
  let items = (key === 'liked' ? Object.values(appState.likedTracks || {}).reverse() : (p ? p.get() : (appState.musicShelves[key] || []))) || [];
  let loader = null;
  if (def && def.query) {
    const state = { token: shelfTokens[key] || '', done: false };
    loader = async () => {
      if (state.done) return { items: [], done: true };
      const r = await fetchYouTubeVideos({ query: def.query, isMusic: ctx === 'music', pageToken: state.token });
      state.token = r.nextPageToken || ''; if (!state.token) state.done = true;
      return { items: r.items, done: state.done };
    };
    if (!items.length) { const first = await loader(); items = first.items; }
  }
  openListPanel(title, items, ctx, loader);
}

function openListPanel(title, items, ctx, loader) {
  const panel = document.getElementById('searchPanel');
  if (!panel) return;
  appState.searchSeq += 1;
  appState.searchQuery = title; appState.searchCtx = ctx === 'music' ? 'music' : 'youtube';
  appState.searchItems = [...items]; appState.searchNextToken = '';
  appState.panelLoader = loader || null;
  panel.classList.remove('hidden'); panel.scrollTop = 0;
  document.body.classList.add('search-open');
  document.getElementById('searchPanelTitle').textContent = title;
  const status = document.getElementById('searchPanelStatus');
  status.textContent = items.length ? '' : 'სია ცარიელია'; status.classList.toggle('hidden', !!items.length);
  document.getElementById('searchPlaylistsBlock')?.classList.add('hidden');
  renderSearchGrid();
  document.getElementById('searchPanelMore')?.classList.toggle('hidden', !loader);
}

function shufflePanel() {
  if (!appState.searchItems.length) return;
  appState.mediaContext = appState.searchCtx;
  appState.queue = shuffleArr(appState.searchItems);
  playTrackAtIndex(0);
  showToast('🔀 შემთხვევითი რიგით');
  if (appState.searchCtx === 'music') extendQueueWithSimilar(appState.queue[0], true);
}

async function shuffleShelf(key, ctx) {
  let items = appState.musicShelves[key] || [];
  if (key === 'liked') items = Object.values(appState.likedTracks || {});
  if (!items.length) { const def = shelfSource(key); if (def && def.query) items = (await fetchYouTubeVideos({ query: def.query, isMusic: ctx === 'music' })).items; }
  if (!items.length) { showToast('სია ცარიელია'); return; }
  appState.mediaContext = ctx === 'music' ? 'music' : 'youtube';
  appState.queue = shuffleArr(items);
  playTrackAtIndex(0);
  showToast('🔀 შემთხვევითი რიგით');
  if (ctx === 'music') extendQueueWithSimilar(appState.queue[0], true);
}

async function playRandomMusic() {
  showToast('🎲 ვარჩევ მუსიკას...');
  const feed = feeds.music || (feeds.music = createFeed('music'));
  const items = await feedNext(feed, 20);
  if (!items.length) { showToast('⚠️ მუსიკა ვერ ჩაიტვირთა'); return; }
  appState.mediaContext = 'music';
  appState.queue = shuffleArr(items);
  playTrackAtIndex(0);
  extendQueueWithSimilar(appState.queue[0], true);
}

// ───────────── "მსგავსი სიმღერები" — არჩევის შემდეგ რიგი ივსება შემთხვევითი, მსგავსი ტრეკებით ─────────────
let extending = false;
async function extendQueueWithSimilar(seed, rebuildAfterSeed = false) {
  if (!seed || extending) return;
  extending = true;
  try {
    let items = (await fetchPlaylistTracks(`RD${seed.id}`)).items;
    if (!items.length) items = (await fetchYouTubeVideos({ query: `${cleanChannel(seed.channel)} ${titleTerm(seed.title)}`, isMusic: appState.mediaContext === 'music' })).items;
    const have = new Set(appState.queue.map((t) => t.id));
    const extra = shuffleArr(items.filter((t) => t.id !== seed.id && !have.has(t.id)));
    if (!extra.length) return;
    const cur = appState.queue[appState.currentIndex];
    if (rebuildAfterSeed && cur && cur.id === seed.id) {
      // მიმდინარეს უკან დარჩენილი რიგი + მსგავსები ერთად ირევა
      const rest = shuffleArr([...appState.queue.slice(appState.currentIndex + 1), ...extra]);
      appState.queue = [...appState.queue.slice(0, appState.currentIndex + 1), ...rest];
    } else appState.queue = appState.queue.concat(extra);
    saveQueueState(appState.queue, appState.currentIndex, appState.mediaContext);
  } catch (e) {} finally { extending = false; }
}

/** არჩეული სიმღერა → ირთვება, დანარჩენი რიგი მსგავსებით შემთხვევითად ეწყობა */
function startRadioFrom(items, index, ctx) {
  appState.mediaContext = ctx === 'music' ? 'music' : 'youtube';
  appState.queue = [...items];
  playTrackAtIndex(index);
  if (ctx === 'music') extendQueueWithSimilar(items[index], true);
}

// რიგის ბოლოს მისვლისას ახალი მსგავსი ტრეკები ემატება — მუსიკა არასოდეს ჩერდება
async function ensureQueueAhead() {
  if (appState.currentIndex < appState.queue.length - 2) return;
  const cur = appState.queue[appState.currentIndex];
  await extendQueueWithSimilar(cur, false);
}

// ───────────── პლეილისტების თარო ინტერესების მიხედვით (უსასრულო) ─────────────
const plShelfState = {};
async function loadInterestPlaylists(containerId, ctx, append = false) {
  const box = document.getElementById(containerId);
  if (!box) return;
  const st = plShelfState[containerId] || (plShelfState[containerId] = { terms: [], i: 0, seen: new Set() });
  if (!append) { st.terms = []; st.i = 0; st.seen = new Set(); }
  if (!st.terms.length) {
    const p = personalTerms(ctx).slice(0, 8).map((q) => `${q} playlist`);
    st.terms = [...p, ...shuffleArr(DISC_TOPICS[ctx]).slice(0, 8).map((q) => `${q} playlist`)];
  }
  if (!append) box.innerHTML = '<div class="pl-skel-card"></div><div class="pl-skel-card"></div><div class="pl-skel-card"></div>';
  let added = 0, tries = 0, lastError = '';
  while (!added && tries++ < 4 && st.i < st.terms.length) {
    const { items, error } = await fetchPlaylists(st.terms[st.i++]);
    lastError = error || lastError;
    const fresh = items.filter((p) => !st.seen.has(p.id));
    fresh.forEach((p) => st.seen.add(p.id));
    if (fresh.length) {
      box.querySelectorAll('.pl-skel-card, .pl-more, .pl-empty').forEach((n) => n.remove());
      box.insertAdjacentHTML('beforeend', fresh.map((p) => playlistCardHtml(p, ctx)).join(''));
      added += fresh.length;
    }
  }
  box.querySelectorAll('.pl-skel-card').forEach((n) => n.remove());
  if (!added && !box.querySelector('.pl-card')) { box.innerHTML = `<div class="pl-empty text-xs text-zinc-400 py-4">პლეილისტები ვერ ჩაიტვირთა${lastError ? `: ${escHtml(lastError)}` : ''} <button type="button" class="ml-2 text-red-400 font-bold" onclick="loadInterestPlaylists('${containerId}','${ctx}')">↻ თავიდან</button></div>`; return; }
  box.querySelectorAll('.pl-more').forEach((n) => n.remove());
  box.insertAdjacentHTML('beforeend', `<button type="button" class="pl-more" onclick="loadInterestPlaylists('${containerId}','${ctx}', true)">მეტი<br>→</button>`);
  observePlaylistCards(box);
  // უსასრულო: მარჯვენა კიდეზე მისვლისას თვითონ იტვირთება
  if (!box.dataset.inf) {
    box.dataset.inf = '1';
    let busy = false;
    box.addEventListener('scroll', async () => {
      if (busy || box.scrollLeft + box.clientWidth < box.scrollWidth - 200) return;
      busy = true; await loadInterestPlaylists(containerId, ctx, true); busy = false;
    }, { passive: true });
  }
}

// ───────────── Google ტოკენით სარეზერვო API (როცა სერვერს YOUTUBE_API_KEY არ აქვს) ─────────────
async function apiSearchWithToken(query, { isMusic = false, pageToken = '', type = 'video' } = {}) {
  if (!appState.googleAccessToken) return null;
  const params = { part: 'snippet', type, maxResults: '20', q: query };
  if (type === 'video' && isMusic) params.videoCategoryId = '10';
  if (pageToken) params.pageToken = pageToken;
  const d = await gApi('search', params);
  return d && !d.error ? d : null;
}

async function apiPlaylistItemsWithToken(id) {
  if (!appState.googleAccessToken) return [];
  const out = [];
  let tok = '';
  for (let i = 0; i < 3; i++) {
    const d = await gApi('playlistItems', { part: 'snippet', playlistId: id, maxResults: '50', ...(tok ? { pageToken: tok } : {}) });
    if (!d || d.error) break;
    (d.items || []).forEach((it) => {
      const s = it.snippet || {}; const vid = s.resourceId && s.resourceId.videoId;
      if (vid && s.title !== 'Private video' && s.title !== 'Deleted video') out.push({ id: vid, title: decodeHtmlEntities(s.title), channel: s.videoOwnerChannelTitle || s.channelTitle || 'YouTube', thumb: getSafeThumb(vid, (s.thumbnails && (s.thumbnails.high || s.thumbnails.medium) || {}).url) });
    });
    tok = d.nextPageToken || '';
    if (!tok) break;
  }
  return out;
}
