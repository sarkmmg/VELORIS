/* ვირტუალური ქართული კლავიატურა (Android-ის ქართული კლავიატურის მსგავსი).
   მხოლოდ ქართული: სხვა ენებისთვის გამოიყენება მანქანის საკუთარი კლავიატურა.
   - ციფრების ხაზი ყოველთვის ჩანს; ზედა-მარჯვენა მინიშნება = დამატებითი ასო/სიმბოლო
   - ღილაკზე შეხება = ასო; Shift ან ხანგრძლივი დაჭერა = მინიშნების ასო/სიმბოლო
   - !#1 = სიმბოლოების ფენა; 🎤 = ხმოვანი შეყვანა; ცარელ ადგილას დაჭერა კლავიატურას ხურავს */

// [ძირითადი, მინიშნება]; მინიშნება ასოა (Shift-ზეც იცვლება) ან სიმბოლო (მხოლოდ ხანგრძლივი დაჭერით)
const KB_KA = [
  [['ქ', '+'], ['წ', 'ჭ'], ['ე', '×'], ['რ', 'ღ'], ['ტ', 'თ'], ['ყ', '÷'], ['უ', '='], ['ი', '/'], ['ო', '('], ['პ', ')']],
  [['ა', '!'], ['ს', 'შ'], ['დ', '@'], ['ფ', '#'], ['გ', '%'], ['ჰ', '^'], ['ჯ', 'ჟ'], ['კ', "'"], ['ლ', '"']],
  [['ზ', 'ძ'], ['ხ', '-'], ['ც', 'ჩ'], ['ვ', ':'], ['ბ', ';'], ['ნ', ','], ['მ', '?']]
];
const KB_SYM = [
  [['@'], ['#'], ['₾'], ['_'], ['&'], ['-'], ['+'], ['('], [')'], ['/']],
  [['*'], ['"'], ["'"], [':'], [';'], ['!'], ['?'], ['~'], ['^']],
  [['='], ['<'], ['>'], ['['], [']'], ['{'], ['}']]
];

let kbShift = false;
let kbSym = false;
let kbTarget = null;          // ის input, რომელშიც ვწერთ (ბოლოს ფოკუსირებული ან ძიების ველი)
let kbHoldTimer = 0;
let kbHeld = false;

const kbIsLetter = (ch) => /[ა-ჿ]/.test(ch);

function kbInput() {
  if (kbTarget && document.body.contains(kbTarget)) return kbTarget;
  return document.getElementById('globalSearchInput');
}

function isKeyboardOpen() {
  const kb = document.getElementById('virtualKeyboard');
  return !!kb && !kb.classList.contains('hidden');
}

function toggleKeyboard() {
  if (isKeyboardOpen()) closeKeyboard(); else openKeyboard();
}

function openKeyboard(target) {
  const kb = document.getElementById('virtualKeyboard');
  if (!kb) return;
  if (target) kbTarget = target;
  kbPlace(kb, kbInput());
  kb.classList.remove('hidden');
  initVirtualKeyboard();
  // ჩაშენებული (მანქანის) კლავიატურა არ უნდა გამოვიდეს ჩვენი კლავიატურის გვერდით
  const inp = kbInput();
  if (inp) { inp.setAttribute('inputmode', 'none'); }
  if (window.schedulePin) window.schedulePin();
}

// ფანჯრებში (მაგ. ფავორიტის შენახვა) კლავიატურა ეკრანის ქვედა ნაწილში გამოდის, რომ ველს არ დაფაროს
function kbPlace(kb, target) {
  const inModal = !!(target && target.closest && target.closest('[id$="Modal"]'));
  const header = document.getElementById('appHeader');
  if (inModal && kb.parentElement !== document.body) { document.body.appendChild(kb); kb.classList.add('kb-floating'); }
  else if (!inModal && header && kb.parentElement === document.body) { header.appendChild(kb); kb.classList.remove('kb-floating'); }
  document.body.classList.toggle('kb-modal', inModal);
}

