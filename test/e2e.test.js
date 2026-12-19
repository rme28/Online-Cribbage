'use strict';
// Tests de bout en bout : chaque scénario démarre un serveur neuf sur une base temporaire.
const test = require('node:test');
const assert = require('node:assert');
const { Client, startServer } = require('./helpers/client');

// Joue automatiquement à partir de l'état reçu.
function autoplay(c) {
  let busy = false;
  const tick = async () => {
    const s = c.state;
    if (!s || busy || c.closed) return;
    const me = s.you;
    let body = null;
    if (s.phase === 'discard' && !s.discarded[me]) body = { type: 'discard', uids: s.hands[me].slice(0, s.discardCount).map((x) => x.uid) };
    else if (s.phase === 'play' && s.play.turn === me) body = { type: 'play', uid: s.play.canPlay[Math.floor(Math.random() * s.play.canPlay.length)] };
    else if (s.phase === 'roundover' && !s.ready[me]) body = { type: 'ready' };
    if (!body) return;
    busy = true;
    try { await c.call('POST', '/api/room/action', body); } catch { /* partie quittée */ } finally { busy = false; setImmediate(tick); }
  };
  c.on((m) => {
    if (m.event !== 'game' || !m.data) return;
    const s = m.data;
    // Les cartes de l'adversaire ne doivent jamais être visibles avant le compte.
    if (['discard', 'play'].includes(s.phase) && s.hands.some((h, p) => p !== s.you && h.some((x) => x.r))) c.leak = true;
    if (s.phase === 'discard' && s.crib.some((x) => x.r)) c.leak = true;
    tick();
  });
}

test('comptes : inscription, connexion, invité, root', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  const a = new Client(srv.base);
  const me = await a.call('POST', '/api/auth/register', { name: 'Alice', password: 'secret1', icon: 'fox', color: 'blue' });
  assert.strictEqual(me.user.name, 'Alice');
  assert.strictEqual(me.user.icon, 'fox');
  assert.strictEqual((await a.call('GET', '/api/me')).user.name, 'Alice');

  const dup = new Client(srv.base);
  await assert.rejects(dup.call('POST', '/api/auth/register', { name: 'alice', password: 'secret1' }), { status: 409 });
  await assert.rejects(dup.call('POST', '/api/auth/register', { name: 'ab', password: 'secret1' }), { status: 400 });
  await assert.rejects(dup.call('POST', '/api/auth/register', { name: 'Bobby', password: '123' }), { status: 400 });
  await assert.rejects(dup.call('POST', '/api/auth/login', { name: 'Alice', password: 'faux' }), { status: 401 });
  await assert.rejects(dup.call('POST', '/api/auth/guest', { name: 'Alice' }), { status: 409 });

  // Déconnexion puis reconnexion
  await a.call('POST', '/api/auth/logout');
  assert.strictEqual((await a.call('GET', '/api/me')).user, null);
  await a.call('POST', '/api/auth/login', { name: 'Alice', password: 'secret1' });
  assert.strictEqual((await a.call('GET', '/api/me')).user.name, 'Alice');

  // Invité
  const g = new Client(srv.base);
  const gm = await g.call('POST', '/api/auth/guest', { name: 'Gaspard' });
  assert.strictEqual(gm.user.guest, true);

  // root ne joue pas
  const r = new Client(srv.base);
  const rm = await r.call('POST', '/api/auth/login', { name: 'root', password: 'root-test-pass' });
  assert.strictEqual(rm.user.role, 'root');
  await assert.rejects(r.call('POST', '/api/rooms', { target: 121 }), { status: 403 });
  await assert.rejects(r.call('POST', '/api/auth/register', { name: 'root', password: 'secret1' }), { status: 400 });
});

test('connexion : trop d\'essais ratés bloque un moment', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  const c = new Client(srv.base);
  for (let i = 0; i < 8; i++) await assert.rejects(c.call('POST', '/api/auth/login', { name: 'x', password: 'y' }), { status: 401 });
  await assert.rejects(c.call('POST', '/api/auth/login', { name: 'x', password: 'y' }), { status: 429 });
});

