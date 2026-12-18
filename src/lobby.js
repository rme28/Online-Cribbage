'use strict';
// Accueil en direct : parties en attente et joueurs connectés, diffusés à tous.
const realtime = require('./realtime');
const presence = require('./presence');
const rooms = require('./game/rooms');

const { getSetting } = require('./db');

// Chacun ne voit que ce que ses droits permettent.
function snapshot(key) {
  const me = key ? presence.profileOf(key) : null;
  if (me && !me.root && !me.rights.online) return { rooms: [], online: [], hidden: true };
  return { rooms: rooms.listOpen(), online: presence.list(), invites: getSetting('invites') };
}
function broadcastAll() {
  for (const key of realtime.onlineKeys()) realtime.sendTo(key, 'lobby', snapshot(key));
}

let timer = null;
// Regroupe les changements rapprochés en une seule diffusion.
function schedule() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; broadcastAll(); }, 120);
}

rooms.events.on('change', schedule);
realtime.bus.on('online', schedule);
realtime.bus.on('offline', schedule);

module.exports = { snapshot, schedule };
