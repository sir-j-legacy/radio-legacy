// RADIO LEGACY — standalone public web app
// Single Node.js server, no dependencies. JSON-file storage (data.json).
// Run:  node server.js        (default port 3000, or PORT env var)
// Stream: https://hello.citrus3.com:2020/public/radiolegacy

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');

const OWNER_NICK = 'sir-j'; // case-insensitive
const BAN_MODERATOR_MS = 24 * 60 * 60 * 1000;
const BAN_OWNER_MS = 72 * 60 * 60 * 1000;

// ---------------------------------------------------------------- data ----
let db = { messages: [], bans: [], sessions: [], kicked: {}, lastPurgeDay: null };

function load() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    db = Object.assign({ messages: [], bans: [], sessions: [], kicked: {}, lastPurgeDay: null }, parsed);
  } catch (_) { /* first run: start empty */ }
}
function save() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}
load();

// ------------------------------------------------------- midnight purge ----
function pragueDateString(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d); // YYYY-MM-DD
}

function midnightPurgeIfNeeded() {
  const today = pragueDateString();
  if (db.lastPurgeDay !== today) {
    if (db.lastPurgeDay !== null && db.messages.length > 0) {
      db.messages = [];
    }
    db.lastPurgeDay = today;
    save();
  }
}
midnightPurgeIfNeeded();
setInterval(midnightPurgeIfNeeded, 60 * 1000);

// -------------------------------------------------------------- helpers ----
function isOwner(session) {
  return session && session.role === 'moderator' && session.nick.toLowerCase() === OWNER_NICK;
}
function isModerator(session) {
  return session && session.role === 'moderator';
}
function findBan(nick) {
  const now = Date.now();
  db.bans = db.bans.filter((b) => b.until > now);
  return db.bans.find((b) => b.name.toLowerCase() === String(nick).toLowerCase()) || null;
}
function getSession(token) {
  if (!token) return null;
  return db.sessions.find((s) => s.token === token) || null;
}
function kickedNotice(byOwner) {
  return byOwner
    ? { text: 'YOU HAVE JUST BEEN KICKED OUT OF THE CHAT BY THE OWNER OF THE RADIO FOR 72 HOURS!!!', color: 'red' }
    : { text: 'YOU HAVE JUST BEEN KICKED OUT OF THE CHAT BY A MODERATOR FOR 24 HOURS!', color: 'white' };
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); } catch (_) { resolve({}); }
    });
  });
}

