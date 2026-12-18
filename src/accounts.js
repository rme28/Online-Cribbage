'use strict';
// Comptes joueurs : mots de passe (scrypt + sel), sessions par cookie, invités, compte root.
const crypto = require('crypto');
const { promisify } = require('util');
const { db, getSetting } = require('./db');
const groups = require('./groups');
const { ROOT_PASSWORD, SESSION_DAYS } = require('./config');
const { HttpError, parseCookies, setCookie, clientIp } = require('./http');

const scrypt = promisify(crypto.scrypt);
const COOKIE = 'sid';

// Avatars : la liste doit correspondre aux dessins du client (public/js/core.js).
const ICONS = ['spade', 'heart', 'club', 'diamond', 'crown', 'star', 'moon', 'sun', 'flame', 'bolt', 'leaf', 'flower',
  'tree', 'mountain', 'wave', 'anchor', 'compass', 'rocket', 'ghost', 'cat', 'fox', 'owl', 'fish', 'bird',
  'rabbit', 'bear', 'frog', 'mushroom', 'dice', 'coffee', 'music', 'key', 'hat', 'cactus'];
const COLORS = ['orange', 'red', 'green', 'blue', 'purple', 'gold', 'teal', 'pink'];

// Statuts : joueur, joueur isolé, administrateur, super admin (et root, unique).
const STATUSES = ['player', 'isolated', 'admin', 'superadmin'];

const NAME_RE = /^[\p{L}\p{N}_-]{3,16}$/u;

// ---------- Mots de passe ----------
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
async function checkPassword(pw, stored) {
  const [algo, saltB64, keyB64] = String(stored).split('$');
  if (algo !== 'scrypt' || !saltB64 || !keyB64) return false;
  const want = Buffer.from(keyB64, 'base64');
  const got = await scrypt(pw, Buffer.from(saltB64, 'base64'), want.length);
  return crypto.timingSafeEqual(want, got);
}

// ---------- Requêtes ----------
const q = {
  userByName: db.prepare('SELECT * FROM users WHERE name = ?'),
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  insertUser: db.prepare('INSERT INTO users(name, pass, icon, color, role, created_at) VALUES(?, ?, ?, ?, ?, ?)'),
  setPass: db.prepare('UPDATE users SET pass = ? WHERE id = ?'),
  setAvatar: db.prepare('UPDATE users SET icon = ?, color = ? WHERE id = ?'),
  setPrefs: db.prepare('UPDATE users SET prefs = ? WHERE id = ?'),
  deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
  otherSessions: db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?'),
  countSessions: db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?'),
  session: db.prepare('SELECT s.last_seen, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?'),
  insertSession: db.prepare('INSERT INTO sessions(token_hash, user_id, created_at, last_seen) VALUES(?, ?, ?, ?)'),
  touchSession: db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  purgeSessions: db.prepare('DELETE FROM sessions WHERE last_seen < ?'),
};

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

// ---------- Joueurs vus par le reste du serveur ----------
// Réglages personnels, avec leurs valeurs par défaut.
const DEFAULT_PREFS = { autoNext: false, chatSound: true, confirmLeave: true, visible: true };
function cleanPrefs(raw) {
  const out = { ...DEFAULT_PREFS };
  for (const k of Object.keys(DEFAULT_PREFS)) if (raw && typeof raw[k] === 'boolean') out[k] = raw[k];
  return out;
}
function parsePrefs(text) { try { return cleanPrefs(JSON.parse(text)); } catch { return { ...DEFAULT_PREFS }; } }

