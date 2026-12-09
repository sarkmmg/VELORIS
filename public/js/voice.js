// ქართული ხმოვანი ბრძანებები (ღილაკზე დაჭერით; Web Speech API, ka-GE).
// ფონური "Hey Tesla" ტიპის აქტივაცია ბრაუზერში შეუძლებელია, ამიტომ მიკროფონი მხოლოდ დაჭერისას ირთვება.

const VOICE_TABS = [
  [/^(იუთუბ\S*|youtube|ვიდეო\S*)$/, 'youtube'],
  [/^(მუსიკ\S*|სიმღერ\S*)$/, 'music'],
  [/^(ტვ|ტივი|ტელევიზორ\S*|ტელევიზი\S*|ლაივ\S*|პირდაპირი ეთერი)$/, 'tv'],
  [/^(მთავარი?|მთავარ გვერდ\S*|სახლი|საწყისი)$/, 'home'],
  [/^(მანქანა|მანქანის გვერდი|ტელემეტრია|ბატარეა)$/, 'vehicle']
];
const VOICE_UI = [
  [/^(შეტყობინებ\S*|ზარი|ზარის შეტყობინებ\S*)$/, 'notif'],
  [/^(ლიდერბორდ\S*|რეიტინგ\S*|რეკორდ\S*)$/, 'leader'],
  [/^(პარამეტრ\S*|ნასტროიკ\S*|სეტინგ\S*)$/, 'settings'],
  [/^(ტრაფიკ\S*|საცობ\S*)$/, 'traffic']
];

