'use strict';
const { getSetting } = require('../db');
const groups = require('../groups');
// Invitations entre joueurs connectés : 45 secondes pour accepter ou refuser.
const crypto = require('crypto');
const realtime = require('../realtime');
const presence = require('../presence');
const rooms = require('./rooms');
const { HttpError } = require('../http');
const { TIME_SCALE } = require('../config');

const INVITE_SECONDS = 45;
const MAX_PENDING = 5;
const invites = new Map(); // id -> invitation

const pub = (inv) => ({
  id: inv.id, from: inv.from, room: inv.room, target: inv.target, size: inv.size,
  expiresAt: inv.expiresAt, seconds: INVITE_SECONDS,
});

function drop(inv) {
  clearTimeout(inv.timer);
  invites.delete(inv.id);
  realtime.sendTo(inv.to, 'invite-end', { id: inv.id });
}

function send(p, body) {
  const toKey = String(body.to || '');
  if (!getSetting('invites')) throw new HttpError(403, 'Les invitations sont désactivées.');
  if (!p.rights || !p.rights.invite) throw new HttpError(403, 'Tu ne peux pas inviter de joueurs.');
  if (toKey === p.key) throw new HttpError(400, 'Tu ne peux pas t\'inviter toi-même.');
  const target = presence.profileOf(toKey);
  if (!target || target.root || !target.visible || !realtime.isOnline(toKey)) throw new HttpError(404, 'Ce joueur n\'est plus connecté.');
  presence.seen(p);
  if (!presence.shareGroup(presence.profileOf(p.key), target, groups.defaultId())) throw new HttpError(403, `Tu n'as aucun groupe en commun avec ${target.name}.`);
  if (rooms.statusOf(toKey) === 'playing') throw new HttpError(409, `${target.name} est déjà en partie.`);
  const mine = [...invites.values()].filter((i) => i.fromKey === p.key);
  if (mine.some((i) => i.to === toKey)) throw new HttpError(409, `Invitation déjà envoyée à ${target.name}.`);
  if (mine.length >= MAX_PENDING) throw new HttpError(429, 'Trop d\'invitations en attente. Patiente un peu.');

  // On invite dans sa partie en attente, ou dans une nouvelle partie.
  let room = rooms.roomOf(p.key);
  if (room && room.game) throw new HttpError(409, 'Termine ta partie avant d\'inviter quelqu\'un.');
  if (room && !room.seats.some((s) => !s)) throw new HttpError(409, 'Ta table est déjà complète.');
  if (room && room.seats.some((s) => s && s.key === toKey)) throw new HttpError(409, `${target.name} est déjà à ta table.`);
  if (!room) {
    require('../access').checkFormat(p, body.players);
    rooms.create(p, body.target, body.players);
    room = rooms.roomOf(p.key);
  }

  const inv = {
    id: crypto.randomBytes(6).toString('hex'),
    fromKey: p.key,
    from: { key: p.key, name: p.name, icon: p.icon, color: p.color },
    to: toKey,
    room: room.code,
    target: room.target,
    size: room.size,
    expiresAt: Date.now() + INVITE_SECONDS * 1000,
  };
  inv.timer = setTimeout(() => {
    if (!invites.has(inv.id)) return;
    drop(inv);
    realtime.sendTo(inv.fromKey, 'notice', { text: `${target.name} n'a pas répondu à ton invitation.` });
  }, Math.max(1, INVITE_SECONDS * 1000 * TIME_SCALE));
  invites.set(inv.id, inv);
  realtime.sendTo(toKey, 'invite', pub(inv));
  return { id: inv.id, room: room.code };
}

function mineTo(p, id) {
  const inv = invites.get(String(id));
  if (!inv || inv.to !== p.key) throw new HttpError(404, 'Cette invitation n\'est plus valable.');
  return inv;
}

function accept(p, id) {
  const inv = mineTo(p, id);
  drop(inv);
  const code = rooms.join(p, inv.room); // lève une erreur si la table est complète ou fermée
  realtime.sendTo(inv.fromKey, 'notice', { text: `${p.name} a accepté ton invitation.`, kind: 'ok' });
  return { room: code };
}

function decline(p, id) {
  const inv = mineTo(p, id);
  drop(inv);
  realtime.sendTo(inv.fromKey, 'notice', { text: `${p.name} a refusé ton invitation.` });
  return { ok: true };
}

// Invitations encore valables, renvoyées à la reconnexion.
function pendingFor(key) {
  return [...invites.values()].filter((i) => i.to === key).map(pub);
}

// Un joueur qui se déconnecte n'est plus invitable ; ses invitations reçues tombent.
// Un court délai de grâce évite de les perdre quand on recharge la page.
realtime.bus.on('offline', (key) => setTimeout(() => {
  if (realtime.isOnline(key)) return;
  for (const inv of [...invites.values()]) {
    if (inv.to === key) {
      drop(inv);
      const t = presence.profileOf(key);
      realtime.sendTo(inv.fromKey, 'notice', { text: `${t ? t.name : 'Ce joueur'} s'est déconnecté.` });
    }
  }
}, Math.max(1, 5000 * TIME_SCALE)).unref());

module.exports = { send, accept, decline, pendingFor };
