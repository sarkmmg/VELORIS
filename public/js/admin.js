// ადმინ პანელი. სერვერი ამოწმებს Google ტოკენს; ადმინი მხოლოდ ADMIN_EMAIL-ის მეილია.
const CLIENT_ID = '92092012239-hb25gdiqpfbkmifckm5qvmpgo12ms05m.apps.googleusercontent.com';
const A = { token: '', data: null, log: null, map: null, markers: [], tab: 'users', timer: null };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ago = (ts) => { if (!ts) return '—'; const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? 'ახლა' : m < 60 ? `${m} წთ` : m < 1440 ? `${Math.round(m / 60)} სთ` : `${Math.round(m / 1440)} დღე`; };
const fmtDt = (ts) => (ts ? new Date(ts).toLocaleString('ka-GE') : '—');

async function api(path, body) {
  const res = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${A.token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  return { status: res.status, ...j };
}

function savedToken() {
  try { const j = JSON.parse(localStorage.getItem('teslamedia_google_auth_v1') || '{}'); return j.accessToken || ''; } catch (e) { return ''; }
}
window.addEventListener('load', async () => {
  A.token = savedToken();
  if (A.token) await load(); else $('gate').textContent = 'შედი Google-ით მთავარ აპში. ამ გვერდს იგივე შესვლა გამოიყენებს.';
});

function adminSignIn() {
  if (!window.google || !google.accounts) { alert('Google იტვირთება, სცადე თავიდან'); return; }
  google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID, scope: 'openid email profile',
    callback: async (r) => { if (r && r.access_token) { A.token = r.access_token; await load(); } }
  }).requestAccessToken({ prompt: '' });
}

async function load() {
  const r = await api('/api/admin/overview');
  if (r.status === 401) { $('gate').textContent = 'შესვლის ვადა გაუვიდა. დააჭირე „Google შესვლა“ ან გადაიტვირთე გვერდი მთავარი აპიდან შესვლის შემდეგ.'; $('app').classList.add('hidden'); return; }
  if (r.status === 404) { $('gate').textContent = 'წვდომა აკრძალულია: ეს ანგარიში ადმინისტრატორი არ არის.'; $('app').classList.add('hidden'); return; }
  A.data = r; $('gate').classList.add('hidden'); $('app').classList.remove('hidden');
  $('who').textContent = 'ადმინი'; $('signBtn').textContent = 'სხვა ანგარიში';
  renderStats(); renderUsers(); renderMsgTo(); renderCfg();
  loadLog();
  clearInterval(A.timer); A.timer = setInterval(refresh, 20000);
}
async function refresh() { const r = await api('/api/admin/overview'); if (r.ok) { A.data = r; renderStats(); renderUsers(); if (A.tab === 'map') renderMap(); } }
async function loadLog() { const r = await api('/api/admin/log'); if (r.ok) { A.log = r; renderViol(); renderAudit(); renderHist(); } }

function renderStats() {
  const s = A.data.stats;
  const t = (l, v, c) => `<div class="card text-center"><div class="text-xl font-extrabold ${c || ''}">${v}</div><div class="text-[11px] text-zinc-400">${l}</div></div>`;
  $('stats').innerHTML = t('მომხმარებელი', s.users) + t('ონლაინ', s.online, 'text-emerald-400') + t('მდებარეობას უზიარებს', s.sharing) + t('დაბლოკილი', s.banned, 'text-red-400') + t('დარღვევა (მოლოდინში)', s.pendingViolations, 'text-amber-300') + t(`გასაჩივრება · ${s.storage === 'firebase' ? '☁️ Firebase' : '⚠️ დროებითი საცავი'}`, s.openAppeals);
}

