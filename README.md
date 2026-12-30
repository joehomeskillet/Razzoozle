<div align="center">

<img src="docs/screenshots/hero.webp" width="640" alt="Razzoozle welcome screen with PIN entry above a mountain lake landscape" />

# Razzoozle

### Self-hosted, open-source live quiz platform — a Kahoot-style presenter + phone game with a calm mountain lake design.

🌐 **English** · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [中文](README.zh.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-8B5CF6.svg)](LICENSE)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-CE422B?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?logo=pwa&logoColor=white)
![7,645 passing tests](https://img.shields.io/badge/tests-7645%20passed-3DBFA0)

**[▶ Live demo](https://rust.razzoozle.xyz)** · **[🌐 Showcase](https://joehomeskillet.github.io/Razzoozle/)** · **[📚 Docs](docs/)** · **[Report an issue](https://github.com/joehomeskillet/Razzoozle/issues)** · *forked from [Ralex91/Razzia](https://github.com/Ralex91/Razzia)*

</div>

---

## What is it?

Razzoozle is a self-hosted, real-time **quiz game** for classrooms, events and game nights. A host opens a game on the big screen, players join from their phones with a PIN, and faster correct answers score more. It's a friendly fork of [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) with a manager-driven theme cockpit, gamification, team & solo play, and local AI images — keeping the classic colored-tile presenter + phone experience.

> Independent open-source project. Not affiliated with, endorsed by, or connected to Kahoot!® or any other commercial quiz platform.

---

## Quick Start

### Option 1: Local development

Requires Node.js 22.13 or later, pnpm 11.5.1, and Rust (per `rust/rust-toolchain.toml`).

```bash
git clone https://github.com/joehomeskillet/Razzoozle.git
cd Razzoozle
pnpm install
pnpm --filter @razzoozle/web run dev
```

For your first live game, [prepare an empty local PostgreSQL database and configure the first admin](CONTRIBUTING.md#first-local-live-game). In a second terminal, set `DATABASE_URL` to that database and run `migrate`. Set `BOOTSTRAP_ADMIN_USER` and `BOOTSTRAP_ADMIN_PASSWORD` before `serve` so the server creates the first admin on startup. Vite proxies `/api`, `/socket.io`, and `/_rust` to `localhost:3020`.

```bash
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate
CONFIG_PATH=./config cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- serve
```

Open `http://localhost:3000/manager` and sign in with the bootstrap admin. Create or import a quiz, then start the live game from the manager.

### Option 2: Docker (recommended for production)

Use [docker-compose.yaml](docker-compose.yaml) for PostgreSQL (`postgres:16.4-alpine`), the one-shot `migrate` service, and `app` (bound to an ephemeral `127.0.0.1` loopback port for internal port `3020`; query with `docker compose port app 3020`). Follow **[Self-Hosting](docs/Self-Hosting.md)** to configure the bootstrap admin and reverse proxy. Before starting the stack with an existing database, back it up and [verify the migration ledger](docs/operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases).

<div align="center">
<img src="docs/screenshots/start.webp" width="680" alt="Host start screen displaying Game PIN and QR code for players to join" />
</div>

Open `/manager` through the reverse proxy. The proxy must rewrite `/_rust/socket.io/` to `/socket.io/`. Opening the server port directly can load the page, but game joins and live controls require the rewrite.

---

## ✦ What Razzoozle adds over Razzia

| | Feature |
| --- | --- |
| 🎨 | **Theme cockpit** — a live manager "Design" tab with colours, per-view backgrounds, logo, radius, presets and contrast-aware colour pickers. |
| 🏔️ | **Mountain lake design** — a calm, flat look: night blue with a mountain lake landscape for joining and the waiting room, light daytime colours for questions and results, and answer tiles with dark text and outlines. The landscape can be switched off separately for the projector and for phones. |
| 🎯 | **Kahoot-faithful game screens** — answer tiles with the classic shape icons (triangle / diamond / circle / square), a circular countdown timer, an answers-received counter, and an animated podium. |
| 🧑‍🎨 | **Player avatars** — each player gets a generated DiceBear avatar (pick a style + reroll, or upload your own); avatars surround the QR code in the lobby and appear on leaderboards, the podium and the awards. |
| 🏆 | **Gamification** — 14 achievements, medals, streaks, confetti and sound chimes, plus a personal trophy gallery. |
| 🥇 | **End-game awards recap** — an animated superlatives sequence (fastest finger, biggest climber, longest streak, comeback kid…) showing each winner's avatar + name, auto-paced in autoplay. |
| 👥 | **Game & team modes** — classic presenter quiz plus 3 visual experience modes (`pyramidClimb`, `deepSeaEscape`, `flowerBattle`), red/blue/green/yellow team mode (`self` or `auto` assignment + balance), speed vs accuracy scoring, `full`/`top3`/`private` end screens, and optional low-latency mode (`lowLatencyMode`). |
| 📱 | **Solo, practice & study** — play on your own in `/quizz/:id/solo` (with score history) or `/quizz/:id/practice`. Study (`/quizz/:id/study`) shows answers right away. Solo shows the answer after a miss. Owners and admins always have access. Anyone with the quiz ID can see answers for `public`, `link` and `org` quizzes without signing in, unless a class assignment is open or a live game is running, including the lobby. The public list only shows `public` quizzes. |
| 🏫 | **Class mode for schools** — an optional teacher mode: create classes, manage a student roster (add students, move them between classes, remove), give each student their own 4-emoji PIN, and assign a quiz to a whole class by link or QR code, with a deadline, an attempt limit and, if the teacher wants, solutions after the deadline. Children pick their name, enter their PIN and can continue on another device. The teacher sees who has submitted, every attempt and, per question, how many children had it right in their best attempt, and can download a CSV file. |
| ✍️ | **Seventeen question types** — `choice`, `boolean`, `slider`, `multiple-select`, `type-answer`, `sentence-builder`, `mathematik`, `wortarten`, `sequencing`, `fill-blank`, `matching`, `drop-pin`, plus 5 unscored formats (`poll`, `word-cloud`, `brainstorm`, `confidence`, `micro-lesson`), on top of the classic colored-tile answers. |
| 📳 | **Mobile haptics** — optional vibration feedback on player phones for the countdown and answers, with reduced-motion support. |
| 🔗 | **Shareable results** — rich per-result link previews (Open Graph unfurl), a result page with "play it yourself / host your own" calls-to-action, and downloadable winner stickers. |
| 🤝 | **Community questions** — a public submission page with a manager moderation queue, plus a reusable question catalog and a quiz archive. |
| 🖼️ | **Local AI images** — generate question/theme imagery on-device via ComfyUI (Z-Image), or plug in cloud providers — keys stay server-side. |
| 🌍 | **6 languages + PWA** — English, German, French, Spanish, Italian, Chinese (`9` namespaces each); installable, offline-aware. |
| 📺 | **Beamer kiosk + restart recovery** — `/display` & `/satellite` projector views, low-latency mode, automatic game-state and result-outbox checkpoints, reconnect grace (`10 s`), and an MCP server for AI-tool control. |
| 🎛️ | **Unified manager console** — a redesigned manager UI with a row-based system, multi-select actions, bulk operations, and consistent controls across all `17` built-in management tabs. |

Release 10.0 recorded **7,645 passing tests** (5,685 web, 341 common, and 1,619 in the default Rust workspace run). Another 2,504 layout checks and 290 end-to-end tests run in Chromium, and PostgreSQL integration tests run separately under `rust/gate.sh`.

Server safeguards include path-traversal allowlisting, caps of 100 active games and 200 players per game, rate limits of 1,200 solo requests per minute per throttle key and 60 game creations per hour per account, login and PIN throttles, and server-issued host tokens. The Docker image includes a liveness check (`rust/Dockerfile`). Historically load-tested to **600 concurrent players**.

---

## Older phones

- **Build targets:** Vite targets `chrome100` and `ios16.0`. The reference devices are a 2018 Android phone running Chrome 100 and an iPhone 8 running iOS 16.0.
- **Layout coverage:** [Playwright](e2e/playwright.config.ts) runs Chromium. The [player viewport tests](e2e/live-answers.spec.ts) use portrait sizes of `375×667`, `390×844`, and `440×956` CSS pixels.
- **Physical devices:** Runtime compatibility and performance on those two reference devices are unverified.

## Game Experience

### Presenter & host screen

The host controls the game on a large screen with the classic Kahoot-style answer tiles:

<div align="center">
<img src="docs/screenshots/presenter.webp" width="680" alt="Presenter screen with large answer tiles, timer, and answers-received counter" />
</div>

### Player phones & desktop clients

Players join from mobile devices or desktops and see the same question with tiles, their current score, and a countdown timer:

<div align="center">

| Mobile player | Desktop player |
| :---: | :---: |
| <img src="docs/screenshots/phone.webp" width="280" alt="Mobile player view with question and answer buttons" /> | <img src="docs/screenshots/desktop.webp" width="420" alt="Desktop player view with answer tiles" /> |

</div>

### Avatar selection

Each player chooses or generates an avatar before joining:

<div align="center">
<img src="docs/screenshots/avatar.webp" width="420" alt="Avatar selection screen with DiceBear style options and upload option" />
</div>

### Class assignments

Hand out a quiz to a class with a due date and a number of attempts. Children pick their name, enter their emoji PIN, and can stop and go on later. Solutions appear only if the teacher releases them and no open assignment uses the quiz:

<div align="center">

| Child | Teacher |
| :---: | :---: |
| <img src="docs/screenshots/assignment-child.webp" width="240" alt="Name list and emoji PIN on a phone" /> | <img src="docs/screenshots/assignment-report.webp" width="480" alt="Assignment results with the state and score of each child" /> |

</div>

---

## Manager theme cockpit

Customize the entire look and feel in real time — colors, backgrounds, animations, and typography — without touching code:

<div align="center">
<img src="docs/screenshots/admin.webp" width="680" alt="Manager design control panel with theme settings and live preview" />
</div>

---

## Rust server

Razzoozle's backend is a **Rust server** (`axum` + `socketioxide`, memory-safe and low-footprint) covering all gameplay, manager, player and display flows and speaking Socket.IO to the React client. **PostgreSQL** stores manager-created quizzes, accounts, classes, assignments, results, themes, media/plugins, and game configuration (`db/migrations/001`–`031`). At startup, the server loads quiz JSON files from `quizz/` under `CONFIG_PATH` only if the database supplies no quizzes.

The server resumes in-flight games from the last usable checkpoint under `CONFIG_PATH`. A hard stop can lose changes since the last successful checkpoint. If the snapshot is missing, unreadable, corrupt, or incompatible, no games are restored from it. See [Backup and restart recovery](docs/Self-Hosting.md#backup-and-restart-recovery).

**→ Rust internals, build & tests: [`rust/README.md`](rust/README.md)**

---

## Agentically developed

Razzoozle is developed almost entirely by AI coding agents, orchestrated by human oversight. A diverse team of specialized models and tools works together to build features, test, review and deploy.

| Agent | Role |
| --- | --- |
| Claude | Orchestration & review |
| Codex (GPT-5.6) | Full-stack implementation |
| Cursor (GPT-5.6) | Code refinement & fix |
| Grok (xAI) | Rust backend implementation |
| Gemini (Google) | Long-context review & judging |
| Open models | Qwen, DeepSeek, Nemotron |
| Local inference | OpenVINO on Intel Arc |
| Browser QA (Playwright) | End-to-end game testing |

Humans review and merge every commit. AI augments speed and quality, not replaces judgment.

---

## Configuration & docs

Edit quizzes and game settings in the manager UI. The Rust server stores them in PostgreSQL (`quizzes` and `games_config`). Keep a backup of PostgreSQL and the `config` volume. See **[docs/](docs/)**: [Self-Hosting](docs/Self-Hosting.md) · [Configuration](docs/Configuration.md) · [Theming](docs/Theming.md) · [Low-latency mode](docs/LOW-LATENCY-MODE.md).

---

## Contributing

Issues and pull requests are welcome. Run `pnpm verify` (`tokens:gate`, typecheck, lint, and JS/TS tests), `pnpm i18n:check`, and `bash rust/gate.sh` (Rust fmt, clippy, workspace + DB tests) before opening a PR. See [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Credits & license

A fork of [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) — thanks to the upstream authors. Released under the **[MIT License](LICENSE)** (© 2024 Ralex, © 2026 Razzoozle contributors).
