/* მუდმივი პლეერი: YouTube iframe, რიგი (queue), მინი-პლეერი, PiP, მოწონებები. */

function savePlaybackState(partial) {
  try {
    const prev = JSON.parse(localStorage.getItem('teslamedia_playback_v1') || '{}');
    const next = { ...prev, ...partial, updatedAt: Date.now() };
    localStorage.setItem('teslamedia_playback_v1', JSON.stringify(next));
    if (mediaChannel) mediaChannel.postMessage({ type: 'PLAYBACK_STATE', state: next });
  } catch (e) {}
}

function saveQueueState(queue, index, context = 'youtube') {
  try {
    localStorage.setItem('teslamedia_active_queue_v1', JSON.stringify({
      queue: (queue || []).map(sanitizeTrack),
      index,
      context
    }));
  } catch (e) {}
}

function ensureStaticMusicBarFixed() {
  const bar = document.getElementById('slimMusicBar');
  if (!bar) return;
  const hasActiveTrack = appState.currentIndex >= 0 && appState.queue[appState.currentIndex];
  const isMusic = appState.mediaContext === 'music';
  if (hasActiveTrack && isMusic) {
    bar.classList.remove('hidden');
    bar.classList.add('static-bottom-center-bar');
  }
}

function loadTasteData() {
  try {
    const likes = localStorage.getItem('teslamedia_liked_tracks_v1');
    if (likes) {
      const parsedLikes = JSON.parse(likes) || {};
      Object.keys(parsedLikes).forEach((k) => {
        appState.likedTracks[k] = sanitizeTrack(parsedLikes[k]);
      });
    }
    const counts = localStorage.getItem('teslamedia_play_counts_v1');
    if (counts) {
      const parsedCounts = JSON.parse(counts) || {};
      Object.keys(parsedCounts).forEach((k) => {
        if (parsedCounts[k]?.track) {
          parsedCounts[k].track = sanitizeTrack(parsedCounts[k].track);
        }
        appState.playCounts[k] = parsedCounts[k];
      });
    }
  } catch (e) {}
}

function saveTasteData() {
  try {
    localStorage.setItem('teslamedia_liked_tracks_v1', JSON.stringify(appState.likedTracks));
    localStorage.setItem('teslamedia_play_counts_v1', JSON.stringify(appState.playCounts));
  } catch (e) {}
}

function recordTrackPlay(track) {
  if (!track || !track.id) return;
  const clean = sanitizeTrack(track);
  const prev = appState.playCounts[clean.id] || { count: 0, track: clean };
  prev.count += 1;
  prev.track = clean;
  prev.lastPlayed = Date.now();
  appState.playCounts[clean.id] = prev;
  saveTasteData();
  if (typeof recordHistory === 'function') recordHistory(clean, appState.mediaContext);
  renderFrequentShelf();
}

function toggleLikeTrackById(trackId) {
  let found = appState.likedTracks[trackId];
  if (!found) {
    for (const list of Object.values(appState.musicShelves)) {
      const hit = (list || []).find(t => t.id === trackId);
      if (hit) { found = hit; break; }
    }
  }
  if (!found && appState.currentIndex >= 0 && appState.queue[appState.currentIndex]?.id === trackId) {
    found = appState.queue[appState.currentIndex];
  }
  if (!found) return;

  if (appState.likedTracks[trackId]) {
    delete appState.likedTracks[trackId];
    showToast('💔 წაიშალა მოწონებული მუსიკიდან');
  } else {
    appState.likedTracks[trackId] = sanitizeTrack(found);
    showToast('❤️ დაემატა მოწონებულ მუსიკაში');
  }
  saveTasteData();
  renderLikedShelf();
  updateLikeButtonsState();
}

function toggleLikeCurrentTrack() {
  const cur = appState.queue[appState.currentIndex];
  if (cur) toggleLikeTrackById(cur.id);
}

function updateLikeButtonsState() {
  const cur = appState.queue[appState.currentIndex];
  const liked = !!(cur && appState.likedTracks[cur.id]);
  const fullBtn = document.getElementById('fullLikeBtn');
  const slimBtn = document.getElementById('slimLikeBtn');
  if (fullBtn) fullBtn.textContent = liked ? '❤️' : '🤍';
  if (slimBtn) slimBtn.textContent = liked ? '❤️' : '🤍';
}

