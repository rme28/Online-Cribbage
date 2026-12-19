'use strict';
// Salons : création, arrivée et départ des joueurs, diffusion de l'état de la partie.
const crypto = require('crypto');
const { Game } = require('./engine');
const stats = require('./stats');
const realtime = require('../realtime');
const { EventEmitter } = require('events');
const { HttpError } = require('../http');
const { TIME_SCALE } = require('../config');

// Prévient l'accueil quand la liste des parties ou l'état des joueurs change.
const events = new EventEmitter();
const changed = () => events.emit('change');

const rooms = new Map();    // identifiant interne -> salon
const userRoom = new Map(); // clé joueur -> identifiant du salon
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX = 4; // une table accueille jusqu'à 4 joueurs, l'hôte lance dès 2

function newCode() {
  let code;
  do { code = Array.from({ length: 5 }, () => ALPHA[crypto.randomInt(ALPHA.length)]).join(''); } while (rooms.has(code));
  return code;
}

function snapshot(p) {
  return { key: p.key, name: p.name, icon: p.icon, color: p.color, guest: !!p.guest };
}

// Droits de chaque joueur assis, gardés à part pour ne jamais être envoyés aux autres.
function seat(room, p, i) {
  room.seats[i] = snapshot(p);
  room.rights.set(p.key, p.rights || {});
}

function playersInfo(room) {
  return room.seats.map((s) => (s ? { ...s, connected: realtime.isOnline(s.key) } : null));
}

function viewFor(room, seat) {
  const base = room.game
    ? room.game.view(seat)
    : { phase: 'waiting', target: room.target, n: room.size, teams: false, scores: Array(room.size).fill(0), backs: Array(room.size).fill(0), events: [] };
  return { ...base, you: seat, players: playersInfo(room), room: room.code, host: room.host, rev: room.rev || 0 };
}

// Chaque diffusion porte un numéro croissant : le client ignore un état plus ancien que celui qu'il a.
function push(room) {
  room.lastActive = Date.now();
  room.rev = (room.rev || 0) + 1;
  room.seats.forEach((s, i) => { if (s) realtime.sendTo(s.key, 'game', viewFor(room, i)); });
}

// État courant d'un joueur, pour le rattrapage quand le flux temps réel a pris du retard.
function stateFor(key) {
  const room = rooms.get(userRoom.get(key));
  if (!room) return null;
  return viewFor(room, room.seats.findIndex((s) => s && s.key === key));
}

function sendState(key, res) {
  const code = userRoom.get(key);
  const room = code && rooms.get(code);
  if (!room) { realtime.sendRes(res, 'game', null); return; }
  const seat = room.seats.findIndex((s) => s && s.key === key);
  realtime.sendRes(res, 'game', viewFor(room, seat));
}

// Chacun doit avoir accès au format choisi (droits par groupe, relus au lancement).
function rightsOf(room, key) {
  if (key.startsWith('u')) {
    const p = require('../accounts').principalById(key.slice(1));
    if (p) return p.rights || {};
  }
  return room.rights.get(key) || {};
}
function checkRights(room, n) {
  const out = room.seats.filter((s) => s && !rightsOf(room, s.key)['play' + n]).map((s) => s.name);
  if (out.length) throw new HttpError(403, `${out.join(', ')} ${out.length > 1 ? 'n\'ont' : 'n\'a'} pas accès aux parties à ${n} joueurs.`);
}

function launch(room) {
  const players = room.seats.filter(Boolean);
  checkRights(room, players.length);
  room.size = players.length;
  room.seats = players;
  room.game = new Game({ target: room.target, players: room.size, onEnd: (g) => stats.record(room.seats, g) }, () => push(room));
  room.game.start(); // diffuse l'état
  changed();
}

// Retour à l'attente : la table se rouvre jusqu'à 4 places.
function reopen(room) {
  if (room.game) { room.game.destroy(); room.game = null; }
  room.size = MAX;
  room.seats = [...room.seats.filter(Boolean), ...Array(MAX).fill(null)].slice(0, MAX);
}

// L'hôte lance la partie quand il veut, dès 2 joueurs.
function start(p) {
  const { room } = currentRoom(p);
  if (room.game) throw new HttpError(409, 'La partie a déjà commencé.');
  if (room.host !== p.key) throw new HttpError(403, 'Seul l\'hôte de la table lance la partie.');
  if (room.seats.filter(Boolean).length < 2) throw new HttpError(409, 'Il faut au moins un autre joueur.');
  launch(room);
}

// Table pleine : la partie démarre toute seule.
function startIfFull(room) {
  if (room.game || !room.seats.every(Boolean)) return false;
  try { launch(room); return true; } catch (e) {
    realtime.sendTo(room.host, 'notice', { text: e.message });
    return false;
  }
}

function create(p, target) {
  leave(p);
  const room = {
    code: newCode(),
    target: Number(target) === 61 ? 61 : 121,
    size: MAX,
    seats: Array(MAX).fill(null),
    rights: new Map(),
    host: p.key,
    game: null,
    lastActive: Date.now(),
    createdAt: Date.now(),
  };
  seat(room, p, 0);
  rooms.set(room.code, room);
  userRoom.set(p.key, room.code);
  push(room);
  changed();
  return room.code;
}

