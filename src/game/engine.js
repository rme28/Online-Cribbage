'use strict';
// Moteur d'une partie de Cribbage de 2 à 4 joueurs : déroulé, tours et arbitrage.
// À 4, les places 0 et 2 jouent contre les places 1 et 3 (équipes).
const { elementId } = require('./elements');
const { val, newDeck, scoreHand, scorePegging } = require('./rules');
const { TIME_SCALE } = require('../config');

const pub = (c) => ({ uid: c.uid, r: c.r, s: c.s });
const hid = (c) => ({ uid: c.uid });

class Game {
  constructor(opts, onChange) {
    this.n = [2, 3, 4].includes(opts.players) ? opts.players : 2;
    this.teams = this.n === 4;
    this.sides = this.teams ? 2 : this.n;
    this.target = opts.target === 61 ? 61 : 121;
    this.onChange = onChange || (() => {});
    this.onEnd = opts.onEnd || (() => {});
    this.timer = null;
    this.eventId = 0;
    this.events = [];
    this.dealer = 0;
    this.destroyed = false;
    this.resetScores();
    this.clearRound();
    this.phase = 'cutdeal';
  }

  sideOf(seat) { return this.teams ? seat % 2 : seat; }
  get handSize() { return this.n === 2 ? 6 : 5; }
  get discardCount() { return this.n === 2 ? 2 : 1; }
  seats() { return Array.from({ length: this.n }, (_, i) => i); }
  next(seat, k = 1) { return (seat + k) % this.n; }

  resetScores() {
    this.scores = Array(this.sides).fill(0);
    this.backs = Array(this.sides).fill(0);
    this.winner = null;
    this.skunks = Array(this.sides).fill(0);
    this.ready = Array(this.n).fill(false);
    this.rounds = 0;
    this.startedAt = Date.now();
    this.endedAt = null;
    this.stats = this.seats().map(() => ({ peg: 0, hand: 0, crib: 0, best: 0, bestCards: [], combos: 0, elements: {} }));
  }

  clearRound() {
    this.deck = [];
    this.hands = this.seats().map(() => []);
    this.kept = this.seats().map(() => []);
    this.crib = [];
    this.discarded = Array(this.n).fill(false);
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
    if (this.events.length > 24) this.events.shift();
  }

  // Points marqués par la place p (pour son camp). kind sert aux statistiques.
  addScore(p, items, { keepBack = false, kind = 'peg' } = {}) {
    if (this.phase === 'gameover') return true;
    const side = this.sideOf(p);
    if (!keepBack) this.backs[side] = this.scores[side];
    let total = 0;
    for (const it of items) { total += it.pts; this.pushEvent(p, it.label, it.pts, it.cards); }
    this.scores[side] = Math.min(this.target, this.scores[side] + total);
    const st = this.stats[p];
    if (kind === 'peg') st.peg += total;
    else if (kind === 'hand') st.hand += total;
    else if (kind === 'crib') st.crib += total;
    st.combos += items.length;
    for (const it of items) {
      const id = elementId(kind, it);
      if (id) st.elements[id] = (st.elements[id] || 0) + 1;
    }
    if (this.scores[side] >= this.target) { this.endGame(side); return true; }
    return false;
  }

  endGame(side) {
    clearTimeout(this.timer);
    this.phase = 'gameover';
    this.winner = side;
    this.endedAt = Date.now();
    this.ready = Array(this.n).fill(false);
    this.skunks = this.scores.map((s, i) => {
      if (i === side) return 0;
      if (this.target === 61) return s < 31 ? 1 : 0;
      return s < 61 ? 2 : s < 91 ? 1 : 0;
    });
    try { this.onEnd(this); } catch (e) { console.error('Statistiques non enregistrées :', e); }
    this.changed();
  }

  // ----- Démarrage : coupe pour la donne, la carte la plus basse distribue -----
  start() {
    clearTimeout(this.timer);
    this.resetScores();
    this.clearRound();
    this.phase = 'cutdeal';
    const d = newDeck();
    const cut = [];
    const used = new Set();
    for (let i = 0; i < this.n; i++) {
      let c = d.pop();
      while (used.has(c.r)) c = d.pop();
      used.add(c.r);
      cut.push(c);
    }
    this.cutCards = cut;
    this.dealer = cut.reduce((best, c, i) => (c.r < cut[best].r ? i : best), 0);
    this.pushEvent(this.dealer, 'Donneur', 0, [], true);
    this.changed();
    this.later(3400, () => this.deal());
  }

