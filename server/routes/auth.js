import { Router } from 'express';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { getDatabase } from '../db/database.js';

const router = Router();
const COOKIE = 'planning_session';
const digest = token => createHash('sha256').update(token).digest('hex');
const publicUser = user => user && ({ id: user.id, name: user.name, username: user.username, role: user.role });
const attempts = new Map();

const ROLE_MIGRATION = { ADMIN: 'VD', EDITOR: 'CHEF', VIEWER: 'SALJARE' };

export function initAuth(db = getDatabase()) {
  db.exec(`CREATE TABLE IF NOT EXISTS app_users (
    id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
    password_hash TEXT NOT NULL, salt TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('VD','CHEF','PROJEKTLEDARE','SALJARE')),
    preferences TEXT NOT NULL DEFAULT '{}'
  );
  CREATE TABLE IF NOT EXISTS app_sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL
  );`);
  migrateRoles(db);
}

// Idempotent migration: gamla DB-filer har CHECK(role IN ('ADMIN','EDITOR','VIEWER')).
// Detekteras via sqlite_master; rader bevaras med rollmappning ADMIN→VD, EDITOR→CHEF, VIEWER→SALJARE.
function migrateRoles(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'app_users'").get();
  if (!table || !/ADMIN/.test(table.sql)) return;
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec(`
      CREATE TABLE app_users_new (
        id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
        password_hash TEXT NOT NULL, salt TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('VD','CHEF','PROJEKTLEDARE','SALJARE')),
        preferences TEXT NOT NULL DEFAULT '{}'
      );
      INSERT INTO app_users_new (id, username, name, password_hash, salt, role, preferences)
        SELECT id, username, name, password_hash, salt,
          CASE role WHEN 'ADMIN' THEN 'VD' WHEN 'EDITOR' THEN 'CHEF' WHEN 'VIEWER' THEN 'SALJARE' ELSE role END,
          preferences FROM app_users;
      DROP TABLE app_users;
      ALTER TABLE app_users_new RENAME TO app_users;
    `);
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

export function createUser({ username, name, password, role = 'SALJARE' }, db = getDatabase()) {
  if (typeof username !== 'string' || !/^[\w.@+-]{3,100}$/.test(username)) throw new Error('Användarnamn måste ha 3–100 tecken (bokstäver, siffror, . @ + -).');
  if (typeof name !== 'string' || !name.trim() || name.length > 100) throw new Error('Ange ett namn (högst 100 tecken).');
  if (typeof password !== 'string' || password.length === 0) throw new Error('Ange ett lösenord.');
  if (!['VD', 'CHEF', 'PROJEKTLEDARE', 'SALJARE'].includes(role)) throw new Error('Ogiltig roll.');
  const salt = randomBytes(16).toString('hex');
  const user = { id: randomUUID(), username: username.trim().toLowerCase(), name: name.trim(), role };
  const hash = scryptSync(password, salt, 64).toString('hex');
  db.prepare('INSERT INTO app_users (id, username, name, role, password_hash, salt) VALUES (?, ?, ?, ?, ?, ?)').run(user.id, user.username, user.name, role, hash, salt);
  return user;
}

export function sessionUser(req, _res, next) {
  const token = (req.headers.cookie || '').split(';').map(c => c.trim()).find(c => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  req.user = token && token.length === 64 ? getDatabase().prepare('SELECT u.* FROM app_users u JOIN app_sessions s ON s.user_id = u.id WHERE s.token_hash = ? AND s.expires > ?').get(digest(token), Date.now()) : null;
  req.sessionHash = req.user ? digest(token) : null;
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Logga in för att fortsätta.' });
  next();
}

function setSession(user, req, res) {
  const token = randomBytes(32).toString('hex');
  const db = getDatabase();
  db.prepare('DELETE FROM app_sessions WHERE expires <= ?').run(Date.now());
  db.prepare('INSERT INTO app_sessions (token_hash, user_id, expires) VALUES (?, ?, ?)').run(digest(token), user.id, Date.now() + 7 * 86400000);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: req.secure || process.env.COOKIE_SECURE === 'true', path: '/api', maxAge: 7 * 86400000 });
}

