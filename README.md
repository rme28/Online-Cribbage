# Cribbage en ligne (2 joueurs)

Jeu de Cribbage jouable dans le navigateur, à deux, en temps réel.
Serveur Node.js (WebSocket) + client HTML/CSS/JS sans framework, le tout dans un conteneur Docker.

- Partie en **121** ou **61** points
- Règles complètes : défausse au crib, carte de départ (valet retourné = 2 pts au donneur), jeu jusqu'à 31 (15, 31, paires, brelans, carrés, suites, go, dernière carte), compte des mains et du crib (quinzes, paires, suites multiples, couleur, valet de la couleur), skunk
- Animations : distribution, cartes qui volent vers le crib / le centre, retournement des cartes, comptage combinaison par combinaison avec mise en évidence des cartes, pions qui avancent trou par trou sur la planche, crib à la couleur du donneur
- Reconnexion automatique (rechargement de la page sans perdre sa place), chat, sons (désactivables), règles intégrées

## Installation sur Debian 12

1. Installer Docker (si ce n'est pas déjà fait) :

```bash
sudo apt-get update && sudo apt-get install -y ca-certificates curl
```

```bash
sudo install -m 0755 -d /etc/apt/keyrings && sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc && sudo chmod a+r /etc/apt/keyrings/docker.asc
```

```bash
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian bookworm stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
```

```bash
sudo apt-get update && sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

2. Copier le dossier `cribbage` sur le serveur, puis dans ce dossier :

```bash
sudo docker compose up -d --build
```

3. Ouvrir `http://IP-DU-SERVEUR:8080` dans un navigateur.

Pour changer le port exposé (ex. 80) :

```bash
CRIBBAGE_PORT=80 sudo -E docker compose up -d --build
```

Commandes utiles :

```bash
sudo docker compose logs -f
```

```bash
sudo docker compose down
```

## Jouer

1. Le premier joueur saisit son pseudo, choisit 121 ou 61 points et clique **Créer la partie**.
2. Il envoie le **code** (ou le lien affiché) à son adversaire, qui clique **Rejoindre**.
3. La partie démarre automatiquement : coupe pour la donne, puis Défausser → Jouer → Compte de la main → Compte du crib.

- Défausse : cliquer 2 cartes puis **Envoyer au crib**
- Jeu : cliquer une carte jouable (les autres sont grisées) ; les « Go » sont gérés automatiquement
- Fin de manche : **Manche suivante** ; fin de partie : **Rejouer** (le perdant distribue)

## Derrière un reverse proxy (HTTPS)

Le jeu utilise un WebSocket sur le chemin `/ws`. Exemple nginx :

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
}
```

## Développement sans Docker

```bash
npm install && npm start
```

```bash
npm test
```

Les tests vérifient les règles de comptage et simulent des parties complètes en 61 et 121 points entre deux robots.

Note : les parties sont gardées en mémoire ; redémarrer le conteneur termine les parties en cours.
