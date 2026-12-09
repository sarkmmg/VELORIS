/* VELORIS გლობალური კონფიგურაცია და მდგომარეობა (appState) */
const DEFAULT_YT_API_KEY = '';
const GOOGLE_CLIENT_ID = '92092012239-hb25gdiqpfbkmifckm5qvmpgo12ms05m.apps.googleusercontent.com';
const MAPBOX_TOKEN = ''; // Mapbox ამოღებულია — ვიყენებთ Google Maps (veloris-maps.js) + OSRM

const PIPED_SEARCH_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://pipedapi.moomoo.me',
  'https://pipedapi.leptons.xyz',
  'https://pipedapi.r4fo.com'
];
const INVIDIOUS_SEARCH_INSTANCES = [
  'https://inv.nadeko.net',
  'https://yewtu.be',
  'https://invidious.nerdvpn.de',
  'https://vid.puffyan.us'
];

const MUSIC_SHELF_DEFINITIONS = [
  { key: 'liked', title: '❤️ მოწონებული მუსიკა', isPersonal: true },
  { key: 'frequent', title: '🔥 ხშირად მოსმენილი', isFrequent: true },
  { key: 'georgian_hits', title: '🇬🇪 ქართული ჰიტები & პოპი', query: 'ქართული სიმღერები ჰიტები 2025 2026' },
  { key: 'georgian_classic', title: '🎻 ქართული კლასიკა & ფოლკი', query: 'ქართული ძველი სიმღერები ფოლკლორი' },
  { key: 'global_top', title: '🌍 Global Top Hits', query: 'top hits music official audio mix' },
  { key: 'car_drive', title: '🚗 Car Drive & Bass Mix', query: 'car music bass mix electronic drive' },
  { key: 'chill_lofi', title: '🌙 Chill / Lo-Fi / Night Drive', query: 'lofi hip hop chill night drive mix' },
  { key: 'rock', title: '🎸 Rock Classics', query: 'rock classics greatest hits' },
  { key: 'hiphop', title: '🎤 Hip-Hop & R&B', query: 'hip hop rnb hits mix' },
  { key: 'jazz', title: '🎷 Jazz & Soul', query: 'jazz soul smooth relax mix' },
  { key: 'retro', title: '📼 80s / 90s Hits', query: '80s 90s greatest hits mix' },
  { key: 'acoustic', title: '🪕 Acoustic & Covers', query: 'acoustic covers songs' },
  { key: 'classical', title: '🎹 Classical & Piano', query: 'classical piano relaxing' }
];

const DEFAULT_TV_CHANNELS = [
  { name: 'პირველი არხი (1TV)', id: 'live_stream', query: '1TV Georgia Live' },
  { name: 'იმედი / TV Imedi', id: 'live_stream', query: 'TV Imedi Live Georgia' },
  { name: 'მთავარი / Formula', id: 'live_stream', query: 'Formula TV Georgia Live' },
  { name: 'BBC News Live', id: 'live_stream', query: 'BBC News Live stream' }
];

const mediaChannel = (typeof BroadcastChannel !== 'undefined')
  ? new BroadcastChannel('teslamedia_player_sync_v1')
  : null;

const appState = {
  activeTab: 'home',
  mediaContext: 'youtube',
  queue: [],
  currentIndex: -1,
  ytItems: [],
  ytCurrentQuery: 'ყველა',
  musicShelves: {},
  likedTracks: {},
  playCounts: {},
  googleAccessToken: '',
  googleUser: null,
  sharedSyncEmail: '',
  mailCodeVerified: false,
  deviceId: '',
  remoteMode: 'browser',
  remotePeers: 0,
  userName: '',
  pairCode: '',
  gpsWatchId: null,
  currentSpeedKmh: 0,
  maxSpeedKmh: 0,
  currentRoadLimitKmh: 60,
  currentRoadName: 'გზის მონაკვეთის დადგენა...',
  lastRoadFetchTime: 0,
  lastRoadCoords: null,
  overspeedTestActive: false,
  driveModeManual: false,
  driveAudioActive: false,
  searchSeq: 0,
  searchItems: [],
  searchNextToken: '',
  searchQuery: '',
  searchCtx: 'youtube',
  carTelemetry: null,
  history: [],
  myPlaylists: [],
  mySubs: [],
  gtasteAt: 0,
  panelLoader: null,
  googleTokenExpired: false,
  settings: {
    speedUnit: 'kmh',
    toleranceType: 'kmh',
    toleranceValue: 10,
    autoNext: true,
    swipeSensitivity: 70,
    pipSize: '300px',
    brightness: 100,
    apiKey: '',
    firebaseUrl: '',
    firebasePath: 'telemetry',
    teslemetryToken: '',
    themeH: 192, themeS: 90, themeL: 50,
    teslemetryVin: '',
    driveAudioOnly: true,
    autoplayOnOpen: true,
    autoDriveSpeedKmh: 20,
    navCursor: 'arrow',
    navZoom: 17,
    driveNever: false,
    navTraffic: true,
    navRotate: 'north',
    minTireBar: 2.5,
    lowBattThreshold: 20,
    alertRotateSec: 4.5,
    tpmsOnlyOnError: true,
    mcuOverride: 'auto'
  }
};

let ytPlayer = null;
let isPlayerReady = false;
let progressTimer = null;
let tokenClient = null;
let smoothMap = null;
let userCarMarker = null;
let destinationMarker = null;
let routeLayer = null;
let digitalZoomOffset = 0;