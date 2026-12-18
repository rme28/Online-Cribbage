'use strict';
// Présence : qui est connecté, avec son profil public et ce qu'il fait.
const realtime = require('./realtime');
const rooms = require('./game/rooms');

const profiles = new Map(); // clé joueur -> profil public

function seen(p) {
  const groups = p.groups || [];
  profiles.set(p.key, {
    key: p.key, name: p.name, icon: p.icon, color: p.color, guest: !!p.guest, root: p.role === 'root',
    rights: p.rights || {}, visible: !!(p.rights && p.rights.visible) && (!p.prefs || p.prefs.visible !== false),
    groupIds: p.guest ? ['default'] : groups.map((g) => g.id), groups: groups.filter((g) => groups.length > 1 || g.name !== 'Général').map((g) => ({ name: g.name, color: g.color })),
  });
}
// Deux joueurs partagent-ils un groupe ? (un invité est dans le groupe par défaut)
function shareGroup(a, b, defaultId) {
  const norm = (pr) => pr.groupIds.map((g) => (g === 'default' ? defaultId : g));
  const set = new Set(norm(a));
  return norm(b).some((g) => set.has(g));
}

function profileOf(key) { return profiles.get(key) || null; }

// Joueurs connectés (root exclu : il ne joue pas).
function list() {
  const out = [];
  for (const key of realtime.onlineKeys()) {
    const pr = profiles.get(key);
    if (!pr || pr.root || !pr.visible) continue;
    out.push({ key: pr.key, name: pr.name, icon: pr.icon, color: pr.color, guest: pr.guest, groups: pr.groups, status: rooms.statusOf(key), room: rooms.roomCodeOf(key) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

module.exports = { seen, profileOf, list, shareGroup };
