/*!
 * TeslaMedia core.js — საერთო ბირთვი ფრონტენდ მოდულებისთვის
 *   TM.storage    — უსაფრთხო localStorage
 *   TM.session    — მოწყობილობის ID, Google სესია
 *   TM.favorites  — მოწონებული ტრეკები და მოსმენების მრიცხველი
 *   TM.search     — სერვერული ძიება (/api/yt-search)
 *   TM.player     — მინი-პლეერის სინქრონიზაცია ტაბებს შორის (BroadcastChannel + storage)
 *   TM.pair       — მობილური ↔ მანქანის დაწყვილება და დისტანციური მართვა (/api/pair/*)
 * ბრაუზერში ჩაიტვირთება როგორც window.TM; საკუთარი დამოკიდებულება არ აქვს.
 */
(function (global) {
  'use strict';

  var KEYS = {
    deviceId: 'teslamedia_device_id_v1',
    userName: 'teslamedia_user_name_v1',
    google: 'teslamedia_google_auth_v1',
    liked: 'teslamedia_liked_tracks_v1',
    plays: 'teslamedia_play_counts_v1',
    playback: 'teslamedia_playback_v1',
    queue: 'teslamedia_active_queue_v1',
    pairCode: 'teslamedia_pair_code_v1',
    pairSession: 'teslamedia_pair_session_v1',
    uiMode: 'teslamedia_ui_mode_v1'
  };
  var CHANNEL_NAME = 'teslamedia_player_sync_v1';
  var config = { base: '' }; // სხვა დომენზე მდებარე სერვერისთვის: TM.config.base = 'https://example.onrender.com'

  /* ───────── storage ───────── */
  var storage = {
    getJSON: function (key, fallback) {
      try {
        var raw = global.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) { return fallback; }
    },
    setJSON: function (key, value) {
      try { global.localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
    },
    getString: function (key) {
      try { return global.localStorage.getItem(key) || ''; } catch (e) { return ''; }
    },
    setString: function (key, value) {
      try { global.localStorage.setItem(key, value); return true; } catch (e) { return false; }
    },
    remove: function (key) {
      try { global.localStorage.removeItem(key); } catch (e) {}
    }
  };

  /* ───────── session ───────── */
  function normalizeEmail(raw) { return String(raw || '').trim().toLowerCase(); }

  var session = {
    deviceId: function () {
      var id = storage.getString(KEYS.deviceId);
      if (!id) {
        id = 'dev_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
        storage.setString(KEYS.deviceId, id);
      }
      return id;
    },
    google: function () {
      var raw = storage.getJSON(KEYS.google, {}) || {};
      return {
        accessToken: raw.accessToken || '',
        user: raw.user || null,
        sharedSyncEmail: normalizeEmail(raw.sharedSyncEmail || (raw.user && raw.user.email) || ''),
        mailCodeVerified: !!raw.mailCodeVerified
      };
    },
    saveGoogle: function (data) { return storage.setJSON(KEYS.google, data); },
    userName: function () {
      var g = session.google();
      return (g.user && g.user.name) || storage.getString(KEYS.userName) || 'Driver / User';
    },
    normalizeEmail: normalizeEmail
  };

  /* ───────── device (მანქანა / ტელეფონი / კომპიუტერი) ───────── */
  var device = {
    /** 'car' (Tesla ბრაუზერი) | 'phone' | 'desktop' — User-Agent-ით */
    kind: function (ua) {
      ua = String(ua || (global.navigator && global.navigator.userAgent) || '');
      if (/Tesla\/|QtCarBrowser|TeslaBrowser/i.test(ua)) return 'car';
      if (/Android.+Mobile|iPhone|iPod|Windows Phone|Mobile Safari|IEMobile/i.test(ua) || (/iPad|Android/i.test(ua) && !/Tesla/i.test(ua))) return 'phone';
      return 'desktop';
    },
    /** ინტერფეისის როლი: 'car' | 'phone'. ხელით არჩეული რეჟიმი (storage) აღემატება ავტომატურს */
    role: function () {
      var forced = storage.getString(KEYS.uiMode);
      if (forced === 'car' || forced === 'phone') return forced;
      return device.kind() === 'phone' ? 'phone' : 'car';
    },
    mode: function () {
      var forced = storage.getString(KEYS.uiMode);
      return forced === 'car' || forced === 'phone' ? forced : 'auto';
    },
    setMode: function (mode) {
      if (mode === 'car' || mode === 'phone') storage.setString(KEYS.uiMode, mode); else storage.remove(KEYS.uiMode);
    }
  };

  /* ───────── favorites ───────── */
  var favorites = {
    liked: function () { return storage.getJSON(KEYS.liked, {}) || {}; },
    plays: function () { return storage.getJSON(KEYS.plays, {}) || {}; },
    isLiked: function (id) { return !!favorites.liked()[id]; },
    toggleLike: function (track) {
      if (!track || !track.id) return false;
      var liked = favorites.liked();
      var nowLiked = !liked[track.id];
      if (nowLiked) liked[track.id] = track; else delete liked[track.id];
      storage.setJSON(KEYS.liked, liked);
      return nowLiked;
    },
    recordPlay: function (track) {
      if (!track || !track.id) return 0;
      var plays = favorites.plays();
      plays[track.id] = (plays[track.id] || 0) + 1;
      storage.setJSON(KEYS.plays, plays);
      return plays[track.id];
    },
    /** ყველაზე ხშირად მოსმენილი ტრეკები (მოწონებულებიდან ან ბოლო რიგიდან ინფორმაციით) */
    frequent: function (limit) {
      var plays = favorites.plays();
      var liked = favorites.liked();
      return Object.keys(plays)
        .sort(function (a, b) { return plays[b] - plays[a]; })
        .slice(0, limit || 12)
        .map(function (id) { return liked[id] ? Object.assign({ plays: plays[id] }, liked[id]) : { id: id, plays: plays[id] }; });
    }
  };

  /* ───────── server search ───────── */
  function search(query, opts) {
    opts = opts || {};
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, opts.timeoutMs || 7500) : null;
    var url = (opts.base || config.base) + '/api/yt-search?q=' + encodeURIComponent(query) + '&music=' + (opts.music ? '1' : '0');
    return fetch(url, controller ? { signal: controller.signal } : {})
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) { return data && Array.isArray(data.items) && data.items.length ? data.items : null; })
      .catch(function () { return null; })
      .then(function (items) { if (timer) clearTimeout(timer); return items; });
  }

  /* ───────── mini-player sync ───────── */
  var channel = null;
  try { if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(CHANNEL_NAME); } catch (e) {}

  var player = {
    getState: function () { return storage.getJSON(KEYS.playback, {}) || {}; },
    publish: function (partial) {
      var next = Object.assign({}, player.getState(), partial, { updatedAt: Date.now() });
      storage.setJSON(KEYS.playback, next);
      if (channel) { try { channel.postMessage({ type: 'PLAYBACK_STATE', state: next }); } catch (e) {} }
      return next;
    },
    /** cb(state) — იძახება სხვა ტაბში/გვერდზე ცვლილებისას; აბრუნებს unsubscribe ფუნქციას */
    subscribe: function (cb) {
      var onMsg = function (ev) { if (ev.data && ev.data.type === 'PLAYBACK_STATE') cb(ev.data.state); };
      var onStorage = function (ev) {
        if (ev.key === KEYS.playback && ev.newValue) { try { cb(JSON.parse(ev.newValue)); } catch (e) {} }
      };
      if (channel) channel.addEventListener('message', onMsg);
      global.addEventListener('storage', onStorage);
      return function () {
        if (channel) channel.removeEventListener('message', onMsg);
        global.removeEventListener('storage', onStorage);
      };
    }
  };

  /* ───────── pair (remote control) ───────── */
  var pairState = {
    role: null,          // 'car' | 'controller' | null
    code: '',
    token: '',
    email: '',
    seq: 0,
    key: '',             // QR-ის საიდუმლო (მანქანა)
    srev: 0,             // ბოლო მიღებული settings rev
    vrev: 0,             // ბოლო მიღებული ტელემეტრიის rev
    settingsRev: 0,
    carLoop: null,       // { stop: fn }
    pending: null,       // { key, promise } — მიმდინარე startCar
    controllerLoop: null,
    handlers: {}
  };

  function api(method, path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    if (opts.token) headers['X-Pair-Token'] = opts.token;
    var init = { method: method, headers: headers };
    if (opts.signal) init.signal = opts.signal;
    if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
    return fetch((opts.base || config.base) + path, init).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok || data.ok === false) {
          var err = new Error(data.message || data.error || ('HTTP ' + res.status));
          err.status = res.status;
          err.code = data.error || '';
          throw err;
        }
        return data;
      });
    });
  }

  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // სტუმრის რეჟიმი: კავშირი ინახება sessionStorage-ში და ბრაუზერის დახურვისას ქრება
  function isGuest() { try { return global.sessionStorage.getItem('teslamedia_guest') === '1'; } catch (e) { return false; } }
  function sessionStore() {
    if (!isGuest()) return storage;
    return {
      getJSON: function (k, f) { try { var r = global.sessionStorage.getItem(k); return r ? JSON.parse(r) : f; } catch (e) { return f; } },
      setJSON: function (k, v) { try { global.sessionStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
      remove: function (k) { try { global.sessionStorage.removeItem(k); } catch (e) {} }
    };
  }

  function persistSession() {
    var store = sessionStore();
    if (!pairState.role) { store.remove(KEYS.pairSession); return; }
    store.setJSON(KEYS.pairSession, {
      role: pairState.role, code: pairState.code, token: pairState.token, email: pairState.email
    });
  }

  function resetSession() {
    if (pairState.carLoop) pairState.carLoop.stop();
    if (pairState.controllerLoop) pairState.controllerLoop.stop();
    pairState.carLoop = pairState.controllerLoop = null;
    pairState.role = null; pairState.code = ''; pairState.token = ''; pairState.email = ''; pairState.seq = 0;
    persistSession();
  }

  function startControllerLoop(opts) {
    if (pairState.controllerLoop) pairState.controllerLoop.stop();
    var run = { stopped: false };
    pairState.controllerLoop = { stop: function () { run.stopped = true; } };
    (async function () {
      var fails = 0;
      while (!run.stopped) {
        try {
          var st = await api('GET', '/api/pair/state?code=' + encodeURIComponent(pairState.code), { token: pairState.token });
          fails = 0;
          if (st.settings && st.settings.rev > pairState.srev) {
            pairState.srev = st.settings.rev;
            try { if (opts.onSettings) opts.onSettings(st.settings.data, st.settings.rev); } catch (e) {}
          }
          if (opts.onState) opts.onState(st.state, st.carOnline);
        } catch (err) {
          if (run.stopped) return;
          if (err.status === 401) { resetSession(); if (opts.onLost) opts.onLost(); return; }
          fails += 1;
        }
        await delay(Math.min(15000, 1500 + fails * 2000));
      }
    })();
  }

  var pair = {
    role: function () { return pairState.role; },
    code: function () { return pairState.code; },
    key: function () { return pairState.key; },
    email: function () { return pairState.email; },

    /**
     * მანქანის მხარე: ოთახის შექმნა + ბრძანებების მოსმენა.
     * opts: { code, email, getState():object, onCommand(cmd), onPeers(n), onStatus(msg), onConflict() }
     * განმეორებით გამოძახება იგივე code+email-ით არაფერს აკეთებს.
     */
    startCar: function (opts) {
      var email = normalizeEmail(opts.email);
      var key = opts.code;   // Mail არასავალდებულოა: ტელეფონი QR-ით თვითონ მიაბამს
      if (pairState.pending && pairState.pending.key === key) {
        pairState.handlers = opts;
        return pairState.pending.promise;
      }
      if (pairState.role === 'car' && pairState.code === opts.code && pairState.carLoop) {
        pairState.handlers = opts;
        return Promise.resolve({ code: pairState.code });
      }
      pair.stopCar();
      var run = { stopped: false, abort: null };
      var token = { stop: function () { run.stopped = true; if (run.abort) run.abort.abort(); } };
      pairState.carLoop = token;
      pairState.handlers = opts;

      function register() {
        var body = { code: opts.code, deviceId: session.deviceId() };
        if (email) body.email = email;
        return api('POST', '/api/pair/register', { body: body })
          .then(function (data) {
            pairState.role = 'car'; pairState.code = data.code; pairState.token = data.token;
            pairState.email = data.email || email; pairState.key = data.key || ''; pairState.seq = data.seq || 0;
            pairState.srev = 0; pairState.settingsRev = data.settingsRev || 0;
            persistSession();
            try { if (opts.onRegistered) opts.onRegistered({ code: data.code, key: pairState.key, email: pairState.email }); } catch (e) {}
          });
      }

      function pollLoop() {
        var failures = 0, lastPeers = -1;
        return (async function () {
          while (!run.stopped) {
            try {
              run.abort = typeof AbortController !== 'undefined' ? new AbortController() : null;
              var data = await api('GET',
                '/api/pair/poll?code=' + encodeURIComponent(pairState.code) + '&since=' + pairState.seq + '&srev=' + pairState.srev + '&vrev=' + pairState.vrev + '&wait=20',
                { token: pairState.token, signal: run.abort && run.abort.signal });
              failures = 0;
              pairState.seq = data.seq;
              if (data.settings && data.settings.rev > pairState.srev) {
                pairState.srev = data.settings.rev;
                try { if (opts.onSettings) opts.onSettings(data.settings.data, data.settings.rev); } catch (e) {}
              }
              if (data.vehicle && data.vehicle.rev > pairState.vrev) {
                pairState.vrev = data.vehicle.rev;
                try { if (opts.onVehicle) opts.onVehicle(data.vehicle); } catch (e) {}
              }
              if (data.email && data.email !== pairState.email) {
                pairState.email = data.email;
                try { if (opts.onEmail) opts.onEmail(data.email); } catch (e) {}
              }
              if (data.controllers !== lastPeers) {
                lastPeers = data.controllers;
                if (opts.onPeers) opts.onPeers(lastPeers);
              }
              (data.commands || []).forEach(function (cmd) {
                try { if (opts.onCommand) opts.onCommand(cmd); } catch (e) {}
              });
            } catch (err) {
              if (run.stopped) return;
              if (err.status === 401) {                // ოთახი წაშლილია (სერვერის გადატვირთვა/ვადა) → თავიდან
                try { await register(); continue; } catch (e) { if (e.status === 409 && opts.onConflict) opts.onConflict(); return; }
              }
              failures += 1;
              await delay(Math.min(15000, 1000 * Math.pow(2, Math.min(failures, 4))));
            }
          }
        })();
      }

      function stateLoop() {
        var last = '';
        return (async function () {
          while (!run.stopped) {
            await delay(2000);
            if (run.stopped || !opts.getState) continue;
            try {
              var s = opts.getState() || {};
              var json = JSON.stringify(s);
              if (json !== last) {
                await api('POST', '/api/pair/state', { token: pairState.token, body: { code: pairState.code, state: s } });
                last = json;
              }
            } catch (e) { last = ''; }
          }
        })();
      }

      var promise = register().then(function () {
        pairState.pending = null;
        if (run.stopped) return { code: pairState.code };
        if (opts.onStatus) opts.onStatus('registered');
        // პირველი კავშირი: მანქანა აქვეყნებს თავის პარამეტრებს, ტელეფონი მათ მიიღებს
        if (pairState.settingsRev === 0 && opts.getSettings) {
          pair.pushSettings(opts.getSettings()).catch(function () {});
        }
        pollLoop(); stateLoop();
        return { code: pairState.code };
      }).catch(function (err) {
        pairState.pending = null;
        if (pairState.carLoop === token) pairState.carLoop = null;
        if (err.status === 409 && opts.onConflict && !run.stopped) opts.onConflict();
        throw err;
      });
      pairState.pending = { key: key, promise: promise };
      return promise;
    },

    stopCar: function () {
      pairState.pending = null;
      if (pairState.carLoop) {
        pairState.carLoop.stop();
        pairState.carLoop = null;
      }
      if (pairState.role === 'car') {
        var code = pairState.code, tokenValue = pairState.token;
        resetSession();
        // ოთახს ვხურავთ best-effort (შეცდომა არ გვაინტერესებს)
        if (code && tokenValue) {
          api('POST', '/api/pair/leave', { token: tokenValue, body: { code: code, deviceId: session.deviceId() } }).catch(function () {});
        }
      }
    },

    /**
     * ტელეფონის მხარე: ოთახში შესვლა (კოდი + საერთო Mail) და მანქანის სტატუსის მიღება.
     * opts: { onState(state, carOnline), onSettings(data, rev), onLost() }
     */
    join: function (code, email, opts) {
      opts = opts || {};
      pair.leave();
      var mail = normalizeEmail(email);
      var jb = { code: code, deviceId: session.deviceId() };
      if (mail) jb.email = mail;
      if (opts.key) jb.key = opts.key;
      return api('POST', '/api/pair/join', { body: jb })
        .then(function (data) {
          pairState.role = 'controller'; pairState.code = data.code; pairState.token = data.token; pairState.email = data.email || mail;
          pairState.srev = 0;
          persistSession();
          startControllerLoop(opts);
          if (data.settings && data.settings.rev > 0) {
            pairState.srev = data.settings.rev;
            try { if (opts.onSettings) opts.onSettings(data.settings.data, data.settings.rev); } catch (e) {}
          }
          return { code: data.code, carOnline: data.carOnline, email: data.email || mail };
        });
    },

    /** გვერდის გადატვირთვის შემდეგ ტელეფონის კავშირის აღდგენა (შენახული token-ით). აბრუნებს true/false */
    resumeController: function (opts) {
      var saved = sessionStore().getJSON(KEYS.pairSession, null);
      if (!saved || saved.role !== 'controller' || !saved.code || !saved.token) return Promise.resolve(false);
      return api('GET', '/api/pair/status?code=' + encodeURIComponent(saved.code), { token: saved.token })
        .then(function () {
          pairState.role = 'controller'; pairState.code = saved.code; pairState.token = saved.token;
          pairState.email = saved.email || ''; pairState.srev = 0;
          startControllerLoop(opts || {});
          return true;
        })
        .catch(function () { sessionStore().remove(KEYS.pairSession); return false; });
    },

    /** პარამეტრების გაგზავნა (მანქანიდან ან ტელეფონიდან): patch = { speedUnit: 'mph', ... } */
    pushSettings: function (patch) {
      if (!pairState.role) return Promise.reject(new Error('არ ხარ დაკავშირებული'));
      return api('POST', '/api/pair/settings', { token: pairState.token, body: { code: pairState.code, patch: patch } })
        .then(function (res) { if (res.rev > pairState.srev) pairState.srev = res.rev; return res; });
    },

    /** ბრძანების გაგზავნა მანქანაზე: PLAY_PAUSE, PLAY, PAUSE, NEXT, PREV, STOP, SEEK{percent}, SEARCH{q}, LIKE */
    send: function (type, payload) {
      if (pairState.role !== 'controller') return Promise.reject(new Error('ჯერ დაუკავშირდი მანქანას'));
      return api('POST', '/api/pair/command', {
        token: pairState.token,
        body: { code: pairState.code, command: { type: type, payload: payload || {} } }
      });
    },

    leave: function () {
      if (pairState.role === 'controller') {
        var code = pairState.code, tokenValue = pairState.token;
        resetSession();
        api('POST', '/api/pair/leave', { token: tokenValue, body: { code: code, deviceId: session.deviceId() } }).catch(function () {});
      } else if (pairState.role === 'car') {
        pair.stopCar();
      }
    }
  };

  global.TM = {
    version: '1.0.0',
    config: config,
    KEYS: KEYS,
    storage: storage,
    session: session,
    favorites: favorites,
    search: search,
    player: player,
    pair: pair,
    device: device
  };
})(typeof window !== 'undefined' ? window : globalThis);