function renderUsers() {
  const q = ($('uFilter').value || '').toLowerCase();
  const rows = A.data.users.filter((u) => !q || `${u.name} ${u.email}`.toLowerCase().includes(q));
  $('uBody').innerHTML = rows.map((u) => `<tr>
    <td><span class="dot ${u.online ? 'on' : ''}"></span></td>
    <td><div class="flex items-center gap-2">${u.picture ? `<img src="${esc(u.picture)}" class="w-7 h-7 rounded-full" referrerpolicy="no-referrer">` : ''}<div><div class="font-bold">${esc(u.name)}</div><div class="text-zinc-500">${esc(u.email)}</div></div></div></td>
    <td>${esc(u.car ? `${u.car.model || ''} ${u.car.year || ''}` : '—')}</td>
    <td>${u.loc ? `${u.loc.speed} კმ/სთ` : '—'}${u.maxRunSpeed ? `<div class="text-zinc-500">მაქს. გაზომვა: ${u.maxRunSpeed}</div>` : ''}</td>
    <td>${u.points}</td>
    <td>${ago(u.lastSeen)}${u.ban ? `<div class="text-red-400">⛔ ${u.ban.until ? fmtDt(u.ban.until) : 'სამუდამო'}</div>` : ''}</td>
    <td class="whitespace-nowrap"><button class="btn" data-a="msg" data-u="${u.uid}">✉️</button> <button class="btn" data-a="pts" data-u="${u.uid}">⭐</button> <button class="btn red" data-a="ban" data-u="${u.uid}">⛔</button>${u.loc ? ` <button class="btn" data-a="map" data-u="${u.uid}">📍</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="text-zinc-500">მომხმარებლები ჯერ არ არის</td></tr>';
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const u = A.data.users.find((x) => x.uid === b.dataset.u); if (!u) return;
  const act = b.dataset.a;
  if (act === 'msg') { adminTab('msg'); $('mTo').value = u.uid; $('mTitle').focus(); }
  if (act === 'map') { adminTab('map'); if (A.map && u.loc) A.map.setView([u.loc.lat, u.loc.lon], 15); }
  if (act === 'pts') {
    const d = prompt(`ქულა (${u.name}, ახლა ${u.points}). დაწერე +/− რიცხვი, მაგ. -10:`); if (d === null) return;
    const n = Number(d); if (!n) return alert('არასწორი რიცხვი');
    const why = prompt('მიზეზი (მომხმარებელი ნახავს):') || '';
    const r = await api('/api/admin/points', { uid: u.uid, delta: n, reason: why }); alert(r.ok ? `ახალი ქულა: ${r.points}` : 'შეცდომა'); refresh();
  }
  if (act === 'ban') {
    const v = prompt(`დაბლოკვა: ${u.name}\n1 = 1 საათი, 24 = დღე, 168 = კვირა, 720 = თვე, 0 = სამუდამო, "გახსნა" = მოხსნა`); if (v === null) return;
    const hours = v.trim() === 'გახსნა' ? null : Number(v);
    if (hours !== null && !(hours >= 0)) return alert('არასწორი მნიშვნელობა');
    const why = hours === null ? '' : (prompt('მიზეზი:') || '');
    const r = await api('/api/admin/ban', { uid: u.uid, hours, reason: why });
    alert(r.ok ? (hours === null ? 'მოხსნილია' : 'დაბლოკილია') : 'შეცდომა');
    if (r.ok && !A.data.config.restrictions.enabled) alert('შენიშვნა: შეზღუდვები გამორთულია, ამიტომ მომხმარებელი ამას ვერ იგრძნობს, სანამ პარამეტრებში არ ჩართავ.');
    refresh();
  }
});

function adminTab(t) {
  A.tab = t;
  document.querySelectorAll('#tabs .tab').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  ['users', 'map', 'msg', 'viol', 'fb', 'chat', 'lb', 'cfg', 'audit'].forEach((k) => $(`p-${k}`).classList.toggle('hidden', k !== t));
  if (t === 'map') { renderMap(); setTimeout(() => A.map && A.map.invalidateSize(), 50); }
  if (t === 'lb') renderLb();
  if (t === 'fb') loadFb();
  if (t === 'chat') loadChat();
  if (['viol', 'audit'].includes(t)) loadLog();
}