test('sécurité : en-têtes, format JSON exigé, fichiers protégés', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  const res = await fetch(srv.base + '/', { headers: { Connection: 'close' } }).catch(() => fetch(srv.base + '/'));
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  assert.strictEqual(res.headers.get('x-frame-options'), 'DENY');
  const html = await res.text();
  assert.match(html, /js\/core\.js\?v=[0-9a-f]{10}/);
  const asset = await fetch(srv.base + '/js/core.js?v=1');
  assert.match(asset.headers.get('cache-control'), /immutable/);
  const form = await fetch(srv.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'name=a' });
  assert.strictEqual(form.status, 415);
  const trav = await fetch(srv.base + '/..%2f..%2fserver.js');
  assert.notStrictEqual(trav.status, 200);
  assert.strictEqual((await fetch(srv.base + '/healthz')).status, 200);
  assert.strictEqual((await fetch(srv.base + '/api/events')).status, 401);
});

test('partie complète en 61 points, revanche et départ', async (t) => {
  const srv = await startServer();
  const a = new Client(srv.base);
  const b = new Client(srv.base);
  await a.call('POST', '/api/auth/register', { name: 'Alice', password: 'secret1' });
  await b.call('POST', '/api/auth/guest', { name: 'Bruno' });
  await a.listen();
  await b.listen();
  t.after(() => { a.close(); b.close(); srv.stop(); });

  const third = new Client(srv.base);
  await third.call('POST', '/api/auth/guest', { name: 'Chloé' });
  const { room } = await a.call('POST', '/api/rooms', { target: 61 });
  await a.waitFor((s) => s.phase === 'waiting' && s.room === room);
  assert.strictEqual((await a.call('GET', '/api/me')).room, room);
  await assert.rejects(b.call('POST', '/api/rooms/ZZZZZ/join'), { status: 404 });
  autoplay(a);
  autoplay(b);
  await b.call('POST', `/api/rooms/${room}/join`);
  await assert.rejects(b.call('POST', '/api/room/start'), { status: 403 });
  await a.call('POST', '/api/room/start');
  // Rattrapage : l'état se relit à la demande, avec un numéro de version croissant.
  const st1 = (await a.call('GET', '/api/room/state')).game;
  assert.strictEqual(st1.room, room);
  await new Promise((r) => setTimeout(r, 300));
  const st2 = (await a.call('GET', '/api/room/state')).game;
  assert.ok(st2.rev >= st1.rev && st1.rev > 0);
  assert.strictEqual((await third.call('GET', '/api/room/state')).game, null);

  const end = await a.waitFor((s) => s.phase === 'gameover', 60000);
  assert.ok(end.scores.includes(61), 'un joueur atteint 61');
  assert.ok(!a.leak && !b.leak, 'aucune fuite de cartes adverses');
  // Statistiques : la partie est comptée pour le joueur inscrit, pas pour l'invité.
  const mine = (await a.call('GET', '/api/profile/stats')).stats;
  assert.strictEqual(mine.played, 1);
  assert.strictEqual(mine.won, end.winner === end.you ? 1 : 0);
  assert.strictEqual(mine.recent[0].opponents, 'Bruno');
  assert.strictEqual((await b.call('GET', '/api/profile/stats')).stats, null);
  // Succès et progression : rattrapés dès la fin de la partie.
  const ach = await a.call('GET', '/api/achievements');
  assert.ok(ach.list.find((x) => x.id === 'premier-pas').unlockedAt, 'premier succès débloqué');
  assert.strictEqual(ach.canEdit, false);
  const prog = (await a.call('GET', '/api/progression')).progression;
  assert.strictEqual(prog.played, 1);
  assert.ok(prog.elements.some((e) => e.count > 0), 'des façons de marquer sont comptées');
  assert.ok(prog.level.level >= 1);
  await assert.rejects(third.call('POST', `/api/rooms/${room}/join`), { status: 409 });

  // Revanche : les deux joueurs sont prêts, une nouvelle partie démarre à 0.
  await a.call('POST', '/api/room/action', { type: 'ready' });
  await b.call('POST', '/api/room/action', { type: 'ready' });
  const re = await a.waitFor((s) => s.phase !== 'gameover' && s.scores[0] + s.scores[1] < 10);
  assert.ok(re);

  // Départ de Bruno : Alice revient en attente.
  await b.call('POST', '/api/room/leave');
  await a.waitFor((s) => s.phase === 'waiting');
  assert.ok(a.events.some((e) => e.event === 'notice'));
});

