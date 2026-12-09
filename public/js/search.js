/* ძიების წყაროები (სერვერი → Piped/Invidious → YouTube API) და გლობალური ძიება. */

// ბოლო ძიების წარუმატებლობის მიზეზი — მომხმარებელს ზუსტ ახსნას ვუჩვენებთ
let lastSearchFailure = '';

function searchErrorMessage(reason = lastSearchFailure) {
  switch (reason) {
    case 'offline': return 'ძიებას ინტერნეტ კავშირი სჭირდება — მოწყობილობა ახლა ოფლაინია';
    case 'unreachable': return 'ძიების სერვერთან კავშირი ვერ დამყარდა — საჭიროა ინტერნეტ კავშირი';
    case 'rate_limited': return 'ძიების ლიმიტი დროებით ამოიწურა — სცადე ერთ წუთში';
    default: return 'YouTube-მა შედეგი არ დააბრუნა — სერვერზე საჭიროა YOUTUBE_API_KEY (ან ჩაწერე საკუთარი გასაღები პარამეტრებში)';
  }
}

async function fetchFromServerEndpoint(query, isMusic = false, pageToken = '') {
  lastSearchFailure = '';
  if (navigator.onLine === false) { lastSearchFailure = 'offline'; return null; }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    const url = `/api/yt-search?q=${encodeURIComponent(query)}&music=${isMusic ? '1' : '0'}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) { lastSearchFailure = res.status === 429 ? 'rate_limited' : 'search_failed'; return null; }
    const data = await res.json();
    if (data && Array.isArray(data.items) && data.items.length) {
      return {
        items: data.items.map(it => ({
          id: it.id,
          title: decodeHtmlEntities(it.title),
          channel: it.channel || (isMusic ? 'YT Music' : 'YouTube'),
          thumb: getSafeThumb(it.id, it.thumb)
        })),
        nextPageToken: data.nextPageToken || '',
        error: ''
      };
    }
  } catch (e) { lastSearchFailure = navigator.onLine === false ? 'offline' : 'unreachable'; }
  return null;
}

async function fetchFromPipedFallback(query, isMusic = false) {
  const filter = isMusic ? 'music_songs' : 'videos';
  for (const baseUrl of PIPED_SEARCH_INSTANCES) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const url = `${baseUrl}/search?q=${encodeURIComponent(query)}&filter=${encodeURIComponent(filter)}`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      const rawList = Array.isArray(data) ? data : (data.items || []);
      const items = rawList
        .map(entry => {
          const rawUrl = entry.url || entry.id || '';
          const vid = extractVideoId(rawUrl) || (/^[a-zA-Z0-9_-]{11}$/.test(rawUrl) ? rawUrl : null);
          if (!vid || !entry.title) return null;
          return {
            id: vid,
            title: decodeHtmlEntities(entry.title),
            channel: entry.uploaderName || entry.author || (isMusic ? 'YT Music' : 'YouTube'),
            thumb: getSafeThumb(vid, entry.thumbnail)
          };
        })
        .filter(Boolean);
      if (items.length) return { items, nextPageToken: '', error: '' };
    } catch (err) {}
  }

  for (const invUrl of INVIDIOUS_SEARCH_INSTANCES) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const url = `${invUrl}/api/v1/search?q=${encodeURIComponent(query)}&type=video`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      const rawList = Array.isArray(data) ? data : [];
      const items = rawList
        .map(entry => {
          const vid = entry.videoId || extractVideoId(entry.url || '');
          if (!vid || !entry.title) return null;
          const bestThumb = Array.isArray(entry.videoThumbnails) && entry.videoThumbnails.length
            ? entry.videoThumbnails[0].url
            : '';
          return {
            id: vid,
            title: decodeHtmlEntities(entry.title),
            channel: entry.author || (isMusic ? 'YT Music' : 'YouTube'),
            thumb: getSafeThumb(vid, bestThumb)
          };
        })
        .filter(Boolean);
      if (items.length) return { items, nextPageToken: '', error: '' };
    } catch (err) {}
  }

  return { items: [], nextPageToken: '', error: searchErrorMessage() };
}

async function fetchYouTubeVideos({ query, isMusic = false, pageToken = '' }) {
  const cleanQuery = (query || '').trim() || (isMusic ? 'top music mix' : 'trending videos');

  const serverResult = await fetchFromServerEndpoint(cleanQuery, isMusic, pageToken);
  if (serverResult && serverResult.items.length) {
    return serverResult;
  }

  const apiKey = (appState.settings.apiKey || '').trim();
  if (apiKey) {
    const params = new URLSearchParams({
      part: 'snippet',
      type: 'video',
      maxResults: '16',
      q: cleanQuery,
      key: apiKey
    });
    if (isMusic) params.set('videoCategoryId', '10');
    if (pageToken) params.set('pageToken', pageToken);

    try {
      const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`);
      const data = await res.json();
      if (res.ok && !data.error) {
        const items = (data.items || [])
          .filter(it => it.id && it.id.videoId && it.snippet.title !== 'Private video' && it.snippet.title !== 'Deleted video')
          .map(it => ({
            id: it.id.videoId,
            title: decodeHtmlEntities(it.snippet.title),
            channel: it.snippet.channelTitle,
            thumb: getSafeThumb(it.id.videoId, it.snippet.thumbnails?.high?.url || it.snippet.thumbnails?.medium?.url)
          }));
        if (items.length) return { items, nextPageToken: data.nextPageToken || '', error: '' };
      }
    } catch (e) {}
  }

  // Google-ით შესული მომხმარებლის ტოკენი — სარეზერვო გზა, როცა სერვერს YOUTUBE_API_KEY არ აქვს
  if (typeof apiSearchWithToken === 'function' && appState.googleAccessToken) {
    const d = await apiSearchWithToken(cleanQuery, { isMusic, pageToken });
    if (d && d.items) {
      const items = d.items.filter((it) => it.id && it.id.videoId).map((it) => ({ id: it.id.videoId, title: decodeHtmlEntities(it.snippet.title), channel: it.snippet.channelTitle, thumb: getSafeThumb(it.id.videoId, it.snippet.thumbnails && (it.snippet.thumbnails.high || it.snippet.thumbnails.medium || {}).url) }));
      if (items.length) return { items, nextPageToken: d.nextPageToken || '', error: '' };
    }
  }
  if (lastSearchFailure === 'offline' || lastSearchFailure === 'rate_limited') {
    return { items: [], nextPageToken: '', error: searchErrorMessage() };
  }
  return await fetchFromPipedFallback(cleanQuery, isMusic);
}

