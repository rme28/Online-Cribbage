'use strict';
// Temps réel par Server-Sent Events : un flux par onglet, regroupés par joueur.
const { EventEmitter } = require('events');

const clients = new Map(); // userKey -> Set(res)
const bus = new EventEmitter(); // 'online' / 'offline' (userKey)

function frame(event, data) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function open(req, res, userKey) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, no-transform', // no-transform : pas de compression par un proxy, qui retiendrait les messages
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // pas de mise en tampon derrière nginx
  });
  // Un premier bloc assez gros pour que les proxys qui accumulent avant d'envoyer se vident tout de suite.
  res.write(`:${' '.repeat(2048)}\nretry: 2000\n\n`);
  let set = clients.get(userKey);
  const first = !set;
  if (!set) { set = new Set(); clients.set(userKey, set); }
  set.add(res);
  req.socket.setKeepAlive(true);
  req.socket.setTimeout(0);
  const close = () => {
    const s = clients.get(userKey);
    if (!s) return;
    s.delete(res);
    if (!s.size) { clients.delete(userKey); bus.emit('offline', userKey); }
  };
  req.on('close', close);
  res.on('error', close);
  if (first) bus.emit('online', userKey);
  return res;
}

function sendTo(userKey, event, data) {
  const set = clients.get(userKey);
  if (!set) return;
  const f = frame(event, data);
  for (const res of set) { try { res.write(f); } catch { /* flux fermé */ } }
}

function sendRes(res, event, data) {
  try { res.write(frame(event, data)); } catch { /* flux fermé */ }
}

function broadcast(event, data) {
  const f = frame(event, data);
  for (const set of clients.values()) for (const res of set) { try { res.write(f); } catch { /* flux fermé */ } }
}

function isOnline(userKey) { return clients.has(userKey); }
function onlineKeys() { return [...clients.keys()]; }

// Ferme tous les flux d'un joueur (déconnexion).
function kick(userKey) {
  const set = clients.get(userKey);
  if (!set) return;
  for (const res of set) { try { res.end(); } catch { /* déjà fermé */ } }
}

// Garde les connexions ouvertes derrière les proxys ; le client s'en sert pour voir si le flux est vivant.
setInterval(() => {
  for (const set of clients.values()) for (const res of set) { try { res.write('event: ping\ndata: 0\n\n'); } catch { /* fermé */ } }
}, 15000).unref();

module.exports = { open, sendTo, sendRes, broadcast, isOnline, onlineKeys, kick, bus };
