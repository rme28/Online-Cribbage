'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Game } = require('./game');

const PORT = Number(process.env.PORT || 8080);
const PUBLIC = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};

// ---------- Fichiers statiques ----------
const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (p === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.normalize(path.join(PUBLIC, p));
  if (!f.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Introuvable'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------- Salons ----------
const rooms = new Map();
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newCode() {
  let code;
  do { code = Array.from({ length: 5 }, () => ALPHA[crypto.randomInt(ALPHA.length)]).join(''); } while (rooms.has(code));
  return code;
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function playersInfo(room) {
  return room.seats.map((s) => (s ? { name: s.name, connected: !!(s.ws && s.ws.readyState === 1) } : null));
}

function broadcast(room) {
  room.lastActive = Date.now();
  const players = playersInfo(room);
  room.seats.forEach((s, i) => {
    if (!s || !s.ws) return;
    const base = room.game ? room.game.view(i) : { phase: 'waiting', target: room.target, scores: [0, 0], backs: [0, 0], events: [] };
    send(s.ws, { t: 'state', s: { ...base, you: i, players, room: room.code } });
  });
}

function attach(room, seat, ws) {
  const s = room.seats[seat];
  if (s.ws && s.ws !== ws) { try { s.ws.close(4000, 'remplacé'); } catch {} }
  s.ws = ws;
  ws.room = room;
  ws.seat = seat;
  send(ws, { t: 'joined', room: room.code, token: s.token, seat, target: room.target });
  if (room.seats[0] && room.seats[1] && !room.game) {
    room.game = new Game(room.target, () => broadcast(room));
    room.game.start();
    return; // start() diffuse l'état
  }
  broadcast(room);
}

const cleanName = (n) => String(n || '').replace(/[<>]/g, '').trim().slice(0, 16) || 'Joueur';

function handle(ws, msg) {
  if (!msg || typeof msg !== 'object') return;
  switch (msg.t) {
    case 'create': {
      const code = newCode();
      const room = { code, target: Number(msg.target) === 61 ? 61 : 121, seats: [null, null], game: null, lastActive: Date.now() };
      room.seats[0] = { name: cleanName(msg.name), token: crypto.randomBytes(16).toString('hex'), ws: null };
      rooms.set(code, room);
      attach(room, 0, ws);
      break;
    }
    case 'join': {
      const room = rooms.get(String(msg.room || '').toUpperCase().trim());
      if (!room) return send(ws, { t: 'error', msg: 'Partie introuvable. Vérifiez le code.' });
      const seat = room.seats.findIndex((s) => !s);
      if (seat < 0) return send(ws, { t: 'error', msg: 'Cette partie est déjà complète.' });
      room.seats[seat] = { name: cleanName(msg.name), token: crypto.randomBytes(16).toString('hex'), ws: null };
      attach(room, seat, ws);
      break;
    }
    case 'resume': {
      const room = rooms.get(String(msg.room || '').toUpperCase());
      const seat = room ? room.seats.findIndex((s) => s && s.token === msg.token) : -1;
      if (seat < 0) return send(ws, { t: 'expired' });
      attach(room, seat, ws);
      break;
    }
    case 'discard':
      if (ws.room && ws.room.game) ws.room.game.discard(ws.seat, msg.uids);
      break;
    case 'play':
      if (ws.room && ws.room.game) ws.room.game.playCard(ws.seat, msg.uid);
      break;
    case 'ready':
      if (ws.room && ws.room.game) ws.room.game.setReady(ws.seat);
      break;
    case 'chat': {
      const text = String(msg.text || '').trim().slice(0, 200);
      if (!ws.room || !text) return;
      ws.room.seats.forEach((s) => s && send(s.ws, { t: 'chat', seat: ws.seat, text }));
      break;
    }
    case 'leave': {
      const room = ws.room;
      if (!room) return;
      room.seats[ws.seat] = null;
      ws.room = null;
      if (room.game) { room.game.destroy(); room.game = null; }
      if (!room.seats[0] && !room.seats[1]) rooms.delete(room.code);
      else room.seats.forEach((s) => s && send(s.ws, { t: 'left' }));
      // l'adversaire restant retrouve un salon en attente
      if (room.seats[1] && !room.seats[0]) { room.seats[0] = room.seats[1]; room.seats[1] = null; if (room.seats[0].ws) room.seats[0].ws.seat = 0; room.seats[0].ws && send(room.seats[0].ws, { t: 'joined', room: room.code, token: room.seats[0].token, seat: 0, target: room.target }); }
      if (rooms.has(room.code)) broadcast(room);
      break;
    }
    case 'ping':
      send(ws, { t: 'pong' });
      break;
    default:
  }
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    try { handle(ws, msg); } catch (e) { console.error('Erreur :', e); }
  });
  ws.on('close', () => {
    const room = ws.room;
    if (room && room.seats[ws.seat] && room.seats[ws.seat].ws === ws) {
      room.seats[ws.seat].ws = null;
      broadcast(room);
    }
  });
});

// Maintien des connexions + ménage des salons inactifs
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  }
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyone = room.seats.some((s) => s && s.ws && s.ws.readyState === 1);
    if (!anyone && now - room.lastActive > 2 * 3600 * 1000) {
      if (room.game) room.game.destroy();
      rooms.delete(code);
    }
  }
}, 30000).unref();

server.listen(PORT, () => console.log(`Cribbage en ligne sur le port ${PORT}`));

process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));