for (const players of [3, 4]) {
  test(`partie complète à ${players} joueurs`, async (t) => {
    const srv = await startServer();
    const cs = Array.from({ length: players }, () => new Client(srv.base));
    t.after(() => { cs.forEach((c) => c.close()); srv.stop(); });
    for (let i = 0; i < players; i++) {
      await cs[i].call('POST', '/api/auth/guest', { name: `Joueur${i + 1}` });
      await cs[i].listen();
    }
    const { room } = await cs[0].call('POST', '/api/rooms', { target: 61 });
    cs.forEach(autoplay);
    for (let i = 1; i < players; i++) await cs[i].call('POST', `/api/rooms/${room}/join`);
    // À 4 la table est pleine et la partie démarre seule ; sinon l'hôte la lance.
    if (players < 4) await cs[0].call('POST', '/api/room/start');
    const first = await cs[0].waitFor((s) => s.phase === 'discard');
    assert.strictEqual(first.n, players);
    assert.strictEqual(first.hands[first.you].length, 5);
    assert.strictEqual(first.discardCount, 1);
    assert.strictEqual(first.crib.length, players === 3 ? 1 : 0);
    const end = await cs[0].waitFor((s) => s.phase === 'gameover', 90000);
    assert.strictEqual(end.scores.length, players);
    assert.ok(end.scores.includes(61));
    assert.strictEqual(end.stats.length, players);
    assert.ok(cs.every((c) => !c.leak), 'aucune fuite de cartes adverses');
  });
}

test('tables fantômes', async (t) => {
  const srv = await startServer();
  const [a, b] = [new Client(srv.base), new Client(srv.base)];
  t.after(() => { a.close(); b.close(); srv.stop(); });
  await a.call('POST', '/api/auth/guest', { name: 'Alice' });
  await b.call('POST', '/api/auth/guest', { name: 'Bruno' });
  await a.listen();
  await b.listen();
  const { room } = await a.call('POST', '/api/rooms', { target: 61 });
  await b.call('POST', `/api/rooms/${room}/join`);
  await b.waitEvent('lobby', (l) => l.rooms.some((r) => r.code === room && r.count === 2));
  // Alice quitte le site : elle perd sa place, Bruno reste seul à la table.
  a.disconnect();
  await b.waitFor((s) => s.phase === 'waiting' && s.players.filter(Boolean).length === 1, 10000);
  assert.strictEqual((await a.call('GET', '/api/me')).room, null);
  // Bruno part à son tour : la table disparaît.
  b.disconnect();
  await new Promise((r) => setTimeout(r, 1500));
  assert.strictEqual((await b.call('GET', '/api/me')).room, null);
  assert.strictEqual((await b.call('GET', '/api/lobby')).rooms.length, 0);
  await assert.rejects(a.call('POST', `/api/rooms/${room}/join`), { status: 404 });
});

