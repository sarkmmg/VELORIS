/* YouTube / YT Music სტილის ბარათები: პლეილისტი (კოლაჟი + ტრეკები), მიქსი, ძიების შედეგების პანელი. */

function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtCount(n) {
  n = Number(n) || 0;
  return n ? `${n} ტრეკი` : '';
}

// ───────────── პლეილისტის ბარათი ─────────────
function playlistCardHtml(pl, ctx) {
  const id = escHtml(pl.id);
  const isMix = !!pl.isMix;
  const sub = [pl.owner, fmtCount(pl.count)].filter(Boolean).map(escHtml).join(' • ');
  const cover = pl.thumb
    ? `<img src="${escHtml(pl.thumb)}" alt="" loading="lazy" class="w-full h-full object-cover" onerror="this.style.display='none'" />`
    : '<div class="w-full h-full flex items-center justify-center text-4xl opacity-30">🎵</div>';
  return `
    <div class="pl-card ${isMix ? 'pl-mix' : ''}" data-pl="${id}" data-ctx="${ctx}" data-title="${escHtml(pl.title)}">
      <div class="pl-cover" data-cover>${cover}</div>
      <div class="pl-head">
        <div class="min-w-0">
          <div class="pl-title">${isMix ? '<span class="pl-badge">MIX</span>' : ''}${escHtml(pl.title)}</div>
          <div class="pl-sub">${sub || (isMix ? 'YouTube Mix' : '&nbsp;')}</div>
        </div>
        <button type="button" class="pl-play" onclick="playPlaylist('${id}','${ctx}',0)" aria-label="ჩართვა">▶</button>
      </div>
      <div class="pl-tracks" data-tracks>
        <div class="pl-skel"></div><div class="pl-skel"></div><div class="pl-skel"></div>
      </div>
    </div>`;
}

let plObserver = null;
function observePlaylistCards(root) {
  const cards = [...(root || document).querySelectorAll('.pl-card:not([data-hydrated])')];
  if (!cards.length) return;
  if (!('IntersectionObserver' in window)) { cards.forEach(hydratePlaylistCard); return; }
  if (!plObserver) {
    plObserver = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { plObserver.unobserve(e.target); hydratePlaylistCard(e.target); } });
    }, { rootMargin: '400px' });
  }
  cards.forEach((c) => plObserver.observe(c));
  setTimeout(hydrateVisiblePlaylistCards, 600); // სარეზერვო: თუ IntersectionObserver დაგვიანდა
}

function hydrateVisiblePlaylistCards() {
  document.querySelectorAll('.pl-card:not([data-hydrated])').forEach((c) => {
    if (!c.offsetParent) return;
    const r = c.getBoundingClientRect();
    if (r.bottom > -200 && r.top < window.innerHeight + 400 && r.right > -400 && r.left < window.innerWidth + 400) hydratePlaylistCard(c);
  });
}

async function hydratePlaylistCard(card) {
  if (!card || card.dataset.hydrated) return;
  card.dataset.hydrated = '1';
  const id = card.dataset.pl;
  const { items } = await fetchPlaylistTracks(id, card.dataset.title);
  const box = card.querySelector('[data-tracks]');
  if (!items.length) { if (box) box.innerHTML = '<div class="text-[11px] text-zinc-500 py-2">ტრეკები ვერ ჩაიტვირთა</div>'; return; }

  // კოლაჟი 2×2 პირველი ტრეკების ყდებიდან (როგორც YT Music-ში)
  const thumbs = [...new Set(items.map((t) => t.thumb).filter(Boolean))].slice(0, 4);
  const cover = card.querySelector('[data-cover]');
  if (cover && thumbs.length >= 4) {
    cover.innerHTML = `<div class="pl-collage">${thumbs.map((u) => `<img src="${escHtml(u)}" alt="" loading="lazy" />`).join('')}</div>`;
  } else if (cover && thumbs.length && !cover.querySelector('img')) {
    cover.innerHTML = `<img src="${escHtml(thumbs[0])}" alt="" class="w-full h-full object-cover" />`;
  }
  if (box) {
    box.innerHTML = items.slice(0, 3).map((t, i) => `
      <div class="pl-row-track" onclick="playPlaylist('${escHtml(id)}','${card.dataset.ctx}',${i})">
        <img src="${escHtml(getSafeThumb(t.id, t.thumb))}" alt="" loading="lazy" />
        <div class="min-w-0"><div class="t">${escHtml(t.title)}</div><div class="c">${escHtml(t.channel)}</div></div>
      </div>`).join('');
  }
}