function renderMap() {
  if (!A.map) { A.map = L.map('map').setView([41.72, 44.79], 7); L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(A.map); }
  A.markers.forEach((m) => m.remove()); A.markers = [];
  const pts = A.data.users.filter((u) => u.loc);
  pts.forEach((u) => { const m = L.marker([u.loc.lat, u.loc.lon]).addTo(A.map).bindPopup(`<b>${esc(u.name)}</b><br>${u.loc.speed} კმ/სთ<br>${ago(u.loc.ts)} წინ`); A.markers.push(m); });
  if (pts.length && !A._fitted) { A.map.fitBounds(pts.map((u) => [u.loc.lat, u.loc.lon]), { maxZoom: 14, padding: [30, 30] }); A._fitted = true; }
}

function renderMsgTo() { $('mTo').innerHTML = '<option value="all">📣 ყველა მომხმარებელი (სიახლე)</option>' + A.data.users.map((u) => `<option value="${u.uid}">${esc(u.name)} · ${esc(u.email)}</option>`).join(''); }
async function sendMsg() {
  const r = await api('/api/admin/message', { uid: $('mTo').value, title: $('mTitle').value, text: $('mText').value, expiresDays: Number($('mDays').value) || 7 });
  if (r.ok) { $('mTitle').value = ''; $('mText').value = ''; alert('გაიგზავნა'); loadLog(); } else alert('შეცდომა: ' + (r.error || r.status));
}
function renderHist() { $('mHist').innerHTML = (A.log.broadcasts || []).map((b) => `<div class="card"><b>${esc(b.title)}</b> <span class="text-zinc-500">${fmtDt(b.ts)}</span><div>${esc(b.text)}</div></div>`).join('') || '<div class="text-zinc-600">ჯერ არ არის</div>'; }

