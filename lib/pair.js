// Pairing, Remote Command Queue & Bidirectional Google Auto-Sync
const sessions = new Map();

function generateCode() {
  return 'VLR-' + Math.floor(100 + Math.random() * 900);
}

function createSession(carGoogleEmail = null) {
  const code = generateCode();
  const session = {
    code,
    status: 'waiting',
    carGoogleEmail,
    phoneGoogleEmail: null,
    syncedEmail: carGoogleEmail,
    syncDirection: null,
    lastCommand: null,
    createdAt: Date.now()
  };
  sessions.set(code, session);
  return { ok: true, session };
}

function confirmPair(rawCode, phoneGoogleEmail = null) {
  const code = String(rawCode || '').trim().toUpperCase();
  const session = sessions.get(code);
  if (!session) return { ok: false, error: 'დაწყვილების კოდი ვერ მოიძებნა' };

  session.status = 'paired';
  session.phoneGoogleEmail = phoneGoogleEmail;

  // Bidirectional Google Account Auto-Sync
  if (session.carGoogleEmail && !phoneGoogleEmail) {
    session.phoneGoogleEmail = session.carGoogleEmail;
    session.syncedEmail = session.carGoogleEmail;
    session.syncDirection = 'car_to_phone';
  } else if (phoneGoogleEmail && !session.carGoogleEmail) {
    session.carGoogleEmail = phoneGoogleEmail;
    session.syncedEmail = phoneGoogleEmail;
    session.syncDirection = 'phone_to_car';
  } else if (session.carGoogleEmail && phoneGoogleEmail) {
    session.syncedEmail = phoneGoogleEmail;
    session.syncDirection = 'already_synced';
  }

  return { ok: true, session };
}

function pushCommand(rawCode, cmd) {
  const code = String(rawCode || '').trim().toUpperCase();
  const session = sessions.get(code);
  if (!session) return { ok: false, error: 'სესია არ არსებობს' };
  session.lastCommand = { ...cmd, ts: Date.now() };
  return { ok: true, command: session.lastCommand };
}

function getSession(rawCode) {
  return sessions.get(String(rawCode || '').trim().toUpperCase()) || null;
}

function countSessions() {
  return sessions.size;
}

module.exports = { createSession, confirmPair, pushCommand, getSession, countSessions };