// Cloud Media Library Manager
const store = require('./store');

const DEFAULT_CLOUD = [
  { id: 'c1', name: 'Dashcam_Rikoti_Pass.mp4', type: 'video', sizeMb: 240, folder: 'Dashcam' },
  { id: 'c2', name: 'Tbilisi_Night_FLAC_Mix.flac', type: 'audio', sizeMb: 86, folder: 'Lossless Audio' }
];

function listFiles() {
  return [...DEFAULT_CLOUD, ...store.get('cloudFiles', [])];
}

function addFile(payload) {
  const list = store.get('cloudFiles', []);
  const item = {
    id: 'c_' + Date.now(),
    name: payload.name || 'Untitled_Media',
    type: payload.type || 'audio',
    sizeMb: payload.sizeMb || 12,
    folder: payload.folder || 'Uploads',
    url: payload.url || ''
  };
  list.push(item);
  store.set('cloudFiles', list);
  return item;
}

module.exports = { listFiles, addFile };