function renderViol() {
  $('vBody').innerHTML = (A.log.violations || []).map((v) => `<tr><td>${fmtDt(v.ts)}</td><td>${esc(v.name || v.email)}</td><td>${v.speed}${v.limit ? ` / ლიმიტი ${v.limit}` : ''} <a class="text-sky-400" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${v.lat}&mlon=${v.lon}#map=16/${v.lat}/${v.lon}">📍</a></td><td>${esc(v.status)}</td><td>${v.status === 'pending' ? `<button class="btn red" onclick="violAct('${v.id}','confirm')">დადასტურება (−${v.pts})</button> <button class="btn" onclick="violAct('${v.id}','dismiss')">უარყოფა</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="text-zinc-500">დარღვევა არ არის</td></tr>';
  $('apBody').innerHTML = (A.log.appeals || []).map((a) => `<div class="card"><b>${esc(a.name || a.email)}</b> · ${fmtDt(a.ts)} · ${esc(a.status)}<div class="mt-1">${esc(a.text)}</div>${a.status === 'open' ? `<button class="btn mt-2" onclick="appealClose('${a.id}')">დახურვა</button>` : ''}</div>`).join('') || '<div class="text-zinc-600">გასაჩივრება არ არის</div>';
}
async function violAct(id, action) { await api('/api/admin/violation', { id, action }); await loadLog(); refresh(); }
async function appealClose(id) { await api('/api/admin/appeal', { id }); loadLog(); refresh(); }

async function renderLb() {
  const r = await fetch('/api/leaderboard').then((x) => x.json()).catch(() => null);
  if (!r || !r.ok) { $('lbBody').textContent = 'ვერ ჩაიტვირთა'; return; }
  // uid8 არ გვყოფნის წასაშლელად; სრული uid-ისთვის ვიყენებთ მომხმარებელთა სიას
  const full = (u8) => (A.data.users.find((u) => u.uid.startsWith(u8)) || {}).uid;
  $('lbBody').innerHTML = Object.keys(r.metrics).map((k) => `<div><div class="font-bold mb-1">${esc(r.labels[k])}</div>${r.metrics[k].map((e) => `<div class="flex justify-between border-t border-zinc-800 py-1"><span>${e.rank}. ${esc(e.name)} · ${esc(e.car)}</span><span>${(e.ms / 1000).toFixed(2)} წმ <button class="btn red" data-k="${k}" data-u="${full(e.uid8)}" onclick="lbDel(this)">წაშლა</button></span></div>`).join('') || '<div class="text-zinc-600">ცარიელია</div>'}</div>`).join('');
}
async function lbDel(el) { const metric = el.dataset.k, uid = el.dataset.u; if (!uid || uid === 'undefined' || !confirm('წავშალო ჩანაწერი?')) return; await api('/api/admin/lb-delete', { metric, uid }); renderLb(); }

const CFG_FIELDS = [
  ['restrictions.enabled', 'შეზღუდვები და ქულები ჩართულია (მომხმარებლებს გამოუჩნდებათ)', 'bool'],
  ['restrictions.autoBan', 'ავტომატური დაბლოკვა ქულების ამოწურვისას', 'bool'],
  ['restrictions.ptsStart', 'საწყისი ქულა', 'num'], ['restrictions.warnAt', 'გაფრთხილების ზღვარი', 'num'],
  ['restrictions.banAtPts', 'დაბლოკვა ამ ქულაზე და ქვემოთ', 'num'], ['restrictions.banHours', 'ავტო-ბლოკის ხანგრძლივობა (სთ, 0 = სამუდამო)', 'num'],
  ['detection.enabled', 'სიჩქარის დარღვევის დაფიქსირება ჩართულია', 'bool'], ['detection.autoApply', 'დარღვევის ავტომატური დადასტურება (ხელით შემოწმების გარეშე)', 'bool'],
  ['detection.toleranceKmh', 'ტოლერანტობა ლიმიტზე მეტად (კმ/სთ)', 'num'], ['detection.minReports', 'თანმიმდევრული ნიმუშების რაოდენობა', 'num'],
  ['detection.absoluteMaxKmh', 'აბსოლუტური ზღვარი (კმ/სთ)', 'num'], ['detection.ptsPerViolation', 'ქულა თითო დარღვევაზე', 'num'], ['detection.cooldownMin', 'პაუზა დარღვევებს შორის (წთ)', 'num'],
  ['location.intervalSec', 'მდებარეობის გაგზავნის ინტერვალი (წმ)', 'num'], ['location.ttlMin', 'მდებარეობის ჩვენების ვადა (წთ)', 'num'],
  ['leaderboard.enabled', 'ლიდერბორდი ჩართულია', 'bool'],
  ['social.chat', 'საერთო ჩატი ჩართულია (ნაგულისხმევად გამორთულია)', 'bool'], ['social.chatSlowSec', 'ჩატის შეტყობინებებს შორის პაუზა (წმ)', 'num'],
  ['social.friends', 'მეგობრები და პირადი ჩატი', 'bool'], ['social.listen', 'ერთად მოსმენა', 'bool'], ['social.meet', 'შეხვედრა (ლოკაციის გაზიარება ორ ადამიანს შორის)', 'bool'], ['social.feedback', 'საჩივრების/შეთავაზებების გაგზავნა', 'bool'],
  ['banner.text', 'გლობალური ბანერი (ცარიელი = არ ჩანს)', 'text'], ['banner.level', 'ბანერის ტიპი (info / warn)', 'text']
];
const getp = (o, p) => p.split('.').reduce((a, k) => (a ? a[k] : undefined), o);
function renderCfg() {
  $('cfgForm').innerHTML = CFG_FIELDS.map(([p, l, t]) => { const v = getp(A.data.config, p); return t === 'bool' ? `<label class="flex items-center gap-2 sm:col-span-2"><input type="checkbox" data-p="${p}" data-t="bool" ${v ? 'checked' : ''}> ${l}</label>` : `<label>${l}<input class="in" data-p="${p}" data-t="${t}" value="${esc(v)}"></label>`; }).join('');
}
async function saveCfg() {
  const body = {};
  document.querySelectorAll('#cfgForm [data-p]').forEach((el) => {
    const [a, b] = el.dataset.p.split('.'); body[a] = body[a] || {};
    body[a][b] = el.dataset.t === 'bool' ? el.checked : el.dataset.t === 'num' ? Number(el.value) : el.value;
  });
  const r = await api('/api/admin/config', body);
  if (r.ok) { A.data.config = r.config; alert('შენახულია'); renderCfg(); } else alert('შეცდომა');
}
function renderAudit() { $('aBody').innerHTML = (A.log.audit || []).map((a) => `<tr><td>${fmtDt(a.ts)}</td><td>${esc(a.admin)}</td><td>${esc(a.action)}</td><td>${esc(a.target)}</td><td>${esc(a.detail)}</td></tr>`).join('') || '<tr><td colspan="5" class="text-zinc-500">ცარიელია</td></tr>'; }

// ───────────── საჩივრები, FAQ, ჩატი ─────────────
async function loadFb() {
  const [f, q] = await Promise.all([api('/api/admin/feedback'), fetch('/api/faq').then((r) => r.json()).catch(() => ({ items: [] }))]);
  const K = { complaint: '⚠️ საჩივარი', suggestion: '💡 შეთავაზება', question: '❓ კითხვა' };
  $('fbBody').innerHTML = (f.items || []).map((m) => `<div class="card"><b>${esc(m.name)}</b> · ${esc(m.email)} · ${K[m.kind] || ''} · ${fmtDt(m.ts)} · ${esc(m.status)}<div class="mt-1">${esc(m.text)}</div>${m.reply ? `<div class="text-emerald-300 mt-1">↳ ${esc(m.reply)}</div>` : ''}<div class="flex gap-2 mt-2"><input class="in" id="rp-${m.id}" placeholder="პასუხი"><button class="btn green" data-fb="${m.id}" onclick="fbReply(this)">პასუხი</button></div></div>`).join('') || '<div class="text-zinc-600">ცარიელია</div>';
  A.faqItems = q.items || [];
  $('faqBody').innerHTML = A.faqItems.map((x) => `<div class="card flex justify-between gap-2"><div><b>${esc(x.q)}</b><div class="text-zinc-400">${esc(x.a)}</div></div>${String(x.id).startsWith('d') ? '' : `<button class="btn red" data-id="${x.id}" onclick="faqDel(this)">წაშლა</button>`}</div>`).join('');
}
async function fbReply(el) {
  const id = el.dataset.fb, reply = $('rp-' + id).value.trim(); if (!reply) return;
  const r = await api('/api/admin/feedback-reply', { id, reply }); if (r.ok) loadFb(); else alert('შეცდომა');
}
async function faqAdd() {
  const r = await api('/api/admin/faq', { q: $('faqQ').value, a: $('faqA').value, order: (A.faqItems || []).length });
  if (r.ok) { $('faqQ').value = ''; $('faqA').value = ''; loadFb(); } else alert('შეცდომა');
}
async function faqDel(el) { if (confirm('წავშალო?')) { await api('/api/admin/faq-delete', { id: el.dataset.id }); loadFb(); } }
async function loadChat() {
  const r = await api('/api/admin/chat');
  $('chatBody').innerHTML = (r.items || []).map((m) => `<div class="flex justify-between gap-2 border-t border-zinc-800 py-1"><span><b>${esc(m.name)}</b> <span class="text-zinc-500">${fmtDt(m.ts)}</span><br>${esc(m.text)}</span><span class="whitespace-nowrap"><button class="btn" data-id="${m.id}" onclick="chatDel(this)">წაშლა</button> <button class="btn red" data-u="${m.uid}" onclick="chatMute(this)">დადუმება</button></span></div>`).join('') || '<div class="text-zinc-600">შეტყობინება არ არის</div>';
}
async function chatDel(el) { await api('/api/admin/chat-delete', { id: el.dataset.id }); loadChat(); }
async function chatMute(el) {
  const v = prompt('რამდენი საათით დავადუმო? (0 = სამუდამოდ)'); if (v === null) return;
  await api('/api/admin/chat-mute', { uid: el.dataset.u, hours: Number(v) }); alert('დადუმდა');
}
