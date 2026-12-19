'use strict';
/* Table de jeu de 2 à 4 joueurs : cartes animées, planche, compte des points, bilan, chat. */
(() => {
  const { $, $$, esc, el, icon } = C;
  const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RANK = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
  const NEUTRAL_BACK = '#3a4452';
  const FALLBACK = ['orange', 'blue', 'green', 'purple', 'teal', 'pink'];

  const TEMPLATE = `<div class="game-screen">
    <div class="game-head">
      <button class="icon-btn" data-leave title="Quitter la partie">${icon('back')}</button>
      <div class="phases">
        <div class="ph" data-ph="discard"><span>Défausser</span></div>
        <div class="ph" data-ph="play"><span>Jouer</span></div>
        <div class="ph" data-ph="hand"><span>Compte des mains</span></div>
        <div class="ph" data-ph="crib"><span>Compte du crib</span></div>
        <div class="ph-line"><div class="ph-fill"></div></div>
      </div>
      <span class="room-chip"></span>
      <button class="icon-btn" data-rules title="Règles">${icon('help')}</button>
    </div>
    <div class="board-wrap"><svg class="board" xmlns="http://www.w3.org/2000/svg"></svg></div>
    <div class="table">
      <div class="zone z-crib"><span class="crib-token">CRIB</span></div>
      <div class="deck"><span></span><span></span><span></span></div>
      <div class="seats"></div>
      <div class="count-pill"></div>
      <div class="stage-title"></div>
      <div class="card-layer"></div>
      <div class="popup"><div class="pop-label"></div><div class="pop-pts"></div></div>
      <div class="status"></div>
      <div class="action-slot"><button class="btn action" hidden></button></div>
      <div class="wait-box card" hidden>
        <div class="wait-icon">${icon('users', 'lg')}</div>
        <h2 class="wait-title"></h2>
        <div class="wait-seats"></div>
        <p class="muted wait-hint"></p>
        <button class="btn wait-start" data-start hidden></button>
        <button class="btn green wait-invite" data-invite>${icon('invite', 'sm')}Inviter un joueur connecté</button>
      </div>
      <div class="end-veil" hidden><div class="confetti"></div><div class="end-card">
        <div class="end-title"></div><div class="end-sub muted"></div>
        <div class="end-rank"></div>
        <div class="end-stats"></div>
        <div class="end-best"></div>
        <div class="end-meta muted"></div>
        <div class="end-foot"><div class="end-actions"><button class="btn soft" data-home>${icon('back', 'sm')}Accueil</button><button class="btn" data-rematch>${icon('refresh', 'sm')}Rejouer</button></div>
        <div class="end-wait muted"></div></div>
      </div></div>
    </div>
    <form class="chatbar" autocomplete="off">${icon('chat')}<input class="chat-in" maxlength="200" placeholder="Dis bonjour…" aria-label="Message"><button class="icon-btn" type="submit" title="Envoyer">${icon('send')}</button></form>
  </div>`;

  // ---------------------------------------------------------------- état local
  let root = null;
  let S = null;
  let mySeat = 0;
  let n = 2;
  let teams = false;
  let sides = 2;
  let lastEvt = -1;
  let selected = new Set();
  let pending = false;
  let transientHL = new Set();
  let transientColor = '#fff';
  let endTimer = null;
  let sideCol = [C.color('orange'), C.color('blue')];
  const cardEls = new Map();
  const landed = new Set();
  const pegShown = [0, 1, 2, 3].map(() => ({ front: 0, back: 0 }));
  const pegAnim = [null, null, null, null];
  const popQueue = [];
  let popBusy = false;
  const bubbleTimers = {};
  let boardKey = '';
  let seatKey = '';

  const q = (s) => $(s, root);
  const sideOf = (s) => (teams ? s % 2 : s);
  const rel = (s) => (s - mySeat + n) % n;
  const main = (s) => (sideCol[sideOf(s)] ? sideCol[sideOf(s)].main : '#888');
  const edge = (s) => (sideCol[sideOf(s)] ? sideCol[sideOf(s)].edge : '#555');
  const sideMain = (i) => (sideCol[i] ? sideCol[i].main : '#888');
  const sideEdge = (i) => (sideCol[i] ? sideCol[i].edge : '#555');
  const nameOf = (s) => { const P = (S && S.players) || []; return P[s] ? P[s].name : ''; };
  const list = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`);

  // Couleur de chaque camp : celle de l'avatar de son premier joueur, sans doublon.
  function computeColors(players) {
    const used = new Set();
    const out = [];
    for (let i = 0; i < sides; i++) {
      const p = (players || [])[i];
      let name = p ? p.color : FALLBACK[i];
      if (used.has(name)) name = FALLBACK.find((f) => !used.has(f)) || name;
      used.add(name);
      out.push(C.color(name));
    }
    return out;
  }

  // ---------------------------------------------------------------- actions
  const act = (body) => C.api('POST', 'api/room/action', body).then(() => C.resyncSoon()).catch((e) => { pending = false; C.sound.play('error'); C.toast(e.message, { kind: 'error' }); render(); });

  async function leave() {
    const playing = S && !['waiting', 'gameover'].includes(S.phase);
    if (playing && C.pref('confirmLeave') !== false) {
      const ok = await C.confirm({ title: 'Quitter la partie ?', text: 'La partie s\'arrête pour tout le monde.', ok: 'Quitter', danger: true });
      if (!ok) return;
    }
    try { await C.api('POST', 'api/room/leave'); } catch { /* déjà sorti */ }
    C.state.room = null;
    C.state.game = null;
    C.go('#/');
  }

  // ---------------------------------------------------------------- planche
  const B = { DX: 17, GG: 8, LANE: 13, ROWGAP: 17, TOP: 16 };
  let boardTarget = 121;
  let LANES = 2;
  const rowsFor = (t) => (t === 61 ? 2 : 4);
  const boardX0 = () => (640 - (29 * B.DX + 5 * B.GG)) / 2 + 10;
  const rowY = (r) => B.TOP + r * (LANES * B.LANE + B.ROWGAP);
  function holeXY(lane, s, isBack) {
    const X0 = boardX0();
    const rows = rowsFor(boardTarget);
    if (s <= 0) return [X0 - (isBack ? 44 : 28), rowY(0) + lane * B.LANE];
    if (s >= boardTarget) return [X0 - 30, rowY(rows - 1) + (LANES - 1) * B.LANE / 2];
    const idx = s - 1, row = Math.floor(idx / 30);
    let col = idx % 30;
    if (row % 2) col = 29 - col;
    return [X0 + col * B.DX + Math.floor(col / 5) * B.GG, rowY(row) + lane * B.LANE];
  }
  function buildBoard(t) {
    boardTarget = t;
    LANES = sides;
    const svg = q('.board');
    const rows = rowsFor(t);
    const X0 = boardX0();
    const W = 29 * B.DX + 5 * B.GG;
    const h = rowY(rows - 1) + (LANES - 1) * B.LANE + 18;
    svg.setAttribute('viewBox', `0 0 640 ${h}`);
    let html = '';
    for (let r = 0; r < rows; r++) {
      for (let lane = 0; lane < LANES; lane++) {
        const y = rowY(r) + lane * B.LANE;
        html += `<rect x="${X0 - 8}" y="${y - 5.5}" width="${W + 16}" height="11" rx="5.5" fill="${sideMain(lane)}" opacity=".16"/>`;
      }
      for (let g = 1; g < 6; g++) {
        const x = X0 + (g * 5 - 1) * B.DX + (g - 1) * B.GG + (B.DX + B.GG) / 2;
        html += `<line class="sep" x1="${x}" y1="${rowY(r) - 8}" x2="${x}" y2="${rowY(r) + (LANES - 1) * B.LANE + 8}"/>`;
      }
      if (r < rows - 1) {
        const right = r % 2 === 0;
        const x = right ? X0 + W + 10 : X0 - 10;
        const y1 = rowY(r) + (LANES - 1) * B.LANE / 2, y2 = rowY(r + 1) + (LANES - 1) * B.LANE / 2, rr = (y2 - y1) / 2;
        html += `<path class="turn" d="M ${x} ${y1 - 9} A ${rr + 9} ${rr + 9} 0 0 ${right ? 1 : 0} ${x} ${y2 + 9}"/>`;
      }
    }
    for (let lane = 0; lane < LANES; lane++) {
      for (let s = 1; s < t; s++) { const [x, y] = holeXY(lane, s); html += `<circle class="hole" cx="${x}" cy="${y}" r="3.4"/>`; }
      for (const b of [false, true]) { const [x, y] = holeXY(lane, 0, b); html += `<circle class="hole" cx="${x}" cy="${y}" r="3.4"/>`; }
    }
    const [fx, fy] = holeXY(0, t);
    html += `<circle class="finish" cx="${fx}" cy="${fy}" r="11"/><g transform="translate(${fx - 7} ${fy - 7}) scale(.58)" class="finish-ico"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/></g>`;
    for (let lane = 0; lane < LANES; lane++) {
      html += `<circle id="pegB${lane}" class="peg peg-back" r="5" fill="${sideMain(lane)}" stroke="${sideEdge(lane)}" stroke-width="1.6"/>`;
      html += `<circle id="pegF${lane}" class="peg" r="6.2" fill="${sideMain(lane)}" stroke="${sideEdge(lane)}" stroke-width="2"/>`;
    }
    svg.innerHTML = html;
    for (let lane = 0; lane < LANES; lane++) { placePeg(lane, 'F', pegShown[lane].front); placePeg(lane, 'B', pegShown[lane].back, true); }
  }
  function placePeg(lane, which, s, isBack) {
    const p = root && root.querySelector(`#peg${which}${lane}`);
    if (!p) return;
    const lo = Math.floor(s), hi = Math.ceil(s), f = s - lo;
    const [x1, y1] = holeXY(lane, lo, isBack && lo === 0);
    const [x2, y2] = holeXY(lane, hi, isBack && hi === 0);
    const lift = Math.sin(f * Math.PI) * 7;
    p.setAttribute('cx', x1 + (x2 - x1) * f);
    p.setAttribute('cy', y1 + (y2 - y1) * f - lift);
  }
  function updatePegs(scores, backs) {
    for (let lane = 0; lane < LANES; lane++) {
      const to = scores[lane] || 0;
      const shown = pegShown[lane];
      if ((backs[lane] || 0) !== shown.back && to === shown.front) { shown.back = backs[lane] || 0; placePeg(lane, 'B', shown.back, true); }
      if (to === shown.front) continue;
      cancelAnimationFrame(pegAnim[lane]);
      if (to < shown.front || C.reduced()) {
        shown.front = to; shown.back = backs[lane] || 0;
        placePeg(lane, 'F', to); placePeg(lane, 'B', shown.back, true);
        continue;
      }
      const from = shown.front;
      shown.back = backs[lane] || 0;
      placePeg(lane, 'B', shown.back, true);
      const dist = to - from;
      const dur = Math.min(1400, 180 + dist * 80);
      const t0 = performance.now();
      let lastHole = from;
      const peg = root.querySelector(`#pegF${lane}`);
      if (peg) peg.classList.add('moving');
      const step = (now) => {
        const p = Math.min(1, (now - t0) / dur);
        const e = 1 - Math.pow(1 - p, 2);
        const s = from + dist * e;
        placePeg(lane, 'F', s);
        if (Math.floor(s) !== lastHole) { lastHole = Math.floor(s); C.sound.play('peg'); }
        if (p < 1) pegAnim[lane] = requestAnimationFrame(step);
        else if (peg) peg.classList.remove('moving');
      };
      shown.front = to;
      pegAnim[lane] = requestAnimationFrame(step);
    }
  }

  // ---------------------------------------------------------------- cartes
  const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };
  const CROWN = '<svg viewBox="0 0 24 24" class="fig-ico"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/><path d="M5 19h14"/></svg>';
  const SWORD = '<svg viewBox="0 0 24 24" class="fig-ico"><path d="M14.5 3H21v6.5L10 20.5 3.5 14z"/><path d="m6 17-3 3M8 15l1 1"/></svg>';
  function frontHTML(c) {
    const red = c.s === 'H' || c.s === 'D';
    const rk = RANK[c.r] || String(c.r);
    const sym = SUIT[c.s];
    const mid = c.r >= 11
      ? `<div class="fig">${c.r === 11 ? SWORD : CROWN}<b>${rk}</b><small>${sym}</small></div>`
      : `<div class="pip">${sym}</div>`;
    return `<div class="face front ${red ? 'red' : 'black'}"><div class="crn"><span class="rk">${rk}</span><span class="st">${sym}</span></div>${mid}</div>`;
  }
  // Petite carte figée, pour le bilan.
  const miniCard = (c) => { const red = c.s === 'H' || c.s === 'D'; return `<span class="mini ${red ? 'red' : ''}"><b>${RANK[c.r] || c.r}</b>${SUIT[c.s]}</span>`; };

  function makeCard(uid) {
    const e = el('<div class="pcard down"><div class="inner"><div class="face back"></div></div></div>');
    e.dataset.uid = uid;
    e.addEventListener('click', () => onCardClick(uid));
    q('.card-layer').append(e);
    cardEls.set(uid, e);
    return e;
  }
  function setKnown(e, c) {
    if (!c.r || e.dataset.known) return;
    e.dataset.known = '1';
    e.querySelector('.inner').insertAdjacentHTML('afterbegin', frontHTML(c));
  }

  function geometry() {
    const t = q('.table');
    const W = t.clientWidth, H = t.clientHeight;
    const many = n > 2;
    // Sur téléphone (table étroite), les cartes prennent plus de largeur et se chevauchent davantage.
    const narrow = W < 600;
    const ch = Math.round(Math.max(70, Math.min(150, H * (many ? 0.2 : 0.21), W * (narrow ? (many ? 0.22 : 0.26) : (many ? 0.1 : 0.115)))));
    const cw = Math.round(ch * 0.71);
    t.style.setProperty('--cw', cw + 'px');
    t.style.setProperty('--ch', ch + 'px');
    const pad = 10;
    const os = many ? 0.58 : 1;
    const yTop = pad + 8;
    const yMe = H - ch - pad - 8;
    const topBottom = yTop + ch * os + (many ? (W < 680 ? 84 : 50) : 0);
    const yMid = Math.round((topBottom + yMe) / 2 - ch / 2);
    // Sur téléphone, la colonne de droite (nom, avatar, score) fait environ 96 px : la main se centre sur le reste.
    const cx = narrow ? Math.round((W - 96) / 2) : Math.round(W / 2 - Math.min(70, W * 0.05));
    // Places des adversaires, de gauche à droite dans l'ordre du jeu.
    const k = n - 1;
    const margin = W * 0.04;
    const slots = [];
    for (let i = 0; i < k; i++) slots.push(many ? Math.round(margin + (W - 2 * margin) * (i + 0.5) / k) : cx);
    const slotW = many ? (W - 2 * margin) / k : W;
    return {
      W, H, cw, ch, cx, os, many, slots, slotW, yTop, yMe, yMid,
      dx: Math.max(18, Math.round(W * 0.04)),
      cribX: Math.round(W - cw * 1.9 - Math.max(24, W * 0.04)),
      sp: Math.round(cw * (narrow ? 0.56 : 0.76)),
    };
  }

  function computeLayout(st, g) {
    const L = [];
    const me = mySeat;
    // x, y : coin haut gauche visible ; s : échelle de la carte.
    const add = (c, x, y, o = {}) => {
      const s = o.s || 1;
      L.push({ c, x: x - g.cw * (1 - s) / 2, y: y - g.ch * (1 - s) / 2, s, rot: o.rot || 0, z: o.z || 1, up: !!c.r && o.up !== false, back: o.back || NEUTRAL_BACK, cls: o.cls || '', hc: o.hc, oc: o.oc });
    };
    const rowX = (cnt, i, sp, center, w = g.cw) => center - ((cnt - 1) * sp + w) / 2 + i * sp;
    const ph = st.phase;
    if (ph === 'waiting') return L;

    if (ph === 'cutdeal' && st.cut) {
      const gap = g.cw + 24;
      st.cut.forEach((c, p) => add(c, rowX(n, rel(p), gap, g.cx), g.yMid, { z: 300, back: main(p), oc: main(p), cls: 'owned' }));
      return L;
    }
    const counting = ph === 'count' && st.count;
    const centerUids = new Set(counting ? st.count.uids : []);
    const hl = new Set(counting && st.count.combo ? st.count.combo.uids : []);
    const hlColor = counting ? main(st.count.owner) : null;
    const isHL = (uid) => hl.has(uid) || transientHL.has(uid);
    const hcOf = (uid) => (hl.has(uid) ? hlColor : transientColor);

    const playing = ph === 'play' && st.play;
    const myTurn = playing && st.play.turn === me && !pending;
    const canPlay = new Set(myTurn ? st.play.canPlay : []);
    const discarding = ph === 'discard' && !st.discarded[me];
    const hands = st.hands.map((h) => h.filter((c) => !centerUids.has(c.uid)));

    // Distribution : une carte à chacun, en partant de la gauche du donneur.
    const order = Array.from({ length: n }, (_, k) => (st.dealer + 1 + k) % n);
    const maxLen = Math.max(...hands.map((h) => h.length));
    for (let i = 0; i < maxLen; i++) {
      for (const p of order) {
        const c = hands[p][i];
        if (!c) continue;
        const hcls = isHL(c.uid) ? 'hl' : '';
        if (p === me) {
          let cls = '';
          let y = g.yMe;
          if (discarding) { cls = 'selectable'; if (selected.has(c.uid)) { cls += ' sel'; y -= 22; } }
          if (myTurn) cls = canPlay.has(c.uid) ? 'playable' : 'dim';
          add(c, rowX(hands[p].length, i, g.sp, g.cx), y, { z: 100 + i, back: main(p), cls: `${cls} ${hcls}`, hc: hcOf(c.uid) });
        } else {
          const r = rel(p) - 1;
          const w = g.cw * g.os;
          const sp = Math.min(g.sp * g.os, (g.slotW - w - 16) / Math.max(1, hands[p].length - 1));
          add(c, rowX(hands[p].length, i, sp, g.slots[r], w), g.yTop, { s: g.os, z: 100 + i, back: main(p), cls: hcls, hc: hcOf(c.uid) });
        }
      }
    }

    const cribInCenter = counting && st.count.kind === 'crib';
    if (!cribInCenter) {
      const rev = st.crib.some((c) => c.r);
      st.crib.forEach((c, i) => {
        const off = rev ? g.cw * 0.3 : 7;
        add(c, g.cribX + i * off, g.yMid + (rev ? 0 : Math.abs(i - 1.5) * 3), { z: 150 + i, rot: rev ? 0 : (i - 1.5) * 7, back: main(st.dealer) });
      });
    }
    if (st.starter) add(st.starter, g.dx - 9, g.yMid - 9, { z: 120, cls: isHL(st.starter.uid) ? 'hl starter' : 'starter', hc: hcOf(st.starter.uid) });

    if (st.play) {
      const seq = st.play.seq;
      const sp = Math.round(g.cw * (n > 2 ? 0.36 : 0.42));
      seq.forEach((x, i) => {
        add(x.card, rowX(seq.length, i, sp, g.cx), g.yMid + (x.p === me ? 10 : -10), {
          z: 200 + i, rot: (hash(x.card.uid) % 7) - 3, cls: `owned ${isHL(x.card.uid) ? 'hl' : ''} ${landed.has(x.card.uid) ? '' : 'land'}`, hc: hcOf(x.card.uid), oc: main(x.p),
        });
      });
      st.play.old.forEach((cards, p) => {
        cards.forEach((c, i) => {
          if (p === me) add(c, g.dx - 10 + i * Math.round(g.cw * 0.24), g.yMe + 6, { z: 50 + i, rot: -4 + (i % 3) * 2, back: main(p) });
          else if (!g.many) add(c, g.dx - 10 + i * Math.round(g.cw * 0.24), g.yTop - 6, { z: 50 + i, rot: -4 + (i % 3) * 2, back: main(p) });
          else add(c, g.slots[rel(p) - 1] - g.cw * g.os / 2 + i * 6, g.yTop - 10, { s: g.os, z: 50 + i, rot: -6 + i * 3, back: main(p) });
        });
      });
    }

    if (counting) {
      const cards = st.count.kind === 'crib' ? st.crib : st.hands[st.count.owner];
      const sp = Math.round(g.cw * 0.86);
      cards.forEach((c, i) => {
        const on = hl.has(c.uid);
        add(c, rowX(cards.length, i, sp, g.cx), g.yMid - (on ? 22 : 0), { z: 250 + i, cls: on ? 'hl' : '', hc: hlColor, back: main(st.count.kind === 'crib' ? st.dealer : st.count.owner) });
      });
    }
    return L;
  }

  // ---------------------------------------------------------------- joueurs
  function buildSeats() {
    const box = q('.seats');
    box.innerHTML = '';
    for (let s = 0; s < n; s++) {
      const r = rel(s);
      const cls = r === 0 ? 'p-me' : n === 2 ? 'p-opp' : 'p-chip';
      box.append(el(`<div class="pinfo ${cls}" data-seat="${s}">
        <div class="pname"><span class="dealer-badge" title="Donneur">${icon('crown', 'sm')}</span><span class="dot"></span><span class="nm"></span><span class="me-tag" hidden>(toi)</span></div>
        <div class="prow"><span class="av"></span><span class="pscore">0</span></div>
        <div class="bubble"></div></div>`));
    }
  }
  const seatBox = (s) => root && root.querySelector(`.pinfo[data-seat="${s}"]`);

  function renderSeats(st, g) {
    const P = st.players || [];
    for (let s = 0; s < n; s++) {
      const box = seatBox(s);
      if (!box) continue;
      const pl = P[s];
      const r = rel(s);
      box.style.setProperty('--pc', main(s));
      box.querySelector('.nm').textContent = pl ? pl.name : 'Libre';
      box.querySelector('.me-tag').hidden = !(pl && r === 0);
      box.querySelector('.dot').classList.toggle('off', !(pl && pl.connected));
      const av = box.querySelector('.av');
      const avKey = pl ? `${pl.icon}|${pl.color}` : '-';
      if (av.dataset.k !== avKey) { av.dataset.k = avKey; av.innerHTML = C.avatar(pl || null, r === 0 || n === 2 ? 'lg' : ''); }
      const sc = box.querySelector('.pscore');
      const v = String(st.scores[sideOf(s)] || 0);
      if (sc.textContent !== v) { sc.textContent = v; sc.classList.remove('bump'); void sc.offsetWidth; sc.classList.add('bump'); }
      box.classList.toggle('dealer', st.phase !== 'waiting' && st.phase !== 'cutdeal' && st.dealer === s);
      box.classList.toggle('turn', !!(st.play && st.play.turn === s));
      box.classList.toggle('empty', !pl);
      if (box.classList.contains('p-chip')) {
        box.style.left = g.slots[r - 1] + 'px';
        box.style.top = Math.round(g.yTop + g.ch * g.os + 8) + 'px';
      }
    }
  }

  // Gain de points : un « +N » s'envole au-dessus du score de chaque joueur du camp.
  function floatGain(side, pts) {
    if (!root || C.reduced()) return;
    for (let s = 0; s < n; s++) {
      if (sideOf(s) !== side) continue;
      const box = seatBox(s);
      if (!box) continue;
      const f = el(`<span class="gain-float">+${pts}</span>`);
      box.querySelector('.prow').append(f);
      setTimeout(() => f.remove(), 1300);
    }
  }

  // ---------------------------------------------------------------- rendu
  function render() {
    if (!S || !root) return;
    const g = geometry();
    const st = S;
    const me = mySeat;

    // Décor : crib à la couleur du donneur, paquet
    const cz = q('.z-crib');
    Object.assign(cz.style, { left: g.cribX - 14 + 'px', top: g.yMid - 16 + 'px', width: g.cw * 1.9 + 24 + 'px', height: g.ch + 32 + 'px' });
    const showCrib = ['discard', 'play', 'count', 'roundover', 'gameover'].includes(st.phase) && st.dealer != null;
    cz.style.opacity = showCrib ? 1 : 0;
    cz.style.borderColor = showCrib ? main(st.dealer) : '';
    cz.style.setProperty('--pc', main(st.dealer));
    const tok = q('.crib-token');
    tok.style.background = main(st.dealer);
    tok.style.boxShadow = `0 4px 0 ${edge(st.dealer)}`;
    tok.style.opacity = showCrib && st.crib.length && !st.crib.some((c) => c.r) ? 1 : 0;
    const deck = q('.deck');
    Object.assign(deck.style, { left: g.dx + 'px', top: g.yMid + 'px' });
    deck.style.opacity = st.phase === 'waiting' ? 0 : 1;

    renderSeats(st, g);

    // Cartes
    const L = computeLayout(st, g);
    const seen = new Set(L.map((e) => e.c.uid));
    let dying = 0;
    for (const [uid, e] of cardEls) {
      if (seen.has(uid) || e.dataset.dying) continue;
      dying++;
      e.dataset.dying = '1';
      e.style.setProperty('--d', '0ms');
      e.classList.add('down');
      e.style.transform = `translate(${g.dx}px, ${g.yMid}px)`;
      e.style.opacity = '0';
      e.style.zIndex = 5;
      landed.delete(uid);
      setTimeout(() => { e.remove(); if (cardEls.get(uid) === e) cardEls.delete(uid); }, 650);
    }
    let fresh = 0;
    let moved = false;
    for (const it of L) {
      let e = cardEls.get(it.c.uid);
      if (!e) {
        e = makeCard(it.c.uid);
        e.style.transition = 'none';
        e.style.transform = `translate(${g.dx}px, ${g.yMid}px)`;
        void e.offsetWidth;
        e.style.transition = '';
        const d = (dying ? 350 : 0) + fresh * (n > 2 ? 60 : 75);
        fresh++;
        e.style.setProperty('--d', d + 'ms');
        setTimeout(() => { e.style.setProperty('--d', '0ms'); C.sound.play('deal'); }, d + 40);
      }
      const wasDown = e.classList.contains('down');
      setKnown(e, it.c);
      const tf = `translate(${Math.round(it.x)}px, ${Math.round(it.y)}px) rotate(${it.rot}deg)${it.s !== 1 ? ` scale(${it.s})` : ''}`;
      if (e.style.transform !== tf) { if (e.dataset.placed) moved = true; e.style.transform = tf; }
      e.dataset.placed = '1';
      e.style.zIndex = it.z;
      e.classList.toggle('down', !it.up);
      if (wasDown && it.up && e.dataset.placed && !fresh) C.sound.play('flip');
      e.style.setProperty('--bk', it.back);
      if (it.hc) e.style.setProperty('--hc', it.hc);
      if (it.oc) e.style.setProperty('--oc', it.oc);
      e.classList.remove('playable', 'dim', 'selectable', 'sel', 'hl', 'owned', 'land', 'starter');
      if (it.cls) it.cls.split(' ').filter(Boolean).forEach((c) => e.classList.add(c));
      if (it.cls.includes('land')) landed.add(it.c.uid);
    }
    if (moved && !fresh && !quiet) C.sound.play('card');

    // Étapes
    let idx = -1;
    if (st.phase === 'discard') idx = 0;
    else if (st.phase === 'play') idx = 1;
    else if (st.phase === 'count') idx = st.count && st.count.kind === 'crib' ? 3 : 2;
    else if (st.phase === 'roundover' || (st.phase === 'gameover' && st.count)) idx = 4;
    $$('.ph', root).forEach((p, i) => { p.classList.toggle('cur', i === idx); p.classList.toggle('done', i < idx); });
    q('.ph-fill').style.width = (idx <= 0 ? 0 : Math.min(3, idx) / 3 * 100) + '%';

    // Total en cours, titre du compte
    const pill = q('.count-pill');
    if (st.play && st.play.seq.length) {
      pill.innerHTML = `Total <b>${st.play.count}</b>`;
      pill.style.left = g.cx + 'px'; pill.style.top = g.yMid - 56 + 'px';
      pill.classList.add('show');
      pill.classList.toggle('hot', st.play.count === 15 || st.play.count === 31);
    } else pill.classList.remove('show');
    const title = q('.stage-title');
    if (st.phase === 'count' && st.count) {
      const what = st.count.kind === 'crib' ? 'Crib' : 'Main';
      title.innerHTML = `${what} de <span style="color:${main(st.count.owner)}">${esc(nameOf(st.count.owner))}</span> : ${st.count.running} pt${st.count.running > 1 ? 's' : ''}`;
      title.style.left = g.cx + 'px'; title.style.top = g.yMid - 56 + 'px';
      title.classList.add('show');
    } else title.classList.remove('show');

    // Statut et bouton d'action
    let status = '';
    const btn = q('.action');
    let showBtn = false;
    const others = (pred) => list(Array.from({ length: n }, (_, s) => s).filter((s) => s !== me && pred(s)).map(nameOf));
    if (st.phase === 'cutdeal' && st.cut) {
      status = `Coupe pour la donne : la plus basse distribue. ${st.dealer === me ? 'Tu distribues.' : `${nameOf(st.dealer)} distribue.`}`;
    } else if (st.phase === 'discard') {
      const k = st.discardCount || 2;
      if (!st.discarded[me]) {
        const what = k === 1 ? '1 carte' : `${k} cartes`;
        status = st.dealer === me ? `Choisis ${what} pour ton crib` : `Choisis ${what} pour le crib de ${nameOf(st.dealer)}`;
        showBtn = true;
        const left = k - selected.size;
        btn.innerHTML = left === 0 ? `${icon('check', 'sm')}Mettre dans le crib` : `Encore ${left} carte${left > 1 ? 's' : ''}`;
        btn.disabled = left !== 0 || pending;
        btn.dataset.act = 'discard';
      } else {
        const waiting = others((s) => !st.discarded[s]);
        status = waiting ? `On attend ${waiting}…` : '';
      }
    } else if (st.phase === 'play' && st.play) {
      if (st.play.turn === me) status = 'À toi de jouer';
      else if (st.play.turn != null) status = `${nameOf(st.play.turn)} joue…`;
    } else if (st.phase === 'roundover') {
      if (!st.ready[me]) {
        showBtn = true;
        btn.innerHTML = `${icon('play', 'sm')}Manche suivante${autoLeft != null ? ` (${autoLeft})` : ''}`;
        btn.disabled = pending;
        btn.dataset.act = 'ready';
        armAutoNext();
        const t = st.count ? st.count.totals : [];
        status = t.map((x) => `${x.kind === 'crib' ? 'Crib' : 'Main'} de ${nameOf(x.owner)} : ${x.total}`).join(', ');
      } else status = `On attend ${others((s) => !st.ready[s])}…`;
    }
    btn.hidden = !showBtn;
    const stEl = q('.status');
    stEl.textContent = status;
    stEl.style.top = g.yMid + g.ch + 10 + 'px';
    const slot = q('.action-slot');
    slot.style.left = g.cx + 'px';
    slot.style.top = g.yMid + g.ch / 2 - 24 + 'px';

    renderWait(st);
    q('.room-chip').textContent = st.phase === 'waiting' ? `Jusqu'à 4 joueurs, ${st.target} pts` : `${n} joueurs, ${st.target} pts`;
  }

  // Réglage « manche suivante automatique » : compte à rebours sur le bouton.
  let autoLeft = null;
  let autoTimer = null;
  function armAutoNext() {
    if (autoTimer || !C.pref('autoNext')) return;
    autoLeft = 5;
    autoTimer = setInterval(() => {
      if (!root || !S || S.phase !== 'roundover' || S.ready[mySeat]) { stopAutoNext(); return; }
      autoLeft--;
      if (autoLeft <= 0) { stopAutoNext(); onAction(); return; }
      render();
    }, 1000);
  }
  function stopAutoNext() { clearInterval(autoTimer); autoTimer = null; autoLeft = null; }

  // ---------------------------------------------------------------- attente des joueurs
  function renderWait(st) {
    const wait = st.phase === 'waiting';
    q('.wait-box').hidden = !wait;
    if (!wait) return;
    const P = st.players || [];
    const count = P.filter(Boolean).length;
    const host = P.find((p) => p && p.key === st.host);
    const isHost = st.host === C.state.me.key;
    q('.wait-title').textContent = count < 2 ? 'On attend d\'autres joueurs' : `${count} joueurs à table`;
    q('.wait-hint').textContent = count < 2
      ? 'Ta table est visible dans les parties en attente, et tu peux inviter un joueur connecté. Tu pourras lancer dès le 2e joueur.'
      : isHost
        ? (count < 4 ? 'Lance quand tout le monde est là. À 4, la partie démarre toute seule.' : '')
        : `${host ? host.name : 'L\'hôte'} lance la partie quand la table est prête.`;
    const startBtn = q('[data-start]');
    startBtn.hidden = !isHost || count < 2;
    startBtn.innerHTML = `${icon('play', 'sm')}Lancer à ${count} joueurs`;
    q('[data-invite]').hidden = count >= 4;
    const seats = q('.wait-seats');
    const key = P.map((p) => (p ? p.key + p.connected : '-')).join('|');
    if (seats.dataset.k !== key) {
      seats.dataset.k = key;
      seats.innerHTML = P.map((p, s) => `<div class="wseat ${p ? 'on' : ''}" style="--pc:${main(s)}">
        ${p ? C.avatar(p) : `<span class="wseat-empty">${icon('plus', 'sm')}</span>`}
        <small>${p ? esc(p.name) : `Place ${s + 1}`}</small>${teams ? `<i>Équipe ${s % 2 + 1}</i>` : ''}</div>`).join('');
    }
  }

  function onCardClick(uid) {
    if (!S || pending) return;
    const me = mySeat;
    const k = S.discardCount || 2;
    if (S.phase === 'discard' && !S.discarded[me] && S.hands[me].some((c) => c.uid === uid)) {
      if (selected.has(uid)) selected.delete(uid);
      else { if (selected.size >= k) selected.delete([...selected][0]); selected.add(uid); }
      C.sound.play('click');
      render();
    } else if (S.phase === 'play' && S.play && S.play.turn === me && S.play.canPlay.includes(uid)) {
      pending = true;
      C.sound.play('place');
      render();
      act({ type: 'play', uid });
    } else if (S.phase === 'play' && S.play && S.play.turn === me && S.hands[me].some((c) => c.uid === uid)) {
      C.sound.play('error');
      C.toast(`Cette carte dépasserait 31 (total actuel : ${S.play.count}).`, { kind: 'error' });
    }
  }

  function onAction() {
    const btn = q('.action');
    if (btn.disabled || pending) return;
    if (btn.dataset.act === 'discard' && selected.size === (S.discardCount || 2)) {
      pending = true;
      const uids = [...selected];
      selected.clear();
      C.sound.play('place');
      render();
      act({ type: 'discard', uids });
    } else if (btn.dataset.act === 'ready') {
      pending = true;
      render();
      act({ type: 'ready' });
    }
  }

  // ---------------------------------------------------------------- annonces
  function popupText(e) {
    const name = nameOf(e.p);
    if (e.label === 'Donneur') return [`${name} distribue`, ''];
    if (e.label === 'Go !') return ['Go !', name];
    if (e.label === 'Total') return [`Total : ${e.pts}`, name];
    if (e.label === 'Aucun point') return ['Aucun point', name];
    return [e.label, `+${e.pts}`];
  }
  function soundFor(e) {
    if (e.label === 'Go !') return 'go';
    if (e.label === 'Donneur') return 'shuffle';
    if (e.info || !e.pts) return e.label === 'Aucun point' ? 'none' : null;
    if (e.label === 'Trente-et-un') return 'thirtyone';
    if (e.label === 'Quinze') return 'fifteen';
    if (e.pts >= 6) return 'combo';
    return 'ok';
  }
  function nextPop() {
    if (!root || !popQueue.length) { popBusy = false; return; }
    popBusy = true;
    const e = popQueue.shift();
    const [a, b] = popupText(e);
    const pop = q('.popup');
    pop.style.setProperty('--pc', main(e.p));
    pop.querySelector('.pop-label').textContent = a;
    const pts = pop.querySelector('.pop-pts');
    pts.textContent = b;
    pts.classList.toggle('gain', !e.info && e.pts > 0);
    pop.classList.toggle('big', !e.info && e.pts >= 6);
    pop.classList.remove('show'); void pop.offsetWidth; pop.classList.add('show');
    const snd = soundFor(e);
    if (snd) C.sound.play(snd);
    if (!e.info && e.pts > 0) floatGain(sideOf(e.p), e.pts);
    if (e.uids && e.uids.length && S && S.phase !== 'count') {
      transientHL = new Set(e.uids); transientColor = main(e.p); render();
    }
    const dur = popQueue.length > 2 ? 750 : 1150;
    setTimeout(() => {
      if (!root) return;
      pop.classList.remove('show');
      if (transientHL.size) { transientHL = new Set(); render(); }
      setTimeout(nextPop, 160);
    }, dur);
  }
  function handleEvents(evts) {
    if (!evts) return;
    const maxId = evts.length ? evts[evts.length - 1].id : 0;
    if (lastEvt < 0 || maxId < lastEvt) { lastEvt = maxId; return; } // à l'arrivée, on ne rejoue pas l'historique
    for (const e of evts) if (e.id > lastEvt) { popQueue.push(e); lastEvt = e.id; }
    if (!popBusy) nextPop();
  }

  function showBubble(seat, text) {
    if (!root) return;
    const box = seatBox(seat);
    if (!box) return;
    const b = box.querySelector('.bubble');
    b.textContent = text;
    b.classList.add('show');
    clearTimeout(bubbleTimers[seat]);
    bubbleTimers[seat] = setTimeout(() => b.classList.remove('show'), 5000);
  }

  // ---------------------------------------------------------------- bilan de fin de partie
  const fmtDuration = (ms) => { const m = Math.max(1, Math.round((ms || 0) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };

  function confetti() {
    const box = q('.confetti');
    box.innerHTML = '';
    if (C.reduced()) return;
    const cols = [...sideCol.map((c) => c.main), '#f5b82e', '#eef1f4'];
    for (let i = 0; i < 60; i++) {
      const p = el('<i></i>');
      p.style.left = Math.random() * 100 + '%';
      p.style.background = cols[i % cols.length];
      p.style.setProperty('--x', (Math.random() * 160 - 80) + 'px');
      p.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
      p.style.animationDelay = Math.random() * 0.6 + 's';
      p.style.animationDuration = 1.8 + Math.random() * 1.4 + 's';
      box.append(p);
    }
  }

  function renderEnd(st) {
    const veil = q('.end-veil');
    if (st.phase !== 'gameover') {
      clearTimeout(endTimer); endTimer = null;
      veil.hidden = true;
      return;
    }
    const P = st.players || [];
    const mySide = sideOf(mySeat);
    const win = st.winner === mySide;
    const t = q('.end-title');
    t.textContent = win ? (teams ? 'Ton équipe gagne !' : 'Victoire !') : (teams ? 'L\'équipe adverse gagne' : 'Perdu…');
    t.style.color = sideMain(st.winner);
    const membersOf = (side) => Array.from({ length: n }, (_, s) => s).filter((s) => sideOf(s) === side);
    const sideName = (side) => list(membersOf(side).map(nameOf));
    const worst = Math.max(...st.skunks);
    q('.end-sub').textContent = worst === 2 ? 'Double skunk ! Ça pique.' : worst === 1 ? 'Skunk ! L\'écart est énorme.' : `${sideName(st.winner)} ${membersOf(st.winner).length > 1 ? 'atteignent' : 'atteint'} ${st.target} points.`;

    const order = Array.from({ length: sides }, (_, i) => i).sort((a, b) => st.scores[b] - st.scores[a]);
    q('.end-rank').innerHTML = order.map((side, i) => `<div class="rank-row ${side === st.winner ? 'win' : ''} ${side === mySide ? 'mine' : ''}" style="--pc:${sideMain(side)};animation-delay:${i * 80}ms">
      <span class="rank-n">${side === st.winner ? icon('trophy', 'sm') : i + 1}</span>
      <span class="rank-av">${membersOf(side).map((s) => C.avatar(P[s])).join('')}</span>
      <span class="rank-name">${esc(sideName(side))}${st.skunks[side] ? `<em>${st.skunks[side] === 2 ? 'Double skunk' : 'Skunk'}</em>` : ''}</span>
      <b>${st.scores[side]}</b></div>`).join('');

    if (st.stats) {
      const rows = Array.from({ length: n }, (_, s) => s);
      q('.end-stats').innerHTML = `<table><thead><tr><th></th><th>Jeu</th><th>Mains</th><th>Crib</th><th>Meilleure main</th></tr></thead><tbody>
        ${rows.map((s) => { const x = st.stats[s]; return `<tr class="${s === mySeat ? 'me' : ''}"><td><span class="sw" style="background:${main(s)}"></span>${esc(nameOf(s))}</td><td>${x.peg}</td><td>${x.hand}</td><td>${x.crib}</td><td>${x.best}</td></tr>`; }).join('')}
      </tbody></table>`;
      const best = rows.reduce((b, s) => (st.stats[s].best > st.stats[b].best ? s : b), 0);
      const bs = st.stats[best];
      q('.end-best').innerHTML = bs.best ? `<span class="micro">Plus belle main</span><div class="best-line"><span>${esc(nameOf(best))}, <b>${bs.best} pts</b></span><span class="minis">${bs.bestCards.map(miniCard).join('')}</span></div>` : '';
      q('.end-meta').textContent = `${st.rounds} manche${st.rounds > 1 ? 's' : ''}, ${fmtDuration(st.duration)}`;
    }
    q('[data-rematch]').hidden = !!st.ready[mySeat];
    const notReady = Array.from({ length: n }, (_, s) => s).filter((s) => s !== mySeat && !st.ready[s]).map(nameOf);
    const readyOthers = Array.from({ length: n }, (_, s) => s).filter((s) => s !== mySeat && st.ready[s]).map(nameOf);
    q('.end-wait').textContent = st.ready[mySeat] ? `On attend ${list(notReady)}…` : readyOthers.length ? `${list(readyOthers)} ${readyOthers.length > 1 ? 'veulent' : 'veut'} une revanche !` : '';
    if (veil.hidden && !endTimer) {
      endTimer = setTimeout(() => {
        endTimer = null;
        if (S && S.phase === 'gameover' && root) {
          veil.hidden = false;
          const won = S.winner === sideOf(mySeat);
          C.sound.play(won ? 'win' : 'lose');
          if (won) confetti(); else q('.confetti').innerHTML = '';
        }
      }, 2200);
    }
  }

  // ---------------------------------------------------------------- état reçu
  function onState(st) {
    C.state.game = st;
    if (!root) return;
    if (!st) { C.state.room = null; C.go('#/'); return; }
    pending = false;
    const prev = S;
    S = st;
    mySeat = st.you;
    n = st.n || (st.players ? st.players.length : 2);
    teams = !!st.teams;
    sides = teams ? 2 : n;
    C.state.room = st.room;
    sideCol = computeColors(st.players);
    const key = `${st.target}|${sides}|${sideCol.map((c) => c.main).join()}`;
    if (key !== boardKey) { boardKey = key; buildBoard(st.target); }
    const sk = `${n}|${mySeat}`;
    if (sk !== seatKey) { seatKey = sk; buildSeats(); }
    if (st.phase !== 'discard' || st.discarded[mySeat]) selected.clear();
    for (const u of [...selected]) if (!st.hands || !st.hands[mySeat] || !st.hands[mySeat].some((c) => c.uid === u)) selected.delete(u);
    if (prev && prev.phase === 'gameover' && st.phase !== 'gameover') popQueue.length = 0;
    // Petits signaux sonores : nouvelle donne, à toi de jouer.
    if (prev && st.phase === 'discard' && prev.phase !== 'discard') { C.sound.play('shuffle'); shuffleDeck(); }
    if (st.play && st.play.turn === mySeat && !(prev && prev.play && prev.play.turn === mySeat)) C.sound.play('turn');
    if (prev && prev.phase === 'waiting' && st.phase !== 'waiting') C.sound.play('invite');
    handleEvents(st.events);
    render();
    updatePegs(st.scores, st.backs);
    renderEnd(st);
  }

  function shuffleDeck() {
    const d = q('.deck');
    d.classList.remove('shuffle'); void d.offsetWidth; d.classList.add('shuffle');
  }

  // ---------------------------------------------------------------- écran
  // La table change de taille après l'arrivée sur l'écran (planche, polices, barre du haut) :
  // on recalcule la taille des cartes à chaque changement, pas seulement quand la fenêtre bouge.
  let resizeFrame = 0;
  let tableObserver = null;
  let quiet = false; // pas de bruit de carte quand seule la taille change
  const onResize = () => { cancelAnimationFrame(resizeFrame); resizeFrame = requestAnimationFrame(() => { if (root && S) { quiet = true; render(); quiet = false; } }); };
  const screen = {
    mount(view) {
      if (!C.state.room && !C.state.game) { C.go('#/'); return; }
      root = el(TEMPLATE);
      view.append(root);
      S = null; lastEvt = -1; selected = new Set(); pending = false; boardKey = ''; seatKey = '';
      cardEls.clear(); landed.clear(); popQueue.length = 0; popBusy = false;
      pegShown.forEach((p) => { p.front = 0; p.back = 0; });

      q('[data-leave]').onclick = leave;
      q('[data-rules]').onclick = () => C.showRules();
      q('.action').onclick = onAction;
      q('[data-invite]').onclick = () => C.pickInvite();
      q('[data-start]').onclick = async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        try { await C.api('POST', 'api/room/start'); C.sound.play('ok'); } catch (ex) { C.toast(ex.message, { kind: 'error' }); }
        b.disabled = false;
      };
      q('[data-home]').onclick = leave;
      q('[data-rematch]').onclick = () => { C.sound.play('click'); act({ type: 'ready' }); };
      q('.chatbar').onsubmit = (e) => {
        e.preventDefault();
        const inp = q('.chat-in');
        const t = inp.value.trim();
        if (t) C.api('POST', 'api/room/chat', { text: t }).catch((ex) => C.toast(ex.message, { kind: 'error' }));
        inp.value = '';
      };
      window.addEventListener('resize', onResize);
      if ('ResizeObserver' in window) { tableObserver = new ResizeObserver(onResize); tableObserver.observe(q('.table')); }
      if (C.state.game) onState(C.state.game);
    },
    unmount() {
      stopAutoNext();
      window.removeEventListener('resize', onResize);
      if (tableObserver) { tableObserver.disconnect(); tableObserver = null; }
      cancelAnimationFrame(resizeFrame);
      clearTimeout(endTimer); endTimer = null;
      pegAnim.forEach((a) => cancelAnimationFrame(a));
      root = null;
      cardEls.clear();
    },
  };

  C.on('game', (st) => {
    const before = C.state.game;
    C.state.game = st;
    C.state.room = st ? st.room : null;
    if (root) { onState(st); return; }
    // Hors de la table : on y emmène le joueur quand sa partie démarre.
    if (st && st.phase !== 'waiting' && (!before || before.phase === 'waiting') && C.state.me) {
      C.sound.play('invite');
      C.toast('Ta partie commence !', { icon: 'play' });
      C.go('#/jeu');
    }
  });
  C.on('chat', (m) => { showBubble(m.seat, m.text); if (C.pref('chatSound') !== false) C.sound.play('pop'); });
  C.on('notice', (m) => { C.toast(m.text, { icon: m.kind === 'ok' ? 'check' : 'users' }); if (m.kind === 'ok') C.sound.play('success'); });

  C.route('#/jeu', screen);
})();