function updatePlayerPresentation() {
  const hasActiveTrack = appState.currentIndex >= 0 && appState.queue[appState.currentIndex];
  const playerWrapper = document.getElementById('playerWrapper');
  const playerFrameBox = document.getElementById('playerFrameBox');
  const fullControls = document.getElementById('fullPlayerControls');
  const pipOverlay = document.getElementById('pipOverlayBar');
  const slimMusicBar = document.getElementById('slimMusicBar');
  if (!playerWrapper || !slimMusicBar) return; // ტელეფონის (კონტროლერის) ინტერფეისზე პლეერი არ არსებობს

  if (!hasActiveTrack) {
    playerWrapper.classList.add('hidden');
    slimMusicBar.classList.add('hidden');
    slimMusicBar.classList.remove('static-bottom-center-bar');
    return;
  }

  const track = appState.queue[appState.currentIndex];
  // მუსიკა ან მოძრაობისას "მხოლოდ ხმა" რეჟიმი: ვიდეო იმალება, ხმა გრძელდება, მართვა მინი-ბარიდან
  const isMusic = appState.mediaContext === 'music' || !!appState.driveAudioActive;

  // მინი-პლეიერი ყოველთვის ჩანს (ვიდეოს რეჟიმშიც), რომ ჩართვა/გადართვა ყოველთვის შეიძლებოდეს
  slimMusicBar.classList.remove('hidden');
  slimMusicBar.classList.add('static-bottom-center-bar');
  document.getElementById('slimTrackTitle').textContent = track.title;

  playerFrameBox.style.cssText = '';   // video-in-map/pip-ის ხაზობრივი სტილები არ დარჩეს
  if (appState.driveAudioActive) {
    // მოძრაობა: ვიდეო არ ჩანს (არ იჭედება), უკრავს მხოლოდ ხმა
    playerWrapper.classList.remove('hidden');
    playerFrameBox.className = 'audio-offscreen';
    fullControls.classList.add('hidden');
    pipOverlay.classList.add('hidden');
    updateLikeButtonsState();
    if (window.schedulePin) schedulePin();
    return;
  }

  if (appState.activeTab === 'home') {
    const musicVideoInMap = isMusic && typeof homeVideoInMap === 'function' && homeVideoInMap();
    if (isMusic && !musicVideoInMap) {
      playerWrapper.classList.remove('hidden');
      playerFrameBox.className = 'audio-offscreen';
      fullControls.classList.add('hidden');
      pipOverlay.classList.add('hidden');
    } else {
      playerWrapper.classList.remove('hidden');
      playerFrameBox.style.cssText = '';
      if (typeof homeVideoInMap === 'function' && homeVideoInMap()) {
        playerFrameBox.className = 'video-in-map';
        placeVideoInMap();
      } else {
        // მთავარზე ვიდეო ჩანს მხოლოდ 🎬 რეჟიმში; სხვა შემთხვევაში უკრავს მხოლოდ ხმა (მინი-პლეიერით)
        playerFrameBox.className = 'audio-offscreen';
      }
      fullControls.classList.add('hidden');
      pipOverlay.classList.toggle('hidden', !(typeof homeVideoInMap === 'function' && homeVideoInMap()));
      document.getElementById('pipTitle').textContent = track.title;
    }
    updateLikeButtonsState();
    if (window.schedulePin) schedulePin();
    return;
  }

  pipOverlay.classList.add('hidden');
  playerWrapper.classList.remove('hidden');
  playerFrameBox.style.width = '';
  playerFrameBox.className = 'relative w-full aspect-video max-h-[54vh] bg-black rounded-2xl overflow-hidden border border-zinc-800 shadow-2xl';
  fullControls.classList.toggle('hidden', isMusic);

  document.getElementById('playerModeBadge').textContent = isMusic ? 'YT MUSIC' : 'YOUTUBE';
  document.getElementById('nowPlayingTitle').textContent = track.title;
  document.getElementById('queueCounter').textContent = `${appState.currentIndex + 1} / ${appState.queue.length}`;
  updateLikeButtonsState();
  if (window.schedulePin) schedulePin();
}