// ------------------------------------------------------------------ api ----
async function handleApi(req, res) {
  midnightPurgeIfNeeded();
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const method = req.method;

  // ---- state (poll) ----
  if (method === 'GET' && url.pathname === '/api/state') {
    const token = url.searchParams.get('token');
    const me = getSession(token);
    if (token && !me) {
      // Session gone: logged out, or just kicked/banned live.
      const notice = (db.kicked && db.kicked[token]) || null;
      if (notice) { delete db.kicked[token]; save(); }
      return sendJson(res, 200, { me: null, messages: publicMessages(null), kicked: notice });
    }
    return sendJson(res, 200, { me: publicSession(me), messages: publicMessages(me) });
  }

  // ---- login ----
  if (method === 'POST' && url.pathname === '/api/login') {
    const b = await readBody(req);
    const role = b.role === 'moderator' ? 'moderator' : 'listener';
    const nick = String(b.nick || '').trim();
    if (!nick) return sendJson(res, 400, { error: 'Name is required.' });
    const ban = findBan(nick);
    if (ban) {
      save();
      return sendJson(res, 403, { error: 'banned', notice: kickedNotice(ban.byOwner), until: ban.until });
    }
    const email = role === 'moderator' ? String(b.email || '').trim() : '';
    let color;
    if (role === 'moderator') {
      color = nick.toLowerCase() === OWNER_NICK ? '#ef4444' : '#ffffff';
    } else {
      color = String(b.color || '#facc15');
    }
    const session = { token: crypto.randomUUID(), nick, role, email, color };
    db.sessions.push(session);
    save();
    return sendJson(res, 200, { session: Object.assign({ token: session.token }, publicSession(session)) });
  }

  // ---- logout ----
  if (method === 'POST' && url.pathname === '/api/logout') {
    const b = await readBody(req);
    db.sessions = db.sessions.filter((s) => s.token !== b.token);
    save();
    return sendJson(res, 200, { ok: true });
  }

  // ---- change (moderator: e-mail only; listener: name only) ----
  if (method === 'POST' && url.pathname === '/api/change') {
    const b = await readBody(req);
    const me = getSession(b.token);
    if (!me) return sendJson(res, 401, { error: 'Not signed in.' });
    if (me.role === 'moderator') {
      me.email = String(b.email || '').trim();
    } else {
      const newNick = String(b.nick || '').trim();
      if (!newNick) return sendJson(res, 400, { error: 'Name is required.' });
      const ban = findBan(newNick);
      if (ban) return sendJson(res, 403, { error: 'banned', notice: kickedNotice(ban.byOwner), until: ban.until });
      const oldNick = me.nick;
      me.nick = newNick;
      db.messages.forEach((m) => { if (m.nick === oldNick) m.nick = newNick; });
    }
    save();
    return sendJson(res, 200, { session: publicSession(me) });
  }

  // ---- post a message (or a BAN command) ----
  if (method === 'POST' && url.pathname === '/api/messages') {
    const b = await readBody(req);
    const me = getSession(b.token);
    if (!me) return sendJson(res, 401, { error: 'Not signed in.' });
    const text = String(b.text || '').trim();
    if (!text) return sendJson(res, 400, { error: 'Message is empty.' });

    // BAN command: "ban <name>", any letter case, moderators only.
    const banMatch = text.match(/^ban\s+(.+)$/i);
    if (banMatch && isModerator(me)) {
      const target = banMatch[1].trim();
      const byOwner = isOwner(me);
      const hours = byOwner ? 72 : 24;
      const until = Date.now() + (byOwner ? BAN_OWNER_MS : BAN_MODERATOR_MS);
      db.bans = db.bans.filter((x) => x.name.toLowerCase() !== target.toLowerCase());
      db.bans.push({ name: target, until, byOwner });
      // Log the person out immediately (all their sessions) and remember
      // the notice so their next poll shows it.
      db.sessions.filter((s) => s.nick.toLowerCase() === target.toLowerCase())
        .forEach((s) => { db.kicked[s.token] = kickedNotice(byOwner); });
      db.sessions = db.sessions.filter((s) => s.nick.toLowerCase() !== target.toLowerCase());
      save();
      return sendJson(res, 200, { banned: { name: target, hours, byOwner } });
    }

    let replyTo = null;
    if (b.replyToId) {
      const orig = db.messages.find((m) => m.id === b.replyToId);
      if (orig) replyTo = { nick: orig.nick, text: orig.text };
    }
    const msg = {
      id: crypto.randomUUID(),
      nick: me.nick,
      role: me.role,
      color: me.color,
      text,
      replyTo,
      ts: Date.now(),
    };
    db.messages.push(msg);
    save();
    return sendJson(res, 200, { message: msg });
  }

  // ---- edit own message ----
  if (method === 'POST' && parts[0] === 'api' && parts[1] === 'messages' && parts[3] === 'edit') {
    const b = await readBody(req);
    const me = getSession(b.token);
    if (!me) return sendJson(res, 401, { error: 'Not signed in.' });
    const msg = db.messages.find((m) => m.id === parts[2]);
    if (!msg) return sendJson(res, 404, { error: 'Message not found.' });
    if (msg.nick !== me.nick) return sendJson(res, 403, { error: 'You can only edit your own messages.' });
    msg.text = String(b.text || '').trim();
    save();
    return sendJson(res, 200, { message: msg });
  }

  // ---- delete own message ----
  if (method === 'POST' && parts[0] === 'api' && parts[1] === 'messages' && parts[3] === 'delete') {
    const b = await readBody(req);
    const me = getSession(b.token);
    if (!me) return sendJson(res, 401, { error: 'Not signed in.' });
    const idx = db.messages.findIndex((m) => m.id === parts[2]);
    if (idx === -1) return sendJson(res, 404, { error: 'Message not found.' });
    if (db.messages[idx].nick !== me.nick) return sendJson(res, 403, { error: 'You can only delete your own messages.' });
    db.messages.splice(idx, 1);
    save();
    return sendJson(res, 200, { ok: true });
  }

  // ---- clear whole chat (SIR-J only) ----
  if (method === 'POST' && url.pathname === '/api/clear') {
    const b = await readBody(req);
    const me = getSession(b.token);
    if (!isOwner(me)) return sendJson(res, 403, { error: 'Only SIR-J can delete the whole chat.' });
    db.messages = [];
    save();
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: 'Unknown API route.' });
}

function publicSession(s) {
  if (!s) return null;
  return { nick: s.nick, role: s.role, email: s.email, color: s.color };
}
function publicMessages(me) {
  // Newest first. Stored whole; masking happens in the browser per viewer.
  return [...db.messages].reverse();
}

// --------------------------------------------------------------- server ----
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) return handleApi(req, res).catch((e) => {
    console.error(e);
    sendJson(res, 500, { error: 'Server error.' });
  });
  // Frontend: single static file.
  const file = path.join(__dirname, 'index.html');
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(500); return res.end('index.html missing'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`RADIO LEGACY running at http://localhost:${PORT}`);
});
