'use strict';
// Administration (super admin et root) : joueurs, groupes et droits, réglages, données.
const fs = require('fs');
const { route, readJson, HttpError } = require('../http');
const { requireSuper } = require('../access');
const accounts = require('../accounts');
const groups = require('../groups');
const stats = require('../game/stats');
const achievements = require('../achievements');
const backups = require('../backups');
const presence = require('../presence');
const realtime = require('../realtime');
const rooms = require('../game/rooms');
const lobby = require('../lobby');
const { allSettings, setSetting } = require('../db');

// Après un changement de statut, de groupe ou de droits : les joueurs connectés sont mis à jour en direct.
function refreshOnline() {
  for (const key of realtime.onlineKeys()) {
    if (!key.startsWith('u')) continue;
    const p = accounts.principalById(key.slice(1));
    if (!p) continue;
    presence.seen(p);
    realtime.sendTo(key, 'me', { user: accounts.selfOf(p), settings: allSettings() });
  }
  lobby.schedule();
}

// ---------- Joueurs ----------
route('GET', '/api/admin/players', async (req) => {
  requireSuper(req);
  return { players: accounts.listUsers().map((u) => ({ ...u, online: realtime.isOnline(u.key) })), groups: groups.list(), statuses: accounts.STATUSES };
});
route('POST', '/api/admin/players', async (req) => {
  const me = requireSuper(req);
  const id = await accounts.adminCreate(me, await readJson(req));
  return { id };
});
route('POST', '/api/admin/players/:id/status', async (req, res, params) => {
  const me = requireSuper(req);
  accounts.adminSetStatus(me, params.id, (await readJson(req)).status);
  refreshOnline();
  return { ok: true };
});
route('POST', '/api/admin/players/:id/groups', async (req, res, params) => {
  const me = requireSuper(req);
  const id = accounts.adminCheck(me, params.id);
  groups.setUserGroups(id, (await readJson(req)).groups);
  refreshOnline();
  return { groups: groups.groupsOf(id).map((g) => ({ id: g.id, name: g.name, color: g.color })) };
});
route('POST', '/api/admin/players/:id/password', async (req, res, params) => {
  const me = requireSuper(req);
  const id = await accounts.adminSetPassword(me, params.id, (await readJson(req)).password);
  realtime.kick('u' + id);
  return { ok: true };
});
route('POST', '/api/admin/players/:id/reset', async (req, res, params) => {
  const me = requireSuper(req);
  const id = accounts.adminCheck(me, params.id);
  const b = await readJson(req);
  if (b.stats) stats.resetUser(id);
  if (b.achievements) achievements.resetUser(id);
  if (b.stats && !b.achievements) achievements.evaluate(id);
  return { ok: true };
});
route('POST', '/api/admin/players/:id/delete', async (req, res, params) => {
  const me = requireSuper(req);
  const id = accounts.adminDelete(me, params.id);
  rooms.leave({ key: 'u' + id });
  realtime.kick('u' + id);
  lobby.schedule();
  return { ok: true };
});

// ---------- Groupes et droits ----------
route('GET', '/api/admin/groups', async (req) => {
  requireSuper(req);
  return { groups: groups.list(), rights: groups.RIGHTS, template: groups.template(), colors: groups.COLORS };
});
route('POST', '/api/admin/groups', async (req) => {
  requireSuper(req);
  return { group: groups.create(await readJson(req)) };
});
route('POST', '/api/admin/groups/:id', async (req, res, params) => {
  requireSuper(req);
  const g = groups.update(params.id, await readJson(req));
  refreshOnline();
  return { group: g };
});
route('POST', '/api/admin/groups/:id/delete', async (req, res, params) => {
  requireSuper(req);
  groups.remove(params.id);
  refreshOnline();
  return { ok: true };
});
route('POST', '/api/admin/template', async (req) => {
  requireSuper(req);
  const rights = groups.cleanRights({ ...groups.template(), ...(await readJson(req)).rights });
  setSetting('groupTemplate', rights);
  return { template: rights };
});

// ---------- Réglages ----------
const SWITCHES = ['registration', 'guests', 'invites', 'achievements', 'showGroups', 'showStatus'];
route('GET', '/api/admin/settings', async (req) => { requireSuper(req); return { settings: allSettings() }; });
route('POST', '/api/admin/settings', async (req) => {
  requireSuper(req);
  const b = await readJson(req);
  for (const k of SWITCHES) if (typeof b[k] === 'boolean') setSetting(k, b[k]);
  if (b.achievements === true) achievements.catchUp();
  refreshOnline();
  return { settings: allSettings() };
});

// ---------- Données ----------
route('GET', '/api/admin/backups', async (req) => { requireSuper(req); return { backups: backups.list() }; });

function sendFile(res, file, name, remove) {
  const size = fs.statSync(file).size;
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': size, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
  const st = fs.createReadStream(file);
  st.pipe(res);
  if (remove) st.on('close', () => fs.unlink(file, () => {}));
}
route('GET', '/api/admin/backups/now', async (req, res) => {
  requireSuper(req);
  const f = backups.instant();
  sendFile(res, f, `cribbage-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.db`, true);
  return undefined;
});
route('GET', '/api/admin/backups/:name', async (req, res, params) => {
  requireSuper(req);
  const f = backups.fileOf(params.name);
  if (!f) throw new HttpError(404, 'Sauvegarde introuvable.');
  sendFile(res, f, params.name, false);
  return undefined;
});
route('POST', '/api/admin/reset', async (req) => {
  requireSuper(req);
  const b = await readJson(req);
  if (b.category === 'stats') stats.resetAll();
  else if (b.category === 'achievements') achievements.resetAll();
  else if (b.category === 'content') achievements.restore();
  else throw new HttpError(400, 'Catégorie inconnue.');
  if (b.category !== 'achievements') achievements.catchUp();
  return { ok: true };
});
