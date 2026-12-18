'use strict';
// Statistiques des parties en ligne, niveau et progression : pour les joueurs inscrits.
const { db } = require('../db');
const { ELEMENTS, statusOf } = require('./elements');

const qInsert = db.prepare(`INSERT INTO games(user_id, players, target, won, score, opp_score, peg, hand, crib, best_hand, best_cards,
  skunk_given, skunked, rounds, duration_ms, opponents, elements, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const qRows = db.prepare('SELECT * FROM games WHERE user_id = ? ORDER BY created_at, id');

const listeners = [];
function onRecorded(fn) { listeners.push(fn); }

// Enregistre la partie pour chaque joueur inscrit, puis prévient (succès, etc.).
function record(seats, g) {
  const duration = (g.endedAt || Date.now()) - g.startedAt;
  const ids = [];
  seats.forEach((s, seat) => {
    if (!s || !s.key.startsWith('u')) return; // invités : rien n'est gardé
    const userId = Number(s.key.slice(1));
    const side = g.sideOf(seat);
    const st = g.stats[seat];
    const others = g.scores.filter((_, i) => i !== side);
    const opponents = seats.filter((o, i) => o && g.sideOf(i) !== side).map((o) => o.name).join(', ');
    const won = g.winner === side;
    qInsert.run(userId, g.n, g.target, won ? 1 : 0, g.scores[side], Math.max(...others), st.peg, st.hand, st.crib, st.best,
      JSON.stringify(st.bestCards || []), won ? Math.max(...g.skunks) : 0, g.skunks[side], g.rounds, duration, opponents,
      JSON.stringify(st.elements || {}), Date.now());
    ids.push(userId);
  });
  for (const fn of listeners) fn(ids);
}

// ---------- Mesures calculées sur l'historique ----------
const rowsOf = (userId) => qRows.all(userId);

function metrics(rows, players = 0) {
  const rs = players ? rows.filter((r) => r.players === players) : rows;
  const m = { played: rs.length, won: 0, win_streak: 0, loss_streak: 0, best_hand: 0, skunks: 0, skunked: 0, wins_3: 0, wins_4: 0, wins_121: 0, peg_total: 0, hand_total: 0, crib_total: 0, close_wins: 0, best_peg: 0, best_crib: 0 };
  let w = 0;
  let l = 0;
  for (const r of rs) {
    if (r.won) { m.won++; w++; l = 0; } else { l++; w = 0; }
    m.win_streak = Math.max(m.win_streak, w);
    m.loss_streak = Math.max(m.loss_streak, l);
    m.best_hand = Math.max(m.best_hand, r.best_hand);
    m.best_peg = Math.max(m.best_peg, r.peg);
    m.best_crib = Math.max(m.best_crib, r.crib);
    if (r.skunk_given) m.skunks++;
    if (r.skunked) m.skunked++;
    if (r.won && r.players === 3) m.wins_3++;
    if (r.won && r.players === 4) m.wins_4++;
    if (r.won && r.target === 121) m.wins_121++;
    if (r.won && r.score - r.opp_score <= 3) m.close_wins++;
    m.peg_total += r.peg;
    m.hand_total += r.hand;
    m.crib_total += r.crib;
  }
  m.streak = w;
  return m;
}

// ---------- Niveau ----------
// Chaque partie rapporte de l'expérience : 10, plus 25 en cas de victoire, 10 par skunk, 1 par tranche de 10 points marqués.
function xpOf(rows) {
  return rows.reduce((s, r) => s + 10 + (r.won ? 25 : 0) + (r.skunk_given ? 10 : 0) + Math.floor((r.peg + r.hand + r.crib) / 10), 0);
}
const TITLES = [[1, 'Apprenti'], [3, 'Joueur du dimanche'], [6, 'Habitué du club'], [10, 'Fin compteur'], [15, 'Maître du cribbage'], [25, 'Légende de la planchette']];
function levelOf(xp) {
  let level = 1;
  let need = 100; // expérience pour passer au niveau suivant
  let floor = 0;
  while (xp >= floor + need) { floor += need; level++; need = 100 + 50 * (level - 1); }
  const title = TITLES.filter(([l]) => level >= l).pop()[1];
  return { level, title, xp, into: xp - floor, need };
}
function levelFor(userId) { return levelOf(xpOf(rowsOf(userId))); }

// ---------- Résumés ----------
function summary(userId) {
  const rows = rowsOf(userId);
  const m = metrics(rows);
  const byPlayers = [2, 3, 4].map((n) => {
    const rs = rows.filter((r) => r.players === n);
    return { players: n, played: rs.length, won: rs.filter((r) => r.won).length };
  }).filter((x) => x.played);
  let best = null;
  for (const r of rows) if (!best || r.best_hand >= best.best_hand) best = r;
  let bestCards = [];
  try { bestCards = best ? JSON.parse(best.best_cards) : []; } catch { /* vide */ }
  const recent = rows.slice(-8).reverse().map((r) => ({ players: r.players, target: r.target, won: r.won, score: r.score, opp_score: r.opp_score, opponents: r.opponents, skunk_given: r.skunk_given, skunked: r.skunked, created_at: r.created_at }));
  return {
    played: m.played, won: m.won, best: m.best_hand, skunks: m.skunks, skunked: m.skunked, streak: m.streak,
    peg: m.peg_total, hand: m.hand_total, crib: m.crib_total, time: rows.reduce((s, r) => s + r.duration_ms, 0),
    bestCards, byPlayers, recent, level: levelOf(xpOf(rows)),
  };
}

// Progression élément par élément : combien de fois chaque façon de marquer a été réussie.
function progression(userId) {
  const rows = rowsOf(userId);
  const counts = {};
  for (const r of rows) {
    let e = {};
    try { e = JSON.parse(r.elements); } catch { /* vide */ }
    for (const [k, v] of Object.entries(e)) counts[k] = (counts[k] || 0) + v;
    if (r.won) counts['fin-victoire'] = (counts['fin-victoire'] || 0) + 1;
    if (r.skunk_given === 1) counts['fin-skunk'] = (counts['fin-skunk'] || 0) + 1;
    if (r.skunk_given === 2) counts['fin-double'] = (counts['fin-double'] || 0) + 1;
  }
  return {
    level: levelOf(xpOf(rows)),
    played: rows.length,
    elements: ELEMENTS.map((el) => ({ id: el.id, count: counts[el.id] || 0, status: statusOf(counts[el.id] || 0) })),
  };
}

function resetUser(userId) { db.prepare('DELETE FROM games WHERE user_id = ?').run(userId); }
function resetAll() { db.exec('DELETE FROM games'); }

module.exports = { record, onRecorded, rowsOf, metrics, summary, progression, levelFor, resetUser, resetAll };