router.get('/session', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ user: publicUser(req.user) || null, setupRequired: !getDatabase().prepare('SELECT 1 FROM app_users LIMIT 1').get() });
});

router.post('/setup', (req, res) => {
  const db = getDatabase();
  if (db.prepare('SELECT 1 FROM app_users LIMIT 1').get()) return res.status(403).json({ error: 'Det första kontot har redan skapats.' });
  try {
    const user = createUser({ ...req.body, role: 'VD' });
    setSession(user, req, res);
    res.status(201).json({ user });
  } catch (error) { res.status(400).json({ error: error.message }); }
});

router.post('/login', (req, res) => {
  const now = Date.now();
  for (const [key, attempt] of attempts) if (attempt.until < now) attempts.delete(key);
  const key = req.socket.remoteAddress;
  const attempt = attempts.get(key) || { count: 0, until: now + 600000 };
  if (attempt.count >= 10) return res.status(429).json({ error: 'För många försök. Vänta tio minuter.' });
  attempt.count++; attempts.set(key, attempt);
  const { username, password } = req.body;
  if (typeof username !== 'string' || typeof password !== 'string' || password.length === 0) return res.status(400).json({ error: 'Ange användarnamn och lösenord.' });
  const user = getDatabase().prepare('SELECT * FROM app_users WHERE username = ?').get(username.toLowerCase());
  const supplied = scryptSync(password, user?.salt || 'invalid-user-salt', 64);
  const expected = user ? Buffer.from(user.password_hash, 'hex') : Buffer.alloc(64);
  if (!user || !timingSafeEqual(supplied, expected)) return res.status(401).json({ error: 'Fel användarnamn eller lösenord.' });
  attempts.delete(key);
  setSession(user, req, res);
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  if (req.sessionHash) getDatabase().prepare('DELETE FROM app_sessions WHERE token_hash = ?').run(req.sessionHash);
  res.clearCookie(COOKIE, { path: '/api', sameSite: 'strict', httpOnly: true });
  res.json({ success: true });
});

// Demo-hjälp: byt session till en förseedad demo-användare så man snabbt kan
// visa hur varje roll ser ut. Kräver inloggning; byter bara till fasta demo-ID:n.
const DEMO_ROLE_IDS = { VD: 'user-vd', CHEF: 'user-chef', PROJEKTLEDARE: 'user-pl', SALJARE: 'user-saljare' };
router.post('/switch-role', requireUser, (req, res) => {
  const demoId = DEMO_ROLE_IDS[req.body?.role];
  if (!demoId) return res.status(400).json({ error: 'Ogiltig roll.' });
  const user = getDatabase().prepare('SELECT * FROM app_users WHERE id = ?').get(demoId);
  if (!user) return res.status(404).json({ error: 'Demo-användaren finns inte.' });
  setSession(user, req, res);
  res.json({ user: publicUser(user) });
});

router.get('/preferences', requireUser, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(JSON.parse(req.user.preferences));
});
router.put('/preferences', requireUser, (req, res) => {
  const value = JSON.stringify(req.body);
  if (value.length > 50000) return res.status(400).json({ error: 'För många filterval.' });
  getDatabase().prepare('UPDATE app_users SET preferences = ? WHERE id = ?').run(value, req.user.id);
  res.json(req.body);
});

router.use('/users', requireUser, (req, res, next) => req.user.role === 'VD' ? next() : res.status(403).json({ error: 'Endast VD kan hantera konton.' }));
router.get('/users', (_req, res) => res.json(getDatabase().prepare('SELECT id, username, name, role FROM app_users ORDER BY name').all()));
router.post('/users', (req, res) => {
  try { res.status(201).json(createUser(req.body)); }
  catch (error) { res.status(400).json({ error: error.message.includes('UNIQUE') ? 'Användarnamnet finns redan.' : error.message }); }
});

export default router;
