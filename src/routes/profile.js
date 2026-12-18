'use strict';
// Profil du joueur connecté : avatar, réglages, statistiques, sécurité.
const { route, readJson } = require('../http');
const { requireUser } = require('../access');
const accounts = require('../accounts');
const stats = require('../game/stats');
const rooms = require('../game/rooms');
const presence = require('../presence');
const lobby = require('../lobby');
const realtime = require('../realtime');
const achievements = require('../achievements');
const { ELEMENTS } = require('../game/elements');
const { requireRight, can } = require('../access');
const { getSetting } = require('../db');

route('POST', '/api/profile/avatar', async (req) => {
  const p = accounts.updateAvatar(requireUser(req), await readJson(req));
  presence.seen(p);
  rooms.refreshProfile(p);
  lobby.schedule();
  return { user: accounts.selfOf(p) };
});

route('POST', '/api/profile/prefs', async (req) => {
  const p = accounts.updatePrefs(requireUser(req), await readJson(req));
  presence.seen(p);
  lobby.schedule();
  return { user: accounts.selfOf(p) };
});

route('GET', '/api/profile/stats', async (req) => {
  const p = requireUser(req);
  return { stats: p.guest ? null : stats.summary(p.id), sessions: accounts.sessionCount(p) };
});

route('POST', '/api/profile/password', async (req) => accounts.changePassword(req, requireUser(req), await readJson(req)));

route('POST', '/api/profile/logout-others', async (req) => accounts.logoutOthers(req, requireUser(req)));

route('POST', '/api/profile/delete', async (req, res) => {
  const p = requireUser(req);
  const r = await accounts.deleteAccount(req, res, p, await readJson(req));
  rooms.leave(p);
  realtime.kick(p.key);
  return r;
});

// ---------- Progression et référence ----------
route('GET', '/api/reference', async (req) => { requireUser(req); return { elements: ELEMENTS }; });

route('GET', '/api/progression', async (req) => {
  const p = requireUser(req);
  return { elements: ELEMENTS, progression: p.guest || p.role === 'root' ? null : stats.progression(p.id) };
});

// ---------- Succès ----------
route('GET', '/api/achievements', async (req) => {
  const p = requireUser(req);
  return {
    enabled: getSetting('achievements'),
    canEdit: can(p, 'editAchievements'),
    triggers: Object.entries(achievements.TRIGGERS).map(([id, t]) => ({ id, label: t.label })),
    list: achievements.listFor(p.guest || p.role === 'root' ? null : p.id),
  };
});
route('POST', '/api/achievements/describe', async (req) => {
  requireRight(req, 'editAchievements');
  const b = await readJson(req);
  return { description: achievements.describe(b.trigger, Number(b.threshold) || 1, Number(b.players) || 0) };
});
route('POST', '/api/achievements', async (req) => {
  requireRight(req, 'editAchievements');
  return { achievement: achievements.create(await readJson(req)) };
});
route('POST', '/api/achievements/:id', async (req, res, params) => {
  requireRight(req, 'editAchievements');
  return { achievement: achievements.update(params.id, await readJson(req)) };
});
route('POST', '/api/achievements/:id/delete', async (req, res, params) => {
  requireRight(req, 'editAchievements');
  achievements.remove(params.id);
  return { ok: true };
});

// ---------- Profil d'un autre joueur ----------
route('GET', '/api/players/:key', async (req, res, params) => {
  const me = requireUser(req);
  const self = params.key === me.key;
  const admin = me.role === 'root' || me.role === 'superadmin';
  if (!self && !admin && !can(me, 'profiles')) throw new (require('../http').HttpError)(403, 'Tu ne peux pas voir le profil des autres joueurs.');
  const m = /^u(\d+)$/.exec(params.key);
  const p = m ? accounts.principalById(m[1]) : null;
  if (!p || p.role === 'root' || (!self && !admin && p.role === 'isolated')) {
    const g = presence.profileOf(params.key);
    if (g && g.guest) return { user: { key: g.key, name: g.name, icon: g.icon, color: g.color, guest: true }, guest: true };
    throw new (require('../http').HttpError)(404, 'Profil introuvable.');
  }
  const unlocked = achievements.listFor(p.id).filter((a) => a.unlockedAt);
  return {
    user: { ...accounts.publicOf(p), createdAt: p.createdAt, status: getSetting('showStatus') ? p.role : null },
    stats: stats.summary(p.id),
    achievements: getSetting('achievements') ? unlocked : [],
    online: realtime.isOnline(p.key),
  };
});