function expandFromPip() {
  switchTab(appState.mediaContext === 'music' ? 'music' : 'youtube');
}

function onYouTubeIframeAPIReady() {
  try {
    ytPlayer = new YT.Player('ytPlayerMount', {
      height: '100%',
      width: '100%',
      playerVars: {
        autoplay: 1,
        playsinline: 1,
        rel: 0,
        modestbranding: 1,
        origin: window.location.origin
      },
      events: {
        onReady: () => {
          isPlayerReady = true;
          startProgressLoop();
          if (appState.currentIndex >= 0 && appState.queue[appState.currentIndex]) {
            loadCurrentIntoPlayer(pendingStartSec, pendingAutoplay);
          } else if (typeof restoreLastPlayback === 'function') {
            restoreLastPlayback();
          }
        },
        onStateChange: (event) => {
          const playing = event.data === YT.PlayerState.PLAYING;
          document.getElementById('playPauseBtn').textContent = playing ? '⏸ პაუზა' : '▶ გაგრძელება';
          document.getElementById('slimPlayPauseBtn').textContent = playing ? '⏸' : '▶';

          if (playing && appState.currentIndex >= 0) {
            recordTrackPlay(appState.queue[appState.currentIndex]);
            userPaused = false;
            lastAdvanceAt = Date.now();
            armUnmuteOnGesture();
          }

          // მოძრაობისას თვითნებური პაუზა (Tesla-ს ბრაუზერი/ბუფერი) → ავტომატური გაგრძელება
          if (event.data === YT.PlayerState.PAUSED && !userPaused && appState.currentIndex >= 0
              && (appState.driveAudioActive || document.body.classList.contains('drive-mode'))) {
            setTimeout(() => { if (!userPaused && !isPlayingNow()) { try { ytPlayer.playVideo(); } catch (e) {} } }, 800);
          }

          if (event.data === YT.PlayerState.ENDED && appState.settings.autoNext) {
            if (typeof ensureQueueAhead === 'function') ensureQueueAhead().finally(playNext); else playNext();
          }
        },
        onError: () => {
          if (appState.currentIndex >= 0 && appState.queue.length > 1) {
            playNext();
          }
        }
      }
    });
  } catch (e) {}
}

function playFromShelf(shelfKey, index, ctx = 'music') {
  const shelfItems = appState.musicShelves[shelfKey] || [];
  if (!shelfItems.length) return;
  startRadioFrom(shelfItems, index, ctx);
}

function playFromList(listName, index) {
  appState.mediaContext = 'youtube';
  appState.queue = [...appState.ytItems];
  playTrackAtIndex(index);
}

let pendingStartSec = 0;
let pendingAutoplay = true;
let userPaused = false;
let lastAdvanceAt = Date.now();
let lastProgressTime = -1;
let unmuteArmed = false;

function loadCurrentIntoPlayer(startSec, autoplay) {
  const track = appState.queue[appState.currentIndex];
  if (!track || !isPlayerReady || !ytPlayer) return;
  const arg = { videoId: track.id, startSeconds: Math.max(0, Number(startSec) || 0) };
  try {
    if (autoplay === false) { ytPlayer.cueVideoById(arg); return; }
    // ავტოპლეის პოლიტიკა: ჯერ უხმოდ, პირველივე შეხებაზე ხმა ჩაირთვება
    if (!hasUserGesture) { ytPlayer.mute(); unmuteArmed = true; }
    ytPlayer.loadVideoById(arg);
  } catch (e) {}
}

let hasUserGesture = false;
function armUnmuteOnGesture() {
  if (!unmuteArmed) return;
  const fire = () => {
    hasUserGesture = true;
    unmuteArmed = false;
    try { if (ytPlayer && ytPlayer.isMuted && ytPlayer.isMuted()) ytPlayer.unMute(); } catch (e) {}
  };
  if (hasUserGesture) { fire(); return; }
  ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, fire, { once: true, capture: true }));
}
['pointerdown', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => { hasUserGesture = true; }, { once: true, capture: true }));

