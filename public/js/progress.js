'use strict';
/* Progression (niveau, façons de marquer), référence des points, succès et leur éditeur. */
(() => {
  const { $, $$, el, esc, icon } = C;
  const CATS = [
    { value: 'all', label: 'Tout' },
    { value: 'jeu', label: 'Au jeu' },
    { value: 'main', label: 'Main et crib' },
    { value: 'fin', label: 'Fin de partie' },
  ];
  const CAT_LABEL = { jeu: 'Au jeu', main: 'Main et crib', fin: 'Fin de partie' };
  const STATUS = {
    jamais: { label: 'Jamais vu', cls: 'st-never' },
    decouvert: { label: 'Découvert', cls: 'st-found' },
    habitue: { label: 'Habitué', cls: 'st-used' },
    maitrise: { label: 'Maîtrisé', cls: 'st-master' },
  };
  const norm = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  function head(title, sub) {
    const h = el(`<div class="page-head"><button class="icon-btn" title="Retour à l'accueil">${icon('back')}</button><div><h1></h1><p class="muted"></p></div></div>`);
    $('h1', h).textContent = title;
    $('p', h).textContent = sub;
    $('button', h).onclick = () => C.go('#/');
    return h;
  }

  // Liste filtrable des éléments (référence et progression).
  function elementList(root, elements, progress) {
    let cat = 'all';
    let text = '';
    const bar = el(`<div class="filters"><label class="search">${icon('search', 'sm')}<input class="input" type="search" placeholder="Chercher : quinze, suite, go…" aria-label="Chercher"></label></div>`);
    const list = el('<div class="el-list"></div>');
    bar.append(C.segmented(CATS, cat, (v) => { cat = v; C.sound.play('click'); draw(); }));
    $('input', bar).addEventListener('input', (e) => { text = norm(e.target.value.trim()); draw(); });
    root.append(bar, list);
    function draw() {
      const items = elements.filter((e) => (cat === 'all' || e.cat === cat) && (!text || norm(`${e.name} ${e.text} ${CAT_LABEL[e.cat]}`).includes(text)));
      if (!items.length) { list.innerHTML = `<div class="card empty">${icon('search', 'lg')}<p>Rien de ce nom. Essaie « quinze » ou « suite ».</p></div>`; return; }
      list.innerHTML = '';
      items.forEach((e, i) => {
        const pr = progress && progress[e.id];
        const st = pr ? STATUS[pr.status] : null;
        const row = el(`<div class="card el-row" style="animation-delay:${Math.min(i, 12) * 30}ms">
          <div class="el-pts"><b>${esc(e.pts)}</b><small>${/^\d+$/.test(e.pts) ? (e.pts === '1' ? 'point' : 'points') : ''}</small></div>
          <div class="el-text"><span class="el-cat">${CAT_LABEL[e.cat]}</span><b>${esc(e.name)}</b><p class="muted">${esc(e.text)}</p>${e.example.length ? `<div class="minis">${e.example.map(C.mini).join('')}</div>` : ''}</div>
          ${st ? `<div class="el-st ${st.cls}"><span>${st.label}</span><small>${pr.count} fois</small></div>` : ''}
        </div>`);
        list.append(row);
      });
    }
    draw();
  }

  // ---------------------------------------------------------------- Référence
  C.route('#/reference', {
    async mount(view) {
      const root = el('<div class="screen narrow"></div>');
      root.append(head('Référence', 'Toutes les façons de marquer des points, au jeu, en main, au crib et en fin de partie.'));
      view.append(root);
      try {
        const d = await C.api('GET', 'api/reference');
        elementList(root, d.elements, null);
      } catch (e) { root.append(el(`<p class="muted">${esc(e.message)}</p>`)); }
    },
  });

  // ---------------------------------------------------------------- Progression
  C.route('#/progression', {
    async mount(view) {
      const root = el('<div class="screen narrow"></div>');
      root.append(head('Progression', 'Ton niveau et chaque façon de marquer : jamais vue, découverte, habituelle ou maîtrisée.'));
      view.append(root);
      let d;
      try { d = await C.api('GET', 'api/progression'); } catch (e) { root.append(el(`<p class="muted">${esc(e.message)}</p>`)); return; }
      if (!d.progression) {
        root.append(el(`<div class="card empty">${icon('chart', 'lg')}<p>${C.state.me.guest ? 'Crée un compte pour suivre ta progression partie après partie.' : 'Le compte root ne joue pas.'}</p></div>`));
        elementList(root, d.elements, null);
        return;
      }
      const pr = d.progression;
      const by = Object.fromEntries(pr.elements.map((e) => [e.id, e]));
      const count = (st) => pr.elements.filter((e) => e.status === st).length;
      const top = el(`<div class="prog-top"><div class="card">${C.levelCard(pr.level)}</div>
        <div class="card prog-sum">${['maitrise', 'habitue', 'decouvert', 'jamais'].map((k, i) => `<div class="ps ${STATUS[k].cls}" style="animation-delay:${i * 60}ms"><b>${count(k)}</b><small>${STATUS[k].label}</small></div>`).join('')}</div></div>`);
      root.append(top);
      if (!pr.played) root.append(el(`<div class="card empty small">${icon('cards', 'lg')}<p>Aucune partie terminée pour l'instant. Joue une partie, tes points rempliront cette page.</p></div>`));
      elementList(root, d.elements, by);
    },
  });

  // ---------------------------------------------------------------- Succès
  const RANKS = [{ value: 'bronze', label: 'Bronze' }, { value: 'silver', label: 'Argent' }, { value: 'gold', label: 'Or' }];
  const FORMATS = [{ value: 0, label: 'Tous les formats' }, { value: 2, label: '2 joueurs' }, { value: 3, label: '3 joueurs' }, { value: 4, label: '4 en équipes' }];
  const BADGE_ICONS = ['trophy', 'star', 'crown', 'flame', 'bolt', 'medal', 'cards', 'spade', 'heart', 'club', 'diamond', 'clock', 'compass', 'rocket', 'users', 'hash', 'coffee', 'ghost', 'mushroom', 'moon', 'sun', 'leaf', 'anchor', 'fox'];

  function editor(data, a, done) {
    const val = a ? { ...a } : { name: '', trigger: data.triggers[0].id, threshold: 5, players: 0, rank: 'bronze', icon: 'star', description: '' };
    let autoDesc = !a || !a.description;
    const body = el(`<div class="ach-edit">
      <div class="ach-prev"></div>
      <label class="field"><span>Nom</span><input class="input" name="name" maxlength="40" placeholder="Par exemple : Roi du quinze"></label>
      <div class="field"><span>Déclencheur</span><div data-trigger></div></div>
      <div class="ach-row"><label class="field"><span>Seuil</span><input class="input" name="threshold" type="number" min="1" max="100000" inputmode="numeric"></label>
        <div class="field"><span>Format</span><div data-players></div></div></div>
      <div class="field"><span>Rang</span><div data-rank></div></div>
      <div class="field"><span>Icône</span><div class="ach-icons"></div></div>
      <label class="field"><span>Description</span><textarea class="input" name="description" rows="2" maxlength="140"></textarea><small class="muted">Elle s'écrit toute seule. Tu peux la modifier.</small></label>
    </div>`);
    const f = (n) => body.querySelector(`[name="${n}"]`);
    f('name').value = val.name;
    f('threshold').value = val.threshold;
    f('description').value = val.description;
    const prev = () => { $('.ach-prev', body).innerHTML = `${C.badge(val, false, 'lg')}<div><b>${esc(val.name || 'Nouveau succès')}</b><small class="muted">${esc(val.description)}</small></div>`; };
    let t = null;
    const describe = () => {
      if (!autoDesc) { prev(); return; }
      clearTimeout(t);
      t = setTimeout(async () => {
        try { const r = await C.api('POST', 'api/achievements/describe', { trigger: val.trigger, threshold: val.threshold, players: val.players }); val.description = r.description; f('description').value = r.description; prev(); } catch { /* ignoré */ }
      }, 150);
    };
    $('[data-trigger]', body).append(C.dropdown(data.triggers.map((x) => ({ value: x.id, label: x.label })), val.trigger, (v) => { val.trigger = v; describe(); }));
    $('[data-players]', body).append(C.dropdown(FORMATS, val.players, (v) => { val.players = v; describe(); }));
    $('[data-rank]', body).append(C.segmented(RANKS, val.rank, (v) => { val.rank = v; prev(); }));
    BADGE_ICONS.forEach((n) => {
      const b = el(`<button type="button" class="avopt ${n === val.icon ? 'on' : ''}" title="${n}">${icon(n)}</button>`);
      b.onclick = () => { val.icon = n; $$('.ach-icons .avopt', body).forEach((x) => x.classList.toggle('on', x === b)); prev(); };
      $('.ach-icons', body).append(b);
    });
    f('name').addEventListener('input', () => { val.name = f('name').value; prev(); });
    f('threshold').addEventListener('input', () => { val.threshold = Math.max(1, Number(f('threshold').value) || 1); describe(); });
    f('description').addEventListener('input', () => { val.description = f('description').value; autoDesc = !val.description.trim(); prev(); });
    prev();
    if (!a) describe();
    const actions = [];
    if (a && !a.builtin) actions.push({ label: 'Supprimer', kind: 'danger', onClick: async (close) => {
      const ok = await C.confirm({ title: 'Supprimer ce succès ?', text: `« ${a.name} » disparaît, pour tout le monde.`, ok: 'Supprimer', danger: true });
      if (!ok) return;
      try { await C.api('POST', `api/achievements/${a.id}/delete`); close(); C.toast('Succès supprimé.', { icon: 'check' }); done(); } catch (e) { C.toast(e.message, { kind: 'error' }); }
    } });
    actions.push({ label: 'Annuler', kind: 'soft' });
    actions.push({ label: a ? 'Enregistrer' : 'Créer le succès', onClick: async (close) => {
      try {
        await C.api('POST', a ? `api/achievements/${a.id}` : 'api/achievements', { ...val, threshold: Number(f('threshold').value) });
        close();
        C.sound.play('success');
        C.toast(a ? 'Succès enregistré.' : 'Succès créé.', { icon: 'check' });
        done();
      } catch (e) { C.toast(e.message, { kind: 'error' }); }
    } });
    C.modal({ title: a ? 'Modifier le succès' : 'Nouveau succès', body, actions, cls: 'wide' });
  }

  C.route('#/succes', {
    async mount(view) {
      const root = el('<div class="screen narrow"></div>');
      const h = head('Succès', 'Des badges bronze, argent et or. Les verrouillés disent comment les obtenir.');
      root.append(h);
      view.append(root);
      let d;
      try { d = await C.api('GET', 'api/achievements'); } catch (e) { root.append(el(`<p class="muted">${esc(e.message)}</p>`)); return; }
      if (!d.enabled) { root.append(el(`<div class="card empty">${icon('medal', 'lg')}<p>Les succès sont en pause pour le moment.</p></div>`)); return; }
      const reload = () => C.render();
      let editing = false;
      if (d.canEdit) {
        const tools = el(`<div class="ach-tools"><button class="btn soft small" data-edit>${icon('edit', 'sm')}Mode édition</button><button class="btn small" data-new hidden>${icon('plus', 'sm')}Nouveau succès</button></div>`);
        h.append(tools);
        $('[data-edit]', tools).onclick = () => {
          editing = !editing;
          root.classList.toggle('editing', editing);
          $('[data-edit]', tools).innerHTML = `${icon(editing ? 'check' : 'edit', 'sm')}${editing ? 'Terminer' : 'Mode édition'}`;
          $('[data-new]', tools).hidden = !editing;
          C.sound.play('click');
        };
        $('[data-new]', tools).onclick = () => editor(d, null, reload);
      }
      const got = d.list.filter((a) => a.unlockedAt).length;
      const me = C.state.me;
      root.append(el(`<div class="card ach-sum"><div><b>${got}</b><small>sur ${d.list.length} débloqués</small></div><div class="lvl-bar"><i style="width:${Math.round((got / Math.max(1, d.list.length)) * 100)}%"></i></div>
        ${me.guest || me.role === 'root' ? `<p class="muted">${me.guest ? 'En invité, rien n\'est enregistré : crée un compte pour débloquer des badges.' : 'Le compte root ne joue pas.'}</p>` : ''}</div>`));
      const grid = el('<div class="ach-grid"></div>');
      root.append(grid);
      d.list.forEach((a, i) => {
        const locked = !a.unlockedAt;
        const c = el(`<button class="ach ${locked ? 'locked' : 'got'} rank-${a.rank}" style="animation-delay:${Math.min(i, 20) * 30}ms">
          ${C.badge(a, locked)}<b></b><small></small>
          ${locked && a.threshold > 1 && a.progress ? `<span class="ach-prog"><i style="width:${Math.round((a.progress / a.threshold) * 100)}%"></i></span><em>${a.progress} / ${a.threshold}</em>` : ''}
          ${!locked ? `<em>Le ${new Date(a.unlockedAt).toLocaleDateString('fr-FR')}</em>` : ''}
          <span class="ach-pen">${icon('edit', 'sm')}</span></button>`);
        $('b', c).textContent = a.name;
        $('small', c).textContent = a.description;
        c.onclick = () => { if (editing) editor(d, a, reload); };
        grid.append(c);
      });
    },
  });
})();