function principalOf(u) {
  const p = { key: 'u' + u.id, id: u.id, name: u.name, icon: u.icon, color: u.color, role: u.role, guest: false, prefs: parsePrefs(u.prefs), createdAt: u.created_at };
  p.groups = u.role === 'root' ? [] : groups.groupsOf(u.id).map((g) => ({ id: g.id, name: g.name, color: g.color }));
  p.rights = groups.rightsFor(p);
  return p;
}
function withRights(p) { p.rights = groups.rightsFor(p); return p; }
function publicOf(p) {
  const out = { key: p.key, name: p.name, icon: p.icon, color: p.color, guest: !!p.guest, role: p.guest ? 'guest' : p.role };
  if (getSetting('showGroups') && p.groups) out.groups = p.groups.filter((g) => p.groups.length > 1 || g.name !== 'Général').map((g) => ({ name: g.name, color: g.color }));
  return out;
}
// Ce que le joueur voit de lui-même : son profil public, ses réglages, ses droits, sa date d'inscription.
function selfOf(p) {
  return { ...publicOf(p), prefs: p.prefs || { ...DEFAULT_PREFS }, createdAt: p.createdAt || null, rights: p.rights || groups.rightsFor(p), groupsAll: p.groups || [] };
}
function principalById(id) { const u = q.userById.get(Number(id)); return u ? principalOf(u) : null; }

// Invités : gardés en mémoire seulement, rien n'est enregistré.
const guests = new Map(); // token_hash -> principal

// ---------- Sessions ----------
function startSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  q.insertSession.run(sha(token), userId, now, now);
  setCookie(req, res, COOKIE, token, SESSION_DAYS * 86400);
}

function currentUser(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const h = sha(token);
  const g = guests.get(h);
  if (g) return withRights(g);
  const row = q.session.get(h);
  if (!row) return null;
  const now = Date.now();
  if (now - row.last_seen > 10 * 60 * 1000) q.touchSession.run(now, h);
  return principalOf(row);
}

function endSession(req, res) {
  const token = parseCookies(req)[COOKIE];
  if (token) {
    const h = sha(token);
    guests.delete(h);
    q.deleteSession.run(h);
  }
  setCookie(req, res, COOKIE, '', 0);
}

// ---------- Limitation des tentatives ----------
const attempts = new Map(); // ip -> { n, since }
const MAX_FAILS = 8;
const WINDOW = 15 * 60 * 1000;
function checkRate(req) {
  const a = attempts.get(clientIp(req));
  if (a && Date.now() - a.since < WINDOW && a.n >= MAX_FAILS) {
    throw new HttpError(429, 'Trop d\'essais ratés. Réessaie dans quelques minutes.');
  }
}
function recordFail(req) {
  const ip = clientIp(req);
  const a = attempts.get(ip);
  if (!a || Date.now() - a.since > WINDOW) attempts.set(ip, { n: 1, since: Date.now() });
  else a.n++;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, a] of attempts) if (now - a.since > WINDOW) attempts.delete(ip);
  q.purgeSessions.run(now - SESSION_DAYS * 86400 * 1000);
}, 10 * 60 * 1000).unref();

// ---------- Actions ----------
function checkName(name) {
  const n = String(name || '').trim();
  if (!NAME_RE.test(n)) throw new HttpError(400, 'Pseudo de 3 à 16 caractères : lettres, chiffres, _ ou -.');
  if (n.toLowerCase() === 'root') throw new HttpError(400, 'Ce pseudo est réservé.');
  return n;
}
function checkAvatar(icon, color) {
  return { icon: ICONS.includes(icon) ? icon : ICONS[0], color: COLORS.includes(color) ? color : COLORS[0] };
}

async function register(req, res, body) {
  const name = checkName(body.name);
  const pw = String(body.password || '');
  if (pw.length < 6) throw new HttpError(400, 'Mot de passe de 6 caractères minimum.');
  if (pw.length > 200) throw new HttpError(400, 'Mot de passe trop long.');
  if (q.userByName.get(name)) throw new HttpError(409, 'Ce pseudo est déjà pris.');
  const { icon, color } = checkAvatar(body.icon, body.color);
  const r = q.insertUser.run(name, await hashPassword(pw), icon, color, 'player', Date.now());
  groups.addToDefault(Number(r.lastInsertRowid));
  startSession(req, res, Number(r.lastInsertRowid));
  return principalOf(q.userById.get(Number(r.lastInsertRowid)));
}