  deal() {
    this.clearRound();
    this.phase = 'discard';
    this.rounds++;
    this.deck = newDeck();
    for (let i = 0; i < this.handSize; i++) {
      for (let k = 1; k <= this.n; k++) this.hands[this.next(this.dealer, k)].push(this.deck.pop());
    }
    // À 3, une carte du paquet complète le crib.
    if (this.n === 3) this.crib.push(this.deck.pop());
    for (const h of this.hands) h.sort((x, y) => x.r - y.r || x.s.localeCompare(y.s));
    this.changed();
  }

  discard(p, uids) {
    if (this.phase !== 'discard' || this.discarded[p]) return;
    if (!Array.isArray(uids) || uids.length !== this.discardCount || new Set(uids).size !== uids.length) return;
    const h = this.hands[p];
    const cards = uids.map((u) => h.find((c) => c.uid === u));
    if (cards.some((c) => !c)) return;
    this.hands[p] = h.filter((c) => !uids.includes(c.uid));
    this.crib.push(...cards);
    this.discarded[p] = true;
    this.kept[p] = [...this.hands[p]];
    if (this.discarded.every(Boolean)) this.later(1100, () => this.cutStarter());
    this.changed();
  }

  cutStarter() {
    this.starter = this.deck.pop();
    this.phase = 'play';
    this.play = {
      count: 0,
      seq: [],
      old: this.seats().map(() => []),
      turn: this.next(this.dealer),
      goSaid: Array(this.n).fill(false),
      last: null,
    };
    if (this.starter.r === 11) {
      if (this.addScore(this.dealer, [{ label: 'Valet retourné', pts: 2, cards: [this.starter] }], { kind: 'peg' })) return;
    }
    this.changed();
  }

  canPlay(p) { return this.hands[p].some((c) => this.play.count + val(c) <= 31); }

  nextWithCards(p) {
    for (let k = 1; k <= this.n; k++) {
      const q = this.next(p, k);
      if (this.hands[q].length) return q;
    }
    return null;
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
    pl.goSaid = Array(this.n).fill(false);
  }

  // Pause avant de ramasser la séquence, pour qu'on voie le 31 ou le go.
  pauseThen(fn) {
    this.play.turn = null;
    this.changed();
    this.later(1400, () => { this.resetSeq(); fn(); });
  }

  afterPlay(p) {
    const pl = this.play;
    const allEmpty = this.hands.every((h) => !h.length);

    if (pl.count === 31) {
      return this.pauseThen(() => {
        if (allEmpty) return this.endPlay();
        pl.turn = this.nextWithCards(p);
        this.changed();
      });
    }
    if (allEmpty) {
      if (this.addScore(p, [{ label: 'Dernière carte', pts: 1, cards: [] }])) return;
      return this.pauseThen(() => this.endPlay());
    }
    // Le suivant qui peut poser joue ; ceux qui ne peuvent pas disent « Go ».
    for (let k = 1; k < this.n; k++) {
      const q = this.next(p, k);
      if (this.canPlay(q)) { pl.turn = q; this.changed(); return; }
      if (this.hands[q].length && !pl.goSaid[q]) { pl.goSaid[q] = true; this.pushEvent(q, 'Go !', 0, [], true); }
    }
    if (this.canPlay(p)) { pl.turn = p; this.changed(); return; }
    // Personne ne peut plus jouer : le dernier à avoir posé marque le go.
    if (this.addScore(p, [{ label: 'Go', pts: 1, cards: [] }])) return;
    this.pauseThen(() => {
      pl.turn = this.nextWithCards(p);
      this.changed();
    });
  }

