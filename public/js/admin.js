'use strict';
/* Administration (super admin et root) : joueurs, groupes et droits, réglages, données. */
(() => {
  const { $, $$, el, esc, icon } = C;
  const TABS = [
    { id: 'joueurs', label: 'Joueurs', icon: 'users' },
    { id: 'groupes', label: 'Groupes et droits', icon: 'shield' },
    { id: 'reglages', label: 'Réglages', icon: 'gear' },
    { id: 'donnees', label: 'Données', icon: 'database' },
  ];
  const ago = (ms) => {
    if (!ms) return 'jamais connecté';
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 2) return 'vu à l\'instant';
    if (m < 60) return `vu il y a ${m} min`;
    const h = Math.round(m / 60);
    if (h < 24) return `vu il y a ${h} h`;
    return `vu le ${new Date(ms).toLocaleDateString('fr-FR')}`;
  };
  const size = (b) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} Ko` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`);

  // Petit « Enregistré » qui apparaît puis s'efface.
  function saved(anchor) {
    const s = el(`<span class="saved">${icon('check', 'sm')}Enregistré</span>`);
    anchor.append(s);
    setTimeout(() => s.classList.add('out'), 1300);
    setTimeout(() => s.remove(), 1700);
  }

  // ---------------------------------------------------------------- Joueurs
  async function tabPlayers(box) {
    const d = await C.api('GET', 'api/admin/players');
    const me = C.state.me;
    const statuses = d.statuses.filter((s) => s !== 'superadmin' || me.role === 'root');
    const top = el(`<div class="adm-bar"><label class="search">${icon('search', 'sm')}<input class="input" type="search" placeholder="Chercher un joueur" aria-label="Chercher un joueur"></label>
      <button class="btn small">${icon('plus', 'sm')}Créer un joueur</button></div>`);
    const list = el('<div class="adm-list"></div>');
    box.append(top, list);
    $('.btn', top).onclick = () => createPlayer(statuses, () => C.render());
    let filter = '';
    $('input', top).addEventListener('input', (e) => { filter = e.target.value.trim().toLowerCase(); draw(); });
    function draw() {
      const rows = d.players.filter((u) => !filter || u.name.toLowerCase().includes(filter));
      list.innerHTML = rows.length ? '' : `<div class="empty small">${icon('users', 'lg')}<p>Personne de ce nom. La place est libre.</p></div>`;
      rows.forEach((u) => list.append(playerRow(u)));
    }
    function playerRow(u) {
      const locked = u.role === 'root' || (u.role === 'superadmin' && me.role !== 'root') || u.id === me.id;
      const row = el(`<div class="adm-player">
        <div class="ap-who">${C.avatar(u, 'sm')}<div><b>${esc(u.name)}${u.online ? '<i class="dot-on" title="En ligne"></i>' : ''}</b><small class="muted">${u.played} partie${u.played > 1 ? 's' : ''}, ${ago(u.lastSeen)}</small></div></div>
        <div class="ap-status"></div>
        <div class="ap-groups"></div>
        <div class="ap-acts"></div></div>`);
      const st = $('.ap-status', row);
      if (locked) st.innerHTML = `<span class="tag-status">${C.STATUS_LABEL[u.role]}${u.id === me.id ? ' (toi)' : ''}</span>`;
      else {
        st.append(C.dropdown(statuses.map((s) => ({ value: s, label: C.STATUS_LABEL[s] })), u.role, async (v) => {
          try { await C.api('POST', `api/admin/players/${u.id}/status`, { status: v }); u.role = v; saved(st); } catch (e) { C.toast(e.message, { kind: 'error' }); }
        }, { cls: 'small' }));
      }
      const gs = $('.ap-groups', row);
      if (u.role !== 'root') {
        d.groups.forEach((g) => {
          const on = u.groups.some((x) => x.id === g.id);
          const b = el(`<button class="gtoggle ${on ? 'on' : ''}" style="--gc:${C.color(g.color).main}" ${locked && u.id !== me.id ? 'disabled' : ''}>${esc(g.name)}</button>`);
          b.onclick = async () => {
            const ids = new Set(u.groups.map((x) => x.id));
            if (ids.has(g.id)) ids.delete(g.id); else ids.add(g.id);
            try {
              const r = await C.api('POST', `api/admin/players/${u.id}/groups`, { groups: [...ids] });
              u.groups = r.groups;
              $$('.gtoggle', gs).forEach((x, i) => x.classList.toggle('on', u.groups.some((y) => y.id === d.groups[i].id)));
              C.sound.play('click');
              saved(gs);
            } catch (e) { C.toast(e.message, { kind: 'error' }); }
          };
          gs.append(b);
        });
      }
      const acts = $('.ap-acts', row);
      if (!locked) {
        const mk = (ic, title, kind, fn) => { const b = el(`<button class="icon-btn ${kind || ''}" title="${title}">${icon(ic)}</button>`); b.onclick = fn; acts.append(b); };
        mk('key', 'Nouveau mot de passe', '', () => setPassword(u));
        mk('refresh', 'Remise à zéro', '', () => resetPlayer(u));
        mk('trash', 'Supprimer', 'danger', () => deletePlayer(u, row));
      }
      return row;
    }
    draw();
  }

  function createPlayer(statuses, done) {
    let status = 'player';
    const body = el(`<form class="pf-form" autocomplete="off">
      <label class="field"><span>Pseudo</span><input class="input" name="name" maxlength="16" required></label>
      <label class="field"><span>Mot de passe</span><input class="input" name="password" type="password" autocomplete="new-password" minlength="6" required></label>
      <div class="field"><span>Statut</span><div data-st></div></div></form>`);
    $('[data-st]', body).append(C.dropdown(statuses.map((s) => ({ value: s, label: C.STATUS_LABEL[s] })), status, (v) => { status = v; }));
    C.modal({ title: 'Créer un joueur', body, actions: [{ label: 'Annuler', kind: 'soft' }, { label: 'Créer', onClick: async (close) => {
      try {
        await C.api('POST', 'api/admin/players', { name: body.name.value, password: body.password.value, status });
        close(); C.toast(`${body.name.value} peut se connecter.`, { icon: 'check' }); done();
      } catch (e) { C.toast(e.message, { kind: 'error' }); }
    } }] });
  }

  function setPassword(u) {
    const body = el(`<div class="pf-form"><p class="muted">${esc(u.name)} sera déconnecté de tous ses appareils.</p><input class="input" type="password" autocomplete="new-password" placeholder="Nouveau mot de passe (6 caractères minimum)"></div>`);
    C.modal({ title: `Mot de passe de ${u.name}`, body, actions: [{ label: 'Annuler', kind: 'soft' }, { label: 'Changer', onClick: async (close) => {
      try { await C.api('POST', `api/admin/players/${u.id}/password`, { password: $('input', body).value }); close(); C.toast('Mot de passe changé.', { icon: 'check' }); } catch (e) { C.toast(e.message, { kind: 'error' }); }
    } }] });
  }

  function resetPlayer(u) {
    const val = { stats: true, achievements: false };
    const body = el(`<div class="pf-form"><p class="muted">Choisis ce qui repart de zéro pour ${esc(u.name)}. C'est définitif.</p></div>`);
    body.append(C.switchRow('Statistiques et progression', 'Historique des parties, niveau.', val.stats, (v) => { val.stats = v; }));
    body.append(C.switchRow('Succès', 'Tous ses badges.', val.achievements, (v) => { val.achievements = v; }));
    C.modal({ title: 'Remise à zéro', body, actions: [{ label: 'Annuler', kind: 'soft' }, { label: 'Remettre à zéro', kind: 'danger', onClick: async (close) => {
      if (!val.stats && !val.achievements) { close(); return; }
      try { await C.api('POST', `api/admin/players/${u.id}/reset`, val); close(); C.toast('C\'est fait.', { icon: 'check' }); } catch (e) { C.toast(e.message, { kind: 'error' }); }
    } }] });
  }

  async function deletePlayer(u, row) {
    const ok = await C.confirm({ title: `Supprimer ${u.name} ?`, text: 'Son compte, ses statistiques et ses succès disparaissent. Impossible de revenir en arrière.', ok: 'Supprimer', danger: true });
    if (!ok) return;
    try { await C.api('POST', `api/admin/players/${u.id}/delete`); row.classList.add('gone'); setTimeout(() => row.remove(), 300); C.toast(`${u.name} est supprimé.`, { icon: 'check' }); } catch (e) { C.toast(e.message, { kind: 'error' }); }
  }

  // ---------------------------------------------------------------- Groupes et droits
  async function tabGroups(box) {
    const d = await C.api('GET', 'api/admin/groups');
    const top = el(`<form class="adm-bar" autocomplete="off"><input class="input" name="name" maxlength="24" placeholder="Nom du nouveau groupe" aria-label="Nom du nouveau groupe"><button class="btn small" type="submit">${icon('plus', 'sm')}Créer le groupe</button></form>`);
    top.onsubmit = async (e) => {
      e.preventDefault();
      try { await C.api('POST', 'api/admin/groups', { name: top.name.value, color: d.colors[d.groups.length % d.colors.length] }); C.toast('Groupe créé.', { icon: 'check' }); C.render(); } catch (ex) { C.toast(ex.message, { kind: 'error' }); }
    };
    box.append(top);
    const card = (title, color, rights, save, extra) => {
      const c = el(`<section class="grp"><div class="grp-head"><span class="grp-dot" style="background:${C.color(color).main}"></span><h3></h3><span class="grp-extra"></span></div><div class="grp-rights"></div></section>`);
      $('h3', c).textContent = title;
      if (extra) $('.grp-extra', c).append(extra);
      d.rights.forEach((r) => {
        $('.grp-rights', c).append(C.switchRow(r.label, '', rights[r.id], async (v) => {
          try { await save({ [r.id]: v }); saved($('.grp-head', c)); } catch (e) { C.toast(e.message, { kind: 'error' }); }
        }));
      });
      return c;
    };
    d.groups.forEach((g) => {
      const extra = el('<span class="grp-tools"></span>');
      extra.append(el(`<small class="muted">${g.members} membre${g.members > 1 ? 's' : ''}${g.isDefault ? ', groupe par défaut' : ''}</small>`));
      const colors = el('<span class="grp-colors"></span>');
      d.colors.forEach((col) => {
        const b = el(`<button class="swatch mini-sw ${col === g.color ? 'on' : ''}" title="${col}" style="--sw:${C.color(col).main}"></button>`);
        b.onclick = async () => {
          try { await C.api('POST', `api/admin/groups/${g.id}`, { color: col }); g.color = col; $$('.swatch', colors).forEach((x) => x.classList.toggle('on', x === b)); b.closest('.grp').querySelector('.grp-dot').style.background = C.color(col).main; } catch (e) { C.toast(e.message, { kind: 'error' }); }
        };
        colors.append(b);
      });
      extra.append(colors);
      const ren = el(`<button class="icon-btn" title="Renommer">${icon('edit', 'sm')}</button>`);
      ren.onclick = () => {
        const body = el('<div class="pf-form"><input class="input" maxlength="24"></div>');
        $('input', body).value = g.name;
        C.modal({ title: 'Renommer le groupe', body, actions: [{ label: 'Annuler', kind: 'soft' }, { label: 'Renommer', onClick: async (close) => {
          try { await C.api('POST', `api/admin/groups/${g.id}`, { name: $('input', body).value }); close(); C.render(); } catch (e) { C.toast(e.message, { kind: 'error' }); }
        } }] });
      };
      extra.append(ren);
      if (!g.isDefault) {
        const del = el(`<button class="icon-btn danger" title="Supprimer">${icon('trash', 'sm')}</button>`);
        del.onclick = async () => {
          const ok = await C.confirm({ title: `Supprimer « ${g.name} » ?`, text: 'Ses membres sans autre groupe retournent dans le groupe par défaut.', ok: 'Supprimer', danger: true });
          if (!ok) return;
          try { await C.api('POST', `api/admin/groups/${g.id}/delete`); C.render(); } catch (e) { C.toast(e.message, { kind: 'error' }); }
        };
        extra.append(del);
      }
      box.append(card(g.name, g.color, g.rights, (patch) => C.api('POST', `api/admin/groups/${g.id}`, { rights: patch }), extra));
    });
    const tpl = card('Modèle des nouveaux groupes', 'purple', d.template, (patch) => C.api('POST', 'api/admin/template', { rights: patch }), el('<small class="muted">Droits de départ d\'un groupe créé</small>'));
    tpl.classList.add('tpl');
    box.append(tpl);
  }

  // ---------------------------------------------------------------- Réglages
  async function tabSettings(box) {
    const d = await C.api('GET', 'api/admin/settings');
    const S = [
      ['registration', 'Inscriptions ouvertes', 'Les visiteurs peuvent créer un compte.'],
      ['guests', 'Mode invité', 'Jouer sans compte. Rien n\'est enregistré.'],
      ['invites', 'Invitations', 'Inviter un joueur connecté avec le bandeau Accepter, Refuser.'],
      ['achievements', 'Succès', 'Badges et notifications de déblocage.'],
      ['showGroups', 'Afficher les groupes', 'Petites puces de couleur sous les pseudos.'],
      ['showStatus', 'Afficher les statuts', 'Joueur, administrateur… sur les profils.'],
    ];
    const card = el('<section class="grp"><div class="grp-head"><h3>Réglages du jeu</h3></div><div class="grp-rights"></div></section>');
    S.forEach(([k, label, hint]) => {
      $('.grp-rights', card).append(C.switchRow(label, hint, d.settings[k], async (v) => {
        try { const r = await C.api('POST', 'api/admin/settings', { [k]: v }); C.state.settings = r.settings; saved($('.grp-head', card)); } catch (e) { C.toast(e.message, { kind: 'error' }); }
      }));
    });
    box.append(card);
  }

  // ---------------------------------------------------------------- Données
  async function tabData(box) {
    const d = await C.api('GET', 'api/admin/backups');
    const bk = el(`<section class="grp"><div class="grp-head"><h3>Sauvegardes</h3><span class="grp-extra"><a class="btn small" href="api/admin/backups/now" download>${icon('download', 'sm')}Copie à l'instant</a></span></div>
      <p class="muted small-note">Une copie de la base est faite chaque jour. Les 7 dernières sont gardées.</p><div class="bk-list"></div></section>`);
    const list = $('.bk-list', bk);
    if (!d.backups.length) list.innerHTML = `<div class="empty small">${icon('database', 'lg')}<p>Pas encore de copie. La première arrive quelques secondes après le démarrage.</p></div>`;
    d.backups.forEach((b) => {
      list.append(el(`<div class="bk-row">${icon('database', 'sm')}<span><b>${esc(b.name)}</b><small class="muted">${size(b.size)}, ${new Date(b.at).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })}</small></span><a class="icon-btn" href="api/admin/backups/${encodeURIComponent(b.name)}" download title="Télécharger">${icon('download')}</a></div>`));
    });
    box.append(bk);
    const rs = el('<section class="grp"><div class="grp-head"><h3>Remises à zéro</h3></div><div class="rs-list"></div></section>');
    [
      ['stats', 'Statistiques de tous les joueurs', 'Historique des parties, niveaux, progression.'],
      ['achievements', 'Succès de tous les joueurs', 'Les badges sont retirés. L\'historique les rendra à la prochaine vérification.'],
      ['content', 'Contenu d\'origine', 'Les succès d\'origine reprennent leurs réglages, les succès créés sont supprimés.'],
    ].forEach(([cat, title, text]) => {
      const r = el(`<div class="pf-danger"><div><b>${title}</b><small class="muted">${text}</small></div><button class="btn danger small">${icon(cat === 'content' ? 'refresh' : 'trash', 'sm')}${cat === 'content' ? 'Restaurer' : 'Effacer'}</button></div>`);
      $('.btn', r).onclick = async () => {
        const ok = await C.confirm({ title: `${title} ?`, text: `${text} Impossible de revenir en arrière, pense à télécharger une copie avant.`, ok: cat === 'content' ? 'Restaurer' : 'Effacer', danger: true });
        if (!ok) return;
        try { await C.api('POST', 'api/admin/reset', { category: cat }); C.toast('C\'est fait.', { icon: 'check' }); } catch (e) { C.toast(e.message, { kind: 'error' }); }
      };
      $('.rs-list', rs).append(r);
    });
    box.append(rs);
  }

  // ---------------------------------------------------------------- écran
  let tab = 'joueurs';
  C.route('#/admin', {
    mount(view) {
      if (!C.isSuper()) { C.go('#/'); return; }
      const root = el(`<div class="screen narrow admin">
        <div class="page-head"><button class="icon-btn" title="Retour à l'accueil">${icon('back')}</button><div><h1>Administration</h1><p class="muted">Chaque changement est enregistré tout de suite.</p></div></div>
        <div class="tabs adm-tabs">${TABS.map((t) => `<button type="button" data-t="${t.id}">${icon(t.icon, 'sm')}${t.label}</button>`).join('')}<span class="tabs-bar"></span></div>
        <div class="adm-body"></div></div>`);
      $('.page-head .icon-btn', root).onclick = () => C.go('#/');
      view.append(root);
      const show = async (id) => {
        tab = id;
        $$('.adm-tabs button', root).forEach((b) => b.classList.toggle('on', b.dataset.t === id));
        const on = $('.adm-tabs button.on', root);
        const bar = $('.adm-tabs .tabs-bar', root);
        requestAnimationFrame(() => { bar.style.width = on.offsetWidth + 'px'; bar.style.transform = `translateX(${on.offsetLeft}px)`; on.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
        const box = $('.adm-body', root);
        box.innerHTML = '';
        box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');
        try { await ({ joueurs: tabPlayers, groupes: tabGroups, reglages: tabSettings, donnees: tabData })[id](box); } catch (e) { box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
      };
      $$('.adm-tabs button', root).forEach((b) => { b.onclick = () => { C.sound.play('click'); show(b.dataset.t); }; });
      show(tab);
    },
  });
})();
