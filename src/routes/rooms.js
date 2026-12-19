'use strict';
// Parties : créer, rejoindre, quitter, jouer, discuter.
const { route, readJson } = require('../http');
const { requirePlayer, checkFormat, can } = require('../access');
const { HttpError } = require('../http');
const rooms = require('../game/rooms');

route('POST', '/api/rooms', async (req) => {
  const p = requirePlayer(req);
  const body = await readJson(req);
  checkFormat(p);
  return { room: rooms.create(p, body.target) };
});

route('POST', '/api/rooms/:code/join', async (req, res, params) => {
  const p = requirePlayer(req);
  // On rejoint seulement une table visible dans les parties en attente (pas de code à partager).
  if (!can(p, 'online')) throw new HttpError(403, 'Tu ne vois pas les parties en attente.');
  checkFormat(p);
  return { room: rooms.join(p, params.code) };
});

route('POST', '/api/room/start', async (req) => {
  rooms.start(requirePlayer(req));
  return { ok: true };
});

route('GET', '/api/room/state', async (req) => ({ game: rooms.stateFor(requirePlayer(req).key) }));

route('POST', '/api/room/leave', async (req) => {
  rooms.leave(requirePlayer(req));
  return { ok: true };
});

route('POST', '/api/room/action', async (req) => {
  const p = requirePlayer(req);
  rooms.action(p, await readJson(req));
  return { ok: true };
});

route('POST', '/api/room/chat', async (req) => {
  const p = requirePlayer(req);
  rooms.chat(p, (await readJson(req)).text);
  return { ok: true };
});
