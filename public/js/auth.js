'use strict';
/* Écran de connexion, d'inscription et d'accès invité. */
(() => {
  const { $, $$, esc, el, icon, avatar } = C;

  // Choix de l'avatar : une icône et une couleur.
  C.avatarPicker = (init = {}) => {
    const icons = C.state.avatars.icons;
    const colors = C.state.avatars.colors;
    let val = {
      icon: init.icon || icons[Math.floor(Math.random() * icons.length)],
      color: init.color || colors[Math.floor(Math.random() * colors.length)],
    };
    const box = el(`<div class="avpick">
      <div class="avpick-head"><span class="avpick-prev"></span><span class="muted">Choisis ton icône et ta couleur.</span></div>
      <div class="avpick-colors" role="radiogroup" aria-label="Couleur"></div>
      <div class="avpick-icons" role="radiogroup" aria-label="Icône"></div></div>`);
    const prev = $('.avpick-prev', box);
    const cBox = $('.avpick-colors', box);
    const iBox = $('.avpick-icons', box);
    colors.forEach((c) => {
      const b = el(`<button type="button" class="swatch" title="${c}" style="--sw:${C.color(c).main}"></button>`);
      b.dataset.c = c;
      b.onclick = () => { val.color = c; sync(); C.sound.play('click'); };
      cBox.append(b);
    });
    icons.forEach((n) => {
      const b = el(`<button type="button" class="avopt" title="${n}">${icon(n)}</button>`);
      b.dataset.i = n;
      b.onclick = () => { val.icon = n; sync(); C.sound.play('click'); };
      iBox.append(b);
    });
    function sync() {
      prev.innerHTML = avatar(val, 'lg');
      box.style.setProperty('--pick', C.color(val.color).main);
      $$('.swatch', cBox).forEach((b) => b.classList.toggle('on', b.dataset.c === val.color));
      $$('.avopt', iBox).forEach((b) => b.classList.toggle('on', b.dataset.i === val.icon));
    }
    sync();
    return { el: box, value: () => ({ ...val }) };
  };

  const screen = {
    mount(view) {
      const s = C.state.settings;
      let tab = 'login';
      const root = el(`<div class="screen auth">
        <div class="auth-card card">
          <div class="auth-brand"><span class="logo-mark">${icon('spade')}</span><div><h1>Cribbage</h1><p class="muted">Le jeu de cartes, la planche et les copains.</p></div></div>
          <div class="tabs" role="tablist">
            <button role="tab" data-t="login">Connexion</button>
            <button role="tab" data-t="register">Inscription</button>
            <span class="tabs-bar"></span>
          </div>
          <form class="auth-form" novalidate></form>
          <div class="auth-foot"></div>
        </div></div>`);
      view.append(root);
      const form = $('.auth-form', root);
      const foot = $('.auth-foot', root);
      let picker = null;

      function placeBar() {
        const on = $(`.tabs button[data-t="${tab}"]`, root);
        const bar = $('.tabs-bar', root);
        if (on) { bar.style.width = on.offsetWidth + 'px'; bar.style.transform = `translateX(${on.offsetLeft}px)`; }
      }

      function draw() {
        $$('.tabs button', root).forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
        $('.tabs', root).hidden = tab === 'guest';
        placeBar();
        picker = null;
        if (tab === 'login') {
          form.innerHTML = `
            <label class="field"><span>Pseudo</span><input class="input" name="name" autocomplete="username" maxlength="16" required></label>
            <label class="field"><span>Mot de passe</span><input class="input" name="password" type="password" autocomplete="current-password" required></label>
            <p class="form-err" role="alert"></p>
            <button class="btn block" type="submit">${icon('enter', 'sm')}Me connecter</button>`;
        } else if (tab === 'register') {
          form.innerHTML = `
            ${s.registration ? '' : '<p class="pill red">Les inscriptions sont fermées pour le moment.</p>'}
            <label class="field"><span>Pseudo</span><input class="input" name="name" autocomplete="username" maxlength="16" required></label>
            <label class="field"><span>Mot de passe</span><input class="input" name="password" type="password" autocomplete="new-password" minlength="6" required placeholder="6 caractères minimum"></label>
            <div class="field"><span>Avatar</span><div class="pick-slot"></div></div>
            <p class="form-err" role="alert"></p>
            <button class="btn block" type="submit" ${s.registration ? '' : 'disabled'}>Créer mon compte</button>`;
          picker = C.avatarPicker();
          $('.pick-slot', form).append(picker.el);
        } else {
          form.innerHTML = `
            <h2>Jouer sans compte</h2>
            <p class="muted small">Tu joues tout de suite. Rien n'est enregistré : ni scores, ni succès.</p>
            <label class="field"><span>Pseudo</span><input class="input" name="name" maxlength="16" required></label>
            <div class="field"><span>Avatar</span><div class="pick-slot"></div></div>
            <p class="form-err" role="alert"></p>
            <button class="btn block" type="submit">${icon('play', 'sm')}Jouer en invité</button>`;
          picker = C.avatarPicker();
          $('.pick-slot', form).append(picker.el);
        }
        foot.innerHTML = tab === 'guest'
          ? `<button class="link-btn" data-back>${icon('back', 'sm')}J'ai un compte</button>`
          : (s.guests ? `<button class="link-btn" data-guest>Jouer sans compte</button>` : '');
        const f = $('input', form);
        if (f) f.focus();
      }

      root.addEventListener('click', (e) => {
        const t = e.target.closest('.tabs button');
        if (t) { tab = t.dataset.t; draw(); return; }
        if (e.target.closest('[data-guest]')) { tab = 'guest'; draw(); }
        if (e.target.closest('[data-back]')) { tab = 'login'; draw(); }
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const err = $('.form-err', form);
        const btn = $('button[type=submit]', form);
        err.textContent = '';
        const data = Object.fromEntries(new FormData(form));
        if (picker) Object.assign(data, picker.value());
        const path = { login: 'api/auth/login', register: 'api/auth/register', guest: 'api/auth/guest' }[tab];
        btn.disabled = true;
        try {
          const d = await C.api('POST', path, data);
          C.applyMe(d);
          C.connect();
          C.sound.play('ok');
          C.toast(tab === 'register' ? `Bienvenue ${d.user.name} !` : `Salut ${d.user.name} !`, { avatar: d.user });
          C.go(d.room ? '#/jeu' : '#/');
        } catch (ex) {
          err.textContent = ex.message;
          C.sound.play('error');
          form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
          btn.disabled = false;
        }
      });

      draw();
      requestAnimationFrame(placeBar);
    },
  };

  C.route('#/connexion', screen);
})();