function join(p, code) {
  const room = rooms.get(String(code || '').toUpperCase().trim());
  if (!room) throw new HttpError(404, 'Cette partie n\'existe plus.');
  if (room.seats.some((s) => s && s.key === p.key)) { push(room); return room.code; }
  const free = room.seats.findIndex((s) => !s);
  if (free < 0 || room.game) throw new HttpError(409, 'Cette partie est déjà complète.');
  leave(p);
  seat(room, p, free);
  userRoom.set(p.key, room.code);
  if (!startIfFull(room)) { push(room); changed(); }
  return room.code;
}

function leave(p) {
  const code = userRoom.get(p.key);
  userRoom.delete(p.key);
  const room = code && rooms.get(code);
  if (!room) return;
  const at = room.seats.findIndex((s) => s && s.key === p.key);
  if (at >= 0) room.seats[at] = null;
  room.rights.delete(p.key);
  // La partie s'arrête ; les joueurs restants se tassent et la table se rouvre.
  reopen(room);
  if (!room.seats.some(Boolean)) { rooms.delete(room.code); changed(); return; }
  if (!room.seats.some((s) => s && s.key === room.host)) room.host = room.seats.find(Boolean).key;
  room.seats.forEach((s) => s && realtime.sendTo(s.key, 'notice', { text: `${p.name} a quitté la partie.` }));
  push(room);
  changed();
}

function currentRoom(p) {
  const code = userRoom.get(p.key);
  const room = code && rooms.get(code);
  if (!room) throw new HttpError(409, 'Tu n\'es dans aucune partie.');
  return { room, seat: room.seats.findIndex((s) => s && s.key === p.key) };
}

function action(p, body) {
  const { room, seat } = currentRoom(p);
  const g = room.game;
  if (!g) return;
  switch (body.type) {
    case 'discard': g.discard(seat, body.uids); break;
    case 'play': g.playCard(seat, body.uid); break;
    case 'ready': g.setReady(seat); break;
    default: throw new HttpError(400, 'Action inconnue.');
  }
}

function chat(p, text) {
  const { room, seat } = currentRoom(p);
  const t = String(text || '').trim().slice(0, 200);
  if (!t) return;
  room.seats.forEach((s) => s && realtime.sendTo(s.key, 'chat', { seat, text: t }));
}

function roomCodeOf(key) { return userRoom.get(key) || null; }

// Où en est un joueur : libre, en attente dans un salon, ou en pleine partie.
function statusOf(key) {
  const room = rooms.get(userRoom.get(key));
  if (!room) return 'free';
  return room.game ? 'playing' : 'waiting';
}

// Un joueur change d'avatar : sa place et l'accueil suivent.
function refreshProfile(p) {
  const room = rooms.get(userRoom.get(p.key));
  if (!room) return;
  const seat = room.seats.find((s) => s && s.key === p.key);
  if (seat) { seat.icon = p.icon; seat.color = p.color; push(room); changed(); }
}

function roomOf(key) { return rooms.get(userRoom.get(key)) || null; }

// Parties qui attendent encore des joueurs, visibles depuis l'accueil.
function listOpen() {
  const out = [];
  for (const room of rooms.values()) {
    if (room.game || !room.seats.some((s) => !s)) continue;
    if (!room.seats.some((s) => s && realtime.isOnline(s.key))) continue; // table fantôme en sursis
    const host = room.seats.find((s) => s && s.key === room.host) || room.seats.find(Boolean);
    out.push({
      code: room.code,
      target: room.target,
      size: room.size,
      count: room.seats.filter(Boolean).length,
      host: host ? host.key : null,
      players: room.seats.map((s) => (s ? { key: s.key, name: s.name, icon: s.icon, color: s.color } : null)),
      createdAt: room.createdAt,
    });
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

// La présence change l'affichage des joueurs connectés.
const refresh = (key) => {
  const code = userRoom.get(key);
  const room = code && rooms.get(code);
  if (room) push(room);
};
realtime.bus.on('online', refresh);
realtime.bus.on('offline', refresh);

// Salons fantômes : quelqu'un crée une table puis quitte le site.
// À une table en attente, un joueur déconnecté perd sa place après un court délai
// (le temps de recharger la page) ; la table disparaît quand elle est vide.
// Une partie commencée dont plus personne n'est connecté est fermée au bout de 10 minutes.
const SEAT_GRACE = 30000 * TIME_SCALE;
const GAME_GRACE = 600000 * TIME_SCALE;
const offSince = new Map(); // clé joueur -> date de déconnexion

realtime.bus.on('offline', (key) => offSince.set(key, Date.now()));
realtime.bus.on('online', (key) => offSince.delete(key));

function offlineFor(key, now) {
  if (realtime.isOnline(key)) { offSince.delete(key); return 0; }
  if (!offSince.has(key)) offSince.set(key, now);
  return now - offSince.get(key);
}

function sweep() {
  const now = Date.now();
  for (const room of [...rooms.values()]) {
    if (room.game) {
      if (room.seats.every((s) => !s || offlineFor(s.key, now) > GAME_GRACE)) close(room);
      continue;
    }
    for (const s of room.seats.filter(Boolean)) {
      if (offlineFor(s.key, now) > SEAT_GRACE) leave(s);
    }
  }
  for (const key of offSince.keys()) if (!userRoom.has(key)) offSince.delete(key);
}

function close(room) {
  if (room.game) room.game.destroy();
  room.seats.forEach((s) => s && userRoom.delete(s.key));
  rooms.delete(room.code);
  changed();
}

setInterval(sweep, Math.max(50, 5000 * TIME_SCALE)).unref();

module.exports = { MAX, sweep, start, create, join, leave, action, chat, sendState, stateFor, roomCodeOf, statusOf, roomOf, listOpen, refreshProfile, events };
