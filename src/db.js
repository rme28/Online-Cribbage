'use strict';
// Base SQLite unique (module intégré node:sqlite) et migrations du schéma.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { DATA_DIR } = require('./config');

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'cribbage.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');

// Chaque migration s'applique une seule fois, dans l'ordre (PRAGMA user_version).
const MIGRATIONS = [
  `CREATE TABLE users (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL UNIQUE COLLATE NOCASE,
     pass TEXT NOT NULL,
     icon TEXT NOT NULL DEFAULT 'spade',
     color TEXT NOT NULL DEFAULT 'orange',
     role TEXT NOT NULL DEFAULT 'player',
     prefs TEXT NOT NULL DEFAULT '{}',
     created_at INTEGER NOT NULL
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at INTEGER NOT NULL,
     last_seen INTEGER NOT NULL
   );
   CREATE INDEX sessions_user ON sessions(user_id);
   CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  // Une ligne par joueur inscrit et par partie terminée, pour les statistiques.
  `CREATE TABLE games (
     id INTEGER PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     players INTEGER NOT NULL,
     target INTEGER NOT NULL,
     won INTEGER NOT NULL,
     score INTEGER NOT NULL,
     opp_score INTEGER NOT NULL,
     peg INTEGER NOT NULL,
     hand INTEGER NOT NULL,
     crib INTEGER NOT NULL,
     best_hand INTEGER NOT NULL,
     best_cards TEXT NOT NULL DEFAULT '[]',
     skunk_given INTEGER NOT NULL,
     skunked INTEGER NOT NULL,
     rounds INTEGER NOT NULL,
     duration_ms INTEGER NOT NULL,
     opponents TEXT NOT NULL DEFAULT '',
     elements TEXT NOT NULL DEFAULT '{}',
     created_at INTEGER NOT NULL
   );
   CREATE INDEX games_user ON games(user_id, created_at DESC);`,
  // Groupes et droits, succès (intégrés et créés par les joueurs autorisés).
  `CREATE TABLE groups (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL UNIQUE COLLATE NOCASE,
     color TEXT NOT NULL DEFAULT 'blue',
     rights TEXT NOT NULL DEFAULT '{}',
     is_default INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE user_groups (
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
     PRIMARY KEY (user_id, group_id)
   );
   CREATE TABLE achievements (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     trigger TEXT NOT NULL,
     threshold INTEGER NOT NULL,
     players INTEGER NOT NULL DEFAULT 0,
     rank TEXT NOT NULL DEFAULT 'bronze',
     icon TEXT NOT NULL DEFAULT 'star',
     description TEXT NOT NULL DEFAULT '',
     builtin INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE user_achievements (
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     ach_id TEXT NOT NULL REFERENCES achievements(id) ON DELETE CASCADE,
     at INTEGER NOT NULL,
     PRIMARY KEY (user_id, ach_id)
   );`,
];

function migrate() {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}
migrate();

// ---------- Réglages globaux ----------
const DEFAULT_SETTINGS = {
  registration: true,  // inscriptions ouvertes
  guests: true,        // mode invité
  invites: true,       // invitations entre joueurs
  achievements: true,  // succès
  showGroups: true,    // puces de groupe sous les pseudos
  showStatus: true,    // statut affiché sur le profil
  groupTemplate: null, // droits de départ des nouveaux groupes (null : droits par défaut)
};
const qGet = db.prepare('SELECT value FROM settings WHERE key = ?');
const qSet = db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');

function getSetting(key) {
  const row = qGet.get(key);
  if (!row) return DEFAULT_SETTINGS[key];
  try { return JSON.parse(row.value); } catch { return DEFAULT_SETTINGS[key]; }
}
function setSetting(key, value) { qSet.run(key, JSON.stringify(value)); }
function allSettings() {
  const out = {};
  for (const k of Object.keys(DEFAULT_SETTINGS)) out[k] = getSetting(k);
  return out;
}

module.exports = { db, getSetting, setSetting, allSettings };
