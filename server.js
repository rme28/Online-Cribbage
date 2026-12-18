'use strict';
// Démarrage du serveur : HTTP, API, fichiers du client.
const http = require('http');
const { PORT } = require('./src/config');
const { match, sendJson, setSecurityHeaders, HttpError } = require('./src/http');
const { serveStatic } = require('./src/static');
const { ensureRoot } = require('./src/accounts');
require('./src/routes');

const server = http.createServer(async (req, res) => {
  setSecurityHeaders(res);
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400); return res.end(); }
  const pathname = url.pathname;

  if (pathname === '/healthz' || pathname === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }

  if (pathname.startsWith('/api/')) {
    const m = match(req.method, pathname);
    if (!m) return sendJson(res, 404, { error: 'Route inconnue.' });
    try {
      const out = await m.handler(req, res, m.params, url);
      if (out !== undefined && !res.headersSent) sendJson(res, 200, out);
    } catch (e) {
      if (res.headersSent) return;
      if (e instanceof HttpError) return sendJson(res, e.status, { error: e.message });
      console.error('Erreur :', e);
      sendJson(res, 500, { error: 'Erreur du serveur. Réessaie.' });
    }
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  serveStatic(req, res, pathname, url.searchParams);
});

ensureRoot().then(() => {
  require('./src/achievements').catchUp();
  require('./src/backups').start();
  server.listen(PORT, () => console.log(`Cribbage en ligne sur le port ${PORT}`));
});

// Arrêt propre : on ferme les connexions puis on quitte.
function stop() {
  server.close(() => process.exit(0));
  server.closeAllConnections();
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
