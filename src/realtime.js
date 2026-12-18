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
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // pas de mise en tampon derrière nginx
  });
  res.write('retry: 2000\n\n');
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

// Garde les connexions ouvertes derrière les proxys.
setInterval(() => {
  for (const set of clients.values()) for (const res of set) { try { res.write(': ping\n\n'); } catch { /* fermé */ } }
}, 25000).unref();

module.exports = { open, sendTo, sendRes, broadcast, isOnline, onlineKeys, kick, bus };
