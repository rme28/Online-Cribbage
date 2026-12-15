'use strict';
// Lance le serveur et fait jouer 2 robots jusqu'à la fin de plusieurs parties.
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');
const PORT = 18000 + Math.floor(Math.random() * 1000);
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, TIME_SCALE: '0.02' }, stdio: ['ignore', 'pipe', 'inherit'] });
const fail = (m) => { console.error('ÉCHEC :', m); srv.kill(); process.exit(1); };
setTimeout(() => fail('délai dépassé'), 60000);

function bot(name, onJoined, target, room) {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
  const st = { games: 0, last: null };
  ws.on('open', () => ws.send(JSON.stringify(room ? { t: 'join', room, name } : { t: 'create', name, target })));
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'joined') onJoined && onJoined(m.room);
    if (m.t === 'error') fail(m.msg);
    if (m.t !== 'state') return;
    const s = m.s; st.last = s;
    const me = s.you;
    if (s.scores.some((x) => x > s.target)) fail('score > cible');
    if (s.hands && s.hands[1 - me].some((c) => c.r) && ['discard', 'play'].includes(s.phase)) fail('fuite des cartes adverses');
    if (s.phase === 'discard' && !s.discarded[me]) {
      const h = s.hands[me]; ws.send(JSON.stringify({ t: 'discard', uids: [h[0].uid, h[3].uid] }));
    } else if (s.phase === 'play' && s.play.turn === me) {
      if (!s.play.canPlay.length) fail('tour sans carte jouable');
      ws.send(JSON.stringify({ t: 'play', uid: s.play.canPlay[Math.floor(Math.random() * s.play.canPlay.length)] }));
    } else if (s.phase === 'roundover' && !s.ready[me]) {
      ws.send(JSON.stringify({ t: 'ready' }));
    } else if (s.phase === 'gameover' && !s.ready[me]) {
      st.games++;
      if (name === 'A') console.log(`  partie ${s.target} finie : ${s.scores.join(' - ')}`);
      ws.send(JSON.stringify({ t: 'ready' }));
    }
  });
  return st;
}

srv.stdout.once('data', () => {
  let done = 0;
  for (const target of [61, 121]) {
    const a = bot('A', (room) => {
      const b = bot('B', null, target, room);
      const iv = setInterval(() => {
        if (a.games >= 3 && b.games >= 3) { clearInterval(iv); if (++done === 2) { console.log('Simulation : OK'); srv.kill(); process.exit(0); } }
      }, 100);
    }, target);
  }
});
