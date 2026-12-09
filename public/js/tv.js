/* Live TV ტაბი. */

function renderTvChannels() {
  const grid = document.getElementById('tvChannelsGrid');
  if (!grid) return;
  grid.innerHTML = DEFAULT_TV_CHANNELS.map(ch => `
    <button type="button" onclick="playTvChannel('${ch.id}', '${ch.query}')"
      class="p-4 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-red-500/50 text-left transition space-y-1">
      <div class="text-xs text-red-500 font-bold">● LIVE</div>
      <div class="text-sm font-extrabold text-white">${ch.name}</div>
    </button>
  `).join('');
}

async function playTvChannel(id, query) {
  appState.mediaContext = 'youtube';
  const { items } = await fetchYouTubeVideos({ query, isMusic: false });
  if (items.length) {
    appState.queue = items;
    playTrackAtIndex(0);
  } else {
    showToast('⚠️ ლაივ არხი ვერ მოიძებნა');
  }
}

function playDirectUrl() {
  const inp = document.getElementById('directUrlInput');
  const vid = extractVideoId((inp?.value || '').trim());
  if (!vid) { showToast('⚠️ ვერ ამოვიცანი YouTube ბმული'); return; }
  appState.mediaContext = 'youtube';
  appState.queue = [{ id: vid, title: 'პირდაპირი ბმული', channel: 'YouTube', thumb: getSafeThumb(vid) }];
  playTrackAtIndex(0);
  inp.value = '';
}

function addCustomChannel() {
  const name = document.getElementById('customTvName').value.trim();
  const raw = document.getElementById('customTvUrl').value.trim();
  if (!name || !raw) return;
  const vid = extractVideoId(raw) || 'live_stream';
  DEFAULT_TV_CHANNELS.push({ name, id: vid, query: name });
  renderTvChannels();
  document.getElementById('customTvName').value = '';
  document.getElementById('customTvUrl').value = '';
}
