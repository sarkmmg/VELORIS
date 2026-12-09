/* Google ანგარიში, სესია და OAuth. */

function ensureDeviceIdentity() {
  try {
    let devId = localStorage.getItem('teslamedia_device_id_v1');
    if (!devId) {
      devId = 'dev_' + Math.random().toString(36).slice(2, 10);
      localStorage.setItem('teslamedia_device_id_v1', devId);
    }
    appState.deviceId = devId;
    const savedName = localStorage.getItem('teslamedia_user_name_v1');
    appState.userName = appState.googleUser?.name || savedName || 'Driver / User';
  } catch (e) {}
}

function loadGoogleSession() {
  try {
    const raw = localStorage.getItem('teslamedia_google_auth_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      appState.googleAccessToken = parsed.accessToken || '';
      appState.googleUser = parsed.user || null;
      appState.sharedSyncEmail = normalizeEmail(parsed.sharedSyncEmail || parsed.user?.email || '');
      appState.mailCodeVerified = !!parsed.mailCodeVerified;
    }
  } catch (e) {}
}

function saveGoogleSession() {
  try {
    localStorage.setItem('teslamedia_google_auth_v1', JSON.stringify({
      accessToken: appState.googleAccessToken,
      user: appState.googleUser,
      sharedSyncEmail: appState.sharedSyncEmail,
      mailCodeVerified: appState.mailCodeVerified
    }));
  } catch (e) {}
}

function applyGoogleAccountUI() {
  const profile = appState.googleUser;
  if (profile) {
    document.getElementById('accountBtnLabel').textContent = profile.given_name || profile.name || 'დაკავშირებული';
    document.getElementById('accModalState').textContent = `დაკავშირებულია (${profile.name || profile.email || ''})`;
    document.getElementById('accModalState').className = 'font-bold text-emerald-400 text-sm';
    document.getElementById('accModalEmail').textContent = profile.email || '';
    document.getElementById('signOutBtn').classList.remove('hidden');
    if (profile.email && !appState.sharedSyncEmail) {
      appState.sharedSyncEmail = normalizeEmail(profile.email);
    }
  } else {
    document.getElementById('accountBtnLabel').textContent = 'Google შესვლა';
    document.getElementById('accModalState').textContent = 'არ არის დაკავშირებული';
    document.getElementById('accModalState').className = 'font-bold text-amber-400 text-sm';
    document.getElementById('accModalEmail').textContent = 'დაუკავშირე Google აქაუნთი Mail-ისა და კოდის სინქრონიზაციისთვის.';
    document.getElementById('signOutBtn').classList.add('hidden');
  }
  syncSharedEmailUI();
  renderAccountExtras();
}

function initGoogleOAuth() {
  const checkGsi = setInterval(() => {
    if (window.google && google.accounts && google.accounts.oauth2) {
      clearInterval(checkGsi);
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email',
        callback: async (tokenResponse) => {
          if (tokenResponse && tokenResponse.access_token) {
            appState.googleAccessToken = tokenResponse.access_token;
            await fetchGoogleProfile();
            saveGoogleSession();
            appState.googleTokenExpired = false;
            applyGoogleAccountUI();
            closeAccountModal();
            if (typeof cloudHello === 'function') cloudHello();
            if (typeof loadGoogleTaste === 'function') loadGoogleTaste(true);
            showToast('✅ Google Connect შესრულდა!');
          }
        }
      });
    }
  }, 400);
}

function triggerGoogleSignIn() {
  if (!tokenClient) {
    showToast('⏳ Google სერვისი იტვირთება...');
    return;
  }
  tokenClient.requestAccessToken({ prompt: appState.googleUser ? 'select_account' : '' });
}