test('accueil en direct et invitations', async (t) => {
  const srv = await startServer();
  const [a, b, c, d] = [0, 1, 2, 3].map(() => new Client(srv.base));
  t.after(() => { [a, b, c, d].forEach((x) => x.close()); srv.stop(); });
  await a.call('POST', '/api/auth/register', { name: 'Alice', password: 'secret1' });
  await b.call('POST', '/api/auth/guest', { name: 'Bruno' });
  await c.call('POST', '/api/auth/guest', { name: 'Chloé' });
  await d.call('POST', '/api/auth/guest', { name: 'David' });
  for (const x of [a, b, c, d]) await x.listen();
  const keyOf = async (x) => (await x.call('GET', '/api/me')).user.key;
  const [ka, kb, kc] = [await keyOf(a), await keyOf(b), await keyOf(c)];

  // Une partie créée apparaît chez les autres, avec le statut de son créateur.
  const { room } = await a.call('POST', '/api/rooms', { target: 121 });
  const lb = await b.waitEvent('lobby', (l) => l.rooms.some((r) => r.code === room));
  assert.strictEqual(lb.rooms[0].count, 1);
  assert.strictEqual(lb.online.find((p) => p.key === ka).status, 'waiting');
  assert.strictEqual(lb.online.length, 4);
  const snap = await d.call('GET', '/api/lobby');
  assert.ok(snap.rooms.some((r) => r.code === room));

  // Invitations refusées
  await assert.rejects(a.call('POST', '/api/invites', { to: ka }), { status: 400 });
  await assert.rejects(a.call('POST', '/api/invites', { to: 'gpersonne' }), { status: 404 });
  const inv1 = await a.call('POST', '/api/invites', { to: kb });
  assert.strictEqual(inv1.room, room);
  await assert.rejects(a.call('POST', '/api/invites', { to: kb }), { status: 409 });
  const got = await b.waitEvent('invite', (i) => i.id === inv1.id);
  assert.strictEqual(got.from.name, 'Alice');
  assert.strictEqual(got.seconds, 45);
  await assert.rejects(c.call('POST', `/api/invites/${inv1.id}/accept`), { status: 404 });
  await b.call('POST', `/api/invites/${inv1.id}/decline`);
  await a.waitEvent('notice', (n) => /refusé/.test(n.text));

  // Invitation acceptée : Bruno rejoint et la partie démarre.
  const inv2 = await a.call('POST', '/api/invites', { to: kb });
  await b.waitEvent('invite', (i) => i.id === inv2.id);
  const acc = await b.call('POST', `/api/invites/${inv2.id}/accept`);
  assert.strictEqual(acc.room, room);
  await a.waitEvent('notice', (n) => /accepté/.test(n.text));
  await a.call('POST', '/api/room/start');
  await b.waitFor((s) => s.room === room && s.phase !== 'waiting');
  const after = await c.waitEvent('lobby', (l) => l.online.some((p) => p.key === kb && p.status === 'playing'));
  assert.ok(!after.rooms.some((r) => r.code === room), 'une partie commencée sort de la liste');
  await assert.rejects(c.call('POST', '/api/invites', { to: kb }), { status: 409 });
  await assert.rejects(a.call('POST', '/api/invites', { to: kc }), { status: 409 });

  // Sans réponse, l'invitation expire et l'invitant est prévenu.
  const inv3 = await d.call('POST', '/api/invites', { to: kc, target: 61 });
  const got3 = await c.waitEvent('invite', (i) => i.id === inv3.id);
  assert.strictEqual(got3.target, 61);
  await c.waitEvent('invite-end', (e) => e.id === inv3.id);
  await d.waitEvent('notice', (n) => /pas répondu/.test(n.text));
  await assert.rejects(c.call('POST', `/api/invites/${inv3.id}/accept`), { status: 404 });
});

