'use strict';
// Contrôle des droits, appliqué côté serveur sur chaque route.
const { HttpError } = require('./http');
const { currentUser } = require('./accounts');

function requireUser(req) {
  const p = currentUser(req);
  if (!p) throw new HttpError(401, 'Connecte-toi pour continuer.');
  return p;
}

// root administre mais ne joue pas.
function requirePlayer(req) {
  const p = requireUser(req);
  if (p.role === 'root') throw new HttpError(403, 'Le compte root ne joue pas.');
  return p;
}

// Droit précis, cumulé sur les groupes du joueur (voir groups.js).
function can(p, right) { return !!(p && p.rights && p.rights[right]); }
function requireRight(req, right, msg) {
  const p = requireUser(req);
  if (!can(p, right)) throw new HttpError(403, msg || 'Tu n\'as pas accès à cette fonction.');
  return p;
}
// Administration : super admin et root.
function requireSuper(req) {
  const p = requireUser(req);
  if (p.role !== 'root' && p.role !== 'superadmin') throw new HttpError(403, 'Réservé aux super admins.');
  return p;
}
function checkFormat(p, players) {
  const n = [2, 3, 4].includes(Number(players)) ? Number(players) : 2;
  if (!can(p, 'play' + n)) throw new HttpError(403, n === 4 ? 'Les parties à 4 ne te sont pas ouvertes.' : `Les parties à ${n} joueurs ne te sont pas ouvertes.`);
}

module.exports = { requireUser, requirePlayer, requireRight, requireSuper, can, checkFormat };
