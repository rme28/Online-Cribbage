'use strict';
// Règles de comptage du Cribbage : valeurs, paquet, points en jeu et en fin de manche.
const crypto = require('crypto');

const SUITS = ['S', 'H', 'D', 'C'];


const val = (c) => Math.min(c.r, 10);

function newDeck() {
  const d = [];
  const used = new Set();
  for (const s of SUITS) {
    for (let r = 1; r <= 13; r++) {
      let uid;
      do { uid = crypto.randomBytes(6).toString('hex'); } while (used.has(uid));
      used.add(uid);
      d.push({ r, s, uid });
    }
  }
  for (let i = d.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

// ---------- Comptage d'une main (4 cartes + carte de départ) ----------
function scoreHand(hand, starter, isCrib) {
  const all = starter ? [...hand, starter] : [...hand];
  const n = all.length;
  const combos = [];

  // Quinze
  for (let m = 1; m < (1 << n); m++) {
    let sum = 0;
    const cs = [];
    for (let i = 0; i < n; i++) if (m & (1 << i)) { sum += val(all[i]); cs.push(all[i]); }
    if (sum === 15) combos.push({ label: 'Quinze', pts: 2, cards: cs });
  }

  // Paires / brelans / carrés
  const byRank = {};
  for (const c of all) (byRank[c.r] = byRank[c.r] || []).push(c);
  for (const r of Object.keys(byRank).map(Number).sort((a, b) => a - b)) {
    const g = byRank[r];
    if (g.length === 2) combos.push({ label: 'Paire', pts: 2, cards: g });
    else if (g.length === 3) combos.push({ label: 'Brelan', pts: 6, cards: g });
    else if (g.length === 4) combos.push({ label: 'Carré', pts: 12, cards: g });
  }

  // Suites (avec multiplicité : double suite, etc.)
  const ranks = Object.keys(byRank).map(Number).sort((a, b) => a - b);
  let i = 0;
  while (i < ranks.length) {
    let j = i;
    while (j + 1 < ranks.length && ranks[j + 1] === ranks[j] + 1) j++;
    const len = j - i + 1;
    if (len >= 3) {
      let runs = [[]];
      for (const r of ranks.slice(i, j + 1)) {
        const next = [];
        for (const pre of runs) for (const c of byRank[r]) next.push([...pre, c]);
        runs = next;
      }
      for (const cs of runs) combos.push({ label: 'Suite', pts: len, cards: cs });
    }
    i = j + 1;
  }

  // Couleur
  if (hand.length === 4) {
    const s = hand[0].s;
    if (hand.every((c) => c.s === s)) {
      if (starter && starter.s === s) combos.push({ label: 'Couleur', pts: 5, cards: all });
      else if (!isCrib) combos.push({ label: 'Couleur', pts: 4, cards: [...hand] });
    }
  }

  // Valet de la couleur de la carte de départ (nobs)
  if (starter) {
    for (const c of hand) {
      if (c.r === 11 && c.s === starter.s) combos.push({ label: 'Valet (nobs)', pts: 1, cards: [c, starter] });
    }
  }
  return combos;
}

// ---------- Points pendant le jeu (pegging) ----------
function scorePegging(seq) {
  const combos = [];
  if (!seq.length) return combos;
  const count = seq.reduce((a, c) => a + val(c), 0);
  const last = seq[seq.length - 1];
  if (count === 15) combos.push({ label: 'Quinze', pts: 2, cards: [...seq] });
  if (count === 31) combos.push({ label: 'Trente-et-un', pts: 2, cards: [...seq] });

  let k = 1;
  while (k < seq.length && seq[seq.length - 1 - k].r === last.r) k++;
  if (k >= 2) {
    const lab = { 2: 'Paire', 3: 'Brelan', 4: 'Carré' }[k];
    const pts = { 2: 2, 3: 6, 4: 12 }[k];
    combos.push({ label: lab, pts, cards: seq.slice(-k) });
  }

  for (let len = seq.length; len >= 3; len--) {
    const t = seq.slice(-len).map((c) => c.r).sort((a, b) => a - b);
    let ok = true;
    for (let x = 1; x < t.length; x++) if (t[x] !== t[x - 1] + 1) { ok = false; break; }
    if (ok) { combos.push({ label: 'Suite', pts: len, cards: seq.slice(-len) }); break; }
  }
  return combos;
}
module.exports = { SUITS, val, newDeck, scoreHand, scorePegging };
