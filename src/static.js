'use strict';
// Fichiers du client. CSS et JS sont servis avec une empreinte (?v=hash) et un cache long ;
// index.html et sw.js ne sont jamais mis en cache.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PUBLIC_DIR } = require('./config');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

const hashCache = new Map(); // chemin -> { mtime, hash }

function fileHash(abs) {
  const st = fs.statSync(abs);
  const c = hashCache.get(abs);
  if (c && c.mtime === st.mtimeMs) return c.hash;
  const hash = crypto.createHash('sha1').update(fs.readFileSync(abs)).digest('hex').slice(0, 10);
  hashCache.set(abs, { mtime: st.mtimeMs, hash });
  return hash;
}

function resolvePublic(p) {
  const abs = path.normalize(path.join(PUBLIC_DIR, p));
  if (!abs.startsWith(PUBLIC_DIR + path.sep)) return null;
  return abs;
}

// Ajoute l'empreinte à chaque CSS / JS local référencé dans une page.
function versionHtml(html) {
  return html.replace(/(href|src)="((?:css|js)\/[\w./-]+\.(?:css|js))"/g, (all, attr, rel) => {
    const abs = resolvePublic(rel);
    try { return `${attr}="${rel}?v=${fileHash(abs)}"`; } catch { return all; }
  });
}

function serveStatic(req, res, pathname, query) {
  let p = pathname;
  if (p.endsWith('/')) p += 'index.html';
  const abs = resolvePublic(p);
  if (!abs) { res.writeHead(403); return res.end(); }
  fs.readFile(abs, (err, data) => {
    if (err) {
      // Application d'une seule page : toute adresse inconnue sans extension renvoie l'accueil.
      if (!path.extname(p)) return serveStatic(req, res, '/', query);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Introuvable');
    }
    const ext = path.extname(abs);
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
    if (ext === '.html') {
      data = Buffer.from(versionHtml(data.toString('utf8')));
      headers['Cache-Control'] = 'no-cache';
    } else if (path.basename(abs) === 'sw.js') {
      headers['Cache-Control'] = 'no-cache';
    } else if (query.has('v')) {
      headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    } else {
      headers['Cache-Control'] = 'public, max-age=3600';
    }
    res.writeHead(200, headers);
    res.end(data);
  });
}

module.exports = { serveStatic, fileHash, resolvePublic };
