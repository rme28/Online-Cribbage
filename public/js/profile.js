'use strict';
/* Profil : avatar, statistiques des parties, réglages, sécurité du compte. */
(() => {
  const { $, $$, el, esc, icon } = C;
  const TABS = [
    { id: 'profil', label: 'Profil' },
    { id: 'stats', label: 'Statistiques' },
    { id: 'reglages', label: 'Réglages' },
    { id: 'securite', label: 'Sécurité' },
  ];
  const mini = (c) => C.mini(c);
  const modes = { 2: '2 joueurs', 3: '3 joueurs', 4: '4 en équipes' };

  // Carte de niveau : titre, barre d'expérience.
  C.levelCard = (lv) => `<div class="lvl"><span class="lvl-num"><small>Niveau</small><b>${lv.level}</b></span>
    <div class="lvl-body"><b>${esc(lv.title)}</b><div class="lvl-bar"><i style="width:${Math.round((lv.into / lv.need) * 100)}%"></i></div>
    <small class="muted">${lv.into} / ${lv.need} XP avant le niveau ${lv.level + 1}</small></div></div>`;
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const fmtDate = (ms) => new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const fmtShort = (ms) => new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const hours = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };

  // Applique le nouveau profil partout : barre du haut, accueil, table.
  function applyUser(u) {
    C.state.me = u;
    C.renderTopbar();
  }

  // ---------------------------------------------------------------- onglet Profil
  function tabProfile(box) {
    const me = C.state.me;
    const picker = C.avatarPicker({ icon: me.icon, color: me.color });
    box.append(el(`<div class="pf-id">${C.avatar(me, 'lg')}<div><h3>${esc(me.name)}</h3><p class="muted">${me.guest ? 'Invité : tes réglages durent le temps de ta session.' : me.role === 'root' ? 'Administrateur du jeu' : `${C.STATUS_LABEL[me.role] || 'Joueur'}, inscrit depuis le ${fmtDate(me.createdAt)}`}</p>${C.groupChips(me.groupsAll)}</div></div>`));
    if (!me.guest && me.role !== 'root') {
      const slot = el('<div class="pf-level"></div>');
      box.append(slot);
      C.api('GET', 'api/profile/stats').then((d) => { if (d.stats) slot.innerHTML = C.levelCard(d.stats.level); }).catch(() => {});
    }
    box.append(picker.el);
    const save = el(`<div class="pf-save"><button class="btn" disabled>${icon('check', 'sm')}Enregistrer l'avatar</button></div>`);
    const btn = $('.btn', save);
    box.append(save);
    picker.el.addEventListener('click', () => {
      const v = picker.value();
      const prev = $('.pf-id .avatar', box);
      const next = el(C.avatar(v, 'lg'));
      if (prev.outerHTML !== next.outerHTML) { next.classList.add('pf-pop'); prev.replaceWith(next); }
      btn.disabled = v.icon === C.state.me.icon && v.color === C.state.me.color;
    });
    btn.onclick = async () => {
      btn.classList.add('busy');
      try {
        const r = await C.api('POST', 'api/profile/avatar', picker.value());
        applyUser(r.user);
        btn.disabled = true;
        C.sound.play('success');
        C.toast('Avatar enregistré.', { avatar: r.user });
      } catch (e) { C.toast(e.message, { kind: 'error' }); }
      btn.classList.remove('busy');
    };
  }

  // ---------------------------------------------------------------- onglet Statistiques
  async function tabStats(box) {
    const me = C.state.me;
    if (me.guest || me.role === 'root') {
      box.append(el(`<div class="empty">${icon('trophy', 'lg')}<p>${me.guest ? 'Crée un compte pour garder tes statistiques : parties, victoires, plus belle main, skunks.' : 'Le compte root ne joue pas.'}</p></div>`));
      return;
    }
    box.innerHTML = `<div class="empty small">${icon('clock', 'lg')}<p>Chargement…</p></div>`;
    let d;
    try { d = await C.api('GET', 'api/profile/stats'); } catch (e) { box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
    const s = d.stats;
    if (!s.played) {
      box.innerHTML = `<div class="empty">${icon('cards', 'lg')}<p>Aucune partie terminée pour l'instant. Tes statistiques apparaîtront ici après ta première partie.</p></div>`;
      return;
    }
    const tiles = [
      ['Parties', s.played, 'cards'],
      ['Victoires', `${s.won} <small>(${pct(s.won, s.played)} %)</small>`, 'trophy'],
      ['Série en cours', s.streak, 'flame'],
      ['Plus belle main', s.best, 'star'],
      ['Skunks infligés', s.skunks, 'bolt'],
      ['Temps de jeu', hours(s.time), 'clock'],
    ];
    const total = s.peg + s.hand + s.crib || 1;
    box.innerHTML = `${C.levelCard(s.level)}<div class="st-tiles">${tiles.map(([k, v, ic], i) => `<div class="st-tile" style="animation-delay:${i * 40}ms">${icon(ic, 'sm')}<b>${v}</b><small>${k}</small></div>`).join('')}</div>
      <div class="st-block"><span class="micro">D'où viennent tes points</span>
        <div class="st-bar"><i style="width:${pct(s.peg, total)}%;background:var(--brand)"></i><i style="width:${pct(s.hand, total)}%;background:var(--blue)"></i><i style="width:${pct(s.crib, total)}%;background:var(--purple)"></i></div>
        <div class="st-legend"><span><i style="background:var(--brand)"></i>Jeu ${pct(s.peg, total)} %</span><span><i style="background:var(--blue)"></i>Mains ${pct(s.hand, total)} %</span><span><i style="background:var(--purple)"></i>Crib ${pct(s.crib, total)} %</span></div>
      </div>
      ${s.bestCards.length ? `<div class="st-block"><span class="micro">Ta plus belle main (${s.best} pts)</span><div class="minis">${s.bestCards.map(mini).join('')}</div></div>` : ''}
      <div class="st-block"><span class="micro">Par format</span>${s.byPlayers.map((m) => `<div class="st-mode"><span>${modes[m.players]}</span><span class="muted">${m.won} victoire${m.won > 1 ? 's' : ''} sur ${m.played}</span><div class="st-mini-bar"><i style="width:${pct(m.won, m.played)}%"></i></div></div>`).join('')}</div>
      <div class="st-block"><span class="micro">Dernières parties</span>${s.recent.map((r) => `<div class="st-game ${r.won ? 'won' : 'lost'}">
        <span class="st-res">${r.won ? 'Gagnée' : 'Perdue'}</span>
        <span class="st-vs">contre ${esc(r.opponents || '?')}<small>${modes[r.players]}, ${r.target} pts, ${fmtShort(r.created_at)}</small></span>
        <b>${r.score} <small>à</small> ${r.opp_score}</b>${r.skunk_given ? '<em>Skunk</em>' : r.skunked ? '<em class="bad">Skunké</em>' : ''}</div>`).join('')}</div>`;
  }

  // ---------------------------------------------------------------- onglet Réglages
  function tabSettings(box) {
    const me = C.state.me;
    const save = async (patch) => {
      try { const r = await C.api('POST', 'api/profile/prefs', patch); C.state.me = r.user; } catch (e) { C.toast(e.message, { kind: 'error' }); }
    };
    box.append(el('<span class="micro">En partie</span>'));
    box.append(C.switchRow('Manche suivante automatique', 'Après le compte, tu repars tout seul au bout de 5 secondes.', me.prefs.autoNext, (v) => save({ autoNext: v })));
    box.append(C.switchRow('Son des messages', 'Un petit son quand quelqu\'un écrit dans le chat.', me.prefs.chatSound, (v) => save({ chatSound: v })));
    box.append(C.switchRow('Confirmer avant de quitter', 'Une question avant d\'abandonner une partie en cours.', me.prefs.confirmLeave, (v) => save({ confirmLeave: v })));
    if (C.can('visible')) box.append(C.switchRow('Visible des autres', 'Apparaître dans la liste des joueurs connectés et recevoir des invitations.', me.prefs.visible !== false, (v) => save({ visible: v })));
    box.append(el('<span class="micro">Sur cet appareil</span>'));
    box.append(C.switchRow('Sons', 'Cartes, pions, annonces. Aussi réglable avec le haut-parleur en haut.', !C.sound.muted, (v) => { if (v === C.sound.muted) C.sound.toggle(); C.renderTopbar(); }));
    box.append(C.switchRow('Animations réduites', 'Moins de mouvements à l\'écran.', document.body.classList.contains('reduce'), (v) => {
      document.body.classList.toggle('reduce', v);
      localStorage.setItem('crib.reduce', v ? '1' : '0');
    }));
  }

  // ---------------------------------------------------------------- onglet Sécurité
  async function tabSecurity(box, close) {
    const me = C.state.me;
    if (me.guest) {
      box.append(el(`<div class="empty">${icon('key', 'lg')}<p>En invité, il n'y a pas de mot de passe. Crée un compte pour sécuriser ton pseudo et garder tes statistiques.</p></div>`));
      return;
    }
    const form = el(`<form class="pf-form" autocomplete="off">
      <span class="micro">Changer de mot de passe</span>
      <label class="field"><span>Mot de passe actuel</span><input class="input" type="password" name="current" autocomplete="current-password" required></label>
      <label class="field"><span>Nouveau mot de passe</span><input class="input" type="password" name="next" autocomplete="new-password" minlength="6" required></label>
      <button class="btn" type="submit">${icon('key', 'sm')}Changer le mot de passe</button>
      <p class="muted small-note">Tes autres appareils seront déconnectés.</p></form>`);
    form.onsubmit = async (e) => {
      e.preventDefault();
      try {
        await C.api('POST', 'api/profile/password', { current: form.current.value, next: form.next.value });
        form.reset();
        C.sound.play('success');
        C.toast('Mot de passe changé.', { icon: 'check' });
        refreshSessions();
      } catch (ex) { C.toast(ex.message, { kind: 'error' }); }
    };
    box.append(form);
    const sess = el(`<div class="pf-row"><div><b>Appareils connectés</b><small class="muted" data-n></small></div><button class="btn soft small">${icon('logout', 'sm')}Déconnecter les autres</button></div>`);
    box.append(sess);
    const refreshSessions = async () => {
      try {
        const d = await C.api('GET', 'api/profile/stats');
        $('[data-n]', sess).textContent = d.sessions > 1 ? `${d.sessions} appareils, dont celui-ci` : 'Seulement celui-ci';
        $('.btn', sess).disabled = d.sessions <= 1;
      } catch { /* ignoré */ }
    };
    refreshSessions();
    $('.btn', sess).onclick = async () => {
      try { await C.api('POST', 'api/profile/logout-others'); C.toast('Tes autres appareils sont déconnectés.', { icon: 'check' }); refreshSessions(); } catch (e) { C.toast(e.message, { kind: 'error' }); }
    };
    if (me.role === 'root') return;
    const del = el(`<div class="pf-danger"><div><b>Supprimer mon compte</b><small class="muted">Ton pseudo, tes réglages et tes statistiques disparaissent. C'est définitif.</small></div><button class="btn danger small">${icon('close', 'sm')}Supprimer</button></div>`);
    box.append(del);
    $('.btn', del).onclick = () => {
      const body = el(`<div class="pf-form"><p class="muted">Tape ton mot de passe pour confirmer. Cette action ne peut pas être annulée.</p><input class="input" type="password" autocomplete="current-password" placeholder="Mot de passe"></div>`);
      C.modal({
        title: 'Supprimer ton compte ?',
        body,
        actions: [
          { label: 'Annuler', kind: 'soft' },
          { label: 'Supprimer définitivement', kind: 'danger', onClick: async (closeConfirm) => {
            try {
              await C.api('POST', 'api/profile/delete', { password: $('input', body).value });
              closeConfirm();
              close();
              C.disconnect();
              C.state.me = null; C.state.room = null; C.state.game = null;
              C.renderTopbar();
              C.toast('Ton compte est supprimé. À bientôt peut-être !', { icon: 'check' });
              C.go('#/connexion');
            } catch (e) { C.toast(e.message, { kind: 'error' }); }
          } },
        ],
      });
    };
  }

  // ---------------------------------------------------------------- profil d'un autre joueur
  C.openPlayer = async (key) => {
    let d;
    try { d = await C.api('GET', `api/players/${encodeURIComponent(key)}`); } catch (e) { C.toast(e.message, { kind: 'error' }); return; }
    const u = d.user;
    const body = el('<div class="pp"></div>');
    body.append(el(`<div class="pf-id">${C.avatar(u, 'lg')}<div><h3>${esc(u.name)}</h3><p class="muted">${u.guest ? 'Invité, sans statistiques.' : `${u.status ? `${C.STATUS_LABEL[u.status] || 'Joueur'}, ` : ''}inscrit depuis le ${fmtDate(u.createdAt)}${d.online ? ', en ligne' : ''}`}</p>${C.groupChips(u.groups)}</div></div>`));
    if (d.stats) {
      const s = d.stats;
      body.append(el(C.levelCard(s.level)));
      body.append(el(`<div class="st-tiles">${[['Parties', s.played, 'cards'], ['Victoires', `${s.won} <small>(${pct(s.won, s.played)} %)</small>`, 'trophy'], ['Plus belle main', s.best, 'star']].map(([k, v, ic], i) => `<div class="st-tile" style="animation-delay:${i * 40}ms">${icon(ic, 'sm')}<b>${v}</b><small>${k}</small></div>`).join('')}</div>`));
      if (d.achievements.length) body.append(el(`<div class="st-block"><span class="micro">Succès (${d.achievements.length})</span><div class="pp-badges">${d.achievements.map((a) => `<span title="${esc(a.name)} : ${esc(a.description)}">${C.badge(a, false, 'sm')}</span>`).join('')}</div></div>`));
    }
    C.modal({ title: 'Profil', body, cls: 'wide' });
  };

  // ---------------------------------------------------------------- fenêtre
  C.openProfile = (start = 'profil') => {
    if (!C.state.me) return;
    const body = el(`<div class="pf"><div class="tabs pf-tabs">${TABS.map((t) => `<button type="button" data-t="${t.id}">${t.label}</button>`).join('')}<span class="tabs-bar"></span></div><div class="pf-body"></div></div>`);
    let close = null;
    const show = (id) => {
      $$('.pf-tabs button', body).forEach((b) => b.classList.toggle('on', b.dataset.t === id));
      const on = $('.pf-tabs button.on', body);
      const bar = $('.pf-tabs .tabs-bar', body);
      requestAnimationFrame(() => { bar.style.width = on.offsetWidth + 'px'; bar.style.transform = `translateX(${on.offsetLeft}px)`; });
      const box = $('.pf-body', body);
      box.innerHTML = '';
      box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');
      ({ profil: tabProfile, stats: tabStats, reglages: tabSettings, securite: tabSecurity })[id](box, () => close());
    };
    $$('.pf-tabs button', body).forEach((b) => { b.onclick = () => { C.sound.play('click'); show(b.dataset.t); }; });
    close = C.modal({ title: 'Ton profil', body, cls: 'wide' });
    show(start);
  };
})();
