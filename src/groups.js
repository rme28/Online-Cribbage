'use strict';
// Groupes de joueurs et droits : un joueur cumule les droits de tous ses groupes.
const { db, getSetting } = require('./db');
const { HttpError } = require('./http');

const RIGHTS = [
  { id: 'play2', label: 'Parties à 2 joueurs' },
  { id: 'play3', label: 'Parties à 3 joueurs' },
  { id: 'play4', label: 'Parties à 4 en équipes' },
  { id: 'invite', label: 'Inviter des joueurs connectés' },
  { id: 'online', label: 'Voir les joueurs connectés et les parties en attente' },
  { id: 'visible', label: 'Apparaître dans la liste des joueurs connectés' },
  { id: 'profiles', label: 'Voir le profil des autres joueurs' },
  { id: 'editAchievements', label: 'Créer et modifier les succès' },
];
const DEFAULT_RIGHTS = { play2: true, play3: true, play4: true, invite: true, online: true, visible: true, profiles: true, editAchievements: false };
const COLORS = ['orange', 'red', 'green', 'blue', 'purple', 'gold', 'teal', 'pink'];

function cleanRights(raw, base = DEFAULT_RIGHTS) {
  const out = {};
  for (const r of RIGHTS) out[r.id] = raw && typeof raw[r.id] === 'boolean' ? raw[r.id] : !!base[r.id];
  return out;
}
const parse = (t) => { try { return JSON.parse(t); } catch { return {}; } };
const template = () => cleanRights(getSetting('groupTemplate') || DEFAULT_RIGHTS);

const q = {
  all: db.prepare('SELECT g.*, (SELECT COUNT(*) FROM user_groups ug WHERE ug.group_id = g.id) AS members FROM groups g ORDER BY is_default DESC, name'),
  byId: db.prepare('SELECT * FROM groups WHERE id = ?'),
  byName: db.prepare('SELECT * FROM groups WHERE name = ?'),
  def: db.prepare('SELECT * FROM groups WHERE is_default = 1'),
  insert: db.prepare('INSERT INTO groups(name, color, rights, is_default) VALUES(?, ?, ?, ?)'),
  update: db.prepare('UPDATE groups SET name = ?, color = ?, rights = ? WHERE id = ?'),
  remove: db.prepare('DELETE FROM groups WHERE id = ?'),
  ofUser: db.prepare('SELECT g.* FROM groups g JOIN user_groups ug ON ug.group_id = g.id WHERE ug.user_id = ? ORDER BY g.is_default DESC, g.name'),
  add: db.prepare('INSERT OR IGNORE INTO user_groups(user_id, group_id) VALUES(?, ?)'),
  clear: db.prepare('DELETE FROM user_groups WHERE user_id = ?'),
  orphans: db.prepare("SELECT id FROM users WHERE role != 'root' AND id NOT IN (SELECT user_id FROM user_groups)"),
};

const pub = (g) => ({ id: g.id, name: g.name, color: g.color, isDefault: !!g.is_default, rights: cleanRights(parse(g.rights)), members: g.members });

// Le groupe « Général » existe toujours et accueille les nouveaux inscrits.
function ensureDefault() {
  if (!q.def.get()) q.insert.run('Général', 'blue', JSON.stringify(DEFAULT_RIGHTS), 1);
  fixOrphans();
}
function defaultGroup() { return q.def.get(); }
function defaultId() { const d = q.def.get(); return d ? d.id : null; }
// Un joueur sans groupe retourne dans le groupe par défaut.
function fixOrphans() {
  const d = q.def.get();
  for (const u of q.orphans.all()) q.add.run(u.id, d.id);
}

function list() { return q.all.all().map(pub); }
function groupsOf(userId) { return q.ofUser.all(userId).map((g) => ({ id: g.id, name: g.name, color: g.color, rights: cleanRights(parse(g.rights)) })); }

function checkName(name) {
  const n = String(name || '').trim();
  if (n.length < 2 || n.length > 24) throw new HttpError(400, 'Nom de groupe de 2 à 24 caractères.');
  return n;
}
function create(body) {
  const name = checkName(body.name);
  if (q.byName.get(name)) throw new HttpError(409, 'Ce groupe existe déjà.');
  const color = COLORS.includes(body.color) ? body.color : 'blue';
  const r = q.insert.run(name, color, JSON.stringify(template()), 0);
  return pub({ ...q.byId.get(Number(r.lastInsertRowid)), members: 0 });
}
function update(id, body) {
  const g = q.byId.get(Number(id));
  if (!g) throw new HttpError(404, 'Groupe introuvable.');
  const name = body.name !== undefined ? checkName(body.name) : g.name;
  const other = q.byName.get(name);
  if (other && other.id !== g.id) throw new HttpError(409, 'Ce groupe existe déjà.');
  const color = COLORS.includes(body.color) ? body.color : g.color;
  const rights = body.rights ? cleanRights({ ...cleanRights(parse(g.rights)), ...body.rights }) : cleanRights(parse(g.rights));
  q.update.run(name, color, JSON.stringify(rights), g.id);
  return pub({ ...q.byId.get(g.id), members: 0 });
}
function remove(id) {
  const g = q.byId.get(Number(id));
  if (!g) throw new HttpError(404, 'Groupe introuvable.');
  if (g.is_default) throw new HttpError(400, 'Le groupe par défaut ne peut pas être supprimé.');
  q.remove.run(g.id);
  fixOrphans();
}
function setUserGroups(userId, ids) {
  const valid = (Array.isArray(ids) ? ids : []).map(Number).filter((id) => q.byId.get(id));
  db.exec('BEGIN');
  try {
    q.clear.run(userId);
    for (const id of valid) q.add.run(userId, id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  fixOrphans();
}
function addToDefault(userId) { q.add.run(userId, q.def.get().id); }

// Droits effectifs d'un joueur, selon son statut et ses groupes.
function rightsFor(p) {
  const all = Object.fromEntries(RIGHTS.map((r) => [r.id, true]));
  if (p.role === 'root' || p.role === 'superadmin') return all;
  const sources = p.guest || !p.id ? [defaultGroup()].filter(Boolean).map((g) => cleanRights(parse(g.rights))) : groupsOf(p.id).map((g) => g.rights);
  if (!sources.length) sources.push(DEFAULT_RIGHTS);
  const out = {};
  for (const r of RIGHTS) out[r.id] = sources.some((s) => s[r.id]);
  if (p.role === 'admin') out.editAchievements = true;
  if (p.role === 'isolated') Object.assign(out, { invite: false, online: false, visible: false, profiles: false });
  return out;
}

module.exports = { defaultId, RIGHTS, DEFAULT_RIGHTS, COLORS, cleanRights, template, ensureDefault, list, groupsOf, create, update, remove, setUserGroups, addToDefault, rightsFor };

ensureDefault();
