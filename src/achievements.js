'use strict';
// Succès : badges bronze, argent et or, calculés sur l'historique des parties.
// Les succès intégrés sont créés au démarrage ; ceux qui en ont le droit peuvent en créer d'autres.
const crypto = require('crypto');
const { db, getSetting } = require('./db');
const { HttpError } = require('./http');
const stats = require('./game/stats');
const realtime = require('./realtime');

const plural = (n, one, many) => (n > 1 ? many : one);
const FORMATS = { 0: '', 2: ' à 2 joueurs', 3: ' à 3 joueurs', 4: ' à 4 joueurs' };

// Déclencheurs proposés dans l'éditeur, avec la phrase qui décrit la condition.
const TRIGGERS = {
  played: { label: 'Parties jouées', text: (n, f) => `Termine ${n} ${plural(n, 'partie', 'parties')}${f}.` },
  won: { label: 'Victoires', text: (n, f) => `Gagne ${n} ${plural(n, 'partie', 'parties')}${f}.` },
  win_streak: { label: 'Victoires d\'affilée', text: (n, f) => `Gagne ${n} ${plural(n, 'partie', 'parties')} de suite${f}.` },
  loss_streak: { label: 'Défaites d\'affilée', text: (n, f) => `Perds ${n} ${plural(n, 'partie', 'parties')} de suite${f}. Ça forge le caractère.` },
  best_hand: { label: 'Plus belle main (points)', text: (n, f) => `Compte une main ou un crib d'au moins ${n} points${f}.` },
  skunks: { label: 'Skunks infligés', text: (n, f) => `Gagne ${n} ${plural(n, 'fois', 'fois')} par skunk${f}.` },
  skunked: { label: 'Skunks subis', text: (n, f) => `Perds ${n} ${plural(n, 'fois', 'fois')} par skunk${f}. On en rit après.` },
  wins_121: { label: 'Victoires en 121 points', text: (n, f) => `Gagne ${n} ${plural(n, 'partie', 'parties')} en 121 points${f}.` },
  close_wins: { label: 'Victoires sur le fil', text: (n, f) => `Gagne ${n} ${plural(n, 'fois', 'fois')} avec 3 points d'avance ou moins${f}.` },
  peg_total: { label: 'Points au jeu (cumul)', text: (n, f) => `Marque ${n} points au jeu en tout${f}.` },
  hand_total: { label: 'Points en main (cumul)', text: (n, f) => `Marque ${n} points en comptant tes mains${f}.` },
  crib_total: { label: 'Points au crib (cumul)', text: (n, f) => `Marque ${n} points au crib en tout${f}.` },
  best_peg: { label: 'Points au jeu en une partie', text: (n, f) => `Marque ${n} points au jeu dans une seule partie${f}.` },
};
const RANKS = ['bronze', 'silver', 'gold'];

function describe(trigger, threshold, players) {
  const t = TRIGGERS[trigger];
  return t ? t.text(threshold, FORMATS[players] || '') : '';
}

