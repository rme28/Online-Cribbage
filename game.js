'use strict';
// Logique du Cribbage à 2 joueurs (règles standard, 121 ou 61 points).
const crypto = require('crypto');

const SUITS = ['S', 'H', 'D', 'C'];
const TIME_SCALE = Number(process.env.TIME_SCALE || 1);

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

const pub = (c) => ({ uid: c.uid, r: c.r, s: c.s });
const hid = (c) => ({ uid: c.uid });

// ---------- Partie ----------
class Game {
  constructor(target, onChange) {
    this.target = target === 61 ? 61 : 121;
    this.onChange = onChange || (() => {});
    this.timer = null;
    this.eventId = 0;
    this.events = [];
    this.dealer = 0;
    this.destroyed = false;
    this.resetScores();
    this.clearRound();
    this.phase = 'cutdeal';
  }

  resetScores() {
    this.scores = [0, 0];
    this.backs = [0, 0];
    this.winner = null;
    this.ready = [false, false];
  }

  clearRound() {
    this.deck = [];
    this.hands = [[], []];
    this.kept = [[], []];
    this.crib = [];
    this.discarded = [false, false];
    this.starter = null;
    this.play = null;
    this.count = null;
    this.cutCards = null;
    this.handsRevealed = false;
    this.cribRevealed = false;
  }

  destroy() { this.destroyed = true; clearTimeout(this.timer); }