// ავტომატურად იხსნება ყველა ტექსტურ ველზე (მხოლოდ მანქანაზე); გამორიცხვა: data-no-kb, url/email/number/password
function kbAutoEligible(el) {
  if (!el || !el.matches || el.closest('#virtualKeyboard')) return false;
  if (document.body.classList.contains('role-phone')) return false;
  if (appState.settings && appState.settings.autoKeyboard === false) return false;
  if (el.readOnly || el.disabled || el.hasAttribute('data-no-kb')) return false;
  return el.matches('input[type="text"], input[type="search"], input:not([type]), textarea');
}

function closeKeyboard() {
  const kb = document.getElementById('virtualKeyboard');
  if (!kb) return;
  kb.classList.add('hidden');
  document.body.classList.remove('kb-modal');
  document.querySelectorAll('input[inputmode="none"]').forEach((el) => el.removeAttribute('inputmode'));
  if (window.schedulePin) window.schedulePin();
}

function kbKeyHtml(label, hint, attrs, cls = '') {
  return `<button type="button" class="kb-key ${cls}" ${attrs}>${hint ? `<i>${escHtml(hint)}</i>` : ''}<b>${escHtml(label)}</b></button>`;
}

function initVirtualKeyboard() {
  const box = document.getElementById('kbRows');
  if (!box) return;
  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
  let html = `<div class="kb-row">${digits.map((d) => kbKeyHtml(d, '', `data-ch="${d}"`)).join('')}</div>`;

  const layout = kbSym ? KB_SYM : KB_KA;
  layout.forEach((row, ri) => {
    let keys = row.map(([base, hint]) => {
      const alt = hint && kbIsLetter(hint) ? hint : '';
      const out = kbShift && alt ? alt : base;
      const shownHint = kbSym ? '' : (kbShift && alt ? base : (hint || ''));
      return kbKeyHtml(out, shownHint, `data-ch="${escHtml(out)}" data-hint="${escHtml(!kbSym && hint ? hint : '')}"`);
    }).join('');
    if (ri === 2) {
      keys = kbKeyHtml('⇧', '', 'data-act="shift"', `kb-wide ${kbShift ? 'kb-on' : 'kb-fn'}${kbSym ? ' kb-dim' : ''}`) + keys +
        kbKeyHtml('⌫', '', 'data-act="back"', 'kb-wide kb-fn');
    }
    html += `<div class="kb-row ${ri === 1 ? 'kb-row-inset' : ''}">${keys}</div>`;
  });

  html += `<div class="kb-row">
    ${kbKeyHtml(kbSym ? 'ქარ' : '!#1', '', 'data-act="sym"', 'kb-wide kb-fn')}
    ${kbKeyHtml(',', '', 'data-ch=","', 'kb-fn')}
    ${kbKeyHtml('ქართული', '', 'data-ch=" "', 'kb-space')}
    ${kbKeyHtml('.', '', 'data-ch="."', 'kb-fn')}
    ${kbKeyHtml('↵', '', 'data-act="enter"', 'kb-wide kb-fn')}
  </div>
  <div class="kb-row kb-bottom">
    <button type="button" class="kb-mic" data-act="mic" id="kbMicBtn" aria-label="ხმოვანი შეყვანა">🎤</button>
    <button type="button" class="kb-hide" data-act="hide" aria-label="დახურვა">⌄</button>
  </div>`;
  box.innerHTML = html;
}

function kbInsert(text) {
  const inp = kbInput();
  if (!inp) return;
  const s = inp.selectionStart ?? inp.value.length;
  const e = inp.selectionEnd ?? inp.value.length;
  inp.value = inp.value.slice(0, s) + text + inp.value.slice(e);
  const pos = s + text.length;
  try { inp.setSelectionRange(pos, pos); } catch (err) {}
  inp.dispatchEvent(new Event('input', { bubbles: true }));
}

