/* PWA: აპად დაყენება (Android/Chrome — სისტემური დიალოგი, iOS — ინსტრუქცია). */

let deferredInstallPrompt = null;

function isStandaloneApp() {
  return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
}
function isIosDevice() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function updateInstallUI() {
  const standalone = isStandaloneApp();
  let dismissed = false;
  try { dismissed = localStorage.getItem('teslamedia_install_dismissed') === '1'; } catch (e) {}
  const canShow = !standalone && (deferredInstallPrompt || isIosDevice());
  document.getElementById('installBanner')?.classList.toggle('hidden', !(canShow && !dismissed));
  const btn = document.getElementById('installBtn');
  if (btn) {
    btn.classList.toggle('hidden', standalone);
    btn.textContent = standalone ? '✅ აპი დაყენებულია' : '📲 აპად დაყენება';
  }
}

async function installApp() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    try { await deferredInstallPrompt.userChoice; } catch (e) {}
    deferredInstallPrompt = null;
    updateInstallUI();
    return;
  }
  if (isIosDevice()) {
    switchPhonePane('connect');
    document.getElementById('iosInstallHint')?.classList.remove('hidden');
    return;
  }
  showToast('ბრაუზერის მენიუდან (⋮) აირჩიე „აპლიკაციის დაყენება“ / „საწყის ეკრანზე დამატება“');
}

function dismissInstallBanner() {
  try { localStorage.setItem('teslamedia_install_dismissed', '1'); } catch (e) {}
  updateInstallUI();
}

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstallPrompt = e; updateInstallUI(); });
window.addEventListener('appinstalled', () => { deferredInstallPrompt = null; showToast('✅ TeslaMedia დაყენებულია'); updateInstallUI(); });
document.addEventListener('app:ready', updateInstallUI);
