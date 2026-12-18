# Cribbage en ligne

Jeu de Cribbage jouable dans le navigateur, en temps réel, de 2 à 4 joueurs.
Serveur Node.js sans aucune dépendance npm, base SQLite intégrée (`node:sqlite`), client HTML, CSS et JavaScript natifs.

## Fonctionnalités

- Comptes joueurs : pseudo, mot de passe, avatar (icône et couleur), session valable sur plusieurs appareils
- Mode invité : on joue sans compte, rien n'est enregistré (activable)
- Compte `root` d'administration, créé au démarrage depuis la variable `ROOT_PASSWORD`
- Accueil en direct : parties en attente (bouton Rejoindre) et joueurs connectés
- Invitations entre joueurs connectés : bandeau en bas à droite, Accepter ou Refuser en 45 secondes
- Parties classiques (121 points) ou courtes (61 points), de 2 à 4 joueurs chacun pour soi : on rejoint une table depuis la liste des parties en attente ou sur invitation, l'hôte lance quand il veut dès 2 joueurs, et la partie démarre seule à 4
- Tables abandonnées supprimées : un joueur qui quitte le site perd sa place au bout de 30 secondes
- Profil : avatar modifiable, statistiques des parties (victoires, série, plus belle main, skunks, origine des points, dernières parties), réglages (manche suivante automatique, son du chat, confirmation avant de quitter, sons, animations réduites), changement de mot de passe, déconnexion des autres appareils, suppression du compte
- Progression : niveau et expérience gagnés à chaque partie, et chaque façon de marquer (quinze, paires, suites, couleur, go, skunk…) avec son statut : jamais vue, découverte, habituelle, maîtrisée
- Référence : toutes les façons de marquer, avec recherche, filtres et exemples de cartes
- Succès : 23 badges bronze, argent et or (dont quelques-uns d'autodérision), notification animée au déblocage, attribution rétroactive au démarrage, éditeur pour créer ses propres succès (déclencheur, seuil, format, rang, icône)
- Profil des autres joueurs : niveau, statistiques et badges, depuis la liste des joueurs connectés
- Groupes et droits : un joueur peut être dans plusieurs groupes et cumule leurs droits (formats de partie, invitations, liste des joueurs, visibilité, profils, édition des succès). Groupe « Général » par défaut, modèle de droits pour les nouveaux groupes
- Statuts : joueur, joueur isolé (invisible, sans invitation), administrateur (édite les succès), super admin (administration). Seul `root` nomme un super admin
- Administration : joueurs (création, statut, groupes, mot de passe, remise à zéro, suppression), groupes et droits (interrupteurs enregistrés tout de suite), réglages (inscriptions, invités, invitations, succès, affichage des groupes et des statuts), données (sauvegardes, remises à zéro, contenu d'origine)
- Sauvegardes : une copie de la base par jour dans `DATA_DIR/backups`, les 7 dernières gardées, téléchargement d'une copie faite à l'instant
- Site installable : manifeste, icônes, service worker qui garde les fichiers versionnés en cache et affiche une page hors connexion (l'API n'est jamais en cache). L'installation demande HTTPS, sauf sur `localhost`
- Bilan de fin de partie : classement, points au jeu, aux mains et au crib, plus belle main, durée
- Règles complètes : défausse au crib, carte de départ, jeu jusqu'à 31, compte des mains et du crib, skunk
- Animations : distribution, cartes qui volent et se retournent, compte combinaison par combinaison, pions qui avancent trou par trou, crib à la couleur du donneur
- Sons générés dans le navigateur (aucun fichier), chat, reconnexion automatique

## Configuration

| Variable | Rôle | Défaut |
|---|---|---|
| `PORT` | Port d'écoute dans le conteneur | `8080` |
| `DATA_DIR` | Dossier de la base SQLite | `./data` (`/data` dans Docker) |
| `ROOT_PASSWORD` | Mot de passe du compte `root` | vide : root désactivé |
| `CRIBBAGE_PORT` | Port exposé par Docker Compose | `8080` |

Avec Docker Compose, ces valeurs se mettent dans un fichier `.env` à côté de `docker-compose.yml` (il n'est jamais envoyé sur GitHub) :

```
CRIBBAGE_PORT=8090
ROOT_PASSWORD=un-mot-de-passe-solide
```

## Lancement avec Docker

```bash
docker compose up -d --build
```

Le jeu est ensuite sur `http://IP-DU-SERVEUR:8080` (ou le port choisi). La base est gardée dans le volume Docker `cribbage-data` : elle survit aux mises à jour et aux redémarrages.

## Lancement sans Docker

Node.js 22.13 ou plus récent :

```bash
ROOT_PASSWORD=secret npm start
```

## Tests

```bash
npm test
```

Les tests de bout en bout démarrent chacun un serveur neuf sur une base temporaire : comptes, limitation des tentatives de connexion, en-têtes de sécurité, parties complètes à 2, 3 et 4 joueurs, revanche et départ, accueil en direct et invitations, profil (avatar, réglages, mot de passe, suppression), succès et progression, administration (statuts, groupes et droits, réglages, éditeur de succès, sauvegarde téléchargée).

À chaque envoi sur GitHub, l'intégration continue (`.github/workflows/tests.yml`) vérifie la syntaxe, lance les tests et construit l'image Docker.

## Derrière un reverse proxy (HTTPS)

Le temps réel passe par Server-Sent Events sur `/api/events` : il faut désactiver la mise en tampon. Exemple nginx :

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_read_timeout 3600s;
}
```

## Organisation du code

```
server.js            démarrage
src/config.js        variables d'environnement
src/db.js            base SQLite, migrations, réglages
src/http.js          routeur, cookies, en-têtes de sécurité
src/static.js        fichiers du client avec empreinte de version
src/realtime.js      flux Server-Sent Events
src/presence.js      joueurs connectés
src/lobby.js         accueil en direct (parties en attente, présence)
src/game/invites.js  invitations entre joueurs
src/game/stats.js    statistiques, niveau et progression
src/game/elements.js façons de marquer (référence et progression)
src/achievements.js  succès, déblocage, éditeur
src/groups.js        groupes et droits
src/backups.js       sauvegardes quotidiennes
src/accounts.js      comptes, sessions, invités, root
src/access.js        contrôle des droits
src/game/rules.js    règles de comptage
src/game/engine.js   déroulé d'une partie
src/game/rooms.js    salons et diffusion de l'état
src/routes/          routes de l'API par domaine
public/js/           core, auth, lobby, game, invites, profile, progress, admin, main
public/sw.js         service worker
public/icons/        icônes du site installable
public/css/          base, auth, lobby, game, players, admin
test/                tests de règles et de bout en bout
```

Note : les parties en cours sont gardées en mémoire ; un redémarrage du conteneur les termine. Les comptes, les statistiques et les succès, eux, sont dans la base.

## Restaurer une sauvegarde

Arrête le conteneur, remplace `cribbage.db` dans le volume par la copie voulue (renommée `cribbage.db`), supprime `cribbage.db-wal` et `cribbage.db-shm` s'ils existent, puis relance :

```bash
docker compose stop
docker run --rm -v cribbage_cribbage-data:/data -v "$PWD":/backup alpine sh -c 'cp /backup/cribbage-AAAA-MM-JJ.db /data/cribbage.db && rm -f /data/cribbage.db-wal /data/cribbage.db-shm'
docker compose start
```
