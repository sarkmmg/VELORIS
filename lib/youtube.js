// YouTube ID Parser & MCU1 Audio-Only Resolver
function extractVideoId(input) {
  const str = String(input || '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;
  const m = str.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

function isValidId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id);
}

async function resolveAudioStream(videoId) {
  return {
    videoId,
    mode: 'audio-only',
    embedUrl: 'https://www.youtube.com/embed/' + videoId + '?autoplay=1',
    mcu1Note: 'Hook yt-dlp or ytdl-core pipe here for direct MP3/M4A stream on MCU1 Tegra'
  };
}

module.exports = { extractVideoId, isValidId, resolveAudioStream };