async function fetchGoogleProfile() {
  const headers = { Authorization: `Bearer ${appState.googleAccessToken}` };
  try {
    const uRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers });
    const profile = await uRes.json();
    appState.googleUser = profile;
    if (profile?.email) {
      const gMail = normalizeEmail(profile.email);
      if (!appState.sharedSyncEmail) appState.sharedSyncEmail = gMail;
      if (appState.sharedSyncEmail === gMail) appState.mailCodeVerified = false;
    }
  } catch (e) {}

  try {
    const lRes = await fetch('https://www.googleapis.com/youtube/v3/videos?part=snippet&myRating=like&maxResults=30', { headers });
    const lData = await lRes.json();
    (lData.items || []).forEach((v) => {
      if (v.id && v.snippet) {
        appState.likedTracks[v.id] = sanitizeTrack({
          id: v.id,
          title: v.snippet.title,
          channel: v.snippet.channelTitle,
          thumb: v.snippet.thumbnails?.high?.url || v.snippet.thumbnails?.medium?.url
        });
      }
    });
    saveTasteData();
    renderLikedShelf();
  } catch (e) {}
}

function signOutGoogleAccount() {
  appState.googleAccessToken = '';
  appState.googleUser = null;
  appState.mailCodeVerified = false;
  saveGoogleSession();
  applyGoogleAccountUI();
  closeAccountModal();
  showToast('გამოხვედით Google აქაუნთიდან');
}

// ავატარი და კავშირების სტატუსები
function renderAccountExtras() {
  const p = appState.googleUser;
  const set = (id, text, cls) => { const e = document.getElementById(id); if (e) { e.textContent = text; e.className = `text-[11px] ${cls}`; } };
  const av = document.getElementById('accAvatarBox');
  if (av) av.innerHTML = p && p.picture ? `<img src="${escHtml(p.picture)}" alt="" class="w-full h-full object-cover" referrerpolicy="no-referrer" />` : '👤';
  const mini = document.getElementById('accountAvatarMini'); const dot = document.getElementById('accountDot');
  if (mini) { if (p && p.picture) { mini.src = p.picture; mini.classList.remove('hidden'); dot?.classList.add('hidden'); } else { mini.classList.add('hidden'); dot?.classList.remove('hidden'); } }
  set('connGoogle', p ? `${p.email || p.name || 'დაკავშირებულია'}` : 'არ არის დაკავშირებული', p ? 'conn-ok' : 'conn-off');
  const gb = document.getElementById('connGoogleBtn'); if (gb) gb.textContent = p ? 'სხვა ანგარიში' : 'დაკავშირება';
  const ytOk = !!appState.googleAccessToken && !appState.googleTokenExpired;
  set('connYouTube', !p ? 'საჭიროა Google' : ytOk ? 'აქტიურია (წაკითხვის უფლება)' : 'ვადაგასულია, დააჭირე „განახლება“', !p ? 'conn-off' : ytOk ? 'conn-ok' : 'conn-warn');
  const peers = appState.remotePeers > 0 || appState.mailCodeVerified;
  set('connPhone', peers ? `დაკავშირებულია (${appState.pairCode || ''})` : `კოდი ${appState.pairCode || '—'}`, peers ? 'conn-ok' : 'conn-off');
  const fb = appState.settings && appState.settings.firebaseUrl;
  if (typeof cloudUi === 'function') cloudUi();
  set('connVehicle', fb ? 'მორგებულია' : 'არ არის მორგებული', fb ? 'conn-ok' : 'conn-off');
}

function switchGoogleAccount() { triggerGoogleSignIn(); }

function clearLocalHistory() {
  if (!window.confirm('წავშალო ადგილობრივი ისტორია და მოსმენის სტატისტიკა?')) return;
  try { ['teslamedia_history_v1', 'teslamedia_gtaste_v1'].forEach((k) => localStorage.removeItem(k)); } catch (e) {}
  showToast('🧹 ისტორია გასუფთავდა');
}

function openAccountModal() { renderAccountExtras(); document.getElementById('accountModal')?.classList.remove('hidden'); }
function closeAccountModal() { document.getElementById('accountModal')?.classList.add('hidden'); }