test('profil : avatar, réglages, mot de passe, suppression', async (t) => {
  const srv = await startServer();
  t.after(() => srv.stop());
  const a = new Client(srv.base);
  const a2 = new Client(srv.base);
  const g = new Client(srv.base);
  await a.call('POST', '/api/auth/register', { name: 'Alice', password: 'secret1', icon: 'fox', color: 'blue' });
  await a2.call('POST', '/api/auth/login', { name: 'Alice', password: 'secret1' });
  await g.call('POST', '/api/auth/guest', { name: 'Gaspard' });

  let me = (await a.call('GET', '/api/me')).user;
  assert.deepStrictEqual(me.prefs, { autoNext: false, chatSound: true, confirmLeave: true, visible: true });
  assert.ok(me.createdAt);
  await assert.rejects(a.call('POST', '/api/profile/avatar', { icon: 'nope', color: 'blue' }), { status: 400 });
  me = (await a.call('POST', '/api/profile/avatar', { icon: 'owl', color: 'teal' })).user;
  assert.deepStrictEqual([me.icon, me.color], ['owl', 'teal']);
  me = (await a.call('POST', '/api/profile/prefs', { autoNext: true, chatSound: 'oui', hack: 1 })).user;
  assert.deepStrictEqual(me.prefs, { autoNext: true, chatSound: true, confirmLeave: true, visible: true });
  me = (await a2.call('GET', '/api/me')).user;
  assert.deepStrictEqual([me.icon, me.prefs.autoNext], ['owl', true], 'gardé en base');

  // Invité : avatar et réglages en mémoire, pas de mot de passe.
  assert.strictEqual((await g.call('POST', '/api/profile/avatar', { icon: 'cat', color: 'red' })).user.icon, 'cat');
  await assert.rejects(g.call('POST', '/api/profile/password', { current: 'x', next: 'yyyyyy' }), { status: 403 });

  // Mot de passe : l'autre appareil est déconnecté.
  assert.strictEqual((await a.call('GET', '/api/profile/stats')).sessions, 2);
  await assert.rejects(a.call('POST', '/api/profile/password', { current: 'faux', next: 'nouveau1' }), { status: 401 });
  await assert.rejects(a.call('POST', '/api/profile/password', { current: 'secret1', next: '123' }), { status: 400 });
  await a.call('POST', '/api/profile/password', { current: 'secret1', next: 'nouveau1' });
  assert.strictEqual((await a2.call('GET', '/api/me')).user, null);
  assert.strictEqual((await a.call('GET', '/api/me')).user.name, 'Alice');

  // Suppression : mot de passe exigé, puis le pseudo est libre.
  await assert.rejects(a.call('POST', '/api/profile/delete', { password: 'secret1' }), { status: 401 });
  await a.call('POST', '/api/profile/delete', { password: 'nouveau1' });
  assert.strictEqual((await a.call('GET', '/api/me')).user, null);
  await assert.rejects(a2.call('POST', '/api/auth/login', { name: 'Alice', password: 'nouveau1' }), { status: 401 });
  await a2.call('POST', '/api/auth/register', { name: 'Alice', password: 'secret1' });
});