// Succès d'origine : [id, nom, déclencheur, seuil, format, rang, icône]
const BUILTIN = [
  ['premier-pas', 'Premier pas', 'played', 1, 0, 'bronze', 'cards'],
  ['habitue', 'Habitué', 'played', 10, 0, 'silver', 'cards'],
  ['pilier', 'Pilier du club', 'played', 50, 0, 'gold', 'crown'],
  ['premiere-victoire', 'Première victoire', 'won', 1, 0, 'bronze', 'trophy'],
  ['gagneur', 'Gagneur', 'won', 10, 0, 'silver', 'trophy'],
  ['champion', 'Champion', 'won', 50, 0, 'gold', 'trophy'],
  ['lancee', 'Sur sa lancée', 'win_streak', 3, 0, 'bronze', 'flame'],
  ['inarretable', 'Inarrêtable', 'win_streak', 6, 0, 'gold', 'flame'],
  ['belle-main', 'Belle main', 'best_hand', 12, 0, 'bronze', 'star'],
  ['main-de-reve', 'Main de rêve', 'best_hand', 20, 0, 'silver', 'star'],
  ['main-parfaite', 'La main parfaite', 'best_hand', 29, 0, 'gold', 'crown'],
  ['skunk', 'Skunk !', 'skunks', 1, 0, 'bronze', 'bolt'],
  ['dresseur', 'Dresseur de skunks', 'skunks', 5, 0, 'gold', 'bolt'],
  ['trio', 'Trio gagnant', 'won', 1, 3, 'silver', 'users'],
  ['equipe', 'Roi de la table', 'won', 1, 4, 'silver', 'users'],
  ['marathon', 'Marathonien', 'wins_121', 5, 0, 'silver', 'clock'],
  ['sur-le-fil', 'Sur le fil', 'close_wins', 1, 0, 'silver', 'compass'],
  ['roi-du-jeu', 'Roi du jeu', 'peg_total', 500, 0, 'silver', 'spade'],
  ['comptable', 'Comptable', 'hand_total', 1000, 0, 'gold', 'hash'],
  ['jeu-feroce', 'Jeu féroce', 'best_peg', 30, 0, 'gold', 'rocket'],
  ['tout-le-monde', 'Ça arrive à tout le monde', 'loss_streak', 3, 0, 'bronze', 'coffee'],
  ['carapace', 'Carapace en béton', 'loss_streak', 6, 0, 'silver', 'mushroom'],
  ['senteur', 'Une drôle d\'odeur', 'skunked', 1, 0, 'bronze', 'ghost'],
];