function playTrackAtIndex(index, startSec = 0, autoplay = true) {
  if (!appState.queue.length) return;
  if (index < 0) index = appState.queue.length - 1;
  if (index >= appState.queue.length) index = 0;

  appState.currentIndex = index;
  const track = appState.queue[index];
  userPaused = autoplay === false;
  pendingStartSec = startSec;
  pendingAutoplay = autoplay;
  updatePlayerPresentation();

  saveQueueState(appState.queue, appState.currentIndex, appState.mediaContext);
  savePlaybackState({
    videoId: track.id,
    title: track.title,
    thumb: track.thumb,
    context: appState.mediaContext,
    isPlaying: autoplay !== false,
    stopped: false,
    positionSec: Math.floor(startSec || 0)
  });

  loadCurrentIntoPlayer(startSec, autoplay);
}

// გახსნისას ხმიანი ავტოთამაში ბრაუზერს არ შეუძლია: ვტვირთავთ პაუზაზე და პირველივე შეხებაზე ვრთავთ ხმით
let gesturePlayArmed = false;
function armGesturePlay() {
  if (hasUserGesture || gesturePlayArmed) return;
  gesturePlayArmed = true;
  try { showToast('▶ შეეხე ეკრანს და მუსიკა ხმით ჩაირთვება'); } catch (e) {}
  const go = () => {
    ['pointerdown', 'touchstart', 'keydown', 'click'].forEach((ev) => document.removeEventListener(ev, go, true));
    gesturePlayArmed = false;
    hasUserGesture = true;
    try {
      if (ytPlayer && isPlayerReady && appState.currentIndex >= 0 && !userPausedByChoice()) { userPaused = false; if (ytPlayer.isMuted && ytPlayer.isMuted()) ytPlayer.unMute(); ytPlayer.playVideo(); }
    } catch (e) {}
  };
  ['pointerdown', 'touchstart', 'keydown', 'click'].forEach((ev) => document.addEventListener(ev, go, true));
}
function userPausedByChoice() { try { const pb = JSON.parse(localStorage.getItem('teslamedia_playback_v1') || 'null'); return !!(pb && pb.isPlaying === false && pb.stopped); } catch (e) { return false; } }

function autoplayFirstFeedItem() {
  window.__autoplayFirstFeed = false;
  if (appState.currentIndex >= 0 || !appState.ytItems.length || appState.settings.autoplayOnOpen === false) return;
  appState.mediaContext = 'youtube';
  appState.queue = [...appState.ytItems];
  playTrackAtIndex(0, 0, !!hasUserGesture);
  armGesturePlay();
}

// გახსნისას ბოლო მდგომარეობის აღდგენა (ბრაუზერის გახსნისას ვიდეო/მუსიკა თავისით გრძელდება)
function restoreLastPlayback() {
  if (appState.settings.autoplayOnOpen === false) return;
  try {
    const q = JSON.parse(localStorage.getItem('teslamedia_active_queue_v1') || 'null');
    const pb = JSON.parse(localStorage.getItem('teslamedia_playback_v1') || 'null');
    if (q && Array.isArray(q.queue) && q.queue.length && !(pb && pb.stopped)) {
      appState.queue = q.queue.map(sanitizeTrack);
      appState.mediaContext = q.context === 'music' ? 'music' : 'youtube';
      const idx = Math.min(Math.max(0, q.index | 0), appState.queue.length - 1);
      const same = pb && pb.videoId === appState.queue[idx].id;
      playTrackAtIndex(idx, same ? (pb.positionSec || 0) : 0, !!hasUserGesture);
      armGesturePlay();
      return;
    }
  } catch (e) {}
  // არაფერია შენახული: პირველი YouTube შედეგი ჩაირთოს
  if (appState.ytItems.length) autoplayFirstFeedItem(); else window.__autoplayFirstFeed = true;
}