test('administration : statuts, groupes et droits, réglages, succès, sauvegardes', async (t) => {
  const http = require('http');
  const srv = await startServer();
  t.after(() => srv.stop());
  const r = new Client(srv.base);
  const a = new Client(srv.base);
  const b = new Client(srv.base);
  await r.call('POST', '/api/auth/login', { name: 'root', password: 'root-test-pass' });
  const alice = (await a.call('POST', '/api/auth/register', { name: 'Alice', password: 'secret1' })).user;
  await b.call('POST', '/api/auth/register', { name: 'Bruno', password: 'secret1' });
  assert.deepStrictEqual(alice.groupsAll.map((g) => g.name), ['Général']);
  await assert.rejects(a.call('GET', '/api/admin/players'), { status: 403 });

  const { players } = await r.call('GET', '/api/admin/players');
  const idOf = (n) => players.find((p) => p.name === n).id;
  const rootId = players.find((p) => p.role === 'root').id;
  await assert.rejects(r.call('POST', `/api/admin/players/${rootId}/delete`), { status: 403 });

  // Droits par groupe : sans le droit, pas de partie à 2, vérifié au lancement.
  const { groups } = await r.call('GET', '/api/admin/groups');
  const gen = groups.find((g) => g.isDefault);
  await r.call('POST', `/api/admin/groups/${gen.id}`, { rights: { play2: false } });
  const { room } = await a.call('POST', '/api/rooms', { target: 61 });
  await b.call('POST', `/api/rooms/${room}/join`);
  await assert.rejects(a.call('POST', '/api/room/start'), { status: 403 });
  // Un second groupe rend le droit (les droits se cumulent), il manque encore à Bruno.
  const club = (await r.call('POST', '/api/admin/groups', { name: 'Club', color: 'red' })).group;
  await assert.rejects(r.call('POST', `/api/admin/groups/${gen.id}/delete`), { status: 400 });
  await r.call('POST', `/api/admin/players/${idOf('Alice')}/groups`, { groups: [gen.id, club.id] });
  await assert.rejects(a.call('POST', '/api/room/start'), (e) => e.status === 403 && /Bruno/.test(e.message));
  await r.call('POST', `/api/admin/players/${idOf('Bruno')}/groups`, { groups: [gen.id, club.id] });
  await a.call('POST', '/api/room/start');
  await b.call('POST', '/api/room/leave');
  await a.call('POST', '/api/room/leave');
  await r.call('POST', `/api/admin/players/${idOf('Bruno')}/groups`, { groups: [gen.id] });

  // Joueur isolé : invisible, ne peut pas inviter.
  await r.call('POST', `/api/admin/players/${idOf('Bruno')}/status`, { status: 'isolated' });
  assert.strictEqual((await b.call('GET', '/api/lobby')).hidden, true);
  await assert.rejects(b.call('POST', '/api/invites', { to: 'u' + idOf('Alice') }), { status: 403 });
  await assert.rejects(a.call('GET', `/api/players/u${idOf('Bruno')}`), { status: 404 });
  assert.strictEqual((await a.call('GET', `/api/players/u${idOf('Alice')}`)).user.name, 'Alice');

  // Éditeur de succès : réservé aux administrateurs.
  await assert.rejects(a.call('POST', '/api/achievements', { name: 'Test', trigger: 'played', threshold: 1 }), { status: 403 });
  await r.call('POST', `/api/admin/players/${idOf('Alice')}/status`, { status: 'admin' });
  const made = (await a.call('POST', '/api/achievements', { name: 'Bienvenue', trigger: 'played', threshold: 2, players: 4, rank: 'gold', icon: 'star' })).achievement;
  assert.strictEqual(made.description, 'Termine 2 parties à 4 joueurs.');
  await assert.rejects(a.call('POST', '/api/achievements/premier-pas/delete'), { status: 400 });
  await a.call('POST', `/api/achievements/${made.id}/delete`);
  await assert.rejects(a.call('POST', `/api/admin/players/${idOf('Bruno')}/status`, { status: 'superadmin' }), { status: 403 });

  // Réglages : plus d'invités, plus d'inscriptions.
  await r.call('POST', '/api/admin/settings', { guests: false, registration: false });
  await assert.rejects(new Client(srv.base).call('POST', '/api/auth/guest', { name: 'Gaspard' }), { status: 403 });
  await assert.rejects(new Client(srv.base).call('POST', '/api/auth/register', { name: 'Zoé', password: 'secret1' }), { status: 403 });

  // Création, mot de passe, suppression.
  const { id } = await r.call('POST', '/api/admin/players', { name: 'Chloé', password: 'secret1' });
  await r.call('POST', `/api/admin/players/${id}/password`, { password: 'autre12' });
  await new Client(srv.base).call('POST', '/api/auth/login', { name: 'Chloé', password: 'autre12' });
  await r.call('POST', `/api/admin/players/${id}/delete`);
  await assert.rejects(new Client(srv.base).call('POST', '/api/auth/login', { name: 'Chloé', password: 'autre12' }), { status: 401 });

  // Sauvegarde téléchargée à l'instant : un vrai fichier SQLite.
  const head = await new Promise((resolve, reject) => {
    http.get(srv.base + '/api/admin/backups/now', { headers: { Cookie: r.cookie }, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
  assert.strictEqual(head.status, 200);
  assert.strictEqual(head.body.subarray(0, 15).toString(), 'SQLite format 3');
  await assert.rejects(a.call('GET', '/api/admin/backups'), { status: 403 });
});
