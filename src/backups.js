'use strict';
// Sauvegardes : une copie de la base par jour, les 7 dernières gardées.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { db } = require('./db');
const { DATA_DIR } = require('./config');

const DIR = path.join(DATA_DIR, 'backups');
const KEEP = 7;
const NAME_RE = /^cribbage-\d{4}-\d{2}-\d{2}\.db$/;

const today = () => new Date().toISOString().slice(0, 10);

// Copie cohérente de la base, même pendant que le jeu tourne.
function copyTo(file) {
  if (fs.existsSync(file)) fs.unlinkSync(file);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
}

function list() {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR).filter((f) => NAME_RE.test(f)).sort().reverse()
    .map((name) => { const st = fs.statSync(path.join(DIR, name)); return { name, size: st.size, at: st.mtimeMs }; });
}

function daily() {
  fs.mkdirSync(DIR, { recursive: true });
  const file = path.join(DIR, `cribbage-${today()}.db`);
  if (!fs.existsSync(file)) copyTo(file);
  for (const old of list().slice(KEEP)) fs.unlinkSync(path.join(DIR, old.name));
}

function fileOf(name) {
  if (!NAME_RE.test(name)) return null;
  const f = path.join(DIR, name);
  return fs.existsSync(f) ? f : null;
}

// Copie faite à l'instant, dans un fichier temporaire supprimé après l'envoi.
function instant() {
  const f = path.join(os.tmpdir(), `cribbage-${Date.now()}-${process.pid}.db`);
  copyTo(f);
  return f;
}

function start() {
  const run = () => { try { daily(); } catch (e) { console.error('Sauvegarde impossible :', e.message); } };
  setTimeout(run, 5000).unref();
  setInterval(run, 60 * 60 * 1000).unref();
}

module.exports = { list, daily, fileOf, instant, start };