function togglePlayPause() {
  if (!isPlayerReady || !ytPlayer) return;
  const state = ytPlayer.getPlayerState();
  if (state === YT.PlayerState.PLAYING) { userPaused = true; ytPlayer.pauseVideo(); }
  else { userPaused = false; ytPlayer.playVideo(); }
}

function playNext() {
  if (!appState.queue.length) return;
  if (appState.currentIndex >= appState.queue.length - 1 && typeof ensureQueueAhead === 'function') {
    ensureQueueAhead().finally(() => playTrackAtIndex(appState.currentIndex + 1));
    return;
  }
  playTrackAtIndex(appState.currentIndex + 1);
}

function playPrevious() {
  if (!appState.queue.length) return;
  playTrackAtIndex(appState.currentIndex - 1);
}

function stopPlayback() {
  if (isPlayerReady && ytPlayer && typeof ytPlayer.stopVideo === 'function') {
    ytPlayer.stopVideo();
  }
  appState.currentIndex = -1;
  userPaused = true;
  savePlaybackState({ isPlaying: false, stopped: true });
  updatePlayerPresentation();
}

function startProgressLoop() {
  clearInterval(progressTimer);
  let tick = 0;
  progressTimer = setInterval(() => {
    if (!isPlayerReady || !ytPlayer || typeof ytPlayer.getCurrentTime !== 'function') return;
    const cur = ytPlayer.getCurrentTime() || 0;
    const dur = ytPlayer.getDuration() || 0;
    const bar = document.getElementById('slimProgressBar');
    if (dur > 0 && bar) {
      bar.value = Math.min(100, (cur / dur) * 100);
      document.getElementById('slimTimeDisplay').textContent = `${formatSec(cur)} / ${formatSec(dur)}`;
    }

    // "გაყინვის" დამცავი: ვითომ უკრავს, მაგრამ დრო 6 წმ-ზე მეტია არ წინ მიდის → ხელახლა გაშვება იმავე წამიდან
    if (isPlayingNow()) {
      if (Math.abs(cur - lastProgressTime) > 0.2) { lastProgressTime = cur; lastAdvanceAt = Date.now(); }
      else if (Date.now() - lastAdvanceAt > 6000) {
        lastAdvanceAt = Date.now();
        try { ytPlayer.seekTo(cur, true); ytPlayer.playVideo(); } catch (e) {}
      }
    } else {
      lastAdvanceAt = Date.now();
    }

    // პოზიციის შენახვა ყოველ ~5 წმ-ში (გახსნისას იმავე ადგილიდან გაგრძელებისთვის)
    if (++tick % 8 === 0 && appState.currentIndex >= 0 && cur > 0) {
      try {
        const prev = JSON.parse(localStorage.getItem('teslamedia_playback_v1') || '{}');
        localStorage.setItem('teslamedia_playback_v1', JSON.stringify({ ...prev, positionSec: Math.floor(cur), updatedAt: Date.now() }));
      } catch (e) {}
    }
  }, 600);
}

function seekToSeconds(sec) {
  if (!isPlayerReady || !ytPlayer || typeof ytPlayer.seekTo !== 'function') return;
  ytPlayer.seekTo(Math.max(0, Number(sec) || 0), true);
}

function seekAudioBar(percent) {
  if (!isPlayerReady || !ytPlayer || typeof ytPlayer.getDuration !== 'function') return;
  const dur = ytPlayer.getDuration() || 0;
  if (dur > 0) ytPlayer.seekTo((percent / 100) * dur, true);
}

// ეკრანი არ ჩაქრეს ვიდეოს/მუსიკის დროს
let wakeLockSentinel = null;
async function keepScreenAwake() {
  try {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    wakeLockSentinel = await navigator.wakeLock.request('screen');
    wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
  } catch (e) {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (!wakeLockSentinel) keepScreenAwake();
    // ტაბში დაბრუნებისას თუ არ უკრავს და მომხმარებელს არ დაუპაუზებია → გაგრძელება
    setTimeout(() => { if (!userPaused && appState.currentIndex >= 0 && !isPlayingNow() && ytPlayer && ytPlayer.playVideo) { try { ytPlayer.playVideo(); } catch (e) {} } }, 500);
  }
});