function voiceNorm(t) {
  return String(t || '').toLowerCase().replace(/[.,!?;:"'«»()]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** ტექსტი → ბრძანება (სუფთა ფუნქცია, ტესტირებადია). null = ვერ გავიგე */
function voiceParse(text) {
  const t = voiceNorm(text);
  if (!t) return null;
  const hit = (list, s) => { for (const [re, v] of list) if (re.test(s)) return v; return null; };

  // ნავიგაცია: "წამიყვანე რუსთაველის გამზირზე"
  let m = t.match(/^(წამიყვანე|მიმიყვანე|ნავიგაცია|მარშრუტი|გზა|გაემართე|წავიდეთ)\s+(.+)$/);
  if (m) return { type: 'nav', q: m[2].replace(/^(სახლში|სახლისკენ)$/, 'სახლი') };

  // ძიება/ჩართვა/გახსნა + ობიექტი
  m = t.match(/^(მოძებნე|მოძებნეთ|მოიძიე|ძებნა|დაუკარი|დაუკარით|ჩართე|ჩაურთე|გაუშვი|გახსენი|გადადი|გადაერთე|გამოიტანე)\s+(.+)$/);
  if (m) {
    const verb = m[1], rest = m[2];
    const tab = hit(VOICE_TABS, rest); if (tab) return { type: 'tab', tab };
    const ui = hit(VOICE_UI, rest); if (ui) return { type: 'ui', ui };
    if (/^(ხმა|ხმას)$/.test(rest) && /ჩართე/.test(verb)) return { type: 'player', cmd: 'unmute' };
    if (['გახსენი', 'გადადი', 'გადაერთე', 'გამოიტანე'].includes(verb)) return null;
    const isMusic = /(^|\s)(მუსიკა|სიმღერა|სიმღერები|ტრეკი|მუსიკის)(\s|$)/.test(rest);
    const q = rest.replace(/(^|\s)(მუსიკა|სიმღერა|სიმღერები|ტრეკი|ვიდეო|ვიდეოები)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    return q ? { type: 'search', q, music: isMusic } : { type: 'tab', tab: isMusic ? 'music' : 'youtube' };
  }

  // მარტივი ბრძანებები
  const tab = hit(VOICE_TABS, t); if (tab) return { type: 'tab', tab };
  const ui = hit(VOICE_UI, t); if (ui) return { type: 'ui', ui };
  if (/(გამორთე ხმა|უხმოდ|მუტი)/.test(t)) return { type: 'player', cmd: 'mute' };
  if (/(პაუზა|გააჩერე|შეაჩერე|გაჩერდი|დააპაუზე)/.test(t)) return { type: 'player', cmd: 'pause' };
  if (/(გააგრძელე|განაგრძე|გაგრძელება|ჩართე|დაუკარი|ითამაშე|პლეი)/.test(t)) return { type: 'player', cmd: 'play' };
  if (/(შემდეგი|მომდევნო|გადაახტე|სკიპ)/.test(t)) return { type: 'player', cmd: 'next' };
  if (/(წინა|უკან დაბრუნდი|წინა სიმღერა)/.test(t)) return { type: 'player', cmd: 'prev' };
  if (/(დაუწიე|შეამცირე|დაბლა|ჩუმად|უფრო ჩუმად|ხმას დაუწიე)/.test(t)) return { type: 'player', cmd: 'voldown' };
  if (/(მოუმატე|გაზარდე|(?<!დ)აუწიე|ხმამაღლა|უფრო ხმამაღლა)/.test(t)) return { type: 'player', cmd: 'volup' };
  return null;
}

function voiceExec(cmd) {
  const done = (msg) => { showToast(`🎙 ${msg}`); return true; };
  switch (cmd.type) {
    case 'tab': switchTab(cmd.tab); return done(`გავხსენი: ${cmd.tab}`);
    case 'search': if (typeof openSearchPanel === 'function') { openSearchPanel(cmd.q, !!cmd.music); return done(`ვეძებ: ${cmd.q}`); } return false;
    case 'nav': if (typeof navigateToQuery === 'function') { switchTab('home'); navigateToQuery(cmd.q); return done(`მარშრუტი: ${cmd.q}`); } return false;
    case 'ui':
      if (cmd.ui === 'notif') openNotifModal();
      else if (cmd.ui === 'leader') openLeaderModal();
      else if (cmd.ui === 'settings') openSettingsModal();
      else if (cmd.ui === 'traffic' && typeof toggleNavTraffic === 'function') toggleNavTraffic();
      return done('შესრულდა');
    case 'player': {
      const ready = typeof isPlayerReady !== 'undefined' && isPlayerReady && ytPlayer;
      if (cmd.cmd === 'next') { playNext(); return done('შემდეგი'); }
      if (cmd.cmd === 'prev') { playPrevious(); return done('წინა'); }
      if (!ready) return done('ჯერ არაფერი უკრავს');
      if (cmd.cmd === 'pause') { userPaused = true; ytPlayer.pauseVideo(); return done('პაუზა'); }
      if (cmd.cmd === 'play') { userPaused = false; ytPlayer.playVideo(); return done('გრძელდება'); }
      const vol = ytPlayer.getVolume ? ytPlayer.getVolume() : 50;
      if (cmd.cmd === 'volup') { ytPlayer.setVolume(Math.min(100, vol + 15)); ytPlayer.unMute && ytPlayer.unMute(); return done('ხმა გავზარდე'); }
      if (cmd.cmd === 'voldown') { ytPlayer.setVolume(Math.max(0, vol - 15)); return done('ხმა დავწიე'); }
      if (cmd.cmd === 'mute') { ytPlayer.mute(); return done('ხმა გამოვრთე'); }
      if (cmd.cmd === 'unmute') { ytPlayer.unMute(); return done('ხმა ჩავრთე'); }
      return false;
    }
  }
  return false;
}

let voiceCmdRec = null;
async function startVoiceCommand() {
  if (voiceCmdRec) { try { voiceCmdRec.stop(); } catch (e) {} return; }
  if (!voiceSupported()) { showToast('🎙 ამ ბრაუზერს ხმის ამოცნობა არ აქვს'); return; }
  if ((await requestMicPermission()) === 'denied') { showToast('⚠️ მიკროფონის ნებართვა დაბლოკილია'); return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new SR();
  rec.lang = 'ka-GE'; rec.interimResults = false; rec.maxAlternatives = 3;
  voiceCmdRec = rec;
  document.getElementById('voiceCmdBtn')?.classList.add('listening');
  showToast('🎙 გისმენ… მაგ.: „ჩართე იუთუბი“, „შემდეგი“, „წამიყვანე თბილისში“');
  let heard = '', cmd = null;
  rec.onresult = (e) => {
    for (let i = 0; i < e.results[0].length && !cmd; i++) { heard = e.results[0][i].transcript; cmd = voiceParse(heard); }
  };
  rec.onerror = (e) => { if (e && e.error === 'no-speech') showToast('🎙 ხმა არ გამიგია'); else if (e && e.error === 'network') showToast('⚠️ ხმის ამოცნობას ინტერნეტი სჭირდება'); };
  rec.onend = () => {
    voiceCmdRec = null;
    document.getElementById('voiceCmdBtn')?.classList.remove('listening');
    if (!heard) return;
    if (!cmd || !voiceExec(cmd)) showToast(`🎙 ვერ გავიგე ბრძანება: „${heard}“`);
  };
  try { rec.start(); } catch (e) { voiceCmdRec = null; document.getElementById('voiceCmdBtn')?.classList.remove('listening'); }
}

if (typeof module !== 'undefined') module.exports = { voiceParse, voiceNorm };
