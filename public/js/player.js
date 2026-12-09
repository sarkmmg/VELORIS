// Universal Media Player (YouTube, Live TV, Cloud Audio + Drive Audio-Only Fallback)
window.VelorisPlayer = (function () {
  var currentMode = 'video';
  var currentTitle = 'მედია არ არის ჩართული';

  function playYouTube(videoId, title, gear) {
    currentTitle = title || ('YouTube • ' + videoId);
    var box = document.getElementById('media-stage');
    if (!box) return;
    if (gear === 'D') {
      currentMode = 'audio-only';
      box.innerHTML = '<div class="v-kpi" style="text-align:center;padding:24px;"><div style="font-size:28px;">🎧</div><strong>' + currentTitle + '</strong><p style="font-size:12px;color:var(--text-muted);margin-top:6px;">მოძრაობის რეჟიმი (D): ვიდეო გადართულია უსაფრთხო Audio-Only რეჟიმზე.</p></div>';
    } else {
      currentMode = 'video';
      box.innerHTML = '<iframe width="100%" height="260" style="border:0;border-radius:12px;" src="https://www.youtube.com/embed/' + encodeURIComponent(videoId) + '?autoplay=1" allow="autoplay; fullscreen"></iframe>';
    }
    if (window.VelorisUI) window.VelorisUI.toast('▶ ' + currentTitle);
  }

  return { playYouTube: playYouTube, getStatus: function () { return { currentMode: currentMode, currentTitle: currentTitle }; } };
})();