<div align="center">

<img src="docs/screenshots/hero.webp" width="640" alt="Écran de bienvenue de Razzoozle avec saisie du code PIN" />

# Razzoozle

### Quiz en direct, libres et auto-hébergés, sur grand écran et sur téléphone.

[English](README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · 🌐 **Français** · [Italiano](README.it.md) · [中文](README.zh.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-1A4460.svg)](LICENSE)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-CE422B?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?logo=pwa&logoColor=white)
![9213 tests réussis](https://img.shields.io/badge/tests-9213%20passed-26B6B0)

**[▶ Démo en direct](https://rust.razzoozle.xyz)** · **[🌐 Galerie](https://joehomeskillet.github.io/Razzoozle/)** · **[📚 Documentation](docs/)** · **[Signaler un problème](https://github.com/joehomeskillet/Razzoozle/issues)** · *dérivé de [Ralex91/Razzia](https://github.com/Ralex91/Razzia)*

</div>

---

## Qu'est-ce que Razzoozle ?

Razzoozle est une plateforme de quiz en temps réel auto-hébergée pour salles de classe, événements et soirées jeu. L'animateur ouvre une partie sur l'écran géant, les joueurs se connectent depuis leurs téléphones avec un code PIN, et les bonnes réponses les plus rapides marquent plus de points. C'est un fork bienveillant de [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) doté d'un onglet Apparence pour l'animateur, gamification, jeu en équipe et en solo, et images IA locales — tout en conservant l'expérience classique du présentateur de tuiles colorées + téléphone.

Dans la version 10.4, Raz, la carte-question turquoise, et Zoo, le dôme orange, remplacent le lac de montagne. Ils apparaissent au bord de la page d’accueil, de la salle d’attente et de certains écrans de jeu. Le téléphone et le projecteur partagent des surfaces plates, des angles nets et des séparations visibles.

> Projet open source indépendant. Non affilié à, approuvé par, ou connecté à Kahoot!® ou toute autre plateforme commerciale de quiz.

---

## Démarrage rapide

### Option 1 : Développement local

Nécessite Node.js 22.13 ou ultérieur, pnpm 11.5.1 et Rust (selon `rust/rust-toolchain.toml`).

```bash
git clone https://github.com/joehomeskillet/Razzoozle.git
cd Razzoozle
pnpm install
pnpm --filter @razzoozle/web run dev
```

Pour votre première partie en direct, [préparez une base PostgreSQL locale vide et configurez le premier administrateur](CONTRIBUTING.md#first-local-live-game). Dans un second terminal, définissez `DATABASE_URL` sur cette base et exécutez `migrate`. Définissez `BOOTSTRAP_ADMIN_USER` et `BOOTSTRAP_ADMIN_PASSWORD` avant `serve` pour que le serveur crée le premier administrateur au démarrage. Vite relaie `/api`, `/socket.io` et `/_rust` vers `localhost:3020`.

```bash
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate
CONFIG_PATH=./config cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- serve
```

Ouvrez `http://localhost:3000/manager` et connectez-vous avec l’administrateur initial. Dans **Quiz**, créez ou importez un quiz, puis ouvrez sa salle d’attente.

### Option 2 : Docker (recommandé pour production)

Utilisez [docker-compose.yaml](docker-compose.yaml) pour PostgreSQL (`postgres:16.4-alpine`), le service ponctuel `migrate` et le service `app` (lié à un port loopback éphémère sur `127.0.0.1` pour le port interne `3020` ; interrogez-le avec `docker compose port app 3020`). Suivez le guide d’**[auto-hébergement](docs/Self-Hosting.md)** pour configurer le compte d’administration initial et le proxy inverse. Avant de démarrer les services avec une base de données existante, sauvegardez-la et [vérifiez le registre des migrations](docs/operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases).

<div align="center">
<img src="docs/screenshots/start.webp" width="680" alt="Salle d’attente de l’animateur avec le code PIN de la partie et le code QR" />
</div>

Ouvrez `/manager` via le proxy inverse. Il doit réécrire `/_rust/socket.io/` en `/socket.io/`. L’accès direct au port du serveur peut charger la page. Rejoindre une partie et la contrôler en direct nécessite cette réécriture.

---

## ✦ Ce que Razzoozle ajoute par rapport à Razzia

| | Fonctionnalité |
| --- | --- |
| 🎨 | **Apparence** — logo, couleur principale, son, mouvement et personnages, avec un aperçu du projecteur et du téléphone. Les couleurs trop claires pour un texte lisible sont assombries. |
| 🖼️ | **Couvertures des quiz** — choisissez une **Couverture** dans l’éditeur de questions ou gardez la suggestion **Automatique**. |
| ▲ ◆ ● ■ | Le [manifeste du design](docs/design/MANIFEST.md) explique comment reconnaître les mêmes réponses sur le téléphone et le grand écran. |
| 🎯 | **Écrans de jeu** — le projecteur reprend la disposition du téléphone, avec la question au-dessus des tuiles de réponse et une barre de temps. Pour les questions à choix, les mêmes formes identifient les réponses sur les deux écrans. |
| 🧑‍🎨 | **Avatars des joueurs** — par défaut, chaque joueur reçoit un avatar de Raz ou de Zoo, avec différentes couleurs et des accessoires. Les avatars apparaissent dans la salle d’attente, le classement, le podium et les récompenses. |
| 🏆 | **Trophées** — 13 succès sous forme de tuiles carrées portant chacune un symbole. La galerie personnelle sépare les trophées obtenus de ceux qui restent à gagner. Le jeu comprend aussi des séries, des confettis et des signaux sonores. |
| 🥇 | **Récapitulatif des prix de fin de partie** — une séquence de superlatifs animée (doigt le plus rapide, plus grand grimpeur, plus longue série, enfant qui revient…) montrant l'avatar et le nom de chaque gagnant, rythme automatique en lecture automatique. |
| 👥 | **Modes de jeu et d’équipe** — quiz classique plus 3 modes visuels (`pyramidClimb`, `deepSeaEscape`, `flowerBattle`), mode équipe rouge / bleu / vert / jaune (`self` ou `auto` + équilibrage), score (`speed` vs `accuracy`), écrans de fin (`full`/`top3`/`private`) et mode faible latence (`lowLatencyMode`). |
| 📱 | **Solo, pratique et étude** — jouez seul via `/quizz/:id/solo` (avec historique des scores) ou `/quizz/:id/practice`. Le mode étude (`/quizz/:id/study`) montre les solutions dès le début. En solo, elles apparaissent après une erreur. Les propriétaires et les administrateurs y ont toujours accès. Avec l’identifiant d’un quiz `public`, `link` ou `org`, vous pouvez voir les solutions sans connexion, sauf si un devoir noté est ouvert ou si une partie est en cours, dès la salle d’attente. La liste publique affiche uniquement les quiz `public`. |
| 🏫 | **Mode classe pour les écoles** — un mode enseignant facultatif : créer des classes, gérer une liste d'élèves (ajouter des élèves, les déplacer entre les classes, supprimer), donner à chaque élève son propre code PIN à 4 emojis et attribuer un quiz à une classe entière avec date limite, limite de tentatives et, si vous le souhaitez, solutions après l’échéance, par lien ou code QR. Les élèves peuvent continuer sur un autre appareil. L’enseignant voit qui a rendu, chaque tentative et, par question, combien d’élèves ont répondu juste dans leur meilleure tentative, et peut télécharger un fichier CSV. |
| ✍️ | **Dix-sept types de questions** — `choice`, `boolean`, `slider`, `multiple-select`, `type-answer`, `sentence-builder`, `mathematik`, `wortarten`, `sequencing`, `fill-blank`, `matching`, `drop-pin` et 5 formats non notés (`poll`, `word-cloud`, `brainstorm`, `confidence`, `micro-lesson`), en plus des tuiles de réponse de couleur classiques. |
| 📳 | **Haptique mobile** — vibration optionnelle sur les téléphones des joueurs pour le compte à rebours et les réponses, avec prise en compte de la réduction des mouvements. |
| 🔗 | **Résultats partageables** — aperçus de lien par résultat riches (déploiement Open Graph), page de résultats avec appels à « jouez-le vous-même / hébergez le vôtre » et autocollants de gagnants téléchargeables. |
| 🤝 | **Questions communautaires** — page de soumission publique avec file d'attente de modération animateur, plus catalogue de questions réutilisable et archive de quiz. |
| 🖼️ | **Images IA locales** — générer les images de question/thème sur l'appareil via ComfyUI (Z-Image), ou brancher des fournisseurs cloud — les clés restent côté serveur. |
| 🌍 | **6 langues + PWA** — anglais, allemand, français, espagnol, italien, chinois (`9` espaces de noms chacun) ; installable, conscient du mode hors ligne. |
| 📺 | **Kiosque projecteur + reprise après redémarrage** — vues `/display` et `/satellite`, mode faible latence, points de contrôle automatiques de l’état des parties et de la file d’envoi des résultats, grâce de reconnexion (`10 s`) et serveur MCP pour le contrôle par des outils d’IA. |
| 🎛️ | **Actions groupées dans la console** — sélectionnez plusieurs entrées pour les traiter ensemble. |

La version 10.5.4 a enregistré **9213 tests réussis** (7091 pour le web, 374 pour common et 1748 dans l’exécution par défaut du workspace Rust). S’y ajoutent 3371 contrôles de mise en page et 345 tests de bout en bout dans Chromium. Les tests d’intégration PostgreSQL s’exécutent séparément avec `rust/gate.sh`.

Les protections du serveur comprennent une liste d’autorisation contre la traversée de chemin, des plafonds de 100 parties actives et 200 joueurs par partie, des limites de 1200 requêtes solo par minute et par clé et de 60 créations de parties par heure et par compte, des limitations sur les connexions et les PIN, et des jetons d’hôte émis par le serveur. L’image Docker inclut une sonde de vivacité (`rust/Dockerfile`). Testé historiquement jusqu’à **600 joueurs simultanés**.

---

## Anciens téléphones

- **Cibles de compilation :** Vite cible `chrome100` et `ios16.0`. Les appareils de référence sont un téléphone Android de 2018 avec Chrome 100 et un iPhone 8 avec iOS 16.0.
- **Couverture de la mise en page :** [Playwright](e2e/playwright.config.ts) exécute Chromium. Les [tests de viewport des joueurs](e2e/live-answers.spec.ts) utilisent des tailles portrait de `375×667`, `390×844` et `440×956` pixels CSS.
- **Appareils physiques :** la compatibilité et les performances sur ces deux appareils de référence ne sont pas vérifiées.

---

## Expérience de jeu

### Écran de présentateur et animateur

Dans la salle d’attente du projecteur, l’adresse de connexion, le code PIN et le code QR sont au centre, avec les noms des joueurs de chaque côté. En jeu, la solution reprend la disposition de la question. Lorsque l’animateur met la partie en pause, le projecteur, l’écran associé et les téléphones affichent un écran de pause.

<div align="center">
<img src="docs/screenshots/presenter.webp" width="680" alt="Écran du présentateur avec grandes tuiles de réponse, minuteur et compteur de réponses reçues" />
</div>

### Téléphones des joueurs et clients de bureau

Les joueurs se connectent depuis des appareils mobiles ou de bureau et répondent sur un écran à eux, avec la question, ses réponses et un compte à rebours :

<div align="center">

| Joueur mobile | Joueur bureau |
| :---: | :---: |
| <img src="docs/screenshots/phone.webp" width="280" alt="Vue joueur mobile avec question et boutons de réponse" /> | <img src="docs/screenshots/desktop.webp" width="420" alt="Vue joueur bureau avec tuiles de réponse" /> |

</div>

### Sélection d'avatar

Dans la salle d’attente, les joueurs peuvent changer d’avatar, afficher une autre série de visages ou importer une photo. Lorsque les personnages sont désactivés, le sélecteur propose des visages DiceBear. Les avatars enregistrés dans les parties précédentes restent visibles.

<div align="center">
<img src="docs/screenshots/avatar.webp" width="420" alt="Sélection de l’avatar dans la salle d’attente du joueur" />
</div>

### Devoirs pour une classe

Distribue un quiz à une classe avec une date limite et un nombre d’essais. Les élèves choisissent leur nom, saisissent leur code PIN en emojis et peuvent s’arrêter puis reprendre plus tard. Les solutions n’apparaissent que si l’enseignant les autorise et qu’aucun devoir ouvert n’utilise le quiz :

<div align="center">

| Élève | Enseignant |
| :---: | :---: |
| <img src="docs/screenshots/assignment-child.webp" width="240" alt="Liste des noms et code PIN en emojis sur un téléphone" /> | <img src="docs/screenshots/assignment-report.webp" width="480" alt="Résultats d’un devoir avec l’état et le score de chaque élève" /> |

</div>

---

## Console de gestion

Le menu **Quiz** ouvre **Mes quiz**, la page d’accueil de la console. Sélectionnez un quiz à gauche pour préparer la prochaine partie à droite. Sur d’autres pages, comme **Résultats**, les détails de l’entrée sélectionnée s’affichent à côté de la liste. Sur un écran étroit, le panneau de détails s’ouvre par le bas. Raz est l’icône de l’application.

<div align="center">
<img src="docs/screenshots/manager.webp" width="680" alt="Mes quiz à gauche et préparation de la prochaine partie à droite" />
</div>

---

## Apparence

Ouvrez **Apparence** dans le menu **Administration**. Réglez le logo, la couleur principale, le son et le mouvement, avec un aperçu du projecteur et du téléphone. Sous **Personnages**, choisissez le mode complet, réduit ou désactivé. Avec un logo ou un nom d’application personnalisé, les personnages restent désactivés tant que vous n’avez pas choisi de mode.

<div align="center">
<img src="docs/screenshots/admin.webp" width="680" alt="Panneau de contrôle de conception animateur avec paramètres de thème et aperçu en direct" />
</div>

---

## Serveur Rust

Le backend de Razzoozle est un **serveur Rust** (`axum` + `socketioxide`, sûr en mémoire et léger) couvrant tous les flux de jeu, d’animation, de joueur et d’affichage, et communiquant via Socket.IO avec le client React. **PostgreSQL** stocke les quiz créés dans l’interface d’animation, les comptes, classes, devoirs, résultats, thèmes, médias/plugins et la configuration des jeux (`db/migrations/001`–`031`). Au démarrage, le serveur charge les fichiers JSON de quiz du dossier `quizz/` sous `CONFIG_PATH` uniquement si la base de données ne fournit aucun quiz.

Le serveur reprend les parties en cours à partir du dernier point de contrôle utilisable sous `CONFIG_PATH`. Un arrêt brutal peut faire perdre les changements postérieurs au dernier point de contrôle réussi. Si l’instantané est absent, illisible, corrompu ou incompatible, aucune partie n’en est restaurée. Voir [Sauvegarde et reprise après redémarrage](docs/Self-Hosting.md#backup-and-restart-recovery).

**→ Rust internes, construction & tests : [`rust/README.md`](rust/README.md)**

---

## Développé par des agents

Razzoozle est développé presque entièrement par des agents de codage IA, dirigés par un humain. Des modèles de plusieurs fournisseurs le construisent, le testent et le relisent ensemble.

| Agent | Rôle |
| --- | --- |
| Claude Opus 5.6 (Anthropic) | Orchestration, intégration et implémentation |
| Claude Sonnet 5.6 (Anthropic) | Lots de travail plus petits et bien délimités |
| Codex avec GPT-6.2 Sol et GPT-6.3 Astra (OpenAI) | Implémentation, design et relecture indépendante |
| Grok 4.7 (xAI) | Implémentation et recherche de bugs |
| Gemini 4 Carbon, Hydrogen et Neon (Google) | Deuxièmes avis, implémentation et tri |
| Modèles ouverts (Qwen, DeepSeek, Nemotron) | Petites tâches et contrôles rapides |
| Inférence locale | OpenVINO sur Intel Arc |
| Playwright | Tests de bout en bout de parties entières |

Un humain fixe la direction et décide du design et des versions. Les changements importants d’un modèle sont relus par un modèle d’un autre fournisseur, et les tests doivent réussir avant une version.

---

## Configuration et documentation

Modifiez les quiz et les réglages de jeu dans l’interface d’animation. Le serveur Rust les enregistre dans PostgreSQL (`quizzes` et `games_config`). Sauvegardez PostgreSQL et le volume `config`. Voir **[docs/](docs/)**: [Auto-hébergement](docs/Self-Hosting.md) · [Configuration](docs/Configuration.md) · [Thèmes](docs/Theming.md) · [Mode faible latence](docs/LOW-LATENCY-MODE.md).

---

## Contribuer

Les issues et les pull requests sont bienvenues. Exécutez `pnpm verify` (`tokens:gate`, typecheck, lint et tests JS/TS), `pnpm i18n:check` et `bash rust/gate.sh` (Rust fmt, clippy, tests du workspace et de la base de données) avant d'ouvrir une PR. Voir [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Crédits et licence

Un fork de [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) — merci aux auteurs originaux. Le code est publié sous la **[Licence MIT](LICENSE)** (© 2024 Ralex, © 2026 contributeurs Razzoozle). Les personnages Raz et Zoo et le logo Razzoozle n’en font pas partie : ils ne peuvent être utilisés que dans Razzoozle, pas dans d’autres produits.
