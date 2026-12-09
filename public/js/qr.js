/* QR კოდის გენერატორი (ნამდვილი, სკანირებადი): byte mode, შეცდომის კორექცია M, ვერსიები 1–10.
   გამოყენება: QR.svg(text) → SVG სტრიქონი, QR.dataUrl(text) → data: URL, QR.matrix(text) → boolean[][]. */
(function (global) {
  'use strict';

  var ECC_PER_BLOCK = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  var NUM_BLOCKS = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
  var MAX_VERSION = 10;

  function rawModules(ver) {
    var r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      var a = Math.floor(ver / 7) + 2;
      r -= (25 * a - 10) * a - 55;
      if (ver >= 7) r -= 36;
    }
    return r;
  }
  function dataCodewords(ver) {
    return Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ver] * NUM_BLOCKS[ver];
  }

  function gfMul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }
  function rsDivisor(degree) {
    var result = [];
    for (var i = 0; i < degree; i++) result.push(0);
    result[degree - 1] = 1;
    var root = 1;
    for (var k = 0; k < degree; k++) {
      for (var j = 0; j < result.length; j++) {
        result[j] = gfMul(result[j], root);
        if (j + 1 < result.length) result[j] ^= result[j + 1];
      }
      root = gfMul(root, 2);
    }
    return result;
  }
  function rsRemainder(data, divisor) {
    var result = divisor.map(function () { return 0; });
    data.forEach(function (b) {
      var factor = b ^ result.shift();
      result.push(0);
      divisor.forEach(function (coef, i) { result[i] ^= gfMul(coef, factor); });
    });
    return result;
  }

  function utf8Bytes(str) {
    return Array.prototype.slice.call(new TextEncoder().encode(str));
  }

  function buildCodewords(bytes, ver) {
    var bits = [];
    function put(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    put(4, 4);
    put(bytes.length, ver < 10 ? 8 : 16);
    bytes.forEach(function (b) { put(b, 8); });
    var cap = dataCodewords(ver) * 8;
    put(0, Math.min(4, cap - bits.length));
    put(0, (8 - bits.length % 8) % 8);
    for (var pad = 0xEC; bits.length < cap; pad ^= 0xEC ^ 0x11) put(pad, 8);
    var data = [];
    for (var i = 0; i < bits.length; i += 8) {
      var v = 0;
      for (var j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      data.push(v);
    }
    return data;
  }

  function addEcc(data, ver) {
    var nb = NUM_BLOCKS[ver], eccLen = ECC_PER_BLOCK[ver];
    var raw = Math.floor(rawModules(ver) / 8);
    var shortBlocks = nb - raw % nb, shortLen = Math.floor(raw / nb);
    var blocks = [], div = rsDivisor(eccLen), k = 0;
    for (var i = 0; i < nb; i++) {
      var dat = data.slice(k, k + shortLen - eccLen + (i < shortBlocks ? 0 : 1));
      k += dat.length;
      var ecc = rsRemainder(dat, div);
      if (i < shortBlocks) dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    var out = [];
    for (var c = 0; c < blocks[0].length; c++) {
      blocks.forEach(function (b, j) {
        if (c !== shortLen - eccLen || j >= shortBlocks) out.push(b[c]);
      });
    }
    return out;
  }

  function matrixFor(text) {
    var bytes = utf8Bytes(String(text));
    var ver = 1;
    while (ver <= MAX_VERSION) {
      var cap = dataCodewords(ver) * 8;
      var need = 4 + (ver < 10 ? 8 : 16) + bytes.length * 8;
      if (need <= cap) break;
      ver++;
    }
    if (ver > MAX_VERSION) throw new Error('QR: ტექსტი ძალიან გრძელია');

    var size = ver * 4 + 17;
    var mod = [], isFn = [];
    for (var y = 0; y < size; y++) {
      mod.push(new Array(size).fill(false));
      isFn.push(new Array(size).fill(false));
    }
    function setFn(x, y, v) { mod[y][x] = !!v; isFn[y][x] = true; }

    function finder(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var d = Math.max(Math.abs(dx), Math.abs(dy)), xx = cx + dx, yy = cy + dy;
        if (xx >= 0 && xx < size && yy >= 0 && yy < size) setFn(xx, yy, d !== 2 && d !== 4);
      }
    }
    function align(cx, cy) {
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) setFn(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    function formatBits(mask) {
      var data = (0 << 3) | mask; // ECC M = 00
      var rem = data;
      for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var bits = ((data << 10) | rem) ^ 0x5412;
      var bit = function (i) { return ((bits >>> i) & 1) !== 0; };
      for (var a = 0; a <= 5; a++) setFn(8, a, bit(a));
      setFn(8, 7, bit(6)); setFn(8, 8, bit(7)); setFn(7, 8, bit(8));
      for (var b = 9; b < 15; b++) setFn(14 - b, 8, bit(b));
      for (var c = 0; c < 8; c++) setFn(size - 1 - c, 8, bit(c));
      for (var d = 8; d < 15; d++) setFn(8, size - 15 + d, bit(d));
      setFn(8, size - 8, true);
    }

    for (var i = 0; i < size; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    if (ver > 1) {
      var n = Math.floor(ver / 7) + 2;
      var step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
      var pos = [6];
      for (var p = size - 7; pos.length < n; p -= step) pos.splice(1, 0, p);
      for (var ai = 0; ai < n; ai++) for (var aj = 0; aj < n; aj++) {
        if ((ai === 0 && aj === 0) || (ai === 0 && aj === n - 1) || (ai === n - 1 && aj === 0)) continue;
        align(pos[ai], pos[aj]);
      }
    }
    formatBits(0);
    if (ver >= 7) {
      var vr = ver;
      for (var vi = 0; vi < 12; vi++) vr = (vr << 1) ^ ((vr >>> 11) * 0x1F25);
      var vbits = (ver << 12) | vr;
      for (var vk = 0; vk < 18; vk++) {
        var col = ((vbits >>> vk) & 1) !== 0, va = size - 11 + vk % 3, vb = Math.floor(vk / 3);
        setFn(va, vb, col); setFn(vb, va, col);
      }
    }

    var all = addEcc(buildCodewords(bytes, ver), ver);
    var idx = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = right - j, upward = ((right + 1) & 2) === 0, yy = upward ? size - 1 - vert : vert;
          if (!isFn[yy][x] && idx < all.length * 8) {
            mod[yy][x] = ((all[idx >>> 3] >>> (7 - (idx & 7))) & 1) !== 0;
            idx++;
          }
        }
      }
    }

    function maskHit(m, x, y) {
      switch (m) {
        case 0: return (x + y) % 2 === 0;
        case 1: return y % 2 === 0;
        case 2: return x % 3 === 0;
        case 3: return (x + y) % 3 === 0;
        case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
        case 5: return x * y % 2 + x * y % 3 === 0;
        case 6: return (x * y % 2 + x * y % 3) % 2 === 0;
        default: return ((x + y) % 2 + x * y % 3) % 2 === 0;
      }
    }
    function applyMask(m) {
      for (var y2 = 0; y2 < size; y2++) for (var x2 = 0; x2 < size; x2++) {
        if (!isFn[y2][x2] && maskHit(m, x2, y2)) mod[y2][x2] = !mod[y2][x2];
      }
    }
    function penalty() {
      var score = 0, dark = 0, x2, y2, run, i2;
      for (y2 = 0; y2 < size; y2++) {
        run = 1;
        for (x2 = 0; x2 < size; x2++) {
          if (mod[y2][x2]) dark++;
          if (x2 > 0 && mod[y2][x2] === mod[y2][x2 - 1]) { run++; if (run === 5) score += 3; else if (run > 5) score++; } else run = 1;
        }
      }
      for (x2 = 0; x2 < size; x2++) {
        run = 1;
        for (y2 = 1; y2 < size; y2++) {
          if (mod[y2][x2] === mod[y2 - 1][x2]) { run++; if (run === 5) score += 3; else if (run > 5) score++; } else run = 1;
        }
      }
      for (y2 = 0; y2 < size - 1; y2++) for (x2 = 0; x2 < size - 1; x2++) {
        var c = mod[y2][x2];
        if (c === mod[y2][x2 + 1] && c === mod[y2 + 1][x2] && c === mod[y2 + 1][x2 + 1]) score += 3;
      }
      var total = size * size, k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
      i2 = Math.max(0, k);
      return score + i2 * 10;
    }

    var best = 0, bestScore = Infinity;
    for (var m = 0; m < 8; m++) {
      applyMask(m); formatBits(m);
      var sc = penalty();
      if (sc < bestScore) { bestScore = sc; best = m; }
      applyMask(m);
    }
    applyMask(best); formatBits(best);
    return mod;
  }

  function svg(text, opts) {
    opts = opts || {};
    var m = matrixFor(text), n = m.length, q = 4, dark = opts.dark || '#09090b', light = opts.light || '#ffffff';
    var path = '';
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (m[y][x]) path += 'M' + (x + q) + ',' + (y + q) + 'h1v1h-1z';
    var dim = n + q * 2;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + dim + ' ' + dim + '" shape-rendering="crispEdges">' +
      '<rect width="100%" height="100%" fill="' + light + '"/><path d="' + path + '" fill="' + dark + '"/></svg>';
  }

  global.QR = {
    matrix: matrixFor,
    svg: svg,
    dataUrl: function (text, opts) { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg(text, opts)); }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.QR;
})(typeof window !== 'undefined' ? window : globalThis);