  endPlay() {
    this.play = null;
    this.phase = 'count';
    this.hands = this.kept.map((h) => [...h]);
    this.handsRevealed = true;
    const mk = (kind, owner, cards) => {
      const combos = scoreHand(cards, this.starter, kind === 'crib');
      return { kind, owner, cards, combos, total: combos.reduce((a, c) => a + c.pts, 0) };
    };
    // On compte à partir de la gauche du donneur ; le donneur compte sa main puis son crib.
    const stages = [];
    for (let k = 1; k <= this.n; k++) {
      const s = this.next(this.dealer, k);
      stages.push(mk('hand', s, this.kept[s]));
    }
    stages.push(mk('crib', this.dealer, this.crib));
    for (const st of stages) {
      const ps = this.stats[st.owner];
      if (st.kind === 'hand' && st.total > ps.best) { ps.best = st.total; ps.bestCards = [...st.cards, this.starter].map(pub); }
    }
    this.count = { stage: 0, step: -1, running: 0, stages };
    this.backs[this.sideOf(stages[0].owner)] = this.scores[this.sideOf(stages[0].owner)];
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
      if (this.addScore(st.owner, [cb], { keepBack: true, kind: st.kind })) return;
      this.changed();
      this.later(1350, () => this.countTick());
      return;
    }
    if (!st.combos.length) this.pushEvent(st.owner, 'Aucun point', 0, [], true);
    else this.pushEvent(st.owner, 'Total', st.total, [], true);
    this.changed();
    this.later(1700, () => {
      if (c.stage < c.stages.length - 1) {
        c.stage++;
        c.step = -1;
        c.running = 0;
        const nst = c.stages[c.stage];
        if (nst.kind === 'crib') this.cribRevealed = true;
        const side = this.sideOf(nst.owner);
        this.backs[side] = this.scores[side];
        this.changed();
        this.later(1300, () => this.countTick());
      } else {
        this.phase = 'roundover';
        this.ready = Array(this.n).fill(false);
        this.changed();
      }
    });
  }

  setReady(p) {
    if (this.phase !== 'roundover' && this.phase !== 'gameover') return;
    this.ready[p] = true;
    if (this.ready.every(Boolean)) {
      if (this.phase === 'roundover') { this.dealer = this.next(this.dealer); this.deal(); } else this.start();
      return;
    }
    this.changed();
  }

  // Vue filtrée pour une place : cartes adverses et crib cachés.
  view(seat) {
    const hands = this.hands.map((h, p) => h.map((c) => (p === seat || this.handsRevealed ? pub(c) : hid(c))));
    const crib = this.crib.map((c) => (this.cribRevealed ? pub(c) : hid(c)));
    let play = null;
    if (this.play) {
      play = {
        count: this.play.count,
        seq: this.play.seq.map((x) => ({ card: pub(x.c), p: x.p })),
        old: this.play.old.map((a) => a.map(hid)), // cartes retournées après chaque 31 ou go
        turn: this.play.turn,
        canPlay: this.play.turn === seat ? this.hands[seat].filter((c) => this.play.count + val(c) <= 31).map((c) => c.uid) : [],
      };
    }
    let count = null;
    if (this.count) {
      const st = this.count.stages[this.count.stage];
      const cb = this.count.step >= 0 && this.count.step < st.combos.length ? st.combos[this.count.step] : null;
      count = {
        stage: this.phase === 'count' ? this.count.stage : this.count.stages.length,
        kind: st.kind,
        owner: st.owner,
        uids: st.cards.map((c) => c.uid),
        combo: cb && this.phase === 'count' ? { label: cb.label, pts: cb.pts, uids: cb.cards.map((c) => c.uid) } : null,
        running: this.count.running,
        totals: this.count.stages.map((s) => ({ kind: s.kind, owner: s.owner, total: s.total })),
      };
    }
    const over = this.phase === 'gameover';
    return {
      phase: this.phase,
      n: this.n,
      teams: this.teams,
      sides: this.sides,
      target: this.target,
      dealer: this.dealer,
      scores: this.scores,
      backs: this.backs,
      winner: this.winner,
      skunks: this.skunks,
      hands,
      crib,
      starter: this.starter ? pub(this.starter) : null,
      cut: this.cutCards ? this.cutCards.map(pub) : null,
      discardCount: this.discardCount,
      discarded: this.discarded,
      ready: this.ready,
      play,
      count,
      events: this.events.slice(-14),
      rounds: this.rounds,
      stats: over ? this.stats : null,
      duration: over ? (this.endedAt - this.startedAt) : null,
    };
  }
}

module.exports = { Game };
