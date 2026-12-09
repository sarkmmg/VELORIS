'use strict';

/** HTTP-მარშრუტები: /api/me/*, /api/leaderboard, /api/admin/* */

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const send = (res, r) => res.status(r.status || 200).json(r.body);

function registerCloudRoutes(app, { auth, cloud, limiter, social }) {
  const lim = (req, res, next) => {
    if (limiter && !limiter.hit(req.ip)) return res.status(429).json({ ok: false, error: 'rate_limited' });
    next();
  };
  const U = [lim, auth.requireUser];
  const A = [lim, auth.requireAdmin];

  // ─── მომხმარებელი ───
  app.post('/api/me/hello', ...U, wrap(async (req, res) => res.json(await cloud.hello(req.user, req.body, String(req.headers['user-agent'] || '')))));
  app.post('/api/me/consent', ...U, wrap(async (req, res) => res.json(await cloud.setConsent(req.user, !!(req.body && req.body.granted)))));
  app.post('/api/me/loc', ...U, wrap(async (req, res) => send(res, await cloud.reportLocation(req.user, req.body))));
  app.get('/api/me/inbox', ...U, wrap(async (req, res) => res.json(await cloud.inbox(req.user))));
  app.post('/api/me/appeal', ...U, wrap(async (req, res) => send(res, await cloud.appeal(req.user, req.body && req.body.text))));
  app.post('/api/me/leaderboard', ...U, wrap(async (req, res) => res.json(await cloud.setLeaderboardProfile(req.user, req.body))));
  app.post('/api/me/run', ...U, wrap(async (req, res) => send(res, await cloud.submitRun(req.user, req.body))));

  // ─── სოციალური ───
  if (social) {
    const S = social;
    const post = (path, fn) => app.post(path, ...U, wrap(async (req, res) => send(res, await fn(req.user, req.body || {}))));
    const get = (path, fn) => app.get(path, ...U, wrap(async (req, res) => send(res, await fn(req.user, req.query || {}))));
    post('/api/me/feedback', S.submitFeedback);
    get('/api/me/feedback', S.myFeedback);
    app.get('/api/faq', lim, wrap(async (req, res) => send(res, await S.faqList())));
    get('/api/chat', (u, q) => S.chatRead(q.since));
    post('/api/me/chat', S.chatPost);
    get('/api/me/friends', S.friendsList);
    post('/api/me/friends/request', S.friendRequest);
    post('/api/me/friends/accept', S.friendAccept);
    post('/api/me/friends/remove', S.friendRemove);
    post('/api/me/dm', S.dmSend);
    get('/api/me/dm', S.dmRead);
    post('/api/me/listen', S.listenPublish);
    post('/api/me/listen/join', S.listenJoin);
    post('/api/me/listen/leave', S.listenLeave);
    get('/api/me/listen/state', S.listenState);
    post('/api/me/meet/create', (u) => S.meetCreate(u));
    post('/api/me/meet/join', S.meetJoin);
    post('/api/me/meet/pos', S.meetPos);
    post('/api/me/meet/spot', S.meetSpot);
    post('/api/me/meet/end', S.meetEnd);
    get('/api/me/meet', (u) => S.meetCurrent(u));

    const apost = (path, fn) => app.post(path, ...A, wrap(async (req, res) => send(res, await fn(req.user, req.body || {}))));
    app.get('/api/admin/feedback', ...A, wrap(async (req, res) => send(res, await S.feedbackAdminList())));
    apost('/api/admin/feedback-reply', S.feedbackReply);
    apost('/api/admin/faq', S.faqSave);
    apost('/api/admin/faq-delete', (a, b) => S.faqDelete(a, b.id));
    app.get('/api/admin/chat', ...A, wrap(async (req, res) => send(res, await S.chatAdminList())));
    apost('/api/admin/chat-delete', S.chatDelete);
    apost('/api/admin/chat-mute', S.chatMute);
  }

  // ─── საჯარო ლიდერბორდი (მეილის გარეშე) ───
  app.get('/api/leaderboard', lim, wrap(async (req, res) => {
    const cfg = await cloud.getConfig();
    if (!cfg.leaderboard.enabled) return res.json({ ok: true, disabled: true, metrics: {}, labels: {} });
    res.json(await cloud.leaderboard(30));
  }));

  // ─── ადმინი ───
  app.get('/api/admin/overview', ...A, wrap(async (req, res) => {
    res.json({ ok: true, stats: await cloud.stats(), config: await cloud.getConfig(true), users: await cloud.listUsers() });
  }));
  app.get('/api/admin/users', ...A, wrap(async (req, res) => res.json({ ok: true, users: await cloud.listUsers() })));
  app.get('/api/admin/log', ...A, wrap(async (req, res) => res.json({
    ok: true,
    audit: await cloud.listRecent('audit', 100),
    violations: await cloud.listRecent('violations', 100),
    appeals: await cloud.listRecent('appeals', 100),
    broadcasts: await cloud.listRecent('broadcasts', 30)
  })));
  app.post('/api/admin/config', ...A, wrap(async (req, res) => {
    const cfg = await cloud.setConfig(req.body || {});
    await cloud.audit(req.user, 'config', '', JSON.stringify(req.body || {}).slice(0, 250));
    res.json({ ok: true, config: cfg });
  }));
  app.post('/api/admin/message', ...A, wrap(async (req, res) => send(res, await cloud.sendMessage(req.user, req.body))));
  app.post('/api/admin/points', ...A, wrap(async (req, res) => {
    const b = req.body || {};
    const delta = Math.round(Number(b.delta));
    if (!/^[a-f0-9]{24}$/.test(String(b.uid)) || !Number.isFinite(delta) || !delta) return res.status(400).json({ ok: false, error: 'bad_args' });
    res.json({ ok: true, ...(await cloud.applyPoints(b.uid, delta, b.reason, req.user, b.notify !== false)) });
  }));
  app.post('/api/admin/ban', ...A, wrap(async (req, res) => {
    const b = req.body || {};
    if (!/^[a-f0-9]{24}$/.test(String(b.uid))) return res.status(400).json({ ok: false, error: 'bad_args' });
    const hours = b.hours === null || b.hours === undefined ? null : Number(b.hours);
    if (hours !== null && !(hours >= 0)) return res.status(400).json({ ok: false, error: 'bad_args' });
    res.json({ ok: true, ...(await cloud.setBan(req.user, b.uid, hours, b.reason)) });
  }));
  app.post('/api/admin/violation', ...A, wrap(async (req, res) => {
    const b = req.body || {};
    if (!['confirm', 'dismiss'].includes(b.action)) return res.status(400).json({ ok: false, error: 'bad_args' });
    send(res, await cloud.resolveViolation(req.user, String(b.id || ''), b.action));
  }));
  app.post('/api/admin/appeal', ...A, wrap(async (req, res) => {
    const b = req.body || {};
    const id = String(b.id || '');
    if (!/^[0-9a-z]{10,}$/.test(id)) return res.status(400).json({ ok: false, error: 'bad_args' });
    await cloud._store.update(`appeals/${id}`, { status: 'closed', closedBy: req.user.email });
    res.json({ ok: true });
  }));
  app.post('/api/admin/lb-delete', ...A, wrap(async (req, res) => send(res, await cloud.deleteLeaderboardEntry(req.user, (req.body || {}).metric, (req.body || {}).uid))));
}

module.exports = { registerCloudRoutes };
