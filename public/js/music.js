/* YT Music ტაბი: თაროები (shelves). */

function buildMusicVerticalShelves() {
  const container = document.getElementById('musicVerticalShelves');
  if (!container) return;
  buildPersonalContainers();
  container.innerHTML = MUSIC_SHELF_DEFINITIONS.map(def => `
    <div id="shelf-block-${def.key}" class="bg-zinc-900/50 border border-zinc-800/70 rounded-3xl p-4 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <button type="button" onclick="openShelfPanel('${def.key}','music')" class="text-left text-sm sm:text-base font-extrabold text-white tracking-tight hover:text-red-300">${def.title} <span class="text-zinc-500 text-xs">›</span></button>
        <div class="flex items-center gap-3 shrink-0">
          <button type="button" onclick="shuffleShelf('${def.key}','music')" class="text-xs font-bold text-zinc-300 hover:text-white">🔀 შემთხვევითი</button>
          <button type="button" onclick="openShelfPanel('${def.key}','music')" class="text-xs font-bold text-red-400 hover:text-red-300">ყველა →</button>
        </div>
      </div>
      <div id="shelf-row-${def.key}" class="flex items-stretch gap-3.5 overflow-x-auto no-scrollbar pb-2">
        <div class="text-xs text-zinc-500 py-6">იტვირთება...</div>
      </div>
    </div>
  `).join('');

  renderLikedShelf();
  renderFrequentShelf();
  renderPersonalShelves();
  refreshMusicShelves(false);
  initMusicInfinite();
}

function renderLikedShelf() {
  const likedArr = Object.values(appState.likedTracks).reverse();
  appState.musicShelves['liked'] = likedArr;
  const row = document.getElementById('shelf-row-liked');
  if (!row) return;
  if (!likedArr.length) {
    row.innerHTML = `<div class="text-xs text-zinc-500 py-4">ჯერ არ გაქვს მოწონებული მუსიკა.</div>`;
    return;
  }
  row.innerHTML = renderHorizontalCardsHtml(likedArr, 'liked');
}

function renderFrequentShelf() {
  const freqArr = Object.values(appState.playCounts)
    .sort((a, b) => b.count - a.count)
    .slice(0, 20)
    .map(x => x.track);
  appState.musicShelves['frequent'] = freqArr;
  const row = document.getElementById('shelf-row-frequent');
  if (!row) return;
  if (!freqArr.length) {
    row.innerHTML = `<div class="text-xs text-zinc-500 py-4">ხშირად მოსმენილი სიმღერების სია ავტომატურად შეივსება.</div>`;
    return;
  }
  row.innerHTML = renderHorizontalCardsHtml(freqArr, 'frequent');
}

const MUSIC_PLAYLIST_QUERY = 'music playlist best songs mix';
async function refreshMusicExtras(force = false) {
  const box = document.getElementById('musicPlaylistShelf');
  if (box && (force || !box.querySelector('.pl-card'))) await loadInterestPlaylists('musicPlaylistShelf', 'music');
  renderMixShelf('musicMixShelf', 'music');
}

async function refreshMusicShelves(force = false) {
  refreshMusicExtras(force);
  for (const def of MUSIC_SHELF_DEFINITIONS) {
    if (def.isPersonal || def.isFrequent) continue;
    if (!force && appState.musicShelves[def.key]?.length) continue;

    const { items, error, nextPageToken } = await fetchYouTubeVideos({ query: def.query, isMusic: true });
    appState.musicShelves[def.key] = items;
    shelfTokens[def.key] = nextPageToken || '';
    const row = document.getElementById(`shelf-row-${def.key}`);
    if (row) {
      row.innerHTML = items.length
        ? renderHorizontalCardsHtml(items, def.key)
        : `<div class="text-xs text-zinc-400 py-4">შედეგები ვერ ჩაიტვირთა${error ? `: ${error}` : ''}</div>`;
    }
  }
}

const shelfTokens = {};
async function loadMoreShelf(key) {
  const def = MUSIC_SHELF_DEFINITIONS.find((d) => d.key === key);
  if (!def || !def.query) return;
  const { items, nextPageToken } = await fetchYouTubeVideos({ query: def.query, isMusic: true, pageToken: shelfTokens[key] || '' });
  const have = appState.musicShelves[key] || [];
  const seen = new Set(have.map((i) => i.id));
  const merged = have.concat(items.filter((i) => !seen.has(i.id)));
  shelfTokens[key] = nextPageToken || '';
  appState.musicShelves[key] = merged;
  const row = document.getElementById(`shelf-row-${key}`);
  if (row) row.innerHTML = renderHorizontalCardsHtml(merged, key);
  if (!items.length) showToast('მეტი შედეგი აღარ არის');
}

function renderHorizontalCardsHtml(items, shelfKey, ctx = 'music') {
  return items.map((item, idx) => {
    const isLiked = !!appState.likedTracks[item.id];
    const safeThumb = getSafeThumb(item.id, item.thumb);
    return `
      <div onclick="playFromShelf('${shelfKey}', ${idx}, '${ctx}')"
        class="group w-60 sm:w-64 shrink-0 bg-zinc-900 hover:bg-zinc-800/90 border border-zinc-800/80 hover:border-red-500/50 rounded-2xl overflow-hidden cursor-pointer transition flex flex-col">
        <div class="relative aspect-video bg-zinc-950 overflow-hidden">
          <img src="${safeThumb}" onerror="this.onerror=null;this.src='https://i.ytimg.com/vi/${item.id}/hqdefault.jpg';" alt="" loading="lazy" class="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
          <button type="button" onclick="event.stopPropagation(); toggleLikeTrackById('${item.id}')"
            class="absolute top-2 left-2 w-8 h-8 rounded-full bg-black/75 hover:bg-black flex items-center justify-center text-sm transition">
            ${isLiked ? '❤️' : '🤍'}
          </button>
        </div>
        <div class="p-3 flex-1 flex flex-col justify-between">
          <h4 class="text-xs sm:text-sm font-bold text-zinc-100 line-clamp-2 group-hover:text-red-400 transition">${item.title}</h4>
          <div class="text-[11px] text-zinc-400 mt-1.5 truncate">${item.channel}</div>
        </div>
      </div>
    `;
  }).join('');
}


// უსასრულო "შენთვის" სია მუსიკაში (ბოლოში ჩამოსქროლვისას თვითონ იტვირთება)
let musicFeedBusy = false;
async function loadMoreMusicFeed() {
  if (musicFeedBusy) return;
  musicFeedBusy = true;
  try {
    const feed = feeds.music || (feeds.music = createFeed('music'));
    const items = await feedNext(feed, 16);
    const list = appState.musicShelves.m_feed = (appState.musicShelves.m_feed || []).concat(items);
    const grid = document.getElementById('musicFeedGrid');
    if (grid && items.length) {
      const start = list.length - items.length;
      grid.insertAdjacentHTML('beforeend', items.map((it, i) => videoCardHtml(it, `playFromShelf('m_feed', ${start + i}, 'music')`)).join(''));
    }
    appState.musicShelves.m_new_for_you = list.slice(0, 20);
    renderPersonalShelves();
  } finally { musicFeedBusy = false; }
}
function initMusicInfinite() {
  const s = document.getElementById('musicFeedSentinel');
  if (!s || s.dataset.bound) return;
  s.dataset.bound = '1';
  if ('IntersectionObserver' in window) new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting) && appState.activeTab === 'music') loadMoreMusicFeed(); }, { rootMargin: '400px' }).observe(s);
  loadMoreMusicFeed();
}
