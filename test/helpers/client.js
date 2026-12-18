'use strict';
// Client de test : garde son cookie, appelle l'API et écoute le flux temps réel.
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const http = require('http');

// Requête HTTP sans connexion persistante, pour que les tests se terminent proprement.
function request(base, method, p, headers, body) {
  return new Promise((resolve, reject) => {
    const req = http.request(base + p, { method, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ res, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.setTimeout(10000, () => req.destroy(new Error('délai dépassé')));
    if (body) req.write(body);
    req.end();
  });
}

class Client {
  constructor(base) { this.base = base; this.cookie = ''; this.events = []; this.listeners = []; this.state = null; }

  async call(method, p, body) {
    if (this.closed) throw Object.assign(new Error('client fermé'), { status: 0 });
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookie) headers.Cookie = this.cookie;
    const { res, text } = await request(this.base, method, p, headers, body !== undefined ? JSON.stringify(body) : null);
    for (const c of [].concat(res.headers['set-cookie'] || [])) {
      const kv = c.split(';')[0];
      if (kv.startsWith('sid=')) this.cookie = kv.endsWith('=') ? '' : kv;
    }
    let data = null;
    try { data = JSON.parse(text); } catch { /* vide */ }
    if (res.statusCode >= 400) { const e = new Error((data && data.error) || res.statusCode); e.status = res.statusCode; throw e; }
    return data;
  }

  // Ouvre le flux SSE et range chaque événement reçu.
  listen() {
    return new Promise((resolve, reject) => {
      const req = http.request(this.base + '/api/events', { headers: { Cookie: this.cookie }, agent: false }, (res) => {
        if (res.statusCode !== 200) { reject(new Error('SSE ' + res.statusCode)); res.resume(); return; }
        res.setEncoding('utf8');
        let buf = '';
        res.on('data', (d) => {
          buf += d;
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
            const ev = /^event: (.*)$/m.exec(chunk);
            const data = /^data: (.*)$/m.exec(chunk);
            if (!ev || !data) continue;
            const msg = { event: ev[1], data: JSON.parse(data[1]) };
            if (msg.event === 'game') this.state = msg.data;
            this.events.push(msg);
            this.listeners.forEach((fn) => fn(msg));
          }
        });
        resolve();
      });
      req.on('error', () => { /* flux fermé */ });
      req.end();
      this.req = req;
    });
  }
  on(fn) { this.listeners.push(fn); }
  close() { this.closed = true; if (this.req) this.req.destroy(); }
  // Ferme seulement le flux temps réel, comme un onglet qu'on quitte.
  disconnect() { if (this.req) this.req.destroy(); this.req = null; }

  // Attend un événement temps réel précis (déjà reçu ou à venir).
  waitEvent(name, pred = () => true, ms = 8000) {
    return new Promise((resolve, reject) => {
      const hit = this.events.find((m) => m.event === name && pred(m.data));
      if (hit) return resolve(hit.data);
      const t = setTimeout(() => reject(new Error(`délai dépassé (${name})`)), ms);
      this.on((m) => { if (m.event === name && pred(m.data)) { clearTimeout(t); resolve(m.data); } });
    });
  }

  // Attend qu'une condition soit vraie sur l'état de la partie.
  waitFor(pred, ms = 8000) {
    return new Promise((resolve, reject) => {
      if (this.state && pred(this.state)) return resolve(this.state);
      const t = setTimeout(() => reject(new Error('délai dépassé')), ms);
      this.on((m) => { if (m.event === 'game' && m.data && pred(m.data)) { clearTimeout(t); resolve(m.data); } });
    });
  }
}

// Démarre un serveur neuf sur une base temporaire.
async function startServer(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crib-test-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn(process.execPath, [path.join(__dirname, '..', '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, TIME_SCALE: '0.02', ROOT_PASSWORD: 'root-test-pass', ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => { if (String(d).includes('port')) resolve(); });
    proc.on('exit', (c) => reject(new Error('serveur arrêté : ' + c)));
  });
  return {
    base: `http://127.0.0.1:${port}`,
    stop() { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
}

module.exports = { Client, startServer };
