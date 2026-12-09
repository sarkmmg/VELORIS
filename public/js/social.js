// სოციალური ნაწილი: მეგობრები (კოდით), პირადი ჩატი, საერთო ჩატი, ერთად მოსმენა, შეხვედრა, საჩივრები/FAQ.
// ყველაფერი საჭიროებს Google შესვლას (cloud.js). მოძრაობისას წერა დაბლოკილია (მხოლოდ კითხვა).

const SOC = { tab: 'friends', friends: [], code: '', dmWith: null, dmSince: 0, dmItems: [], chatSince: 0, chatItems: [], chatEnabled: false, timer: null, pollTimer: null,
  meet: null, meetLink: '', meetTimer: null, meetLastRoute: null, meetLastRouteAt: 0, listenHost: null, listenTimer: null, listenGuestOf: null, listenGuestTimer: null, lastUnread: 0 };

const socCfg = () => (CLOUD.hello && CLOUD.hello.config && CLOUD.hello.config.social) || { chat: false, friends: true, meet: true, listen: true, feedback: true };
const socDriving = () => (appState.currentSpeedKmh || 0) > 5;
const socEl = (id) => document.getElementById(id);
function socOk(r) { return r && r.ok; }
const SOC_ERR = { not_found: 'ვერ მოიძებნა', self: 'საკუთარ თავს ვერ დაამატებ', bad_code: 'კოდი 8 სიმბოლოა', rate_limited: 'ძალიან ხშირად, მოიცადე', limit: 'ლიმიტი ამოიწურა', not_friends: 'ჯერ მეგობრები უნდა იყოთ', disabled: 'ეს ფუნქცია გამორთულია', muted: 'ჩატში წერა დაგიბლოკეს', slow_mode: 'მოიცადე რამდენიმე წამი', already: 'უკვე გაქვს აქტიური შეხვედრა', bad_text: 'ტექსტი ძალიან მოკლეა', unauthorized: 'ჯერ Google-ით შედი' };
const socErr = (r) => showToast(`⚠️ ${SOC_ERR[r && r.error] || 'ვერ შესრულდა'}`);

// ───────────── მთავარი ფანჯარა ─────────────
function openSocialModal(tab) {
  if (!cloudSigned()) { showToast('ჯერ Google-ით შედი (ანგარიშის ფანჯარა)'); return; }
  socEl('socialModal')?.classList.remove('hidden');
  socialTab(tab || SOC.tab);
  clearInterval(SOC.timer);
  SOC.timer = setInterval(socialTick, 4000);
}
function closeSocialModal() { socEl('socialModal')?.classList.add('hidden'); clearInterval(SOC.timer); SOC.timer = null; }

