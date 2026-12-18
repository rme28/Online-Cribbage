'use strict';
/* Accueil : créer une partie, rejoindre avec un code, reprendre sa partie. */
(() => {
  const { $, esc, el, icon } = C;

  const MODES = [
    { target: 121, color: 'orange', title: 'Partie classique', sub: 'Le premier à 121 points gagne.', art: 'cards', time: '30 min' },
    { target: 61, color: 'blue', title: 'Partie courte', sub: 'Une partie en 61 points, pour la pause.', art: 'clock', time: '15 min' },
  ];

  const PLAYERS = [
    { value: 2, label: '2 joueurs' },
    { value: 3, label: '3 joueurs' },
    { value: 4, label: '4 en équipes' },
  ];
  let players = Number(localStorage.getItem('crib.players')) || 2;

  async function createRoom(target, btn) {
    if (btn) btn.classList.add('busy');
    try {
      await C.api('POST', 'api/rooms', { target, players });
      C.sound.play('ok');
      C.go('#/jeu');
    } catch (e) {
      C.toast(e.message, { kind: 'error' });
      if (btn) btn.classList.remove('busy');
    }
  }

  async function joinRoom(code) {
    try {
      await C.api('POST', `api/rooms/${encodeURIComponent(code)}/join`);
      C.sound.play('ok');
      C.go('#/jeu');
    } catch (e) { C.toast(e.message, { kind: 'error' }); }
  }

  const screen = {
    mount(view) {
      const me = C.state.me;
      const isRoot = me.role === 'root';
      const root = el(`<div class="screen lobby">
        <div class="lobby-main">
          <div class="hello"><h1>Salut ${esc(me.name)}</h1><p class="muted">On se fait une partie ?</p></div>
          <div class="resume-slot"></div>
          <div class="modes-head"><h2>Nouvelle partie</h2><div class="players-slot"></div></div>
          <div class="modes"></div>
          <section class="open-rooms card">
            <div class="sec-head"><h2>Parties en attente</h2><span class="count-badge" data-rooms-count></span></div>
            <div class="room-list"></div>
          </section>
          <div class="card join">
            <div class="join-text"><h2>Rejoindre une partie</h2><p class="muted">Un ami t'a donné un code à 5 lettres.</p></div>
            <form class="join-form" autocomplete="off">
              <input class="input code" name="code" maxlength="5" placeholder="CODE" aria-label="Code de la partie">
              <button class="btn" type="submit">${icon('enter', 'sm')}Rejoindre</button>
            </form>
          </div>
          <div class="shortcuts"></div>
        </div>
        <aside class="lobby-side">
          <section class="card online">
            <div class="sec-head"><h2>Joueurs connectés</h2><span class="count-badge" data-online-count></span></div>
            <div class="online-list"></div>
          </section>
          <div class="card">
            <h2>Comment ça marche</h2>
            <ol class="steps">
              <li><b>Choisis</b> 2, 3 ou 4 joueurs, puis 121 ou 61 points.</li>
              <li><b>Invite</b> un joueur connecté, ou envoie le code à tes amis.</li>
              <li><b>La partie démarre</b> dès que la table est complète.</li>
              <li><b>À 4</b>, tu joues en équipe avec la personne en face.</li>
            </ol>
          </div>
        </aside></div>`);
      view.append(root);

      // Raccourcis : progression, succès, référence, règles, administration.
      const cuts = [
        !isRoot && !me.guest && ['#/progression', 'chart', 'Progression', 'Ton niveau et tes façons de marquer'],
        C.setting('achievements') && ['#/succes', 'medal', 'Succès', 'Badges bronze, argent et or'],
        ['#/reference', 'search', 'Référence', 'Toutes les façons de marquer'],
        ['rules', 'book', 'Règles du jeu', '15, paires, suites, crib'],
        C.isSuper() && ['#/admin', 'shield', 'Administration', 'Joueurs, groupes, réglages, données'],
      ].filter(Boolean);
      cuts.forEach(([to, ic, title, sub], i) => {
        const b = el(`<button class="shortcut" style="animation-delay:${i * 50}ms">${icon(ic)}<span><b></b><small></small></span></button>`);
        $('b', b).textContent = title;
        $('small', b).textContent = sub;
        b.onclick = () => (to === 'rules' ? C.showRules() : C.go(to));
        $('.shortcuts', root).append(b);
      });

      const allowed = PLAYERS.filter((o) => C.can('play' + o.value));
      if (!isRoot && !allowed.length) {
        $('.modes-head', root).hidden = true;
        $('.modes', root).innerHTML = `<div class="card empty">${icon('lock', 'lg')}<p>Aucun format de partie ne t'est ouvert pour l'instant. Demande à un administrateur.</p></div>`;
        $('.join', root).remove();
      } else if (isRoot) {
        $('.modes-head', root).hidden = true;
        $('.modes', root).innerHTML = `<div class="card empty">${icon('crown', 'lg')}<p>Le compte root administre le jeu mais ne joue pas.</p></div>`;
        $('.join', root).remove();
      } else {
        if (!allowed.some((o) => o.value === players)) players = allowed[0].value;
        MODES.forEach((m, i) => {
          const c = C.color(m.color);
          const b = el(`<button class="mode-card" style="--mc:${c.main};--me:${c.edge};animation-delay:${i * 60}ms">
            <span class="mode-art">${icon(m.art)}</span>
            <span class="mode-body"><span class="mode-title"></span><span class="mode-sub"></span></span>
            <span class="mode-foot">
              <span><small>Objectif</small><b>${m.target} pts</b></span>
              <span><small>Joueurs</small><b class="mode-players">${players}</b></span>
              <span><small>Durée</small><b>${m.time}</b></span>
            </span></button>`);
          $('.mode-title', b).textContent = m.title;
          $('.mode-sub', b).textContent = m.sub;
          b.onclick = () => createRoom(m.target, b);
          $('.modes', root).append(b);
        });
        $('.players-slot', root).append(C.segmented(allowed, players, (v) => {
          players = v;
          localStorage.setItem('crib.players', v);
          C.sound.play('click');
          C.$$('.mode-players', root).forEach((b) => { b.textContent = v; b.classList.toggle('bump', false); void b.offsetWidth; b.classList.add('bump'); });
        }));
        const form = $('.join-form', root);
        const code = new URLSearchParams(location.search).get('r');
        if (code) form.code.value = code.toUpperCase();
        form.code.addEventListener('input', () => { form.code.value = form.code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
        form.onsubmit = (e) => {
          e.preventDefault();
          const v = form.code.value.trim();
          if (v.length < 5) { C.toast('Le code fait 5 caractères.', { kind: 'error' }); return; }
          joinRoom(v);
        };
      }

      if (C.state.room) {
        const r = el(`<div class="card resume"><span class="resume-dot"></span>
          <div><b>Tu as une partie en cours</b><p class="muted">Code ${esc(C.state.room)}. Les autres t'attendent peut-être.</p></div>
          <button class="btn green">${icon('play', 'sm')}Reprendre</button></div>`);
        $('.btn', r).onclick = () => C.go('#/jeu');
        $('.resume-slot', root).append(r);
      }

      if (!C.can('online') && !isRoot) {
        $('.open-rooms', root).remove();
        $('.online', root).remove();
      }
      mounted = root;
      renderLive();
      C.api('GET', 'api/lobby').then((d) => { C.state.lobby = d; renderLive(); }).catch(() => {});
    },
    unmount() { mounted = null; },
  };

  // ---------------------------------------------------------------- accueil en direct
  let mounted = null;
  const STATUS = { free: 'Disponible', waiting: 'Attend une partie', playing: 'En partie' };
  const modeText = (r) => `${r.size === 4 ? '4 en équipes' : `${r.size} joueurs`}, ${r.target} pts`;

  function renderRooms() {
    const box = $('.room-list', mounted);
    if (!box) return;
    const me = C.state.me;
    const rooms = C.state.lobby.rooms || [];
    $('[data-rooms-count]', mounted).textContent = rooms.length || '';
    if (!rooms.length) {
      if (!box.querySelector('.empty')) box.innerHTML = `<div class="empty small">${icon('cards', 'lg')}<p>Aucune partie en attente. Crée la tienne, elle apparaîtra ici pour les autres.</p></div>`;
      return;
    }
    const known = new Set([...box.querySelectorAll('.open-room')].map((x) => x.dataset.code));
    box.innerHTML = '';
    rooms.forEach((r) => {
      const host = r.players.find((p) => p && p.key === r.host) || r.players.find(Boolean);
      const mine = r.players.some((p) => p && p.key === me.key);
      const c = C.color(host ? host.color : 'orange');
      const row = el(`<div class="open-room ${known.has(r.code) ? '' : 'enter'}" data-code="${esc(r.code)}" style="--mc:${c.main}">
        <div class="or-seats">${r.players.map((p) => (p ? C.avatar(p, 'sm') : `<span class="or-free">${icon('plus', 'sm')}</span>`)).join('')}</div>
        <div class="or-text"><b>Partie de ${esc(host ? host.name : '')}</b><small>${esc(modeText(r))}, ${r.size - r.count} place${r.size - r.count > 1 ? 's' : ''} libre${r.size - r.count > 1 ? 's' : ''}</small></div>
        ${mine ? `<button class="btn soft small" data-go>${icon('play', 'sm')}Ta table</button>` : `<button class="btn small" data-join>${icon('enter', 'sm')}Rejoindre</button>`}
      </div>`);
      const j = row.querySelector('[data-join]');
      if (j) j.onclick = () => { j.classList.add('busy'); joinRoom(r.code); };
      const g = row.querySelector('[data-go]');
      if (g) g.onclick = () => C.go('#/jeu');
      box.append(row);
    });
  }

  function renderOnline() {
    const box = $('.online-list', mounted);
    if (!box) return;
    const me = C.state.me;
    const list = C.state.lobby.online || [];
    const others = list.filter((p) => p.key !== me.key);
    $('[data-online-count]', mounted).textContent = list.length || '';
    if (!others.length) {
      box.innerHTML = `<div class="empty small">${icon('users', 'lg')}<p>Personne d'autre pour l'instant. Partage le lien du site à tes amis.</p></div>`;
      return;
    }
    box.innerHTML = '';
    const canInvite = me.role !== 'root' && C.can('invite') && C.state.lobby.invites !== false;
    const canSee = C.can('profiles');
    const g = C.state.game;
    const inGame = g && g.phase !== 'waiting';
    others.forEach((p) => {
      const busy = p.status === 'playing';
      const row = el(`<div class="online-row">
        <button class="on-who" ${canSee ? '' : 'disabled'} title="${canSee ? 'Voir son profil' : ''}">${C.avatar(p, 'sm')}
        <span class="on-text"><b></b><small class="st-${p.status}"><i></i>${STATUS[p.status] || ''}</small>${C.groupChips(p.groups)}</span></button>
        ${canInvite ? `<button class="icon-btn inv-btn" title="Inviter" ${busy || inGame ? 'disabled' : ''}>${icon('invite')}</button>` : ''}
      </div>`);
      row.querySelector('b').textContent = p.name + (p.guest ? ' (invité)' : '');
      if (canSee) row.querySelector('.on-who').onclick = () => C.openPlayer(p.key);
      const b = row.querySelector('.inv-btn');
      if (b) b.onclick = () => C.invitePlayer(p);
      box.append(row);
    });
  }

  function renderLive() {
    if (!mounted || C.state.me.role === 'root') {
      if (mounted) { $('.open-rooms', mounted).hidden = true; renderOnline(); }
      return;
    }
    renderRooms();
    renderOnline();
  }

  C.on('lobby', (d) => { C.state.lobby = d; renderLive(); });


  C.route('#/', screen);
  C.joinRoom = joinRoom;
})();
