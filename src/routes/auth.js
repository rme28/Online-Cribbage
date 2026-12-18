'use strict';
// Connexion, inscription, invités et informations sur le joueur connecté.
const { route, readJson, HttpError } = require('../http');
const accounts = require('../accounts');
const { getSetting, allSettings } = require('../db');
const rooms = require('../game/rooms');
const realtime = require('../realtime');

function me(p) {
  return {
    user: p ? accounts.selfOf(p) : null,
    room: p ? rooms.roomCodeOf(p.key) : null,
    settings: allSettings(),
    avatars: { icons: accounts.ICONS, colors: accounts.COLORS },
  };
}

route('GET', '/api/me', async (req) => me(accounts.currentUser(req)));

route('POST', '/api/auth/register', async (req, res) => {
  if (!getSetting('registration')) throw new HttpError(403, 'Les inscriptions sont fermées pour le moment.');
  return me(await accounts.register(req, res, await readJson(req)));
});

route('POST', '/api/auth/login', async (req, res) => me(await accounts.login(req, res, await readJson(req))));

route('POST', '/api/auth/guest', async (req, res) => {
  if (!getSetting('guests')) throw new HttpError(403, 'Le mode invité est fermé.');
  return me(accounts.loginGuest(req, res, await readJson(req)));
});

route('POST', '/api/auth/logout', async (req, res) => {
  const p = accounts.currentUser(req);
  if (p) {
    if (p.guest) rooms.leave(p);
    realtime.kick(p.key);
  }
  accounts.endSession(req, res);
  return { ok: true };
});