function kbBackspace() {
  const inp = kbInput();
  if (!inp) return;
  const s = inp.selectionStart ?? inp.value.length;
  const e = inp.selectionEnd ?? inp.value.length;
  if (s !== e) { inp.value = inp.value.slice(0, s) + inp.value.slice(e); try { inp.setSelectionRange(s, s); } catch (err) {} }
  else if (s > 0) { inp.value = inp.value.slice(0, s - 1) + inp.value.slice(s); try { inp.setSelectionRange(s - 1, s - 1); } catch (err) {} }
  inp.dispatchEvent(new Event('input', { bubbles: true }));
}

function kbEnter() {
  const inp = kbInput();
  closeKeyboard();
  if (!inp) return;
  if (inp.id === 'globalSearchInput') { handleGlobalSearch(); return; }
  inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}

function kbAct(act) {
  if (act === 'shift') { kbShift = !kbShift; initVirtualKeyboard(); }
  else if (act === 'sym') { kbSym = !kbSym; kbShift = false; initVirtualKeyboard(); }
  else if (act === 'back') kbBackspace();
  else if (act === 'enter') kbEnter();
  else if (act === 'hide') closeKeyboard();
  else if (act === 'mic') startVoiceSearch(kbInput());
}

function initKeyboardEvents() {
  const kb = document.getElementById('virtualKeyboard');
  if (!kb || kb.dataset.bound) return;
  kb.dataset.bound = '1';

  // pointerdown: ფოკუსი არ იკარგება; ხანგრძლივი დაჭერა = მინიშნების სიმბოლო
  kb.addEventListener('pointerdown', (ev) => {
    const btn = ev.target.closest('.kb-key, .kb-mic, .kb-hide');
    ev.preventDefault();
    if (!btn) return;
    kbHeld = false;
    clearTimeout(kbHoldTimer);
    if (btn.dataset.hint) kbHoldTimer = setTimeout(() => { kbHeld = true; kbInsert(btn.dataset.hint); }, 450);
    btn.classList.add('kb-down');
  });
  const up = (ev) => {
    clearTimeout(kbHoldTimer);
    const btn = ev.target.closest && ev.target.closest('.kb-key, .kb-mic, .kb-hide');
    kb.querySelectorAll('.kb-down').forEach((b) => b.classList.remove('kb-down'));
    if (!btn || ev.type === 'pointercancel') return;
    if (kbHeld) { kbHeld = false; return; }
    if (btn.dataset.act) kbAct(btn.dataset.act);
    else if (btn.dataset.ch !== undefined) {
      kbInsert(btn.dataset.ch);
      if (kbShift) { kbShift = false; initVirtualKeyboard(); }
    }
  };
  kb.addEventListener('pointerup', up);
  kb.addEventListener('pointercancel', up);
  kb.addEventListener('contextmenu', (e) => e.preventDefault());

  // ველზე ფოკუსი → ჩვენი კლავიატურა წერს სწორედ მასში
  document.addEventListener('focusin', (ev) => {
    const el = ev.target;
    if (el && el.matches && el.matches('input[type="text"], input[type="search"], input[type="url"], input:not([type]), textarea') && !el.closest('#virtualKeyboard')) {
      kbTarget = el;
      if (kbAutoEligible(el)) openKeyboard(el);
      else if (isKeyboardOpen()) el.setAttribute('inputmode', 'none');
    }
  });

  // ცარელ (არააქტიურ) ადგილას დაჭერა კლავიატურას ხურავს
  document.addEventListener('pointerdown', (ev) => {
    if (!isKeyboardOpen()) return;
    const t = ev.target;
    if (t.closest('#virtualKeyboard')) return;
    if (t.closest('[data-kb-toggle]')) return;                       // ⌨️ ღილაკი თვითონ გადართავს
    if (t.matches && t.matches('input[type="text"], input[type="search"], input[type="url"], textarea')) return; // ველზე დაჭერა კლავიატურას ტოვებს
    closeKeyboard();
  }, true);
}
