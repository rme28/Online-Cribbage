'use strict';
/* Invitations : envoyer à un joueur connecté, et bandeau en bas à droite pour répondre. */
(() => {
  const { el, esc, icon } = C;
  const PLAYERS = [
    { value: 2, label: '2 joueurs' },
    { value: 3, label: '3 joueurs' },
    { value: 4, label: '4 en équipes' },
  ];
  const TARGETS = [
    { value: 121, label: '121 points' },
    { value: 61, label: '61 points' },
  ];
  const banners = new Map(); // id -> { node, timer }

  function stack() {
    let box = document.getElementById('invites');
    if (!box) { box = el('<div class="invites" id="invites" aria-live="assertive"></div>'); document.body.append(box); }
    return box;
  }

  async function send(player, opts = {}) {
    try {
      const r = await C.api('POST', 'api/invites', { to: player.key, ...opts });
      C.state.room = r.room;
      C.sound.play('ok');
      C.toast(`Invitation envoyée à ${player.name}.`, { avatar: player });
      if (location.hash !== '#/jeu') C.go('#/jeu');
      return true;
    } catch (e) {
      C.toast(e.message, { kind: 'error' });
      return false;
    }
  }

  // Inviter un joueur : dans sa table en attente, ou dans une nouvelle partie à régler.
  C.invitePlayer = (player) => {
    const g = C.state.game;
    if (C.state.room && g && g.phase === 'waiting') { send(player); return; }
    let players = Number(localStorage.getItem('crib.players')) || 2;
    let target = Number(localStorage.getItem('crib.target')) || 121;
    const body = el(`<div class="invite-form">
      <div class="invite-who">${C.avatar(player, 'lg')}<div><b>${esc(player.name)}</b><p class="muted">Une nouvelle partie est créée et ${esc(player.name)} reçoit l'invitation. Tu pourras inviter d'autres joueurs depuis la table.</p></div></div>
      <span class="micro">Joueurs</span><div class="slot-p"></div>
      <span class="micro">Objectif</span><div class="slot-t"></div>
    </div>`);
    body.querySelector('.slot-p').append(C.segmented(PLAYERS, players, (v) => { players = v; localStorage.setItem('crib.players', v); }));
    body.querySelector('.slot-t').append(C.segmented(TARGETS, target, (v) => { target = v; localStorage.setItem('crib.target', v); }));
    C.modal({
      title: 'Inviter un joueur',
      body,
      actions: [
        { label: 'Annuler', kind: 'soft' },
        { label: 'Envoyer l\'invitation', onClick: async (close) => { if (await send(player, { players, target })) close(); } },
      ],
    });
  };

  // Liste des joueurs connectés et libres, pour inviter depuis la table.
  C.pickInvite = () => {
    const me = C.state.me;
    const g = C.state.game;
    const atTable = new Set(((g && g.players) || []).filter(Boolean).map((p) => p.key));
    const list = (C.state.lobby.online || []).filter((p) => p.key !== me.key && !atTable.has(p.key));
    const body = el('<div class="pick-list"></div>');
    if (!list.length) body.innerHTML = `<div class="empty small">${icon('users', 'lg')}<p>Personne d'autre n'est connecté pour le moment.</p></div>`;
    let close = null;
    list.forEach((p) => {
      const busy = p.status === 'playing';
      const row = el(`<button class="pick-row" ${busy ? 'disabled' : ''}>${C.avatar(p, 'sm')}<span><b>${esc(p.name)}</b><small>${busy ? 'En partie' : p.status === 'waiting' ? 'Attend une partie' : 'Disponible'}</small></span>${icon('invite', 'sm')}</button>`);
      row.onclick = async () => { if (await send(p)) close(); };
      body.append(row);
    });
    close = C.modal({ title: 'Inviter un joueur connecté', body });
  };

  function remove(id, how) {
    const b = banners.get(id);
    if (!b) return;
    banners.delete(id);
    clearInterval(b.timer);
    b.node.classList.add(how === 'ok' ? 'out-ok' : 'out');
    setTimeout(() => b.node.remove(), 320);
  }

  async function answer(inv, yes) {
    const b = banners.get(inv.id);
    if (b) b.node.classList.add('busy');
    try {
      if (yes) {
        const r = await C.api('POST', `api/invites/${inv.id}/accept`);
        C.state.room = r.room;
        remove(inv.id, 'ok');
        C.sound.play('ok');
        C.go('#/jeu');
      } else {
        await C.api('POST', `api/invites/${inv.id}/decline`);
        remove(inv.id);
      }
    } catch (e) {
      remove(inv.id);
      C.toast(e.message, { kind: 'error' });
    }
  }

  function show(inv) {
    if (!C.state.me || banners.has(inv.id)) return;
    const total = inv.seconds * 1000;
    const left = () => Math.max(0, inv.expiresAt - Date.now());
    const mode = `${inv.size === 4 ? '4 joueurs en équipes' : `${inv.size} joueurs`}, ${inv.target} points`;
    const node = el(`<div class="invite-banner" role="alertdialog" aria-label="Invitation">
      <div class="inv-top">${C.avatar(inv.from)}<div class="inv-text"><b>${esc(inv.from.name)}</b> t'invite à jouer<small>${esc(mode)}</small></div><span class="inv-sec"></span></div>
      <div class="inv-bar"><i></i></div>
      <div class="inv-actions"><button class="btn soft small" data-no>${icon('close', 'sm')}Refuser</button><button class="btn green small" data-yes>${icon('check', 'sm')}Accepter</button></div>
    </div>`);
    const bar = node.querySelector('.inv-bar i');
    const sec = node.querySelector('.inv-sec');
    const tick = () => {
      const l = left();
      bar.style.transform = `scaleX(${l / total})`;
      sec.textContent = `${Math.ceil(l / 1000)} s`;
      node.classList.toggle('urgent', l < 10000);
      if (l <= 0) remove(inv.id);
    };
    node.querySelector('[data-yes]').onclick = () => answer(inv, true);
    node.querySelector('[data-no]').onclick = () => answer(inv, false);
    stack().append(node);
    banners.set(inv.id, { node, timer: setInterval(tick, 250) });
    tick();
    C.sound.play('invite');
  }

  C.on('invite', show);
  C.on('invite-end', (d) => remove(d.id));
  C.clearInvites = () => { for (const id of [...banners.keys()]) remove(id); };
})();
