'use strict';
// ტესტებისთვის: Express-ის მინიმალური შემცვლელი (რეალური express ამ გარემოში არ დგას).
// მხარს უჭერს მხოლოდ იმას, რასაც server.js იყენებს: use/get/post, json(), static(), listen().
const http = require('http');
const { URL } = require('url');
const Module = require('module');

function express() {
  const stack = [];
  const settings = {};
  const app = {
    disable() {}, set(k, v) { settings[k] = v; },
    use(a, ...rest) {
      if (typeof a === 'string') stack.push({ method: null, prefix: a, fns: rest });
      else stack.push({ method: null, prefix: '', fns: [a, ...rest] });
    },
    get(path, ...fns) { stack.push({ method: 'GET', path, fns }); },
    post(path, ...fns) { stack.push({ method: 'POST', path, fns }); },
    listen(port, cb) {
      const server = http.createServer((req, res) => handle(req, res));
      return server.listen(port, cb);
    },
    _stack: stack
  };

  function handle(req, res) {
    const u = new URL(req.url, 'http://x');
    req.path = u.pathname;
    req.query = Object.fromEntries(u.searchParams);
    req.ip = '1.2.3.4';
    res.status = (c) => { res.statusCode = c; return res; };
    res.set = (k, v) => { if (typeof k === 'object') Object.entries(k).forEach(([a, b]) => res.setHeader(a, b)); else res.setHeader(k, v); return res; };
    res.json = (o) => { if (!res.getHeader('content-type')) res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); return res; };
    res.sendStatus = (c) => { res.statusCode = c; res.end(); };

    const layers = stack.filter(l => {
      if (l.method) return l.method === req.method && l.path === req.path;
      return req.path.startsWith(l.prefix);
    });
    const fns = layers.flatMap(l => l.fns);
    let i = 0;
    const next = (err) => {
      const fn = fns[i++];
      if (!fn) {
        if (err) { const e = stack.flatMap(l => l.fns).filter(f => f.length === 4).pop(); if (e) return e(err, req, res, () => {}); }
        if (!res.headersSent) { res.statusCode = 404; res.end('not found'); }
        return;
      }
      try {
        if (err) { if (fn.length === 4) return fn(err, req, res, next); return next(err); }
        if (fn.length === 4) return next();
        const r = fn(req, res, next);
        if (r && r.catch) r.catch(next);
      } catch (e) { next(e); }
    };
    next();
  }
  return app;
}

express.json = () => (req, res, next) => {
  if (req.method !== 'POST') { req.body = {}; return next(); }
  let data = '';
  req.on('data', c => { data += c; });
  req.on('end', () => {
    try { req.body = data ? JSON.parse(data) : {}; next(); }
    catch (e) { const err = new Error('bad json'); err.status = 400; next(err); }
  });
};
express.static = () => (req, res, next) => next();

const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'express') return express;
  return origLoad.call(this, request, ...rest);
};

module.exports = express;