function socialTab(t) {
  SOC.tab = t;
  document.querySelectorAll('#socialTabs [data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  ['friends', 'chat', 'meet', 'help'].forEach((k) => socEl(`soc-${k}`)?.classList.toggle('hidden', k !== t));
  const cfg = socCfg();
  socEl('socTabChat')?.classList.toggle('hidden', !cfg.chat);
  socialRefresh();
}
function socialTick() {
  if (SOC.tab === 'chat') chatLoad(false);
  else if (SOC.tab === 'friends') { if (SOC.dmWith) dmLoad(false); else friendsLoad(); }
  else if (SOC.tab === 'meet') meetRenderTab();
}
function socialRefresh() {
  if (SOC.tab === 'friends') friendsLoad();
  else if (SOC.tab === 'chat') { SOC.chatSince = 0; SOC.chatItems = []; chatLoad(true); }
  else if (SOC.tab === 'meet') meetRenderTab();
  else if (SOC.tab === 'help') helpLoad();
}

// ───────────── მეგობრები ─────────────
async function friendsLoad() {
  const r = await cloudFetch('/api/me/friends');
  if (!socOk(r)) return;
  SOC.friends = r.items; SOC.code = r.code;
  SOC.lastUnread = r.items.reduce((a, f) => a + (f.unread || 0), 0);
  socBadge();
  if (SOC.tab !== 'friends' || SOC.dmWith) return;
  socEl('socMyCode').textContent = r.code;
  const box = socEl('socFriendList');
  box.innerHTML = r.items.length ? r.items.map((f) => {
    const sub = f.status === 'in' ? 'გთხოვს მეგობრობას' : f.status === 'out' ? 'მოთხოვნა გაგზავნილია' : f.listening ? '🎧 ახლა უსმენს მუსიკას' : f.online ? '🟢 ონლაინ' : '⚪ ოფლაინ';
    const acts = f.status === 'in' ? `<button type="button" data-act="accept" data-arg="${f.uid}" onclick="socialAct(this)" class="soc-btn green">დათანხმება</button><button type="button" data-act="remove" data-arg="${f.uid}" onclick="socialAct(this)" class="soc-btn">უარი</button>`
      : f.status === 'out' ? `<button type="button" data-act="remove" data-arg="${f.uid}" onclick="socialAct(this)" class="soc-btn">გაუქმება</button>`
      : `${f.listening ? `<button type="button" data-act="joinlisten" data-arg="${f.uid}" onclick="socialAct(this)" class="soc-btn green">🎧 შეუერთდი</button>` : ''}<button type="button" data-act="dm" data-arg="${f.uid}" onclick="socialAct(this)" class="soc-btn">💬${f.unread ? ` ${f.unread}` : ''}</button><button type="button" data-act="meetfriend" data-arg="${f.uid}" onclick="socialAct(this)" class="soc-btn">📍</button>`;
    return `<div class="soc-row">${leaderAvatar({ picture: f.picture }, 'w-9 h-9')}<div class="min-w-0 flex-1"><div class="text-xs font-bold text-white truncate">${escHtml(f.name)}</div><div class="text-[11px] text-zinc-400 truncate">${sub}${f.car && f.car.model ? ' · ' + escHtml(f.car.model) : ''}</div></div><div class="flex gap-1.5 shrink-0">${acts}</div></div>`;
  }).join('') : '<div class="text-xs text-zinc-500 py-4 text-center">ჯერ მეგობრები არ გყავს. გაუგზავნე შენი კოდი ან ჩაწერე მისი.</div>';
  const hostBtn = socEl('socHostListen');
  const dmL = socEl('socDmListen'); if (dmL) { dmL.textContent = SOC.listenHost ? '⏹ გაჩერება' : '🎧 ერთად მოსმენა'; dmL.classList.toggle('hidden', !socCfg().listen); }
  if (hostBtn) { hostBtn.textContent = SOC.listenHost ? '⏹ ერთად მოსმენის გაჩერება' : '🎧 დაიწყე ერთად მოსმენა'; hostBtn.classList.toggle('hidden', !socCfg().listen); }
}
function socBadge() {
  const b = socEl('socialBadge') || socEl('socialBadgePhone'); if (!b) return;
  const n = SOC.lastUnread + SOC.friends.filter((f) => f.status === 'in').length;
  b.textContent = n > 9 ? '9+' : String(n); b.classList.toggle('hidden', !n);
  const pb = socEl('socialBadgePhone'); if (pb) { pb.textContent = b.textContent; pb.classList.toggle('hidden', !n); }
}

async function friendAdd() {
  const inp = socEl('socCodeInput'); const code = (inp.value || '').trim();
  const r = await cloudFetch('/api/me/friends/request', { code });
  if (socOk(r)) { inp.value = ''; showToast(r.status === 'friend' ? '✅ ახლა მეგობრები ხართ' : '📨 მოთხოვნა გაიგზავნა'); friendsLoad(); } else socErr(r);
}
function friendCopyCode() { try { navigator.clipboard.writeText(SOC.code); showToast('📋 კოდი დაკოპირდა'); } catch (e) { showToast(`შენი კოდი: ${SOC.code}`); } }

async function socialAct(el) {
  const act = el.dataset.act, arg = el.dataset.arg;
  if (act === 'accept') { const r = await cloudFetch('/api/me/friends/accept', { uid: arg }); socOk(r) ? friendsLoad() : socErr(r); }
  else if (act === 'remove') { if (!confirm('ნამდვილად?')) return; await cloudFetch('/api/me/friends/remove', { uid: arg }); friendsLoad(); }
  else if (act === 'dm') dmOpen(arg);
  else if (act === 'joinlisten') listenJoin(arg);
  else if (act === 'meetfriend') meetInviteFriend(arg);
  else if (act === 'playtrack') { const i = Number(arg); const m = SOC.dmItems[i]; if (m && m.track) socPlayTrack(m.track); }
  else if (act === 'joinmeet') { const m = SOC.dmItems[Number(arg)]; if (m && m.meet) meetJoin(m.meet); }
}

// ───────────── პირადი ჩატი ─────────────
function dmOpen(uid) {
  SOC.dmWith = uid; SOC.dmSince = 0; SOC.dmItems = [];
  const f = SOC.friends.find((x) => x.uid === uid);
  socEl('socFriendsHome').classList.add('hidden');
  socEl('socDm').classList.remove('hidden');
  socEl('socDmTitle').textContent = f ? f.name : 'ჩატი';
  dmLoad(true);
}
function dmClose() { SOC.dmWith = null; socEl('socDm').classList.add('hidden'); socEl('socFriendsHome').classList.remove('hidden'); friendsLoad(); }
function socBubbles(items, isDm) {
  return items.map((m, i) => {
    const mine = isDm ? m.mine : false;
    let body = escHtml(m.text || '');
    if (m.kind === 'track' && m.track) body = `🎵 <b>${escHtml(m.track.title || 'ტრეკი')}</b>${m.text ? '<br>' + escHtml(m.text) : ''}<br><button type="button" data-act="playtrack" data-arg="${i}" onclick="socialAct(this)" class="soc-btn green mt-1">▶ ჩართვა</button>`;
    if (m.kind === 'meet' && m.meet) body = `📍 შეხვედრაზე გიწვევს<br><button type="button" data-act="joinmeet" data-arg="${i}" onclick="socialAct(this)" class="soc-btn green mt-1">შეუერთდი</button>`;
    return `<div class="flex ${mine ? 'justify-end' : 'justify-start'}"><div class="soc-bubble ${mine ? 'mine' : ''}">${body}<div class="text-[9px] opacity-60 mt-0.5">${new Date(m.ts).toLocaleTimeString('ka-GE', { hour: '2-digit', minute: '2-digit' })}</div></div></div>`;
  }).join('');
}
async function dmLoad(first) {
  if (!SOC.dmWith) return;
  const r = await cloudFetch(`/api/me/dm?with=${SOC.dmWith}&since=${SOC.dmSince}`);
  if (!socOk(r)) return;
  if (r.items.length) { SOC.dmItems = SOC.dmItems.concat(r.items); SOC.dmSince = r.items[r.items.length - 1].ts; }
  const box = socEl('socDmList');
  if (r.items.length || first) { box.innerHTML = socBubbles(SOC.dmItems, true) || '<div class="text-xs text-zinc-500 text-center py-4">დაწერე პირველი შეტყობინება</div>'; box.scrollTop = box.scrollHeight; }
  socWriteState('socDmInput', 'socDmSend');
}
async function dmSend() {
  const inp = socEl('socDmInput'); const text = (inp.value || '').trim(); if (!text) return;
  const r = await cloudFetch('/api/me/dm', { to: SOC.dmWith, text });
  if (socOk(r)) { inp.value = ''; dmLoad(false); } else socErr(r);
}
async function dmShareCurrent() {
  const t = appState.queue && appState.queue[appState.currentIndex];
  if (!t) { showToast('ჯერ რამე ჩართე'); return; }
  const r = await cloudFetch('/api/me/dm', { to: SOC.dmWith, track: { id: t.id, title: t.title, channel: t.channel, video: appState.mediaContext === 'youtube' } });
  socOk(r) ? (showToast('🎵 გაიგზავნა'), dmLoad(false)) : socErr(r);
}
function socPlayTrack(tr) {
  appState.mediaContext = tr.video ? 'youtube' : 'music';
  appState.queue = [sanitizeTrack({ id: tr.id, title: tr.title, channel: tr.channel || '', thumb: '' })];
  playTrackAtIndex(0, 0, true);
}
function socWriteState(inputId, btnId) {
  const dr = socDriving();
  const i = socEl(inputId), b = socEl(btnId);
  if (i) { i.disabled = dr; i.placeholder = dr ? 'მოძრაობისას წერა გამორთულია 🚗' : i.dataset.ph || i.placeholder; }
  if (b) b.disabled = dr;
}

// ───────────── საერთო ჩატი ─────────────
async function chatLoad(first) {
  const r = await cloudFetch(`/api/chat?since=${SOC.chatSince}`);
  if (!socOk(r)) return;
  SOC.chatEnabled = r.enabled;
  const box = socEl('socChatList');
  if (!r.enabled) { box.innerHTML = '<div class="text-xs text-zinc-500 text-center py-6">საერთო ჩატი ახლა გამორთულია</div>'; return; }
  if (r.items.length) { SOC.chatItems = SOC.chatItems.concat(r.items).slice(-80); SOC.chatSince = r.items[r.items.length - 1].ts; }
  if (r.items.length || first) {
    box.innerHTML = SOC.chatItems.map((m) => `<div class="soc-row">${leaderAvatar({ picture: m.picture }, 'w-7 h-7')}<div class="min-w-0"><div class="text-[11px] font-bold text-amber-300 truncate">${escHtml(m.name)}</div><div class="text-xs text-zinc-100 break-words">${escHtml(m.text)}</div></div></div>`).join('') || '<div class="text-xs text-zinc-500 text-center py-6">ჯერ არავის დაუწერია</div>';
    box.scrollTop = box.scrollHeight;
  }
  socWriteState('socChatInput', 'socChatSend');
}
async function chatSend() {
  const inp = socEl('socChatInput'); const text = (inp.value || '').trim(); if (!text) return;
  const r = await cloudFetch('/api/me/chat', { text });
  if (socOk(r)) { inp.value = ''; chatLoad(false); } else socErr(r);
}

// ───────────── საჩივრები, შეთავაზებები, FAQ ─────────────
async function helpLoad() {
  const [faq, mine] = await Promise.all([cloudFetch('/api/faq'), cloudFetch('/api/me/feedback')]);
  if (socOk(faq)) socEl('socFaq').innerHTML = faq.items.map((f) => `<details class="soc-faq"><summary>${escHtml(f.q)}</summary><div>${escHtml(f.a)}</div></details>`).join('');
  if (socOk(mine)) {
    const K = { complaint: '⚠️ საჩივარი', suggestion: '💡 შეთავაზება', question: '❓ კითხვა' };
    socEl('socMyFeedback').innerHTML = mine.items.length ? mine.items.map((m) => `<div class="soc-row block"><div class="text-[11px] text-zinc-400">${K[m.kind] || ''} · ${new Date(m.ts).toLocaleDateString('ka-GE')} · ${m.status === 'open' ? 'მოლოდინში' : 'პასუხი გაეცა'}</div><div class="text-xs text-zinc-100">${escHtml(m.text)}</div>${m.reply ? `<div class="text-xs text-emerald-300 mt-1">↳ ${escHtml(m.reply)}</div>` : ''}</div>`).join('') : '';
  }
  socWriteState('socFbText', 'socFbSend');
}
async function feedbackSend() {
  const kind = socEl('socFbKind').value, text = (socEl('socFbText').value || '').trim();
  const r = await cloudFetch('/api/me/feedback', { kind, text });
  if (socOk(r)) { socEl('socFbText').value = ''; showToast('✅ გაიგზავნა, პასუხი 🔔-ში მოგივა'); helpLoad(); } else socErr(r);
}

// ───────────── ერთად მოსმენა ─────────────
function listenToggleHost() {
  if (SOC.listenHost) { listenStopHost(); return; }
  if (!(appState.queue && appState.queue[appState.currentIndex])) { showToast('ჯერ ჩართე სიმღერა ან ვიდეო'); return; }
  SOC.listenHost = true;
  listenPublishTick();
  SOC.listenTimer = setInterval(listenPublishTick, 3000);
  showToast('🎧 მეგობრებს შეუძლიათ შეგიერთდნენ');
  friendsLoad();
}
function listenStopHost() {
  SOC.listenHost = false; clearInterval(SOC.listenTimer);
  cloudFetch('/api/me/listen', { stop: true });
  showToast('🎧 ერთად მოსმენა გაჩერდა'); friendsLoad();
}
function listenPublishTick() {
  const t = appState.queue && appState.queue[appState.currentIndex];
  if (!t || !isPlayerReady || !ytPlayer) return;
  cloudFetch('/api/me/listen', { track: { id: t.id, title: t.title, channel: t.channel, video: appState.mediaContext === 'youtube' }, pos: ytPlayer.getCurrentTime ? ytPlayer.getCurrentTime() : 0, playing: typeof isPlayingNow === 'function' ? isPlayingNow() : true });
}
async function listenJoin(host) {
  const r = await cloudFetch('/api/me/listen/join', { host });
  if (!socOk(r)) { socErr(r); return; }
  SOC.listenGuestOf = host;
  clearInterval(SOC.listenGuestTimer);
  SOC.listenGuestTimer = setInterval(listenFollowTick, 3000);
  listenFollowTick();
  showToast('🎧 უსმენ ერთად');
  closeSocialModal();
  socGuestBar();
}
async function listenLeave() {
  const h = SOC.listenGuestOf; SOC.listenGuestOf = null; clearInterval(SOC.listenGuestTimer);
  if (h) await cloudFetch('/api/me/listen/leave', { host: h });
  socGuestBar(); showToast('🎧 ერთად მოსმენა დასრულდა');
}
function socGuestBar() {
  const b = socEl('listenBar'); if (!b) return;
  b.classList.toggle('hidden', !SOC.listenGuestOf);
}
async function listenFollowTick() {
  if (!SOC.listenGuestOf) return;
  const r = await cloudFetch(`/api/me/listen/state?host=${SOC.listenGuestOf}`);
  if (!socOk(r)) return;
  if (!r.active) { socEl('listenBarText').textContent = '🎧 მეგობარმა მოსმენა შეწყვიტა'; return; }
  socEl('listenBarText').textContent = `🎧 ერთად უსმენთ: ${r.track.title || ''}`;
  const cur = appState.queue && appState.queue[appState.currentIndex];
  if (!cur || cur.id !== r.track.id) {
    const target = r.pos + (r.playing ? Math.max(0, (r.serverNow - r.ts) / 1000) : 0);
    appState.mediaContext = r.track.video ? 'youtube' : 'music';
    appState.queue = [sanitizeTrack({ id: r.track.id, title: r.track.title, channel: r.track.channel || '', thumb: '' })];
    playTrackAtIndex(0, Math.max(0, target), !!r.playing);
    return;
  }
  if (!isPlayerReady || !ytPlayer) return;
  const want = r.playing ? r.pos + Math.max(0, (r.serverNow - r.ts) / 1000) : r.pos;
  const have = ytPlayer.getCurrentTime ? ytPlayer.getCurrentTime() : 0;
  if (Math.abs(have - want) > 2.5) try { ytPlayer.seekTo(want, true); } catch (e) {}
  const playing = typeof isPlayingNow === 'function' ? isPlayingNow() : true;
  if (r.playing && !playing) { userPaused = false; try { ytPlayer.playVideo(); } catch (e) {} }
  if (!r.playing && playing) { userPaused = true; try { ytPlayer.pauseVideo(); } catch (e) {} }
}

// ───────────── შეხვედრა ─────────────
const meetLink = (ref) => `${location.origin}/?meet=${ref}`;

async function meetLoadCurrent() {
  const r = await cloudFetch('/api/me/meet');
  if (!socOk(r)) return;
  SOC.meet = r.meet; SOC.meetLink = r.link || '';
  meetEnsureTimer();
  meetChip();
}
function meetEnsureTimer() {
  const active = SOC.meet && SOC.meet.status === 'active';
  if (active && !SOC.meetTimer) SOC.meetTimer = setInterval(meetTick, 5000);
  if (!active && SOC.meetTimer) { clearInterval(SOC.meetTimer); SOC.meetTimer = null; }
}
async function meetCreate() {
  const r = await cloudFetch('/api/me/meet/create', {});
  if (!socOk(r)) { socErr(r); return; }
  SOC.meetLink = r.link; await meetLoadCurrent(); meetRenderTab();
}
async function meetInviteFriend(uid) {
  let ref = SOC.meetLink;
  if (!SOC.meet) { const r = await cloudFetch('/api/me/meet/create', {}); if (!socOk(r)) { socErr(r); return; } ref = r.link; SOC.meetLink = ref; await meetLoadCurrent(); }
  else if (SOC.meet.status !== 'pending') { showToast('შეხვედრა უკვე აქტიურია'); return; }
  const s = await cloudFetch('/api/me/dm', { to: uid, meet: ref });
  showToast(socOk(s) ? '📍 მოწვევა გაიგზავნა' : '⚠️ ვერ გაიგზავნა');
  socialTab('meet');
}
async function meetJoin(ref) {
  const r = await cloudFetch('/api/me/meet/join', { ref });
  if (!socOk(r)) { socErr(r); return; }
  showToast('📍 შეხვედრა დაიწყო: ორივე ერთმანეთის მდებარეობას ხედავთ');
  await meetLoadCurrent(); meetTick(); meetRenderTab(); openSocialModal('meet');
}
function meetJoinFromInput() {
  const v = (socEl('meetJoinInput').value || '').trim();
  const m = v.match(/([a-f0-9]{24}\.[a-f0-9]{16})/);
  if (!m) { showToast('⚠️ ბმული არასწორია'); return; }
  meetJoin(m[1]);
}
function meetCopyLink() { try { navigator.clipboard.writeText(meetLink(SOC.meetLink)); showToast('📋 ბმული დაკოპირდა'); } catch (e) { showToast(meetLink(SOC.meetLink)); } }
async function meetEnd() {
  if (!SOC.meet || !confirm('შეხვედრის დასრულება? ორივეს გაუქმდება.')) return;
  await cloudFetch('/api/me/meet/end', { id: SOC.meet.id });
  meetFinished('cancelled');
}
function meetFinished(reason) {
  const msg = { met: '🎉 შეხვდით! სესია დასრულდა', cancelled: 'შეხვედრა გაუქმდა', timeout: 'შეხვედრა დასრულდა (დიდხანს არ განახლებულა)', expired: 'მოწვევას ვადა გაუვიდა' }[reason] || 'შეხვედრა დასრულდა';
  showToast(msg);
  SOC.meet = null; SOC.meetLink = ''; SOC.meetLastRoute = null;
  meetEnsureTimer(); meetChip();
  if (typeof clearRoute === 'function') clearRoute();
  if (SOC.tab === 'meet') meetRenderTab();
}

async function meetSetSpot(kind) {
  if (!SOC.meet) return;
  let body = { id: SOC.meet.id };
  if (kind === 'clear') body.clear = true;
  else if (kind === 'me') { const c = window._lastCoords; if (!c) { showToast('GPS ჯერ არ არის'); return; } body = { ...body, lat: c.lat, lon: c.lon, name: 'ჩემი მდებარეობა' }; }
  else if (kind === 'other') { const p = SOC.meet.other && SOC.meet.other.pos; if (!p) { showToast('მეორე მხარის მდებარეობა ჯერ არ ჩანს'); return; } body = { ...body, lat: p.lat, lon: p.lon, name: `${SOC.meet.other.name}-ის ადგილი` }; }
  else {
    const q = (socEl('meetSpotInput').value || '').trim(); if (!q) return;
    const place = await navResolveText(q);
    if (!place) { showToast('⚠️ ადგილი ვერ მოიძებნა'); return; }
    body = { ...body, lat: place.lat, lon: place.lon, name: place.name || q };
  }
  const r = await cloudFetch('/api/me/meet/spot', body);
  if (socOk(r)) { SOC.meet = r.meet; SOC.meetLastRoute = null; meetRoute(true); meetRenderTab(); showToast(kind === 'clear' ? 'ადგილი მოიხსნა: მიდიხართ ერთმანეთისკენ' : '📍 შეხვედრის ადგილი განახლდა ორივესთვის'); } else socErr(r);
}

async function meetTick() {
  if (!SOC.meet || SOC.meet.status !== 'active') return;
  const c = window._lastCoords;
  const r = await cloudFetch('/api/me/meet/pos', { id: SOC.meet.id, lat: c ? c.lat : null, lon: c ? c.lon : null, speed: appState.currentSpeedKmh || 0 });
  if (!socOk(r)) { if (r.status === 404) meetFinished('cancelled'); return; }
  const prevSpot = SOC.meet.spot && SOC.meet.spot.ts;
  SOC.meet = r.meet;
  if (r.meet.status === 'ended') { meetFinished(r.meet.endReason); return; }
  if ((r.meet.spot && r.meet.spot.ts) !== prevSpot) { SOC.meetLastRoute = null; if (r.meet.spot) showToast(`📍 ახალი ადგილი: ${r.meet.spot.name} (${r.meet.spot.by})`); }
  meetRoute(false); meetChip();
  if (SOC.tab === 'meet' && !socEl('socialModal').classList.contains('hidden')) meetRenderTab();
}

/** საბოლოო წერტილი: თუ ადგილი დათქმულია, ის; თუ არა, მეორე მხარის ცოცხალი მდებარეობა */
function meetRoute(force) {
  const m = SOC.meet; if (!m || m.status !== 'active') return;
  const dest = m.spot ? { lat: m.spot.lat, lon: m.spot.lon, name: m.spot.name } : (m.other && m.other.pos ? { lat: m.other.pos.lat, lon: m.other.pos.lon, name: `👥 ${m.other.name}` } : null);
  if (!dest) return;
  const moved = SOC.meetLastRoute ? haversineM(SOC.meetLastRoute, dest) : Infinity;
  const due = Date.now() - SOC.meetLastRouteAt > 20000;
  if (!force && !(moved > 120 && due) && SOC.meetLastRoute) return;
  SOC.meetLastRoute = dest; SOC.meetLastRouteAt = Date.now();
  if (typeof navigateTo === 'function') navigateTo({ name: dest.name, lat: dest.lat, lon: dest.lon }, { silent: !!SOC.meetRouteStarted });
  SOC.meetRouteStarted = true;
}
function haversineM(a, b) {
  const R = 6371000, r = (x) => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function meetChip() {
  const el = socEl('meetChip'); if (!el) return;
  const m = SOC.meet;
  if (!m || m.status === 'ended') { el.classList.add('hidden'); return; }
  let t = m.status === 'pending' ? '📍 მოწვევა მოლოდინშია' : '📍 შეხვედრა';
  const c = window._lastCoords, d = m.spot ? m.spot : (m.other && m.other.pos);
  if (m.status === 'active' && c && d) { const dist = haversineM({ lat: c.lat, lon: c.lon }, d); t += ` · ${dist >= 1000 ? (dist / 1000).toFixed(1) + ' კმ' : Math.round(dist) + ' მ'}`; }
  el.textContent = t; el.classList.remove('hidden');
}

function meetRenderTab() {
  const box = socEl('socMeetBody'); if (!box) return;
  const m = SOC.meet;
  if (!m) {
    box.innerHTML = `<p class="text-xs text-zinc-400 leading-relaxed">შეხვედრისას ორივე მხარე ერთმანეთის მდებარეობას ხედავს და მარშრუტიც ერთმანეთისკენ იგება. გზადაგზა საბოლოო წერტილი იცვლება. შეგიძლიათ შეხვედრის ადგილი დათქვათ, მაშინ ორივეს მარშრუტი იქითკენ გადაინაცვლებს. შეხვედრისას სესია თავისით სრულდება, ან ნებისმიერ დროს შეგიძლია დაასრულო. მდებარეობა ჩანს მხოლოდ მეორე მხარეს და მხოლოდ სესიის დროს.</p>
    <button type="button" onclick="meetCreate()" class="soc-btn green w-full py-3 mt-3">📍 ახალი შეხვედრა (ბმულის შექმნა)</button>
    <div class="text-[11px] text-zinc-500 mt-3">გაქვს მოწვევის ბმული?</div>
    <div class="flex gap-2 mt-1"><input id="meetJoinInput" data-no-kb placeholder="ჩასვი ბმული ან კოდი" class="x-in flex-1" /><button type="button" onclick="meetJoinFromInput()" class="soc-btn">შეერთება</button></div>
    <div class="text-[11px] text-zinc-500 mt-2">მეგობარს მოწვევა მეგობრების გვერდიდან 📍 ღილაკით გაუგზავნე.</div>`;
    return;
  }
  if (m.status === 'pending') {
    box.innerHTML = `<div class="text-xs text-zinc-300">მოწვევა მზადაა. გაუგზავნე ბმული მეორე მხარეს ან მეგობრებიდან 📍 ღილაკით.</div>
    <div class="soc-row block mt-2"><div class="text-[11px] text-zinc-400 break-all">${escHtml(meetLink(SOC.meetLink))}</div></div>
    <div class="flex gap-2 mt-2"><button type="button" onclick="meetCopyLink()" class="soc-btn green flex-1">📋 ბმულის კოპირება</button><button type="button" onclick="meetEnd()" class="soc-btn flex-1">გაუქმება</button></div>`;
    return;
  }
  const c = window._lastCoords, o = m.other;
  const dist = (c && o && o.pos) ? haversineM({ lat: c.lat, lon: c.lon }, o.pos) : null;
  box.innerHTML = `<div class="soc-row">${leaderAvatar({ picture: o && o.picture }, 'w-10 h-10')}<div class="min-w-0 flex-1"><div class="text-sm font-bold text-white truncate">${escHtml(o ? o.name : '')}</div><div class="text-[11px] text-zinc-400">${o && o.pos ? (dist !== null ? `მანძილი: ${dist >= 1000 ? (dist / 1000).toFixed(1) + ' კმ' : Math.round(dist) + ' მ'}` : 'მდებარეობა ჩანს') : 'მდებარეობას ელოდება…'}</div></div></div>
  <div class="text-xs text-zinc-300 mt-2">${m.spot ? `📍 დათქმული ადგილი: <b>${escHtml(m.spot.name)}</b> (${escHtml(m.spot.by)})` : '🧭 ამჟამად მიდიხართ ერთმანეთისკენ'}</div>
  <div class="flex gap-2 mt-2"><input id="meetSpotInput" data-no-kb placeholder="ადგილი: მისამართი ან სახელი" class="x-in flex-1" /><button type="button" onclick="meetSetSpot('text')" class="soc-btn green">დათქმა</button></div>
  <div class="flex flex-wrap gap-2 mt-2"><button type="button" onclick="meetSetSpot('me')" class="soc-btn">ჩემთან</button><button type="button" onclick="meetSetSpot('other')" class="soc-btn">მასთან</button>${m.spot ? '<button type="button" onclick="meetSetSpot(\'clear\')" class="soc-btn">ადგილის მოხსნა</button>' : ''}</div>
  <button type="button" onclick="meetEnd()" class="soc-btn red w-full py-2.5 mt-3">⛔ შეხვედრის დასრულება</button>`;
}

// ───────────── სტარტი ─────────────
function socialStart() {
  clearInterval(SOC.pollTimer);
  SOC.pollTimer = setInterval(() => { if (cloudSigned() && socCfg().friends) friendsLoad(); }, 15000);
  const once = () => {
    if (!cloudSigned()) { setTimeout(once, 3000); return; }
    meetLoadCurrent();
    friendsLoad();
    try {
      const ref = new URLSearchParams(location.search).get('meet');
      if (ref && /^[a-f0-9]{24}\.[a-f0-9]{16}$/.test(ref)) {
        history.replaceState(null, '', location.pathname);
        if (confirm('მოგიწვიეს შეხვედრაზე. შეუერთდე? ორივე მხარე ერთმანეთის მდებარეობას დაინახავს.')) meetJoin(ref);
      }
    } catch (e) {}
  };
  setTimeout(once, 2500);
}
