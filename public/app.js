'use strict';
/* Cribbage : client web */
(() => {
  const $ = (s) => document.querySelector(s);
  const COLORS = ['#f6c945', '#5fd8e8'];
  const BACKS = ['#d9a521', '#2aa9be'];
  const NEUTRAL_BACK = '#3b5d6b';
  const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RANK = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
  const FIG = { 11: '⚔', 12: '♛', 13: '♚' };

  // ---------------------------------------------------------------- état
  let ws = null;
  let S = null;              // dernier état reçu
  let mySeat = 0;
  let session = JSON.parse(sessionStorage.getItem('crib.session') || 'null');
  let lastEvt = -1;
  let selected = new Set();
  let pending = false;
  let transientHL = new Set();
  let transientColor = COLORS[0];
  let overlayTimer = null;
  let target = 121;
  const cardEls = new Map();
  const pegShown = [{ front: 0, back: 0 }, { front: 0, back: 0 }];
  const pegAnim = [null, null];

  const table = $('#table');
  const layer = $('#cardLayer');

  // ---------------------------------------------------------------- son
  let audio = null;
  let muted = localStorage.getItem('crib.muted') === '1';
  function ac() {
    if (muted) return null;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      return audio;
    } catch { return null; }
  }
  function sndCard() {
    const a = ac(); if (!a) return;
    const len = 0.09, buf = a.createBuffer(1, a.sampleRate * len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    f.type = 'bandpass'; f.frequency.value = 2200; g.gain.value = 0.35;
    src.buffer = buf; src.connect(f); f.connect(g); g.connect(a.destination); src.start();
  }
  function sndPoint(n) {
    const a = ac(); if (!a) return;
    const notes = n ? [660, 880] : [440];
    notes.forEach((fr, i) => {
      const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + i * 0.09;
      o.type = 'triangle'; o.frequency.value = fr;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + 0.3);
    });
  }
  function sndPeg() {
    const a = ac(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
    o.type = 'sine'; o.frequency.value = 1500;
    g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + 0.06);
  }
  const btnSound = $('#btnSound');
  const syncSoundBtn = () => btnSound.classList.toggle('muted', muted);
  btnSound.onclick = () => { muted = !muted; localStorage.setItem('crib.muted', muted ? '1' : '0'); syncSoundBtn(); };
  syncSoundBtn();

  // ---------------------------------------------------------------- réseau
  let queue = [];
  let retry = null;
  function connect() {
    const url = new URL('ws', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.search = ''; url.hash = '';
    ws = new WebSocket(url.href);
    ws.onopen = () => {
      $('.conn-lost') && $('.conn-lost').remove();
      if (session) ws.send(JSON.stringify({ t: 'resume', room: session.room, token: session.token }));
      queue.forEach((m) => ws.send(m)); queue = [];
    };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      onMessage(m);
    };
    ws.onclose = () => {
      if (!$('.conn-lost') && !$('#game').hidden) {
        const d = document.createElement('div'); d.className = 'conn-lost'; d.textContent = 'Connexion perdue, reconnexion…'; document.body.append(d);
      }
      clearTimeout(retry);
      retry = setTimeout(connect, 1500);
    };
  }
  function send(obj) {
    const m = JSON.stringify(obj);
    if (ws && ws.readyState === 1) ws.send(m); else queue.push(m);
  }

  function onMessage(m) {
    switch (m.t) {
      case 'joined':
        session = { room: m.room, token: m.token };
        sessionStorage.setItem('crib.session', JSON.stringify(session));
        mySeat = m.seat;
        showGame();
        break;
      case 'expired':
        session = null; sessionStorage.removeItem('crib.session'); showLobby();
        break;
      case 'error':
        $('#lobbyErr').textContent = m.msg;
        break;
      case 'state':
        onState(m.s);
        break;
      case 'chat':
        showBubble(m.seat, m.text);
        break;
      case 'left':
        flashStatus('Votre adversaire a quitté la partie');
        break;
      default:
    }
  }

  // ---------------------------------------------------------------- accueil
  const inName = $('#inName');
  inName.value = localStorage.getItem('crib.name') || '';
  const params = new URLSearchParams(location.search);
  if (params.get('r')) $('#inCode').value = params.get('r').toUpperCase();
  let chosenTarget = 121;
  document.querySelectorAll('#segTarget button').forEach((b) => {
    b.onclick = () => {
      chosenTarget = Number(b.dataset.v);
      document.querySelectorAll('#segTarget button').forEach((x) => x.classList.toggle('on', x === b));
    };
  });
  function getName() {
    const n = inName.value.trim();
    if (!n) { $('#lobbyErr').textContent = 'Choisissez un pseudo.'; inName.focus(); return null; }
    localStorage.setItem('crib.name', n);
    $('#lobbyErr').textContent = '';
    return n;
  }
  $('#btnCreate').onclick = () => { const n = getName(); if (n) { ac(); send({ t: 'create', name: n, target: chosenTarget }); } };
  $('#btnJoin').onclick = () => {
    const n = getName(); if (!n) return;
    const code = $('#inCode').value.trim().toUpperCase();
    if (code.length < 4) { $('#lobbyErr').textContent = 'Entrez le code de la partie.'; return; }
    ac(); send({ t: 'join', room: code, name: n });
  };
  $('#inCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btnJoin').click(); });

  function showLobby() {
    $('#game').hidden = true; $('#lobby').hidden = false; $('#overlay').hidden = true;
    for (const el of cardEls.values()) el.remove();
    cardEls.clear(); S = null; lastEvt = -1;
  }
  function showGame() { $('#lobby').hidden = true; $('#game').hidden = false; }

  $('#btnLeave').onclick = () => {
    if (!confirm('Quitter la partie ?')) return;
    send({ t: 'leave' });
    session = null; sessionStorage.removeItem('crib.session');
    history.replaceState(null, '', location.pathname);
    showLobby();
  };
  const rules = $('#rules');
  $('#btnRules').onclick = $('#btnRulesLobby').onclick = () => { rules.hidden = false; };
  $('#btnRulesClose').onclick = () => { rules.hidden = true; };
  rules.onclick = (e) => { if (e.target === rules) rules.hidden = true; };
  $('#btnCopy').onclick = () => {
    const i = $('#shareLink'); i.select();
    (navigator.clipboard ? navigator.clipboard.writeText(i.value) : Promise.reject()).catch(() => document.execCommand('copy'));
    $('#btnCopy').textContent = 'Copié !'; setTimeout(() => { $('#btnCopy').textContent = 'Copier'; }, 1500);
  };
  $('#chatForm').onsubmit = (e) => {
    e.preventDefault();
    const t = $('#chatIn').value.trim();
    if (t) send({ t: 'chat', text: t });
    $('#chatIn').value = '';
  };

  // ---------------------------------------------------------------- planche
  const svg = $('#board');
  const B = { DX: 17, GG: 8, LANE: 13, ROWGAP: 17, TOP: 16 };
  let boardTarget = 0;
  function rowsFor(t) { return t === 61 ? 2 : 4; }
  function boardX0() { return (640 - (29 * B.DX + 5 * B.GG)) / 2 + 10; }
  function rowY(r) { return B.TOP + r * (2 * B.LANE + B.ROWGAP); }
  function holeXY(seat, s, isBack) {
    const X0 = boardX0();
    const rows = rowsFor(boardTarget);
    if (s <= 0) return [X0 - (isBack ? 44 : 28), rowY(0) + seat * B.LANE];
    if (s >= boardTarget) return [X0 - 30, rowY(rows - 1) + B.LANE / 2];
    const idx = s - 1, row = Math.floor(idx / 30);
    let col = idx % 30;
    if (row % 2) col = 29 - col;
    return [X0 + col * B.DX + Math.floor(col / 5) * B.GG, rowY(row) + seat * B.LANE];
  }
  function buildBoard(t) {
    boardTarget = t;
    const rows = rowsFor(t);
    const X0 = boardX0();
    const h = rowY(rows - 1) + B.LANE + 18;
    svg.setAttribute('viewBox', `0 0 640 ${h}`);
    let html = '';
    // couloirs teintés
    for (let r = 0; r < rows; r++) {
      for (let seat = 0; seat < 2; seat++) {
        const y = rowY(r) + seat * B.LANE;
        html += `<rect x="${X0 - 8}" y="${y - 5.5}" width="${29 * B.DX + 5 * B.GG + 16}" height="11" rx="5.5" fill="${COLORS[seat]}" opacity=".13"/>`;
      }
      for (let g = 1; g < 6; g++) {
        const x = X0 + (g * 5 - 1) * B.DX + (g - 1) * B.GG + (B.DX + B.GG) / 2;
        html += `<line class="sep" x1="${x}" y1="${rowY(r) - 8}" x2="${x}" y2="${rowY(r) + B.LANE + 8}"/>`;
      }
      // virages
      if (r < rows - 1) {
        const right = r % 2 === 0;
        const x = right ? X0 + 29 * B.DX + 5 * B.GG + 10 : X0 - 10;
        const y1 = rowY(r) + B.LANE / 2, y2 = rowY(r + 1) + B.LANE / 2, rr = (y2 - y1) / 2;
        html += `<path d="M ${x} ${y1 - 9} A ${rr + 9} ${rr + 9} 0 0 ${right ? 1 : 0} ${x} ${y2 + 9}" fill="none" stroke="#0e2a33" stroke-width="2.5" stroke-dasharray="1 7" stroke-linecap="round"/>`;
      }
    }
    for (let seat = 0; seat < 2; seat++) {
      for (let s = 1; s < t; s++) { const [x, y] = holeXY(seat, s); html += `<circle class="hole" cx="${x}" cy="${y}" r="3.6"/>`; }
      for (const b of [false, true]) { const [x, y] = holeXY(seat, 0, b); html += `<circle class="hole" cx="${x}" cy="${y}" r="3.6"/>`; }
    }
    const [fx, fy] = holeXY(0, t);
    html += `<circle cx="${fx}" cy="${fy}" r="10" fill="#0e2a33"/><text x="${fx}" y="${fy + 4}" text-anchor="middle" font-size="11" fill="#f6c945">♛</text>`;
    for (let seat = 0; seat < 2; seat++) {
      html += `<circle id="pegB${seat}" class="peg peg-back" r="5.2" fill="${COLORS[seat]}" stroke="#fff" stroke-width="1.2"/>`;
      html += `<circle id="pegF${seat}" class="peg" r="6.2" fill="${COLORS[seat]}" stroke="#fff" stroke-width="1.6"/>`;
    }
    svg.innerHTML = html;
    for (let seat = 0; seat < 2; seat++) { placePeg(seat, 'F', pegShown[seat].front); placePeg(seat, 'B', pegShown[seat].back, true); }
  }
  function placePeg(seat, which, s, isBack) {
    const el = document.getElementById(`peg${which}${seat}`);
    if (!el) return;
    const lo = Math.floor(s), hi = Math.ceil(s), f = s - lo;
    const [x1, y1] = holeXY(seat, lo, isBack && lo === 0);
    const [x2, y2] = holeXY(seat, hi, isBack && hi === 0);
    const lift = Math.sin(f * Math.PI) * 6;
    el.setAttribute('cx', x1 + (x2 - x1) * f);
    el.setAttribute('cy', y1 + (y2 - y1) * f - lift);
  }
  function updatePegs(scores, backs) {
    for (let seat = 0; seat < 2; seat++) {
      const to = scores[seat];
      const shown = pegShown[seat];
      if (backs[seat] !== shown.back && to === shown.front) { shown.back = backs[seat]; placePeg(seat, 'B', shown.back, true); }
      if (to === shown.front) continue;
      if (to < shown.front) { // nouvelle partie
        cancelAnimationFrame(pegAnim[seat]);
        shown.front = to; shown.back = backs[seat];
        placePeg(seat, 'F', to); placePeg(seat, 'B', shown.back, true);
        continue;
      }
      cancelAnimationFrame(pegAnim[seat]);
      const from = shown.front;
      shown.back = backs[seat];
      placePeg(seat, 'B', shown.back, true);
      const dist = to - from;
      const dur = Math.min(1400, 150 + dist * 70);
      const t0 = performance.now();
      let lastHole = from;
      const step = (now) => {
        const p = Math.min(1, (now - t0) / dur);
        const e = p < 1 ? 1 - Math.pow(1 - p, 2) : 1;
        const s = from + dist * e;
        placePeg(seat, 'F', s);
        if (Math.floor(s) !== lastHole) { lastHole = Math.floor(s); sndPeg(); }
        if (p < 1) pegAnim[seat] = requestAnimationFrame(step);
      };
      shown.front = to;
      pegAnim[seat] = requestAnimationFrame(step);
    }
  }

  // ---------------------------------------------------------------- cartes
  function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }
  function frontHTML(c) {
    const red = c.s === 'H' || c.s === 'D';
    const rk = RANK[c.r] || String(c.r);
    const sym = SUIT[c.s];
    const mid = c.r >= 11
      ? `<div class="fig"><span class="crown">${FIG[c.r]}</span>${rk}<small>${sym}</small></div>`
      : `<div class="pip">${sym}</div>`;
    return `<div class="face front ${red ? 'red' : 'black'}"><div class="crn"><span class="rk">${rk}</span><span class="st">${sym}</span></div>${mid}</div>`;
  }
  function makeCard(uid) {
    const el = document.createElement('div');
    el.className = 'card down';
    el.dataset.uid = uid;
    el.innerHTML = '<div class="inner"><div class="face back"></div></div>';
    el.addEventListener('click', () => onCardClick(uid));
    layer.append(el);
    cardEls.set(uid, el);
    return el;
  }
  function setKnown(el, c) {
    if (!c.r || el.dataset.known) return;
    el.dataset.known = '1';
    el.querySelector('.inner').insertAdjacentHTML('afterbegin', frontHTML(c));
  }

  // Calcule la position de chaque carte selon l'état
  function geometry() {
    const W = table.clientWidth, H = table.clientHeight;
    const ch = Math.round(Math.max(80, Math.min(150, H * 0.21, W * 0.115)));
    const cw = Math.round(ch * 0.71);
    table.style.setProperty('--cw', cw + 'px');
    table.style.setProperty('--ch', ch + 'px');
    const pad = 12;
    const cx = Math.round(W / 2 - Math.min(70, W * 0.05));
    return {
      W, H, cw, ch, cx,
      yOpp: pad + 8, yMe: H - ch - pad - 8, yMid: Math.round(H / 2 - ch / 2),
      dx: Math.max(30, Math.round(W * 0.06)),
      cribX: Math.round(W - cw * 1.9 - Math.max(30, W * 0.05)),
      sp: Math.round(cw * 0.76),
    };
  }

  function computeLayout(st, g) {
    const L = [];
    const me = mySeat, op = 1 - me;
    const add = (c, x, y, o = {}) => L.push({ c, x, y, rot: o.rot || 0, z: o.z || 1, up: !!c.r && o.up !== false, back: o.back || NEUTRAL_BACK, cls: o.cls || '', hc: o.hc });
    const rowX = (n, i, sp) => g.cx - ((n - 1) * sp + g.cw) / 2 + i * sp;
    const ph = st.phase;
    if (ph === 'waiting') return L;

    if (ph === 'cutdeal' && st.cut) {
      add(st.cut[op], g.cx - g.cw - 30, g.yMid, { z: 300, back: BACKS[op] });
      add(st.cut[me], g.cx + 30, g.yMid, { z: 300, back: BACKS[me] });
      return L;
    }
    const counting = ph === 'count' && st.count;
    const centerUids = new Set(counting ? st.count.uids : []);
    const hl = new Set(counting && st.count.combo ? st.count.combo.uids : []);
    const hlColor = counting ? COLORS[st.count.owner] : null;
    const isHL = (uid) => hl.has(uid) || transientHL.has(uid);
    const hcOf = (uid) => (hl.has(uid) ? hlColor : transientColor);

    // Mains (distribution entrelacée pour l'animation)
    const myHand = st.hands[me].filter((c) => !centerUids.has(c.uid));
    const opHand = st.hands[op].filter((c) => !centerUids.has(c.uid));
    const playing = ph === 'play' && st.play;
    const myTurn = playing && st.play.turn === me;
    const canPlay = new Set(myTurn ? st.play.canPlay : []);
    const discarding = ph === 'discard' && !st.discarded[me];
    const n = Math.max(myHand.length, opHand.length);
    for (let i = 0; i < n; i++) {
      const oc = opHand[i];
      if (oc) add(oc, rowX(opHand.length, i, g.sp), g.yOpp, { z: 100 + i, back: BACKS[op], cls: isHL(oc.uid) ? 'hl' : '', hc: hcOf(oc.uid) });
      const mc = myHand[i];
      if (mc) {
        let cls = '';
        let y = g.yMe;
        if (discarding) { cls = 'selectable'; if (selected.has(mc.uid)) { cls += ' sel'; y -= 20; } }
        if (myTurn) cls = canPlay.has(mc.uid) ? 'playable' : 'dim';
        if (isHL(mc.uid)) cls += ' hl';
        add(mc, rowX(myHand.length, i, g.sp), y, { z: 100 + i, back: BACKS[me], cls, hc: hcOf(mc.uid) });
      }
    }

    // Crib
    const cribInCenter = counting && st.count.kind === 'crib';
    if (!cribInCenter) {
      const rev = st.crib.some((c) => c.r);
      st.crib.forEach((c, i) => {
        const off = rev ? g.cw * 0.3 : 7;
        add(c, g.cribX + i * off, g.yMid + (rev ? 0 : Math.abs(i - 1.5) * 3), { z: 150 + i, rot: rev ? 0 : (i - 1.5) * 7, back: BACKS[st.dealer] });
      });
    }

    // Carte de départ
    if (st.starter) {
      add(st.starter, g.dx - 9, g.yMid - 9, { z: 120, cls: isHL(st.starter.uid) ? 'hl' : '', hc: hcOf(st.starter.uid) });
    }

    // Jeu (pegging)
    if (st.play) {
      const seq = st.play.seq;
      const sp = Math.round(g.cw * 0.42);
      seq.forEach((x, i) => {
        const h = hash(x.card.uid);
        add(x.card, rowX(seq.length, i, sp), g.yMid + (x.p === me ? 10 : -10), {
          z: 200 + i, rot: (h % 7) - 3, cls: isHL(x.card.uid) ? 'hl' : '', hc: hcOf(x.card.uid),
        });
      });
      [me, op].forEach((p) => {
        st.play.old[p].forEach((c, i) => {
          add(c, g.dx - 10 + i * Math.round(g.cw * 0.24), p === me ? g.yMe + 6 : g.yOpp - 6, { z: 50 + i, rot: -4 + (i % 3) * 2 });
        });
      });
    }

    // Compte : la main comptée au centre
    if (counting) {
      const cards = st.count.kind === 'crib' ? st.crib : st.hands[st.count.owner];
      const sp = Math.round(g.cw * 0.86);
      cards.forEach((c, i) => {
        const on = hl.has(c.uid);
        add(c, rowX(cards.length, i, sp), g.yMid - (on ? 22 : 0), { z: 250 + i, cls: on ? 'hl' : '', hc: hlColor, back: BACKS[st.dealer] });
      });
    }
    return L;
  }

  function render() {
    if (!S) return;
    const g = geometry();
    const st = S;
    const me = mySeat, op = 1 - me;

    // Zones & décor
    const zw = 5 * g.sp + g.cw + 44;
    Object.assign($('#zOpp').style, { left: g.cx - zw / 2 + 'px', top: g.yOpp - 12 + 'px', width: zw + 'px', height: g.ch + 24 + 'px' });
    Object.assign($('#zMe').style, { left: g.cx - zw / 2 + 'px', top: g.yMe - 12 + 'px', width: zw + 'px', height: g.ch + 24 + 'px' });
    const cz = $('#zCrib');
    const cribW = g.cw * 1.9 + 24;
    Object.assign(cz.style, { left: g.cribX - 14 + 'px', top: g.yMid - 16 + 'px', width: cribW + 'px', height: g.ch + 32 + 'px' });
    const showCrib = ['discard', 'play', 'count', 'roundover', 'gameover'].includes(st.phase) && st.dealer != null;
    cz.style.opacity = showCrib ? 1 : 0;
    cz.style.borderColor = showCrib ? COLORS[st.dealer] + 'aa' : '';
    const tok = $('#cribToken');
    tok.style.background = COLORS[st.dealer] || COLORS[0];
    tok.style.opacity = showCrib && st.crib.length && !st.crib.some((c) => c.r) ? 1 : 0;
    tok.textContent = 'CRIB';
    const deck = $('#deck');
    Object.assign(deck.style, { left: g.dx + 'px', top: g.yMid + 'px' });
    deck.style.opacity = st.phase === 'waiting' ? 0 : 1;

    // Infos joueurs
    const P = st.players || [];
    [[op, '#infoOpp'], [me, '#infoMe']].forEach(([seat, sel]) => {
      const el = $(sel);
      const pl = P[seat];
      el.style.setProperty('--pc', COLORS[seat]);
      el.style.top = sel === '#infoOpp' ? '6px' : '';
      el.style.bottom = sel === '#infoMe' ? '6px' : '';
      el.querySelector('.nm').textContent = pl ? pl.name + (seat === me ? ' (vous)' : '') : 'En attente…';
      el.querySelector('.dot').classList.toggle('off', !(pl && pl.connected));
      const av = el.querySelector('.avatar');
      av.textContent = pl ? pl.name.charAt(0).toUpperCase() : '?';
      av.style.background = `radial-gradient(circle at 35% 30%, #fff8, transparent 60%), ${COLORS[seat]}`;
      const sc = el.querySelector('.pscore');
      if (sc.textContent !== String(st.scores[seat])) { sc.textContent = st.scores[seat]; sc.classList.add('bump'); setTimeout(() => sc.classList.remove('bump'), 220); }
      el.classList.toggle('dealer', st.phase !== 'waiting' && st.phase !== 'cutdeal' && st.dealer === seat);
      el.classList.toggle('turn', !!(st.play && st.play.turn === seat));
    });

    // Cartes
    const L = computeLayout(st, g);
    const seen = new Set(L.map((e) => e.c.uid));
    let dying = 0;
    for (const [uid, el] of cardEls) {
      if (seen.has(uid) || el.dataset.dying) continue;
      dying++;
      el.dataset.dying = '1';
      el.style.setProperty('--d', '0ms');
      el.classList.add('down');
      el.style.transform = `translate(${g.dx}px, ${g.yMid}px)`;
      el.style.opacity = '0';
      el.style.zIndex = 5;
      setTimeout(() => { el.remove(); if (cardEls.get(uid) === el) cardEls.delete(uid); }, 650);
    }
    let fresh = 0;
    let moved = false;
    for (const e of L) {
      let el = cardEls.get(e.c.uid);
      if (!el) {
        el = makeCard(e.c.uid);
        el.style.transition = 'none';
        el.style.transform = `translate(${g.dx}px, ${g.yMid}px)`;
        void el.offsetWidth;
        el.style.transition = '';
        const d = (dying ? 350 : 0) + fresh * 75;
        fresh++;
        el.style.setProperty('--d', d + 'ms');
        setTimeout(() => { el.style.setProperty('--d', '0ms'); sndCard(); }, d + 50);
      }
      setKnown(el, e.c);
      const tf = `translate(${Math.round(e.x)}px, ${Math.round(e.y)}px) rotate(${e.rot}deg)`;
      if (el.style.transform !== tf) { if (el.dataset.placed) moved = true; el.style.transform = tf; }
      el.dataset.placed = '1';
      el.style.zIndex = e.z;
      el.classList.toggle('down', !e.up);
      el.style.setProperty('--bk', e.back);
      if (e.hc) el.style.setProperty('--hc', e.hc);
      el.classList.remove('playable', 'dim', 'selectable', 'sel', 'hl');
      if (e.cls) e.cls.split(' ').filter(Boolean).forEach((c) => el.classList.add(c));
    }
    if (moved && !fresh) sndCard();

    // Phases
    let idx = -1;
    if (st.phase === 'discard') idx = 0;
    else if (st.phase === 'play') idx = 1;
    else if (st.phase === 'count') idx = st.count && st.count.kind === 'crib' ? 3 : 2;
    else if (st.phase === 'roundover' || (st.phase === 'gameover' && st.count)) idx = 4;
    document.querySelectorAll('.ph').forEach((el, i) => { el.classList.toggle('cur', i === idx); el.classList.toggle('done', i < idx); });
    $('#phFill').style.width = (idx <= 0 ? 0 : Math.min(3, idx) / 3 * 100) + '%';

    // Pastille du compte / titre de l'étape
    const pill = $('#countPill');
    if (st.play && st.play.seq.length) {
      pill.innerHTML = `Total <b>${st.play.count}</b>`;
      pill.style.left = g.cx + 'px'; pill.style.top = g.yMid - 62 + 'px';
      pill.classList.add('show');
    } else pill.classList.remove('show');
    const title = $('#stageTitle');
    if (st.phase === 'count' && st.count) {
      const who = P[st.count.owner] ? P[st.count.owner].name : '';
      const what = st.count.kind === 'crib' ? 'Crib' : 'Main';
      title.innerHTML = `${what} de <span style="color:${COLORS[st.count.owner]}">${esc(who)}</span> : ${st.count.running} pt${st.count.running > 1 ? 's' : ''}`;
      title.style.left = g.cx + 'px'; title.style.top = g.yMid - 62 + 'px';
      title.classList.add('show');
    } else title.classList.remove('show');

    // Statut & bouton d'action
    const opName = P[op] ? P[op].name : 'l\'adversaire';
    let status = '';
    const btn = $('#btnAction');
    btn.hidden = true;
    if (st.phase === 'cutdeal' && st.cut) {
      const dn = st.dealer === me ? 'Vous distribuez' : `${opName} distribue`;
      status = `Coupe pour la donne : la carte la plus basse distribue. ${dn}`;
    } else if (st.phase === 'discard') {
      if (!st.discarded[me]) {
        status = st.dealer === me ? 'Choisissez 2 cartes pour votre crib' : `Choisissez 2 cartes pour le crib de ${opName}`;
        btn.hidden = false;
        btn.textContent = selected.size === 2 ? 'Envoyer au crib' : `Sélectionnez ${2 - selected.size} carte${2 - selected.size > 1 ? 's' : ''}`;
        btn.disabled = selected.size !== 2;
        btn.onclick = () => { if (selected.size === 2) { send({ t: 'discard', uids: [...selected] }); selected.clear(); } };
      } else status = st.discarded[op] ? '' : `En attente de ${opName}…`;
    } else if (st.phase === 'play' && st.play) {
      if (st.play.turn === me) status = 'À vous de jouer';
      else if (st.play.turn === op) status = `${opName} joue…`;
    } else if (st.phase === 'roundover') {
      if (!st.ready[me]) {
        btn.hidden = false; btn.disabled = false; btn.textContent = 'Manche suivante';
        btn.onclick = () => send({ t: 'ready' });
        const t = st.count ? st.count.totals : [];
        status = t.map((x) => `${x.kind === 'crib' ? 'Crib' : 'Main'} ${P[x.owner] ? P[x.owner].name : ''} : ${x.total}`).join('   ·   ');
      } else status = `En attente de ${opName}…`;
    }
    const stEl = $('#status');
    stEl.textContent = status;
    stEl.style.top = g.yMid + g.ch + 10 + 'px';
    btn.style.left = g.cx + 'px';
    btn.style.top = (st.phase === 'discard' ? g.yMid + g.ch / 2 - 24 : g.yMid + g.ch / 2 - 24) + 'px';

    // Attente d'un adversaire
    const wait = st.phase === 'waiting';
    $('#waitBox').hidden = !wait;
    if (wait) {
      $('#waitCode').textContent = st.room;
      $('#shareLink').value = `${location.origin}${location.pathname}?r=${st.room}`;
    }
    $('#roomCode').textContent = st.room ? `${st.room} · ${st.target}` : '';
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  function onCardClick(uid) {
    if (!S || pending) return;
    const me = mySeat;
    if (S.phase === 'discard' && !S.discarded[me] && S.hands[me].some((c) => c.uid === uid)) {
      if (selected.has(uid)) selected.delete(uid);
      else { if (selected.size >= 2) selected.delete([...selected][0]); selected.add(uid); }
      render();
    } else if (S.phase === 'play' && S.play && S.play.turn === me && S.play.canPlay.includes(uid)) {
      pending = true;
      send({ t: 'play', uid });
    }
  }

  // ---------------------------------------------------------------- événements / popups
  const popQueue = [];
  let popBusy = false;
  function popupText(e) {
    const P = (S && S.players) || [];
    const name = P[e.p] ? P[e.p].name : '';
    if (e.label === 'Donneur') return [`${name} distribue`, ''];
    if (e.label === 'Go !') return ['Go !', name];
    if (e.label === 'Total') return [`Total : ${e.pts}`, name];
    if (e.label === 'Aucun point') return ['Aucun point', name];
    return [e.label, `+${e.pts} point${e.pts > 1 ? 's' : ''}`];
  }
  function nextPop() {
    if (!popQueue.length) { popBusy = false; return; }
    popBusy = true;
    const e = popQueue.shift();
    const [a, b] = popupText(e);
    const pop = $('#popup');
    pop.style.setProperty('--pc', COLORS[e.p] || '#8ff5dd');
    pop.querySelector('.pop-label').textContent = a;
    pop.querySelector('.pop-pts').textContent = b;
    pop.classList.add('show');
    if (!e.info && e.pts) sndPoint(1); else sndPoint(0);
    if (e.uids && e.uids.length && S && S.phase !== 'count') {
      transientHL = new Set(e.uids); transientColor = COLORS[e.p]; render();
    }
    const dur = popQueue.length > 2 ? 700 : 1100;
    setTimeout(() => {
      pop.classList.remove('show');
      if (transientHL.size) { transientHL = new Set(); render(); }
      setTimeout(nextPop, 180);
    }, dur);
  }
  function handleEvents(evts) {
    if (!evts) return;
    const maxId = evts.length ? evts[evts.length - 1].id : 0;
    if (lastEvt < 0 || maxId < lastEvt) { lastEvt = maxId; return; } // (re)connexion : on ne rejoue pas l'historique
    for (const e of evts) if (e.id > lastEvt) { popQueue.push(e); lastEvt = e.id; }
    if (!popBusy) nextPop();
  }

  let bubbleTimers = [null, null];
  function showBubble(seat, text) {
    const el = $(seat === mySeat ? '#infoMe' : '#infoOpp').querySelector('.bubble');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(bubbleTimers[seat]);
    bubbleTimers[seat] = setTimeout(() => el.classList.remove('show'), 5000);
  }
  function flashStatus(t) {
    const el = $('#status'); el.textContent = t;
  }

  // ---------------------------------------------------------------- réception d'un état
  function onState(st) {
    pending = false;
    const prev = S;
    S = st;
    mySeat = st.you;
    showGame();
    if (st.target !== boardTarget) buildBoard(st.target);
    if (st.phase !== 'discard' || (prev && prev.phase !== 'discard') || st.discarded[mySeat]) {
      if (st.phase !== 'discard' || st.discarded[mySeat]) selected.clear();
    }
    // n'efface pas une sélection valide
    for (const u of [...selected]) if (!st.hands[mySeat] || !st.hands[mySeat].some((c) => c.uid === u)) selected.delete(u);
    if (prev && prev.phase === 'gameover' && st.phase !== 'gameover') popQueue.length = 0;
    handleEvents(st.events);
    render();
    updatePegs(st.scores, st.backs);

    // Fin de partie
    const ov = $('#overlay');
    if (st.phase === 'gameover') {
      const P = st.players || [];
      const win = st.winner === mySeat;
      const fill = () => {
        $('#ovTitle').textContent = win ? 'Victoire !' : 'Défaite…';
        $('#ovTitle').style.color = COLORS[st.winner];
        $('#ovSub').textContent = st.skunk === 2 ? 'Double skunk !' : st.skunk === 1 ? 'Skunk !' : `${P[st.winner] ? P[st.winner].name : ''} atteint ${st.target} points`;
        $('#ovScores').innerHTML = [0, 1].map((s) => `<div><span>${esc(P[s] ? P[s].name : '')}</span><b style="color:${COLORS[s]}">${st.scores[s]}</b></div>`).join('');
        $('#btnRematch').hidden = !!st.ready[mySeat];
        $('#ovWait').textContent = st.ready[mySeat] ? `En attente de ${P[1 - mySeat] ? P[1 - mySeat].name : 'l\'adversaire'}…` : st.ready[1 - mySeat] ? 'Votre adversaire veut rejouer !' : '';
      };
      fill();
      if (ov.hidden && !overlayTimer) overlayTimer = setTimeout(() => { overlayTimer = null; if (S && S.phase === 'gameover') ov.hidden = false; }, 2200);
    } else {
      clearTimeout(overlayTimer); overlayTimer = null;
      ov.hidden = true;
    }
  }
  $('#btnRematch').onclick = () => send({ t: 'ready' });

  window.addEventListener('resize', () => render());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') rules.hidden = true; });

  connect();
})();
