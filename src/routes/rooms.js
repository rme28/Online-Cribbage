'use strict';
// Parties : créer, rejoindre, quitter, jouer, discuter.
const { route, readJson } = require('../http');
const { requirePlayer, checkFormat } = require('../access');
const rooms = require('../game/rooms');

route('POST', '/api/rooms', async (req) => {
  const p = requirePlayer(req);
  const body = await readJson(req);
  checkFormat(p, body.players);
  return { room: rooms.create(p, body.target, body.players) };
});

route('POST', '/api/rooms/:code/join', async (req, res, params) => {
  const p = requirePlayer(req);
  const size = rooms.sizeOf(params.code);
  if (size) checkFormat(p, size);
  return { room: rooms.join(p, params.code) };
});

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
