<div align="center">

<img src="docs/screenshots/hero.webp" width="640" alt="Razzoozle welcome screen with PIN entry and animated backdrop" />

# Razzoozle

### Self-hosted, open-source live quiz platform — a Kahoot-style presenter + phone game with a clean cream design.

🌐 **English** · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [中文](README.zh.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-8B5CF6.svg)](LICENSE)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-CE422B?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?logo=pwa&logoColor=white)
![Tests](https://img.shields.io/badge/tests-6165+-3DBFA0)

**[▶ Live demo](https://rust.razzoozle.xyz)** · **[🌐 Showcase](https://joehomeskillet.github.io/Razzoozle/)** · **[📚 Docs](docs/)** · **[Report an issue](https://github.com/joehomeskillet/Razzoozle/issues)** · *forked from [Ralex91/Razzia](https://github.com/Ralex91/Razzia)*

</div>

---

## What is it?

Razzoozle is a self-hosted, real-time **quiz game** for classrooms, events and game nights. A host opens a game on the big screen, players join from their phones with a PIN, and faster correct answers score more. It's a friendly fork of [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) with a manager-driven theme cockpit, gamification, team & solo play, and local AI images — keeping the classic colored-tile presenter + phone experience.

> Independent open-source project. Not affiliated with, endorsed by, or connected to Kahoot!® or any other commercial quiz platform.

---

## Quick Start

### Option 1: Local development

Requires Node 22+, pnpm 11+, and Rust (per `rust/rust-toolchain.toml`).

```bash
git clone https://github.com/joehomeskillet/Razzoozle.git
cd Razzoozle
pnpm install
pnpm dev
```

In a second terminal, start the Rust server on `:3020` (Vite on `http://localhost:3000` proxies `/api`, `/socket.io`, and `/_rust` to `localhost:3020`):

```bash
CONFIG_PATH=./config cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- serve
```

Open `http://localhost:3000` (web client, hot reload enabled; web bundle targets `chrome100` and `ios16.0` for older smartphones).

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
| ☕ | **Flat cream design** — a warm flat cream interface with a living animated backdrop (drifting blobs + floating school/knowledge icons), a flat wordmark/logo, and ink-on-cream answer tiles. |
| 🎯 | **Kahoot-faithful game screens** — answer tiles with the classic shape icons (triangle / diamond / circle / square), a circular countdown timer, an answers-received counter, and an animated podium. |
| 🧑‍🎨 | **Player avatars** — each player gets a generated DiceBear avatar (pick a style + reroll, or upload your own); avatars float around the lobby and appear on leaderboards, the podium and the awards. |
| 🏆 | **Gamification** — 14 achievements, medals, streaks, confetti and sound chimes, plus a personal trophy gallery. |
| 🥇 | **End-game awards recap** — an animated superlatives sequence (fastest finger, biggest climber, longest streak, comeback kid…) showing each winner's avatar + name, auto-paced in autoplay. |
| 👥 | **Game & team modes** — classic presenter quiz plus 3 visual experience modes (`pyramidClimb`, `deepSeaEscape`, `flowerBattle`), red/blue/green/yellow team mode (`self` or `auto` assignment + balance), speed vs accuracy scoring, `full`/`top3`/`private` end screens, and optional low-latency mode (`lowLatencyMode`). |
| 📱 | **Solo, practice & study** — practise any quiz alone via `/quizz/:id/solo` (score history), `/quizz/:id/practice`, or `/quizz/:id/study`. |
| 🏫 | **Class mode for schools** — an optional teacher mode: create classes, manage a student roster (add students, move them between classes, remove), give each student their own 4-emoji PIN, and assign a quiz to a whole class with a deadline, an attempt limit and privacy-first pseudonymous result tracking. |
| ✍️ | **Seventeen question types** — `choice`, `boolean`, `slider`, `multiple-select`, `type-answer`, `sentence-builder`, `mathematik`, `wortarten`, `sequencing`, `fill-blank`, `matching`, `drop-pin`, plus 5 unscored formats (`poll`, `word-cloud`, `brainstorm`, `confidence`, `micro-lesson`), on top of the classic colored-tile answers. |
| 📳 | **Mobile haptics & older phones** — builds target `chrome100` and `ios16.0` (verified on portrait viewports `375×667`, `390×844`, `440×956`), plus optional vibration feedback on player phones (countdown, answers), reduced-motion aware. |
| 🔗 | **Shareable results** — rich per-result link previews (Open Graph unfurl), a result page with "play it yourself / host your own" calls-to-action, and downloadable winner stickers. |
| 🤝 | **Community questions** — a public submission page with a manager moderation queue, plus a reusable question catalog and a quiz archive. |
| 🖼️ | **Local AI images** — generate question/theme imagery on-device via ComfyUI (Z-Image), or plug in cloud providers — keys stay server-side. |
| 🌍 | **6 languages + PWA** — English, German, French, Spanish, Italian, Chinese (`9` namespaces each); installable, offline-aware. |
| 📺 | **Beamer kiosk + restart recovery** — `/display` & `/satellite` projector views, low-latency mode, automatic game-state & outbox checkpointing (`registry-rust.json` v17 every 5 s and on shutdown with lifecycle resume + `solo-wire-key` persistence), reconnect grace (`10 s`), and an MCP server for AI-tool control. |
| 🎛️ | **Unified manager console** — a redesigned manager UI with a row-based system, multi-select actions, bulk operations, and consistent controls across all `17` built-in management tabs. |

Backed by **6,165+ passing automated tests** (`@razzoozle/common` 229, `@razzoozle/web` 4,546 active, Rust workspace 1,390 active unit/integration tests plus DB integration tests under `rust/gate.sh`), path-traversal allowlisting, hardened unauthenticated surfaces (`MAX_ACTIVE_GAMES = 100`, `MAX_PLAYERS_PER_GAME = 200`, `1,200 req/min` solo rate cap, `60 games/h` per user, `10` failed logins/min + `PASSWORD_SLOTS = 6`, PIN brute-force throttles, server-minted `hostToken` closing IDOR), and health-gated Docker deploy (`rust/Dockerfile`). Historically load-tested to **600 concurrent players**.

---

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

---

## Manager theme cockpit

Customize the entire look and feel in real time — colors, backgrounds, animations, and typography — without touching code:

<div align="center">
<img src="docs/screenshots/admin.webp" width="680" alt="Manager design control panel with theme settings and live preview" />
</div>

---

## Rust server

Razzoozle's backend is a **Rust server** (`axum` + `socketioxide`, memory-safe and low-footprint) covering all gameplay, manager, player and display flows and speaking Socket.IO to the React client. Accounts, classes, assignments, results, themes, media/plugins, and game configuration persist in **PostgreSQL** (`db/migrations/001`–`029`); quizzes (`config/quizz/*.json`), templates (`config/templates/*.json`), and crash-recovery checkpoints (`config/state/registry-rust.json` v17, `config/state/solo-wire-key`) live under `CONFIG_PATH`. On restart, in-flight games and countdown/reveal loops resume automatically (`resume_game_lifecycle`), and DB-stored media/plugins re-hydrate at boot.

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

Runtime data lives in the `config` volume, seeded on first boot. Edit game settings in the manager UI. The Rust server stores them in PostgreSQL table `games_config`. Quizzes are authored in the manager editor or as `config/quizz/*.json`. See **[docs/](docs/)**: [Self-Hosting](docs/Self-Hosting.md) · [Configuration](docs/Configuration.md) · [Theming](docs/Theming.md) · [Low-latency mode](docs/LOW-LATENCY-MODE.md).

---

## Contributing

Issues and pull requests are welcome. Run `pnpm verify` (`tokens:gate`, typecheck, lint, and JS/TS tests), `pnpm i18n:check`, and `bash rust/gate.sh` (Rust fmt, clippy, workspace + DB tests) before opening a PR. See [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Credits & license

A fork of [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) — thanks to the upstream authors. Released under the **[MIT License](LICENSE)** (© 2024 Ralex, © 2026 Razzoozle contributors).
