// PIN Verification & Admin Token Guard
const crypto = require('crypto');
const activeTokens = new Set();

function verifyPin(inputPin) {
  const expected = process.env.ADMIN_PIN || '1234';
  return String(inputPin || '').trim() === String(expected).trim();
}

function issueAdminToken() {
  const token = crypto.randomBytes(24).toString('hex');
  activeTokens.add(token);
  return token;
}

function requireAdmin(req, res, next) {
  const hdr = req.headers.authorization || '';
  const token = hdr.replace(/^Bearer\s+/i, '').trim();
  if (!token || !activeTokens.has(token)) {
    return res.status(401).json({ ok: false, error: 'ავტორიზაცია აუცილებელია (PIN)' });
  }
  next();
}

module.exports = { verifyPin, issueAdminToken, requireAdmin };