'use strict';
// Flux temps réel du joueur connecté.
const { route } = require('../http');
const { requireUser } = require('../access');
const realtime = require('../realtime');
const presence = require('../presence');
const rooms = require('../game/rooms');
const lobby = require('../lobby');
const invites = require('../game/invites');

route('GET', '/api/events', async (req, res) => {
  const p = requireUser(req);
  presence.seen(p);
  const stream = realtime.open(req, res, p.key);
  rooms.sendState(p.key, stream);
  realtime.sendRes(stream, 'lobby', lobby.snapshot(p.key));
  for (const inv of invites.pendingFor(p.key)) realtime.sendRes(stream, 'invite', inv);
  return undefined; // réponse gérée par le flux
});