async function login(req, res, body) {
  checkRate(req);
  const u = q.userByName.get(String(body.name || '').trim());
  const ok = u && await checkPassword(String(body.password || ''), u.pass);
  if (!ok) { recordFail(req); throw new HttpError(401, 'Pseudo ou mot de passe incorrect.'); }
  startSession(req, res, u.id);
  return principalOf(u);
}

function loginGuest(req, res, body) {
  const name = checkName(body.name);
  if (q.userByName.get(name)) throw new HttpError(409, 'Ce pseudo appartient à un joueur inscrit.');
  const { icon, color } = checkAvatar(body.icon, body.color);
  const token = crypto.randomBytes(32).toString('base64url');
  const p = { key: 'g' + crypto.randomBytes(6).toString('hex'), id: null, name, icon, color, role: 'player', guest: true, prefs: { ...DEFAULT_PREFS }, createdAt: Date.now() };
  withRights(p);
  guests.set(sha(token), p);
  setCookie(req, res, COOKIE, token, 86400);
  return p;
}

// ---------- Profil ----------
function sessionHash(req) {
  const token = parseCookies(req)[COOKIE];
  return token ? sha(token) : null;
}

// L'invité garde ses changements en mémoire, le joueur inscrit dans la base.
function updateAvatar(p, body) {
  if (!ICONS.includes(body.icon) || !COLORS.includes(body.color)) throw new HttpError(400, 'Avatar inconnu.');
  p.icon = body.icon;
  p.color = body.color;
  if (!p.guest) q.setAvatar.run(p.icon, p.color, p.id);
  return p;
}

function updatePrefs(p, body) {
  p.prefs = cleanPrefs({ ...(p.prefs || {}), ...(body || {}) });
  if (!p.guest) q.setPrefs.run(JSON.stringify(p.prefs), p.id);
  return p;
}

function needAccount(p) {
  if (p.guest) throw new HttpError(403, 'Crée un compte pour profiter de cette option.');
}

async function changePassword(req, p, body) {
  needAccount(p);
  checkRate(req);
  const u = q.userById.get(p.id);
  if (!await checkPassword(String(body.current || ''), u.pass)) { recordFail(req); throw new HttpError(401, 'Mot de passe actuel incorrect.'); }
  const next = String(body.next || '');
  if (next.length < 6) throw new HttpError(400, 'Mot de passe de 6 caractères minimum.');
  if (next.length > 200) throw new HttpError(400, 'Mot de passe trop long.');
  q.setPass.run(await hashPassword(next), p.id);
  // Les autres appareils sont déconnectés, celui-ci reste connecté.
  q.otherSessions.run(p.id, sessionHash(req));
  return { ok: true };
}

function sessionCount(p) { return p.guest ? 1 : q.countSessions.get(p.id).n; }

function logoutOthers(req, p) {
  needAccount(p);
  q.otherSessions.run(p.id, sessionHash(req));
  return { ok: true };
}

async function deleteAccount(req, res, p, body) {
  needAccount(p);
  if (p.role === 'root') throw new HttpError(403, 'Le compte root ne peut pas être supprimé.');
  checkRate(req);
  const u = q.userById.get(p.id);
  if (!await checkPassword(String(body.password || ''), u.pass)) { recordFail(req); throw new HttpError(401, 'Mot de passe incorrect.'); }
  q.deleteUser.run(p.id); // sessions et statistiques partent avec (clés étrangères)
  setCookie(req, res, COOKIE, '', 0);
  return { ok: true };
}