  later(ms, fn) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.destroyed) return;
      try { fn(); } catch (e) { console.error('Erreur de partie :', e); }
    }, Math.max(1, ms * TIME_SCALE));
  }

  changed() { if (!this.destroyed) this.onChange(); }

  pushEvent(p, label, pts, cards, info) {
    this.events.push({ id: ++this.eventId, p, label, pts, uids: (cards || []).map((c) => c.uid), info: !!info });
    if (this.events.length > 20) this.events.shift();
  }

  addScore(p, items, keepBack) {
    if (this.phase === 'gameover') return true;
    if (!keepBack) this.backs[p] = this.scores[p];
    let total = 0;
    for (const it of items) { total += it.pts; this.pushEvent(p, it.label, it.pts, it.cards); }
    this.scores[p] = Math.min(this.target, this.scores[p] + total);
    if (this.scores[p] >= this.target) { this.endGame(p); return true; }
    return false;
  }

  endGame(p) {
    clearTimeout(this.timer);
    this.phase = 'gameover';
    this.winner = p;
    this.ready = [false, false];
    const loser = this.scores[1 - p];
    this.skunk = loser < this.target - 60 ? 2 : loser < this.target - 30 ? 1 : 0;
    if (this.target === 61) this.skunk = loser < 31 ? 1 : 0;
    this.changed();
  }

  // ----- Démarrage -----
  start(dealer) {
    clearTimeout(this.timer);
    this.resetScores();
    this.clearRound();
    this.skunk = 0;
    if (dealer === 0 || dealer === 1) { this.dealer = dealer; this.deal(); return; }
    // Coupe pour la donne : la carte la plus basse distribue.
    this.phase = 'cutdeal';
    const d = newDeck();
    const a = d.pop();
    let b = d.pop();
    while (b.r === a.r) b = d.pop();
    this.cutCards = [a, b];
    this.dealer = a.r < b.r ? 0 : 1;
    this.pushEvent(this.dealer, 'Donneur', 0, [], true);
    this.changed();
    this.later(3200, () => this.deal());
  }

  deal() {
    this.clearRound();
    this.phase = 'discard';
    this.deck = newDeck();
    const nd = 1 - this.dealer;
    for (let i = 0; i < 6; i++) {
      this.hands[nd].push(this.deck.pop());
      this.hands[this.dealer].push(this.deck.pop());
    }
    for (const h of this.hands) h.sort((x, y) => x.r - y.r || x.s.localeCompare(y.s));
    this.changed();
  }

  discard(p, uids) {
    if (this.phase !== 'discard' || this.discarded[p]) return;
    if (!Array.isArray(uids) || uids.length !== 2 || uids[0] === uids[1]) return;
    const h = this.hands[p];
    const cards = uids.map((u) => h.find((c) => c.uid === u));
    if (cards.some((c) => !c)) return;
    this.hands[p] = h.filter((c) => !uids.includes(c.uid));
    this.crib.push(...cards);
    this.discarded[p] = true;
    this.kept[p] = [...this.hands[p]];
    if (this.discarded[0] && this.discarded[1]) this.later(1100, () => this.cutStarter());
    this.changed();
  }

  cutStarter() {
    this.starter = this.deck.pop();
    this.phase = 'play';
    this.play = { count: 0, seq: [], old: [[], []], turn: 1 - this.dealer, goSaid: [false, false], last: null };
    if (this.starter.r === 11) {
      if (this.addScore(this.dealer, [{ label: 'Valet retourné', pts: 2, cards: [this.starter] }])) return;
    }
    this.changed();
  }

  canPlay(p) {
    return this.hands[p].some((c) => this.play.count + val(c) <= 31);
  }

  playCard(p, uid) {
    const pl = this.play;
    if (this.phase !== 'play' || !pl || pl.turn !== p) return;
    const c = this.hands[p].find((x) => x.uid === uid);
    if (!c || pl.count + val(c) > 31) return;
    this.hands[p] = this.hands[p].filter((x) => x.uid !== uid);
    pl.seq.push({ c, p });
    pl.count += val(c);
    pl.last = p;
    const items = scorePegging(pl.seq.map((x) => x.c));
    if (items.length && this.addScore(p, items)) return;
    this.afterPlay(p);
  }

  resetSeq() {
    const pl = this.play;
    for (const x of pl.seq) pl.old[x.p].push(x.c);
    pl.seq = [];
    pl.count = 0;
    pl.goSaid = [false, false];
  }

  afterPlay(p) {
    const pl = this.play;
    const H = this.hands;
    const o = 1 - p;
    const bothEmpty = !H[0].length && !H[1].length;

    if (pl.count === 31) {
      pl.turn = null;
      this.changed();
      this.later(1400, () => {
        this.resetSeq();
        if (bothEmpty) return this.endPlay();
        pl.turn = H[o].length ? o : p;
        this.changed();
      });
      return;
    }
    if (bothEmpty) {
      if (this.addScore(p, [{ label: 'Dernière carte', pts: 1, cards: [] }])) return;
      pl.turn = null;
      this.changed();
      this.later(1400, () => { this.resetSeq(); this.endPlay(); });
      return;
    }
    if (this.canPlay(o)) { pl.turn = o; this.changed(); return; }
    if (H[o].length && !pl.goSaid[o]) { pl.goSaid[o] = true; this.pushEvent(o, 'Go !', 0, [], true); }
    if (this.canPlay(p)) { pl.turn = p; this.changed(); return; }
    if (this.addScore(p, [{ label: 'Go', pts: 1, cards: [] }])) return;
    pl.turn = null;
    this.changed();
    this.later(1400, () => {
      this.resetSeq();
      pl.turn = H[o].length ? o : p;
      this.changed();
    });
  }

  endPlay() {
    this.play = null;
    this.phase = 'count';
    this.hands = [[...this.kept[0]], [...this.kept[1]]];
    this.handsRevealed = true;
    const nd = 1 - this.dealer;
    const mk = (kind, owner, cards) => {
      const combos = scoreHand(cards, this.starter, kind === 'crib');
      return { kind, owner, cards, combos, total: combos.reduce((a, c) => a + c.pts, 0) };
    };
    this.count = {
      stage: 0,
      step: -1,
      running: 0,
      stages: [mk('hand', nd, this.kept[nd]), mk('hand', this.dealer, this.kept[this.dealer]), mk('crib', this.dealer, this.crib)],
    };
    this.backs[nd] = this.scores[nd];
    this.changed();
    this.later(1300, () => this.countTick());
  }

  countTick() {
    const c = this.count;
    const st = c.stages[c.stage];
    c.step++;
    if (c.step < st.combos.length) {
      const cb = st.combos[c.step];
      c.running += cb.pts;
      if (this.addScore(st.owner, [cb], true)) return;
      this.changed();
      this.later(1350, () => this.countTick());
      return;
    }
    if (!st.combos.length) this.pushEvent(st.owner, 'Aucun point', 0, [], true);
    else this.pushEvent(st.owner, 'Total', st.total, [], true);
    this.changed();
    this.later(1700, () => {
      if (c.stage < 2) {
        c.stage++;
        c.step = -1;
        c.running = 0;
        const nst = c.stages[c.stage];
        if (nst.kind === 'crib') this.cribRevealed = true;
        this.backs[nst.owner] = this.scores[nst.owner];
        this.changed();
        this.later(1300, () => this.countTick());
      } else {
        this.phase = 'roundover';
        this.ready = [false, false];
        this.changed();
      }
    });
  }

  setReady(p) {
    if (this.phase === 'roundover') {
      this.ready[p] = true;
      if (this.ready[0] && this.ready[1]) { this.dealer = 1 - this.dealer; this.deal(); return; }
      this.changed();
    } else if (this.phase === 'gameover') {
      this.ready[p] = true;
      if (this.ready[0] && this.ready[1]) { this.start(1 - this.winner); return; }
      this.changed();
    }
  }

  // Vue filtrée pour un joueur (cache les cartes adverses / le crib).
  view(seat) {
    const opp = 1 - seat;
    const hands = [0, 1].map((p) => this.hands[p].map((c) => (p === seat || this.handsRevealed ? pub(c) : hid(c))));
    const crib = this.crib.map((c) => (this.cribRevealed ? pub(c) : hid(c)));
    let play = null;
    if (this.play) {
      play = {
        count: this.play.count,
        seq: this.play.seq.map((x) => ({ card: pub(x.c), p: x.p })),
        old: this.play.old.map((a) => a.map(pub)),
        turn: this.play.turn,
        canPlay: this.play.turn === seat ? this.hands[seat].filter((c) => this.play.count + val(c) <= 31).map((c) => c.uid) : [],
      };
    }
    let count = null;
    if (this.count) {
      const st = this.count.stages[this.count.stage];
      const cb = this.count.step >= 0 && this.count.step < st.combos.length ? st.combos[this.count.step] : null;
      count = {
        stage: this.phase === 'count' ? this.count.stage : 3,
        kind: st.kind,
        owner: st.owner,
        uids: st.cards.map((c) => c.uid),
        combo: cb && this.phase === 'count' ? { label: cb.label, pts: cb.pts, uids: cb.cards.map((c) => c.uid) } : null,
        running: this.count.running,
        totals: this.count.stages.map((s) => ({ kind: s.kind, owner: s.owner, total: s.total })),
        done: this.count.step >= st.combos.length,
      };
    }
    return {
      phase: this.phase,
      target: this.target,
      dealer: this.dealer,
      scores: this.scores,
      backs: this.backs,
      winner: this.winner,
      skunk: this.skunk || 0,
      hands,
      crib,
      starter: this.starter ? pub(this.starter) : null,
      cut: this.cutCards ? this.cutCards.map(pub) : null,
      discarded: this.discarded,
      ready: this.ready,
      play,
      count,
      events: this.events.slice(-12),
      oppSeat: opp,
    };
  }
}

module.exports = { Game, scoreHand, scorePegging, newDeck, val };
