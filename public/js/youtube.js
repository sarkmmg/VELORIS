/* YouTube ტაბი: ფიდი და ვიდეო ბარათები. */

const YT_CAT_ACTIVE = 'yt-cat-btn px-3.5 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold shrink-0';
const YT_CAT_IDLE = 'yt-cat-btn px-3.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold shrink-0';

async function loadYouTubeFeed(query) {
  const cat = (query || 'ყველა').trim() || 'ყველა';
  appState.ytCurrentQuery = cat;
  document.querySelectorAll('#view-youtube .yt-cat-btn').forEach((b) => {
    const m = (b.getAttribute('onclick') || '').match(/loadYouTubeFeed\('(.*)'\)/);
    b.className = m && m[1] === cat ? YT_CAT_ACTIVE : YT_CAT_IDLE;
  });
  const grid = document.getElementById('youtubeGrid');
  if (grid) grid.innerHTML = `<div class="col-span-full text-center text-xs text-zinc-400 py-8">იტვირთება YouTube ვიდეოები...</div>`;
  // "ყველა" = პერსონალური ფიდი (ისტორია, ლაიქები, გამოწერები); სხვა კატეგორია = მისი უსასრულო ფიდი
  feeds.youtube = cat === 'ყველა' ? createFeed('youtube') : createFeed('youtube', [cat, `${cat} ახალი`, `${cat} საუკეთესო`]);
  appState.ytItems = [];
  await loadMoreYouTube(true);
  if (cat === 'ყველა') {
    renderPersonalShelves();
    loadInterestPlaylists('ytPlaylistShelf', 'youtube');
    renderMixShelf('ytMixShelf', 'youtube');
  }
  document.getElementById('ytShelvesWrap')?.classList.toggle('hidden', cat !== 'ყველა');
  if (window.__autoplayFirstFeed && isPlayerReady) autoplayFirstFeedItem();
}

let ytLoadingMore = false;
async function loadMoreYouTube(first = false) {
  if (ytLoadingMore) return;
  ytLoadingMore = true;
  const grid = document.getElementById('youtubeGrid');
  try {
    const feed = feeds.youtube || (feeds.youtube = createFeed('youtube'));
    const items = await feedNext(feed, 16);
    if (first && grid) grid.innerHTML = '';
    if (!items.length && first && grid) {
      grid.innerHTML = `<div class="col-span-full text-center text-xs text-zinc-400 py-8">ვიდეოები ვერ ჩაიტვირთა. ${escHtml(searchErrorMessage())} <button type="button" class="text-red-400 font-bold" onclick="loadYouTubeFeed(appState.ytCurrentQuery)">↻ თავიდან</button></div>`;
      return;
    }
    const start = appState.ytItems.length;
    appState.ytItems = appState.ytItems.concat(items);
    if (grid) grid.insertAdjacentHTML('beforeend', videoCardsHtml(items, start));
  } finally {
    ytLoadingMore = false;
  }
}

// უსასრულო სქროლი: ღილაკი ჩანს → ავტომატურად იტვირთება შემდეგი პორცია
function initYtInfiniteScroll() {
  const btn = document.getElementById('ytMoreBtn');
  if (!btn || !('IntersectionObserver' in window)) return;
  new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting) && appState.activeTab === 'youtube' && appState.ytItems.length) loadMoreYouTube();
  }, { rootMargin: '500px' }).observe(btn);
}

function videoCardsHtml(items, start = 0) {
  return items.map((item, i) => videoCardHtml(item, `playFromList('youtube', ${start + i})`)).join('');
}

function renderVideoCards(containerId, items) {
  const container = document.getElementById(containerId);
  if (container) container.innerHTML = videoCardsHtml(items, 0);
}