// ---------- Administration des comptes ----------
const qa = {
  list: db.prepare(`SELECT u.id, u.name, u.icon, u.color, u.role, u.created_at,
    (SELECT MAX(last_seen) FROM sessions s WHERE s.user_id = u.id) AS last_seen,
    (SELECT COUNT(*) FROM games g WHERE g.user_id = u.id) AS played
    FROM users u ORDER BY u.role = 'root' DESC, u.name`),
  setRole: db.prepare('UPDATE users SET role = ? WHERE id = ?'),
  dropSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
};
function listUsers() {
  return qa.list.all().map((u) => ({ id: u.id, key: 'u' + u.id, name: u.name, icon: u.icon, color: u.color, role: u.role, createdAt: u.created_at, lastSeen: u.last_seen, played: u.played, groups: u.role === 'root' ? [] : groups.groupsOf(u.id).map((g) => ({ id: g.id, name: g.name, color: g.color })) }));
}
function target(actor, id) {
  const u = q.userById.get(Number(id));
  if (!u) throw new HttpError(404, 'Joueur introuvable.');
  if (u.role === 'root') throw new HttpError(403, 'Le compte root ne se modifie pas ici.');
  if (u.role === 'superadmin' && actor.role !== 'root') throw new HttpError(403, 'Seul root peut modifier un super admin.');
  return u;
}
async function adminCreate(actor, body) {
  const name = checkName(body.name);
  const pw = String(body.password || '');
  if (pw.length < 6) throw new HttpError(400, 'Mot de passe de 6 caractères minimum.');
  if (q.userByName.get(name)) throw new HttpError(409, 'Ce pseudo est déjà pris.');
  const role = STATUSES.includes(body.status) ? body.status : 'player';
  if (role === 'superadmin' && actor.role !== 'root') throw new HttpError(403, 'Seul root peut nommer un super admin.');
  const { icon, color } = checkAvatar(body.icon, body.color);
  const r = q.insertUser.run(name, await hashPassword(pw), icon, color, role, Date.now());
  groups.addToDefault(Number(r.lastInsertRowid));
  return Number(r.lastInsertRowid);
}
function adminSetStatus(actor, id, status) {
  const u = target(actor, id);
  if (!STATUSES.includes(status)) throw new HttpError(400, 'Statut inconnu.');
  if (status === 'superadmin' && actor.role !== 'root') throw new HttpError(403, 'Seul root peut nommer un super admin.');
  if (u.id === actor.id) throw new HttpError(400, 'Tu ne peux pas changer ton propre statut.');
  qa.setRole.run(status, u.id);
  return u.id;
}
async function adminSetPassword(actor, id, pw) {
  const u = target(actor, id);
  pw = String(pw || '');
  if (pw.length < 6) throw new HttpError(400, 'Mot de passe de 6 caractères minimum.');
  q.setPass.run(await hashPassword(pw), u.id);
  qa.dropSessions.run(u.id);
  return u.id;
}
function adminDelete(actor, id) {
  const u = target(actor, id);
  if (u.id === actor.id) throw new HttpError(400, 'Supprime ton compte depuis ton profil.');
  q.deleteUser.run(u.id);
  return u.id;
}
function adminCheck(actor, id) { return target(actor, id).id; }

// Compte root : créé ou mis à jour au démarrage depuis ROOT_PASSWORD.
async function ensureRoot() {
  if (!ROOT_PASSWORD) {
    console.warn('ROOT_PASSWORD absent : le compte root est désactivé.');
    return;
  }
  const hash = await hashPassword(ROOT_PASSWORD);
  const u = q.userByName.get('root');
  if (u) q.setPass.run(hash, u.id);
  else q.insertUser.run('root', hash, 'crown', 'gold', 'root', Date.now());
}

module.exports = { STATUSES, listUsers, adminCreate, adminSetStatus, adminSetPassword, adminDelete, adminCheck, principalById, withRights, ICONS, COLORS, DEFAULT_PREFS, register, login, loginGuest, endSession, currentUser, publicOf, selfOf, ensureRoot, updateAvatar, updatePrefs, changePassword, logoutOthers, deleteAccount, sessionCount };
