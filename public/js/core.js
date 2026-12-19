'use strict';
/* Socle du client : API, temps réel, navigation, icônes, avatars, sons, composants. */
window.C = (() => {
  const C = {};
  C.$ = (s, root = document) => root.querySelector(s);
  C.$$ = (s, root = document) => [...root.querySelectorAll(s)];
  C.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  C.el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  C.state = { me: null, room: null, settings: {}, avatars: { icons: [], colors: [] }, game: null, lobby: { rooms: [], online: [] } };

  // ---------------------------------------------------------------- couleurs
  C.COLORS = {
    orange: { main: '#ff7a1a', edge: '#c45707', light: '#ffb07a' },
    red: { main: '#e5484d', edge: '#a8302f', light: '#ff9a9d' },
    green: { main: '#2fae66', edge: '#1f7f48', light: '#5fd391' },
    blue: { main: '#3d8fe0', edge: '#2765a6', light: '#7db6f0' },
    purple: { main: '#9166e0', edge: '#6a45b3', light: '#b89af0' },
    gold: { main: '#f5b82e', edge: '#b8861a', light: '#f8d37a' },
    teal: { main: '#2bb3b1', edge: '#1d807e', light: '#6fd8d6' },
    pink: { main: '#e0609e', edge: '#a8406f', light: '#f29cc4' },
  };
  C.color = (name) => C.COLORS[name] || C.COLORS.orange;

  // ---------------------------------------------------------------- icônes (SVG au trait)
  const I = {
    // interface
    volume: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
    mute: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6M21 9l-5 6"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
    back: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    check: '<path d="m5 12 5 5 9-10"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7"/><path d="M12 17h.01"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    send: '<path d="m21 3-7 18-3.5-7.5L3 10z"/><path d="M21 3 10.5 13.5"/>',
    invite: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
    play: '<path d="M7 4.5v15l12.5-7.5z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8 21h8M9 17h6"/>',
    cards: '<rect x="3" y="6" width="11" height="15" rx="2" transform="rotate(-8 8.5 13.5)"/><rect x="10" y="3" width="11" height="15" rx="2" transform="rotate(8 15.5 10.5)"/>',
    enter: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="m10 17 5-5-5-5"/><path d="M15 12H3"/>',
    book: '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 21.5A2.5 2.5 0 0 1 6.5 19H20"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    hash: '<path d="M5 9h15M4 15h15M10 3 8 21M16 3l-2 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.5L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.6 4.5L21 15"/><path d="M21 20v-5h-5"/>',
    wifi: '<path d="M2 8.5a15 15 0 0 1 20 0"/><path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01"/>',
    // avatars
    spade: '<path d="M12 3c3 4 8 6.5 8 10.5a4 4 0 0 1-7 2.6V19l1.5 2h-5l1.5-2v-2.9A4 4 0 0 1 4 13.5C4 9.5 9 7 12 3z"/>',
    heart: '<path d="M12 20s-8-4.6-8-10.5A4.5 4.5 0 0 1 12 6.6a4.5 4.5 0 0 1 8 2.9C20 15.4 12 20 12 20z"/>',
    club: '<circle cx="12" cy="7.5" r="3.5"/><circle cx="7.5" cy="13.5" r="3.5"/><circle cx="16.5" cy="13.5" r="3.5"/><path d="M12 13v5l1.5 3h-3l1.5-3"/>',
    diamond: '<path d="M12 2.5 19 12l-7 9.5L5 12z"/>',
    crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/><path d="M5 19h14"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    flame: '<path d="M12 22c4 0 7-2.8 7-6.8 0-4.5-4-6.7-4.5-11.2-2.5 1.8-4 4.5-4 7-1-.7-1.6-1.8-1.8-3C6.2 9.6 5 12 5 15.2 5 19.2 8 22 12 22z"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    leaf: '<path d="M5 19c0-9 6-14 15-15-1 9-6 15-15 15z"/><path d="M5 19 14 10"/>',
    flower: '<path d="M7 4l2.5 3L12 3l2.5 4L17 4v6a5 5 0 0 1-10 0z"/><path d="M12 15v7M12 19c-2.5 0-4-1.5-4.5-3.5M12 19c2.5 0 4-1.5 4.5-3.5"/>',
    tree: '<path d="M12 2 6 10h3l-4 6h14l-4-6h3z"/><path d="M12 16v6"/>',
    mountain: '<path d="M2 20 9 7l4 7 2-3 7 9z"/><path d="m7.2 10.4 1.8 1.6 1.8-1.4"/>',
    wave: '<path d="M2 6c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3"/><path d="M2 12c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3"/><path d="M2 18c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3"/>',
    anchor: '<circle cx="12" cy="5" r="2.5"/><path d="M12 7.5V21M8 11h8M4 14a8 8 0 0 0 16 0"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    rocket: '<path d="M12 2c3.5 2.5 5 6.5 5 10.5L15 16H9l-2-3.5C7 8.5 8.5 4.5 12 2z"/><circle cx="12" cy="9" r="1.8"/><path d="m9 16-2.5 4 3-1M15 16l2.5 4-3-1M12 17v4"/>',
    ghost: '<path d="M5 21V10a7 7 0 0 1 14 0v11l-2.3-1.8-2.4 1.8-2.3-1.8-2.3 1.8-2.4-1.8z"/><path d="M9.5 10h.01M14.5 10h.01"/>',
    cat: '<path d="M4 20c0-3 0-8 1-11L4 3l5 3.2a9 9 0 0 1 6 0L20 3l-1 6c1 3 1 8 1 11z"/><path d="M9 13h.01M15 13h.01M11 16.5l1 .8 1-.8"/>',
    fox: '<path d="m3 4 4 6-1 3 6 7 6-7-1-3 4-6-6 3H9z"/><path d="M9.5 12h.01M14.5 12h.01M11.2 15.5h1.6"/>',
    owl: '<path d="m5 4 3 2h8l3-2v10a7 7 0 0 1-14 0z"/><circle cx="9" cy="10.5" r="2.2"/><circle cx="15" cy="10.5" r="2.2"/><path d="m11.2 14 .8 1.2.8-1.2"/>',
    fish: '<path d="M6 12c2.5-4 6-6 9.5-6 3 0 5.2 3 6.5 6-1.3 3-3.5 6-6.5 6-3.5 0-7-2-9.5-6z"/><path d="M6 12 2 8v8z"/><path d="M17 10.5h.01"/>',
    bird: '<path d="M16 7h.01"/><path d="M3.5 18H13a8 8 0 0 0 8-8V7l-2-1.5A4 4 0 0 0 12 8v3z"/><path d="m21 7 2 1"/>',
    rabbit: '<path d="M9 9.5V4a1.8 1.8 0 0 1 3.5 0v4.5M12.5 8.5V4a1.8 1.8 0 0 1 3.5.5L15 10"/><circle cx="12" cy="15" r="6"/><path d="M10 14h.01M14 14h.01M11.3 17h1.4"/>',
    bear: '<path d="M7.5 5.2a2.5 2.5 0 1 0-3 3.6M16.5 5.2a2.5 2.5 0 1 1 3 3.6"/><circle cx="12" cy="13" r="8"/><path d="M9.5 11h.01M14.5 11h.01"/><path d="M10.5 15.5a1.5 1.5 0 0 0 3 0"/>',
    frog: '<circle cx="7.5" cy="7" r="3"/><circle cx="16.5" cy="7" r="3"/><path d="M4.6 8.2C3 10 2.5 12 2.5 14c0 4 4 6.5 9.5 6.5s9.5-2.5 9.5-6.5c0-2-.5-4-2.1-5.8"/><path d="M8 15c2.5 1.5 5.5 1.5 8 0"/><path d="M7.5 7h.01M16.5 7h.01"/>',
    mushroom: '<path d="M3 12a9 8 0 0 1 18 0z"/><path d="M9 12v6a3 3 0 0 0 6 0v-6"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5A7.6 7.6 0 0 0 7 6.5l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 3l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 2.6-1.5l2.4 1 2-3.4z"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
    lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
    download: '<path d="M12 3.5v11M7 10l5 5 5-5"/><path d="M4 18.5v1a1.5 1.5 0 0 0 1.5 1.5h13a1.5 1.5 0 0 0 1.5-1.5v-1"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>',
    shield: '<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z"/>',
    chart: '<path d="M4 20V11M10 20V5M16 20v-6M21 20H3"/>',
    medal: '<circle cx="12" cy="15" r="5.5"/><path d="M8.5 10.5 6 3h4l2 5 2-5h4l-2.5 7.5"/>',
    database: '<ellipse cx="12" cy="6" rx="7.5" ry="3"/><path d="M4.5 6v12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3"/>',
    dice: '<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01"/>',
    coffee: '<path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17"/><path d="M8 2.5V5M12 2.5V5"/><path d="M3 22h15"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
    key: '<circle cx="8" cy="15" r="4.5"/><path d="M11.2 11.8 20 3M16 7l3 3M18.5 4.5l2 2"/>',
    hat: '<path d="M2 18c4 1.5 16 1.5 20 0"/><path d="M5 17.6 7 7c1-3 9-3 10 0l2 10.6"/><path d="M6.2 13c3.5 1.2 8.1 1.2 11.6 0"/>',
    cactus: '<path d="M10 21V5a2 2 0 0 1 4 0v16"/><path d="M10 13H7a2 2 0 0 1-2-2V8M14 11h3a2 2 0 0 0 2-2V7"/><path d="M6 21h12"/>',
  };
  C.icon = (name, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[name] || I.spade}</svg>`;

  C.avatar = (u, cls = '') => {
    const col = C.color(u && u.color).main;
    return `<span class="avatar ${cls}" style="--ac:${col}">${C.icon(u ? u.icon : 'user')}</span>`;
  };

  // ---------------------------------------------------------------- API
  C.api = async (method, path, body) => {
    const opt = { method, headers: {}, credentials: 'same-origin' };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    let res;
    try { res = await fetch(path, opt); } catch { throw Object.assign(new Error('Pas de réseau. Vérifie ta connexion.'), { status: 0 }); }
    let data = null;
    try { data = await res.json(); } catch { /* réponse vide */ }
    if (!res.ok) throw Object.assign(new Error((data && data.error) || 'Erreur inattendue.'), { status: res.status });
    return data;
  };
  C.applyMe = (d) => {
    C.state.me = d.user;
    C.state.room = d.room;
    C.state.settings = d.settings || {};
    C.state.avatars = d.avatars || C.state.avatars;
    C.renderTopbar();
  };

  // ---------------------------------------------------------------- temps réel (SSE)
  const handlers = {};
  let es = null;
  C.on = (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); };
  const emit = (ev, data) => (handlers[ev] || []).forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });
  // Les états de partie arrivent par le flux ou par le rattrapage : on garde toujours le plus récent.
  let lastMsg = 0;
  let lastGame = 0;
  const deliverGame = (st) => {
    lastGame = Date.now();
    const cur = C.state.game;
    if (st && cur && st.room === cur.room && (st.rev || 0) <= (cur.rev || 0)) return;
    emit('game', st);
  };
  C.resync = async () => {
    if (!C.state.me || C.state.me.role === 'root') return;
    try { const d = await C.api('GET', 'api/room/state'); if (d.game || C.state.game) deliverGame(d.game); } catch { /* réseau absent */ }
  };
  // Après une action, si aucun état n'arrive vite, on va le chercher.
  C.resyncSoon = (ms = 1500) => { const t = Date.now(); setTimeout(() => { if (lastGame < t) C.resync(); }, ms); };
  const reconnect = () => { if (es) { es.close(); es = null; } C.connect(); C.resync(); };
  // Veille : flux muet depuis trop longtemps (téléphone en veille, proxy), ou partie sans nouvelles.
  setInterval(() => {
    if (!es || document.hidden) return;
    if (Date.now() - lastMsg > 40000) { reconnect(); return; }
    if (C.state.room && Date.now() - lastGame > 6000) C.resync();
  }, 3000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !es) return;
    if (es.readyState === 2 || Date.now() - lastMsg > 20000) reconnect(); else C.resync();
  });
  C.connect = () => {
    if (es) return;
    lastMsg = Date.now();
    es = new EventSource('api/events');
    es.addEventListener('ping', () => { lastMsg = Date.now(); });
    ['game', 'chat', 'notice', 'lobby', 'invite', 'invite-end', 'me', 'achievement'].forEach((ev) => es.addEventListener(ev, (e) => {
      let d = null;
      lastMsg = Date.now();
      try { d = JSON.parse(e.data); } catch { return; }
      if (ev === 'game') deliverGame(d); else emit(ev, d);
    }));
    es.onopen = () => { lastMsg = Date.now(); emit('online', true); };
    es.onerror = async () => {
      emit('online', false);
      // Session expirée : retour à la connexion.
      try {
        const d = await C.api('GET', 'api/me');
        if (!d.user) { C.disconnect(); C.applyMe(d); C.go('#/connexion'); }
      } catch { /* serveur injoignable, EventSource réessaie seul */ }
    };
  };
  C.disconnect = () => { if (es) { es.close(); es = null; } };

  // ---------------------------------------------------------------- navigation
  const routes = {};
  let current = null;
  C.route = (hash, screen) => { routes[hash] = screen; };
  C.go = (hash) => { if (location.hash !== hash) location.hash = hash; else C.render(); };
  C.render = () => {
    let hash = location.hash || '#/';
    if (!C.state.me && hash !== '#/connexion') { location.replace('#/connexion'); return; }
    if (C.state.me && hash === '#/connexion') { location.replace('#/'); return; }
    const screen = routes[hash] || routes['#/'];
    if (current && current.unmount) current.unmount();
    current = screen;
    const view = C.$('#view');
    view.innerHTML = '';
    screen.mount(view);
    document.body.dataset.screen = hash.replace('#/', '') || 'accueil';
    window.scrollTo(0, 0);
  };
  window.addEventListener('hashchange', () => C.render());

  // ---------------------------------------------------------------- barre du haut
  C.renderTopbar = () => {
    const right = C.$('#topRight');
    const me = C.state.me;
    right.innerHTML = `
      <button class="icon-btn" id="btnSound" title="Son">${C.icon(C.sound.muted ? 'mute' : 'volume')}</button>
      ${me ? `<button class="chip-profile" id="chipProfile" title="Profil">${C.avatar(me, 'sm')}<span class="nm">${C.esc(me.name)}</span>${me.guest ? '<span class="tag">invité</span>' : ''}</button>
      <button class="icon-btn" id="btnLogout" title="Me déconnecter">${C.icon('logout')}</button>` : ''}`;
    C.$('#btnSound').onclick = () => { C.sound.toggle(); C.renderTopbar(); };
    if (me) {
      C.$('#btnLogout').onclick = () => C.logout();
      C.$('#chipProfile').onclick = () => C.openProfile();
    }
  };
  C.logout = async () => {
    const leave = () => C.api('POST', 'api/auth/logout').catch(() => {}).then(() => {
      C.disconnect();
      if (C.clearInvites) C.clearInvites();
      C.state.me = null; C.state.room = null; C.state.game = null;
      C.renderTopbar();
      C.go('#/connexion');
    });
    if (C.state.room && C.state.me && C.state.me.guest) {
      C.confirm({ title: 'Te déconnecter ?', text: 'En invité, tu quittes aussi ta partie en cours.', ok: 'Me déconnecter', danger: true }).then((y) => y && leave());
    } else leave();
  };

  // ---------------------------------------------------------------- notifications
  C.toast = (text, opt = {}) => {
    const box = C.$('#toasts');
    const t = C.el(`<div class="toast ${opt.kind === 'error' ? 'error' : ''}">${opt.avatar ? C.avatar(opt.avatar, 'sm') : opt.icon ? C.icon(opt.icon, 'sm') : ''}<span class="toast-text"></span></div>`);
    t.querySelector('.toast-text').textContent = text;
    box.append(t);
    if (opt.kind === 'error') C.sound.play('error');
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 260); }, opt.ms || 3200);
  };

  // ---------------------------------------------------------------- modale
  C.modal = ({ title, body, actions = [], onClose, cls = '' }) => {
    const veil = C.el(`<div class="modal-veil"><div class="modal ${cls}" role="dialog" aria-modal="true">
      <div class="modal-head"><h2></h2><button class="icon-btn" data-close title="Fermer">${C.icon('close')}</button></div>
      <div class="modal-body"></div><div class="modal-actions"></div></div></div>`);
    veil.querySelector('h2').textContent = title || '';
    const b = veil.querySelector('.modal-body');
    if (typeof body === 'string') b.innerHTML = body; else if (body) b.append(body);
    const close = (v) => { veil.remove(); document.removeEventListener('keydown', onKey); if (onClose) onClose(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    veil.addEventListener('click', (e) => { if (e.target === veil || e.target.closest('[data-close]')) close(); });
    const acts = veil.querySelector('.modal-actions');
    if (!actions.length) acts.remove();
    actions.forEach((a) => {
      const btn = C.el(`<button class="btn ${a.kind || ''}"></button>`);
      btn.textContent = a.label;
      btn.onclick = () => { if (a.onClick) a.onClick(close); else close(a.value); };
      acts.append(btn);
    });
    document.body.append(veil);
    const f = veil.querySelector('.modal-actions .btn:last-child') || veil.querySelector('[data-close]');
    f.focus();
    return close;
  };
  C.confirm = ({ title, text, ok = 'Confirmer', danger }) => new Promise((resolve) => {
    let done = false;
    C.modal({
      title,
      body: `<p class="muted">${C.esc(text)}</p>`,
      actions: [
        { label: 'Annuler', kind: 'soft', onClick: (close) => { done = true; close(); resolve(false); } },
        { label: ok, kind: danger ? 'danger' : '', onClick: (close) => { done = true; close(); resolve(true); } },
      ],
      onClose: () => { if (!done) resolve(false); },
    });
  });

  // ---------------------------------------------------------------- interrupteur
  C.switchRow = (label, hint, on, onChange) => {
    const row = C.el(`<label class="switch-row"><span class="sw-text"><b></b><small></small></span><span class="switch"><input type="checkbox" role="switch"><i></i></span></label>`);
    row.querySelector('b').textContent = label;
    row.querySelector('small').textContent = hint || '';
    const inp = row.querySelector('input');
    inp.checked = !!on;
    inp.onchange = () => { C.sound.play('click'); onChange(inp.checked); };
    return row;
  };
  // Droits du joueur connecté (calculés par le serveur, qui les vérifie aussi).
  C.can = (r) => !!(C.state.me && C.state.me.rights && C.state.me.rights[r]);
  C.isSuper = () => !!(C.state.me && (C.state.me.role === 'root' || C.state.me.role === 'superadmin'));
  C.setting = (k) => !!(C.state.settings && C.state.settings[k]);
  C.STATUS_LABEL = { player: 'Joueur', isolated: 'Joueur isolé', admin: 'Administrateur', superadmin: 'Super admin', root: 'Root' };

  // Petite carte à jouer (bilans, profil, référence).
  const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RANK = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
  C.mini = (c) => `<span class="mini ${c.s === 'H' || c.s === 'D' ? 'red' : ''}"><b>${RANK[c.r] || c.r}</b>${SUIT[c.s]}</span>`;

  // Puces de groupe sous les pseudos.
  C.groupChips = (gs) => (gs && gs.length ? `<span class="gchips">${gs.map((g) => `<span class="gchip" style="--gc:${C.color(g.color).main}">${C.esc(g.name)}</span>`).join('')}</span>` : '');

  // Badge de succès : bronze, argent ou or.
  C.badge = (a, locked, cls = '') => `<span class="badge rank-${a.rank} ${locked ? 'locked' : ''} ${cls}">${C.icon(locked ? 'lock' : a.icon)}</span>`;

  // Liste déroulante maison : un bouton façon champ, un menu, une coche verte, le clavier.
  C.dropdown = (options, value, onChange, opt = {}) => {
    const box = C.el(`<div class="dd ${opt.cls || ''}"><button type="button" class="dd-btn" aria-haspopup="listbox"><span class="dd-val"></span>${C.icon('chevron', 'sm dd-chev')}</button><div class="dd-menu" role="listbox" hidden></div></div>`);
    const btn = box.querySelector('.dd-btn');
    const menu = box.querySelector('.dd-menu');
    let cur = value;
    let focus = -1;
    const label = () => { const o = options.find((x) => x.value === cur); box.querySelector('.dd-val').textContent = o ? o.label : ''; };
    const items = () => [...menu.querySelectorAll('.dd-opt')];
    const close = () => { menu.hidden = true; box.classList.remove('open'); document.removeEventListener('pointerdown', outside); };
    const outside = (e) => { if (!box.contains(e.target)) close(); };
    const pick = (v) => { const changed = v !== cur; cur = v; label(); close(); btn.focus(); if (changed) onChange(v); };
    const open = () => {
      menu.innerHTML = options.map((o) => `<button type="button" class="dd-opt ${o.value === cur ? 'on' : ''}" role="option" aria-selected="${o.value === cur}"><span></span>${C.icon('check', 'sm dd-check')}</button>`).join('');
      items().forEach((b, i) => { b.querySelector('span').textContent = options[i].label; b.onclick = () => pick(options[i].value); });
      menu.hidden = false;
      box.classList.add('open');
      focus = Math.max(0, options.findIndex((o) => o.value === cur));
      items()[focus].focus();
      document.addEventListener('pointerdown', outside);
    };
    btn.onclick = () => (menu.hidden ? open() : close());
    box.addEventListener('keydown', (e) => {
      if (menu.hidden) { if (['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); open(); } return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        focus = (focus + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
        items()[focus].focus();
      } else if (e.key === 'Tab') close();
    });
    label();
    box.setValue = (v) => { cur = v; label(); };
    box.value = () => cur;
    return box;
  };

  // Notification animée quand un succès se débloque (une à la fois).
  const unlockQueue = [];
  let unlocking = false;
  const nextUnlock = () => {
    const a = unlockQueue.shift();
    if (!a) { unlocking = false; return; }
    unlocking = true;
    const n = C.el(`<div class="unlock rank-${a.rank}" role="status">${C.badge(a, false, 'pop')}<div><small>Succès débloqué</small><b></b><span class="unlock-text"></span></div></div>`);
    n.querySelector('b').textContent = a.name;
    n.querySelector('.unlock-text').textContent = a.description;
    n.onclick = () => { C.go('#/succes'); };
    document.body.append(n);
    C.sound.play('success');
    setTimeout(() => { n.classList.add('out'); setTimeout(() => { n.remove(); nextUnlock(); }, 350); }, 4200);
  };
  C.showUnlock = (a) => { unlockQueue.push(a); if (!unlocking) nextUnlock(); };

  C.pref = (k) => { const p = C.state.me && C.state.me.prefs; return p ? p[k] : undefined; };

  // ---------------------------------------------------------------- sélecteur segmenté
  C.segmented = (options, value, onChange) => {
    const box = C.el('<div class="seg" role="radiogroup"></div>');
    options.forEach((o) => {
      const b = C.el(`<button type="button" role="radio"></button>`);
      b.textContent = o.label;
      b.dataset.v = o.value;
      const sync = () => C.$$('button', box).forEach((x) => { x.classList.toggle('on', x.dataset.v === String(value)); x.setAttribute('aria-checked', x.dataset.v === String(value)); });
      b.onclick = () => { value = o.value; sync(); onChange(o.value); };
      box.append(b);
      sync();
    });
    return box;
  };

  // ---------------------------------------------------------------- sons (Web Audio, aucun fichier)
  C.sound = (() => {
    let ctx = null;
    const s = { muted: localStorage.getItem('crib.muted') === '1' };
    const ac = () => {
      if (s.muted) return null;
      try {
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        if (ctx.state === 'suspended') ctx.resume();
        return ctx;
      } catch { return null; }
    };
    // Sortie commune : un filtre adoucit les aigus et un compresseur évite les pics.
    let out = null;
    const bus = (a) => {
      if (out) return out;
      const lp = a.createBiquadFilter(), comp = a.createDynamicsCompressor(), g = a.createGain();
      lp.type = 'lowpass'; lp.frequency.value = 5200; lp.Q.value = 0.5;
      comp.threshold.value = -20; comp.knee.value = 18; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.2;
      g.gain.value = 0.9;
      lp.connect(comp); comp.connect(g); g.connect(a.destination);
      out = lp;
      return out;
    };
    const tone = (a, f, { dur = 0.18, type = 'triangle', vol = 0.16, at = 0, to = null } = {}) => {
      const t = a.currentTime + at;
      const o = a.createOscillator(), g = a.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(bus(a));
      o.start(t); o.stop(t + dur + 0.02);
    };
    // Souffle filtré avec une montée douce : le frottement d'une carte plutôt qu'un claquement.
    const noise = (a, { dur = 0.08, freq = 2400, q = 0.8, vol = 0.3, at = 0, type = 'bandpass', attack = 0.012, sweep = null } = {}) => {
      const t = a.currentTime + at;
      const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < d.length; i++) { last = last * 0.55 + (Math.random() * 2 - 1) * 0.45; d[i] = last; }
      const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
      f.type = type; f.Q.value = q;
      f.frequency.setValueAtTime(freq, t);
      if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.buffer = buf; src.connect(f); f.connect(g); g.connect(bus(a)); src.start(t); src.stop(t + dur + 0.02);
    };
    const SOUNDS = {
      card: (a) => noise(a, { dur: 0.16, freq: 1700, sweep: 900, q: 0.6, vol: 0.16, attack: 0.02 }),
      deal: (a) => { noise(a, { dur: 0.14, freq: 2200, sweep: 1100, q: 0.5, vol: 0.12, attack: 0.025 }); tone(a, 190, { dur: 0.07, type: 'sine', vol: 0.025, at: 0.09 }); },
      flip: (a) => noise(a, { dur: 0.09, freq: 2600, sweep: 1500, q: 0.7, vol: 0.08, attack: 0.012 }),
      place: (a) => { noise(a, { dur: 0.13, freq: 1100, type: 'lowpass', q: 0.4, vol: 0.18, attack: 0.008 }); tone(a, 170, { dur: 0.1, type: 'sine', vol: 0.06 }); },
      peg: (a) => tone(a, 1320, { dur: 0.06, type: 'sine', vol: 0.035 }),
      click: (a) => { tone(a, 620, { dur: 0.07, type: 'sine', vol: 0.05, to: 540 }); noise(a, { dur: 0.04, freq: 1800, q: 0.6, vol: 0.03, attack: 0.004 }); },
      ok: (a) => { tone(a, 660, { dur: 0.16 }); tone(a, 990, { dur: 0.22, at: 0.08 }); },
      combo: (a) => [523, 659, 784, 1046].forEach((f, i) => tone(a, f, { dur: 0.22, at: i * 0.07, vol: 0.14 })),
      go: (a) => tone(a, 330, { dur: 0.16, type: 'sine', vol: 0.12, to: 260 }),
      error: (a) => tone(a, 220, { dur: 0.22, type: 'triangle', vol: 0.08, to: 150 }),
      win: (a) => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(a, f, { dur: 0.35, at: i * 0.1, vol: 0.14 })),
      lose: (a) => [523, 440, 349, 262].forEach((f, i) => tone(a, f, { dur: 0.32, at: i * 0.14, vol: 0.12 })),
      success: (a) => { [1046, 1318, 1568].forEach((f, i) => tone(a, f, { dur: 0.3, at: i * 0.06, type: 'sine', vol: 0.1 })); },
      shuffle: (a) => { for (let i = 0; i < 8; i++) noise(a, { dur: 0.09, freq: 1900 + (i % 3) * 300, sweep: 1000, q: 0.5, vol: 0.05 + (i % 2) * 0.025, at: i * 0.05, attack: 0.015 }); },
      fifteen: (a) => { tone(a, 784, { dur: 0.14, vol: 0.13 }); tone(a, 1175, { dur: 0.26, at: 0.07, vol: 0.13 }); tone(a, 1568, { dur: 0.2, at: 0.07, type: 'sine', vol: 0.05 }); },
      thirtyone: (a) => { [523, 784, 1046].forEach((f, i) => tone(a, f, { dur: 0.16, at: i * 0.06, vol: 0.12 })); tone(a, 1568, { dur: 0.45, at: 0.2, type: 'sine', vol: 0.1 }); },
      turn: (a) => { tone(a, 740, { dur: 0.12, type: 'sine', vol: 0.09 }); tone(a, 988, { dur: 0.2, at: 0.1, type: 'sine', vol: 0.09 }); },
      pop: (a) => tone(a, 520, { dur: 0.09, type: 'sine', vol: 0.1, to: 880 }),
      none: (a) => tone(a, 392, { dur: 0.2, type: 'sine', vol: 0.06, to: 349 }),
      invite: (a) => { [0, 0.28].forEach((at) => { tone(a, 880, { dur: 0.5, at, type: 'sine', vol: 0.12 }); tone(a, 1320, { dur: 0.4, at, type: 'sine', vol: 0.06 }); }); },
    };
    s.play = (name) => { const a = ac(); if (a && SOUNDS[name]) { try { SOUNDS[name](a); } catch { /* son ignoré */ } } };
    s.unlock = () => { ac(); };
    s.toggle = () => { s.muted = !s.muted; localStorage.setItem('crib.muted', s.muted ? '1' : '0'); if (!s.muted) s.play('click'); };
    return s;
  })();
  // Débloque l'audio au premier geste.
  window.addEventListener('pointerdown', () => C.sound.unlock(), { once: true });

  // Le serveur prévient quand le statut, les groupes ou les réglages changent.
  C.on('me', (d) => {
    if (!C.state.me || !d.user || d.user.key !== C.state.me.key) return;
    C.state.me = d.user;
    C.state.settings = d.settings || C.state.settings;
    C.renderTopbar();
    const h = location.hash || '#/';
    if (h === '#/' || h === '#/admin' || h === '#/succes') C.render();
  });
  C.on('achievement', (a) => C.showUnlock(a));

  // Animations réduites propres à l'appareil
  C.reduced = () => document.body.classList.contains('reduce') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (localStorage.getItem('crib.reduce') === '1') document.body.classList.add('reduce');

  return C;
})();