const q = {
  all: db.prepare('SELECT * FROM achievements ORDER BY builtin DESC, created_at, rowid'),
  byId: db.prepare('SELECT * FROM achievements WHERE id = ?'),
  insert: db.prepare('INSERT INTO achievements(id, name, trigger, threshold, players, rank, icon, description, builtin, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
  update: db.prepare('UPDATE achievements SET name = ?, trigger = ?, threshold = ?, players = ?, rank = ?, icon = ?, description = ? WHERE id = ?'),
  remove: db.prepare('DELETE FROM achievements WHERE id = ?'),
  unlocked: db.prepare('SELECT ach_id, at FROM user_achievements WHERE user_id = ?'),
  unlock: db.prepare('INSERT OR IGNORE INTO user_achievements(user_id, ach_id, at) VALUES(?, ?, ?)'),
  users: db.prepare("SELECT id FROM users WHERE role != 'root'"),
};

function seed(force = false) {
  const now = Date.now();
  BUILTIN.forEach(([id, name, trigger, threshold, players, rank, icon], i) => {
    const desc = describe(trigger, threshold, players);
    if (!q.byId.get(id)) q.insert.run(id, name, trigger, threshold, players, rank, icon, desc, 1, now + i);
    else if (force) q.update.run(name, trigger, threshold, players, rank, icon, desc, id);
  });
  // Les parties à 4 ne se jouent plus en équipes : on renomme l'ancien succès s'il n'a pas été modifié.
  const old = q.byId.get('equipe');
  if (old && old.name === 'Esprit d\'équipe') q.update.run('Roi de la table', old.trigger, old.threshold, old.players, old.rank, old.icon, describe(old.trigger, old.threshold, old.players), 'equipe');
}

const pub = (a) => ({ id: a.id, name: a.name, trigger: a.trigger, threshold: a.threshold, players: a.players, rank: a.rank, icon: a.icon, description: a.description, builtin: !!a.builtin });

// Vérifie les succès d'un joueur ; renvoie ceux qui viennent d'être débloqués.
function evaluate(userId) {
  const rows = stats.rowsOf(userId);
  const have = new Set(q.unlocked.all(userId).map((r) => r.ach_id));
  const cache = {};
  const fresh = [];
  for (const a of q.all.all()) {
    if (have.has(a.id)) continue;
    const m = cache[a.players] || (cache[a.players] = stats.metrics(rows, a.players));
    if ((m[a.trigger] || 0) >= a.threshold) {
      q.unlock.run(userId, a.id, Date.now());
      fresh.push(pub(a));
    }
  }
  return fresh;
}

// Après une partie : on vérifie et on prévient les joueurs, avec une notification animée.
stats.onRecorded((ids) => {
  if (!getSetting('achievements')) return;
  for (const id of ids) for (const a of evaluate(id)) realtime.sendTo('u' + id, 'achievement', a);
});

// Attribution rétroactive : au démarrage, l'historique rattrape les succès mérités.
function catchUp() {
  for (const u of q.users.all()) evaluate(u.id);
}

function listFor(userId) {
  const rows = userId ? stats.rowsOf(userId) : [];
  const got = new Map(userId ? q.unlocked.all(userId).map((r) => [r.ach_id, r.at]) : []);
  const cache = {};
  return q.all.all().map((a) => {
    const m = cache[a.players] || (cache[a.players] = stats.metrics(rows, a.players));
    return { ...pub(a), unlockedAt: got.get(a.id) || null, progress: Math.min(a.threshold, m[a.trigger] || 0) };
  });
}

function clean(body, old = {}) {
  const name = String(body.name ?? old.name ?? '').trim();
  if (name.length < 2 || name.length > 40) throw new HttpError(400, 'Nom de 2 à 40 caractères.');
  const trigger = body.trigger ?? old.trigger;
  if (!TRIGGERS[trigger]) throw new HttpError(400, 'Déclencheur inconnu.');
  const threshold = Number(body.threshold ?? old.threshold);
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100000) throw new HttpError(400, 'Seuil entre 1 et 100 000.');
  const players = Number(body.players ?? old.players ?? 0);
  if (![0, 2, 3, 4].includes(players)) throw new HttpError(400, 'Format inconnu.');
  const rank = RANKS.includes(body.rank) ? body.rank : old.rank || 'bronze';
  const icon = typeof body.icon === 'string' && /^[a-z]{2,12}$/.test(body.icon) ? body.icon : old.icon || 'star';
  let description = String(body.description ?? '').trim().slice(0, 140);
  if (!description) description = describe(trigger, threshold, players);
  return { name, trigger, threshold, players, rank, icon, description };
}

function create(body) {
  const a = clean(body);
  const id = 'perso-' + crypto.randomBytes(4).toString('hex');
  q.insert.run(id, a.name, a.trigger, a.threshold, a.players, a.rank, a.icon, a.description, 0, Date.now());
  catchUp();
  return pub(q.byId.get(id));
}
function update(id, body) {
  const old = q.byId.get(id);
  if (!old) throw new HttpError(404, 'Succès introuvable.');
  const a = clean(body, old);
  q.update.run(a.name, a.trigger, a.threshold, a.players, a.rank, a.icon, a.description, id);
  catchUp();
  return pub(q.byId.get(id));
}
function remove(id) {
  const old = q.byId.get(id);
  if (!old) throw new HttpError(404, 'Succès introuvable.');
  if (old.builtin) throw new HttpError(400, 'Les succès d\'origine ne se suppriment pas. Tu peux les modifier.');
  q.remove.run(id);
}

function resetUser(userId) { db.prepare('DELETE FROM user_achievements WHERE user_id = ?').run(userId); }
function resetAll() { db.exec('DELETE FROM user_achievements'); }
// Restauration du contenu d'origine : succès intégrés remis à neuf, succès créés supprimés.
function restore() {
  db.exec('DELETE FROM achievements WHERE builtin = 0');
  seed(true);
}

seed();

module.exports = { TRIGGERS, RANKS, describe, evaluate, catchUp, listFor, create, update, remove, resetUser, resetAll, restore };
