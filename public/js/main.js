'use strict';
/* Démarrage du client. */
(() => {
  const { icon } = C;

  C.showRules = () => C.modal({
    title: 'Règles du Cribbage',
    body: `<div class="rules">
      <p><b>But :</b> être le premier à atteindre 121 points (ou 61) sur la planche.</p>
      <h3>1. Défausser</h3>
      <p>À 2, chacun reçoit 6 cartes et en met 2 dans le <b>crib</b>, qui appartient au donneur. À 3 ou 4, chacun reçoit 5 cartes et en met 1 ; à 3, une carte du paquet complète le crib. On retourne ensuite la carte de départ. Si c'est un valet, le donneur marque 2 points.</p>
      <p>À 4, on joue en équipes : la personne en face de toi est ton partenaire et vos points s'additionnent.</p>
      <h3>2. Jouer</h3>
      <p>À tour de rôle, en partant de la gauche du donneur, chacun pose une carte sans dépasser 31 au total.</p>
      <ul>
        <li>Total de 15 : 2 pts. Total de 31 : 2 pts.</li>
        <li>Paire : 2 pts, brelan : 6 pts, carré : 12 pts.</li>
        <li>Suite de 3 cartes ou plus, dans n'importe quel ordre : 1 pt par carte.</li>
        <li>« Go » : si personne ne peut plus jouer, le dernier à avoir posé marque 1 pt. La dernière carte rapporte aussi 1 pt.</li>
      </ul>
      <h3>3. Compter</h3>
      <p>Chacun compte sa main en partant de la gauche du donneur. Le donneur compte en dernier sa main puis son crib, toujours avec la carte de départ.</p>
      <ul>
        <li>Chaque combinaison qui fait 15 : 2 pts.</li>
        <li>Paires : 2 pts chacune. Suites : 1 pt par carte.</li>
        <li>Couleur : 4 pts, 5 avec la carte de départ. Le crib ne compte que la couleur à 5.</li>
        <li>Valet de la couleur de la carte de départ : 1 pt.</li>
      </ul>
      <p class="muted">As = 1, figures = 10. La partie s'arrête dès qu'un joueur atteint le but, même en plein compte.</p>
    </div>`,
  });

  async function boot() {
    try {
      C.applyMe(await C.api('GET', 'api/me'));
    } catch (e) {
      C.renderTopbar();
      C.$('#view').innerHTML = `<div class="screen"><div class="card empty">${icon('wifi', 'lg')}<p>Le serveur ne répond pas. Réessaie dans un instant.</p><button class="btn" id="retry">${icon('refresh', 'sm')}Réessayer</button></div></div>`;
      C.$('#retry').onclick = () => location.reload();
      return;
    }
    if (C.state.me) C.connect();
    // Lien d'invitation ?r=CODE : on rejoint directement si on est connecté.
    const code = new URLSearchParams(location.search).get('r');
    if (code && C.state.me && C.state.room !== code.toUpperCase() && C.state.me.role !== 'root') {
      history.replaceState(null, '', location.pathname + '#/');
      C.joinRoom(code.toUpperCase());
      return;
    }
    if (C.state.me && C.state.room && (!location.hash || location.hash === '#/')) { location.replace('#/jeu'); }
    C.render();
  }
  boot();
  // Site installable : service worker (jamais pour l'API).
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
  }
})();