// ───────────── პლეილისტები და მიქსები ─────────────
const playlistTrackCache = new Map();

async function fetchPlaylists(query) {
  if (navigator.onLine === false) return { items: [], error: searchErrorMessage('offline') };
  try {
    const res = await fetch(`/api/yt-playlists?q=${encodeURIComponent(query)}`);
    let data = res.ok ? await res.json() : { items: [] };
    if ((!data.items || !data.items.length) && appState.googleAccessToken && typeof apiSearchWithToken === 'function') {
      const d = await apiSearchWithToken(query, { type: 'playlist' });
      if (d && d.items) data = { items: d.items.filter((p) => p.id && p.id.playlistId).map((p) => ({ id: p.id.playlistId, title: p.snippet.title, owner: p.snippet.channelTitle, count: 0, thumb: (p.snippet.thumbnails && (p.snippet.thumbnails.medium || {}).url) || '' })) };
    }
    if (!res.ok && !(data.items || []).length) return { items: [], error: searchErrorMessage(res.status === 429 ? 'rate_limited' : 'search_failed') };
    return {
      items: (data.items || []).map((p) => ({
        id: p.id, title: decodeHtmlEntities(p.title || ''), owner: p.owner || '', count: p.count || 0, thumb: p.thumb || ''
      })),
      error: ''
    };
  } catch (e) {
    return { items: [], error: searchErrorMessage('unreachable') };
  }
}