async function playPlaylist(id, ctx = 'youtube', startIndex = 0) {
  showToast('⏳ იტვირთება...');
  const cardEl = document.querySelector(`.pl-card[data-pl="${id}"]`);
  const { items } = await fetchPlaylistTracks(id, cardEl && cardEl.dataset.title);
  if (!items.length) { showToast('⚠️ პლეილისტის ტრეკები ვერ ჩაიტვირთა'); return; }
  appState.mediaContext = ctx === 'music' ? 'music' : 'youtube';
  appState.queue = [...items];
  playTrackAtIndex(startIndex);
}

/** პლეილისტების თარო: ძიებით ტვირთავს და ბარათებს ხატავს */
async function loadPlaylistShelf(containerId, query, ctx) {
  const box = document.getElementById(containerId);
  if (!box) return;
  box.innerHTML = '<div class="pl-skel-card"></div><div class="pl-skel-card"></div><div class="pl-skel-card"></div>';
  const { items, error } = await fetchPlaylists(query);
  if (!items.length) {
    box.innerHTML = `<div class="text-xs text-zinc-400 py-4">პლეილისტები ვერ ჩაიტვირთა${error ? `: ${escHtml(error)}` : ''}</div>`;
    return;
  }
  box.innerHTML = items.map((p) => playlistCardHtml(p, ctx)).join('');
  observePlaylistCards(box);
}

// ───────────── მიქსები (რადიო ერთი ტრეკის მიხედვით) ─────────────
function mixSeedTracks(ctx, limit = 8) {
  // YouTube-ის მიქსები მხოლოდ ვიდეოების ისტორიიდან, მუსიკისა — მუსიკის ისტორიიდან/მოწონებულიდან (არ ერევა ერთმანეთში)
  const seen = new Set();
  const out = [];
  const add = (t) => { if (t && t.id && !seen.has(t.id) && out.length < limit) { seen.add(t.id); out.push(t); } };
  (typeof historyTracks === 'function' ? historyTracks(ctx) : []).slice(0, 6).forEach(add);
  if (ctx === 'music') {
    Object.values(appState.playCounts || {}).sort((a, b) => (b.count || 0) - (a.count || 0)).slice(0, 4).forEach((x) => add(x.track));
    Object.values(appState.likedTracks || {}).slice(-3).reverse().forEach(add);
  }
  return out;
}

function renderMixShelf(containerId, ctx) {
  const box = document.getElementById(containerId);
  if (!box) return;
  const seeds = mixSeedTracks(ctx === 'music' ? 'music' : 'youtube');
  document.getElementById('ytMixWrap')?.classList.toggle('hidden', ctx !== 'music' && !seeds.length);
  if (!seeds.length) { box.innerHTML = '<div class="text-xs text-zinc-500 py-4">მიქსები გამოჩნდება პირველი მოსმენის შემდეგ</div>'; return; }
  box.innerHTML = seeds.map((t) => playlistCardHtml({
    id: `RD${t.id}`, title: `Mix · ${t.title}`, owner: t.channel || '', count: 0, thumb: getSafeThumb(t.id, t.thumb), isMix: true
  }, ctx)).join('');
  observePlaylistCards(box);
}

