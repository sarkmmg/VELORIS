/* პატარა საერთო დამხმარე ფუნქციები. */

function getSafeThumb(id, thumb) {
  if (thumb && typeof thumb === 'string' && thumb.startsWith('http')) return thumb;
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
}

function sanitizeTrack(track) {
  if (!track || !track.id) return track;
  return { ...track, thumb: getSafeThumb(track.id, track.thumb) };
}

function showToast(msg) {
  let box = document.getElementById('toastBox');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toastBox';
    box.className = 'hidden fixed top-20 right-4 z-50 bg-zinc-900 border border-zinc-700 text-white text-xs font-semibold px-4 py-2.5 rounded-2xl shadow-2xl';
    document.body.appendChild(box);
  }
  box.textContent = msg;
  box.classList.remove('hidden');
  clearTimeout(box._t);
  box._t = setTimeout(() => box.classList.add('hidden'), 3000);
}

function normalizeEmail(raw) {
  return (raw || '').trim().toLowerCase();
}

function formatSec(s) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec < 10 ? '0' : ''}${sec}`;
}

function decodeHtmlEntities(str) {
  const txt = document.createElement('textarea');
  txt.innerHTML = str || '';
  return txt.value;
}

function extractVideoId(url) {
  if (!url) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(url)) return url;
  const m = url.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}
