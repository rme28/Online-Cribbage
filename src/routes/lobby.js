'use strict';
// Accueil en direct et invitations.
const { route, readJson } = require('../http');
const { requireUser, requirePlayer } = require('../access');
const lobby = require('../lobby');
const invites = require('../game/invites');

route('GET', '/api/lobby', async (req) => {
  const p = requireUser(req);
  require('../presence').seen(p);
  return lobby.snapshot(p.key);
});

route('POST', '/api/invites', async (req) => {
  const p = requirePlayer(req);
  return invites.send(p, await readJson(req));
});

route('POST', '/api/invites/:id/accept', async (req, res, params) => invites.accept(requirePlayer(req), params.id));

route('POST', '/api/invites/:id/decline', async (req, res, params) => invites.decline(requirePlayer(req), params.id));