// ───────────── ძიების შედეგების პანელი (ჰედერის ქვეშ, ყველაფერზე ზემოთ) ─────────────
function videoCardHtml(item, onclick) {
  const thumb = escHtml(getSafeThumb(item.id, item.thumb));
  return `
    <div onclick="${onclick}" class="group bg-zinc-900/90 hover:bg-zinc-800/90 border border-zinc-800/80 hover:border-red-500/50 rounded-2xl overflow-hidden cursor-pointer transition flex flex-col">
      <div class="relative aspect-video bg-zinc-950 overflow-hidden">
        <img src="${thumb}" alt="" loading="lazy" class="w-full h-full object-cover group-hover:scale-105 transition duration-300" onerror="this.onerror=null;this.src='https://i.ytimg.com/vi/${escHtml(item.id)}/hqdefault.jpg'" />
      </div>
      <div class="p-3 flex-1 flex flex-col justify-between">
        <h3 class="text-xs sm:text-sm font-bold text-zinc-100 line-clamp-2 group-hover:text-red-400 transition">${escHtml(item.title)}</h3>
        <div class="text-[11px] text-zinc-400 mt-1.5 truncate">${escHtml(item.channel)}</div>
      </div>
    </div>`;
}

function renderSearchGrid() {
  const grid = document.getElementById('searchPanelGrid');
  if (!grid) return;
  grid.innerHTML = appState.searchItems.map((it, i) => videoCardHtml(it, `playFromSearch(${i})`)).join('');
  document.getElementById('searchPanelMore')?.classList.toggle('hidden', !appState.searchNextToken && !appState.panelLoader);
}

async function openSearchPanel(q, isMusic) {
  const panel = document.getElementById('searchPanel');
  if (!panel) return;
  const token = ++appState.searchSeq;
  appState.panelLoader = null;
  appState.searchQuery = q;
  appState.searchCtx = isMusic ? 'music' : 'youtube';
  panel.classList.remove('hidden');
  panel.scrollTop = 0;
  document.body.classList.add('search-open');
  document.getElementById('searchPanelTitle').textContent = `🔎 ${q}`;
  const status = document.getElementById('searchPanelStatus');
  status.textContent = 'იძებნება...';
  document.getElementById('searchPanelGrid').innerHTML = '';
  document.getElementById('searchPanelMore')?.classList.add('hidden');
  document.getElementById('searchPlaylistsBlock')?.classList.add('hidden');

  const plPromise = fetchPlaylists(q);
  const { items, error, nextPageToken } = await fetchYouTubeVideos({ query: q, isMusic });
  if (token !== appState.searchSeq) return; // ახალი ძიება დაიწყო
  appState.searchItems = items;
  appState.searchNextToken = nextPageToken || '';
  status.textContent = items.length ? '' : (error || 'ვერაფერი მოიძებნა');
  status.classList.toggle('hidden', !!items.length);
  renderSearchGrid();

  const pls = await plPromise;
  if (token !== appState.searchSeq) return;
  const block = document.getElementById('searchPlaylistsBlock');
  if (pls.items.length && block) {
    block.classList.remove('hidden');
    document.getElementById('searchPlaylistsRow').innerHTML = pls.items.map((p) => playlistCardHtml(p, appState.searchCtx)).join('');
    observePlaylistCards(block);
  }
}

async function loadMoreSearch() {
  if (appState.panelLoader) {
    const r = await appState.panelLoader();
    const seen = new Set(appState.searchItems.map((i) => i.id));
    appState.searchItems = appState.searchItems.concat(r.items.filter((i) => !seen.has(i.id)));
    renderSearchGrid();
    document.getElementById('searchPanelMore')?.classList.toggle('hidden', !!r.done);
    return;
  }
  if (!appState.searchNextToken) return;
  const { items, nextPageToken } = await fetchYouTubeVideos({ query: appState.searchQuery, isMusic: appState.searchCtx === 'music', pageToken: appState.searchNextToken });
  const seen = new Set(appState.searchItems.map((i) => i.id));
  appState.searchItems = appState.searchItems.concat(items.filter((i) => !seen.has(i.id)));
  appState.searchNextToken = items.length ? (nextPageToken || '') : '';
  renderSearchGrid();
}

function playFromSearch(index) {
  if (!appState.searchItems.length) return;
  startRadioFrom(appState.searchItems, index, appState.searchCtx);
}

function closeSearchPanel() {
  appState.searchSeq += 1;
  document.getElementById('searchPanel')?.classList.add('hidden');
  document.body.classList.remove('search-open');
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSearchPanel(); });
