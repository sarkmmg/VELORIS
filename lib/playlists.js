// Music Tracks & Live TV / IPTV Channels Registry
const store = require('./store');

const DEFAULT_MUSIC = [
  { id: 'jfKfPfyJRdk', title: 'Lofi Highway Drive — 24/7 Audio', artist: 'VELORIS Radio' },
  { id: '4xDzrJKXOOY', title: 'Synthwave Night Drive Mix', artist: 'Autopilot Chill' },
  { id: 'DWcJFNfaw9c', title: 'Deep Focus Electronic Sessions', artist: 'Tbilisi EV Club' }
];

const DEFAULT_TV = [
  { id: '1tv', name: 'პირველი არხი (1TV)', category: 'საინფორმაციო', url: 'https://1tv.ge/live/' },
  { id: 'formula', name: 'ფორმულა TV', category: 'საინფორმაციო', url: 'https://formula.ge/live' },
  { id: 'euronews', name: 'Euronews Live', category: 'საერთაშორისო', url: 'https://www.euronews.com/live' }
];

function getMusicTracks() {
  return [...DEFAULT_MUSIC, ...store.get('customTracks', [])];
}

function getTvChannels() {
  return [...DEFAULT_TV, ...store.get('customChannels', [])];
}

function addItem(payload) {
  if (payload.type === 'tv') {
    const list = store.get('customChannels', []);
    const item = { id: 'tv_' + Date.now(), name: payload.name || 'New TV', category: payload.category || 'IPTV', url: payload.url || '' };
    list.push(item);
    store.set('customChannels', list);
    return item;
  }
  const list = store.get('customTracks', []);
  const item = { id: payload.id || 'jfKfPfyJRdk', title: payload.title || 'Custom Track', artist: payload.artist || 'VELORIS' };
  list.push(item);
  store.set('customTracks', list);
  return item;
}

module.exports = { getMusicTracks, getTvChannels, addItem };