async function fetchPlaylistTracks(id, titleHint) {
  if (playlistTrackCache.has(id)) return playlistTrackCache.get(id);
  try {
    const res = await fetch(`/api/yt-playlist?id=${encodeURIComponent(id)}`);
    let data = res.ok ? await res.json() : { items: [] };
    if ((!data.items || !data.items.length) && appState.googleAccessToken && typeof apiPlaylistItemsWithToken === 'function' && !/^RD/.test(id)) {
      data = { title: '', items: await apiPlaylistItemsWithToken(id) };   // მათ შორის პირადი პლეილისტები
    }
    if ((!data.items || !data.items.length) && titleHint) {
      // სარეზერვო: პლეილისტის სახელით ვიდეოების ძიება, რომ ბარათი ცარიელი არ დარჩეს
      try {
        const r = await fetchYouTubeVideos({ query: titleHint, isMusic: true });
        if (r && r.items && r.items.length) data = { title: titleHint, items: r.items, approx: true };
      } catch (e) {}
    }
    if (!data.items || !data.items.length) return { title: '', items: [] };
    const out = {
      title: decodeHtmlEntities(data.title || ''),
      items: (data.items || []).map((it) => ({
        id: it.id, title: decodeHtmlEntities(it.title), channel: it.channel || 'YouTube', thumb: getSafeThumb(it.id, it.thumb)
      }))
    };
    if (out.items.length) playlistTrackCache.set(id, out);
    return out;
  } catch (e) {
    return { title: '', items: [] };
  }
}

// ხმოვანი ძიება (Web Speech API, თუ ბრაუზერი მხარს უჭერს)
// ხმოვანი შეყვანა (Web Speech API). მიკროფონის ნებართვას ვითხოვთ ცალსახად, რომ ბრაუზერმა კითხვა გამოაჩინოს.
let voiceRec = null;

function voiceSupported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }

function setListening(on) {
  document.getElementById('kbMicBtn')?.classList.toggle('listening', on);
  document.getElementById('headerMicBtn')?.classList.toggle('listening', on);
}

async function requestMicPermission() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return 'unsupported';
  try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: true });
    st.getTracks().forEach((t) => t.stop());
    return 'granted';
  } catch (e) {
    return e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'error';
  }
}

async function startVoiceSearch(target) {
  if (voiceRec) { try { voiceRec.stop(); } catch (e) {} return; }          // მეორე დაჭერა = გაჩერება
  if (!voiceSupported()) {
    showToast('🎤 ამ ბრაუზერს ხმის ამოცნობა არ აქვს. გამოიყენე მანქანის კლავიატურის 🎤 ან ტელეფონის პულტი (ძიება → 🎤)');
    return;
  }
  const perm = await requestMicPermission();
  if (perm === 'denied') { showToast('⚠️ მიკროფონის ნებართვა დაბლოკილია — ბრაუზერის პარამეტრებში ჩართე მიკროფონი ამ საიტისთვის'); return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new SR();
  rec.lang = 'ka-GE';
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  const inp = (target && target.tagName === 'INPUT') ? target : document.getElementById('globalSearchInput');
  let finalText = '';
  voiceRec = rec;
  setListening(true);
  showToast('🎤 გისმენ... თქვი რისი მოძებნა გინდა');
  rec.onresult = (e) => {
    let txt = '';
    for (let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript;
    finalText = txt.trim();
    if (inp) inp.value = finalText;
  };
  rec.onerror = (e) => {
    const err = e && e.error;
    if (err === 'not-allowed' || err === 'service-not-allowed') showToast('⚠️ მიკროფონის ნებართვა არ არის მიცემული');
    else if (err === 'no-speech') showToast('🎤 ხმა არ გამიგია, სცადე თავიდან');
    else if (err === 'network') showToast('⚠️ ხმის ამოცნობას ინტერნეტი სჭირდება');
    else showToast('⚠️ ხმა ვერ ამოვიცანი');
  };
  rec.onend = () => {
    voiceRec = null;
    setListening(false);
    if (finalText && inp && inp.id === 'globalSearchInput') { closeKeyboard(); handleGlobalSearch(); }
  };
  try { rec.start(); } catch (e) { voiceRec = null; setListening(false); showToast('⚠️ მიკროფონი ვერ ჩაირთო'); }
}

async function handleGlobalSearch() {
  const inputEl = document.getElementById('globalSearchInput');
  const q = (inputEl?.value || '').trim();
  if (!q) {
    showToast('⚠️ ჩაწერე საძიებო სიტყვა');
    inputEl?.focus();
    return;
  }
  // შედეგები ეკრანის თავში (ჰედერის ქვეშ) იხსნება, ტაბის ბოლოში კი არა
  await openSearchPanel(q, appState.activeTab === 'music');
}
