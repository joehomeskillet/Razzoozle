<div align="center">

<img src="docs/screenshots/hero.webp" width="640" alt="Razzoozle welcome screen with PIN entry" />

# Razzoozle

### Self-hosted, open-source live quizzes on the big screen and on phones.

🌐 **English** · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [中文](README.zh.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-1A4460.svg)](LICENSE)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-CE422B?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?logo=pwa&logoColor=white)
![8,982 passing tests](https://img.shields.io/badge/tests-8982%20passed-26B6B0)

**[▶ Live demo](https://rust.razzoozle.xyz)** · **[🌐 Showcase](https://joehomeskillet.github.io/Razzoozle/)** · **[📚 Docs](docs/)** · **[Report an issue](https://github.com/joehomeskillet/Razzoozle/issues)** · *forked from [Ralex91/Razzia](https://github.com/Ralex91/Razzia)*

</div>

---

## What is it?

Razzoozle is a self-hosted, real-time **quiz game** for classrooms, events and game nights. A host opens a game on the big screen, players join from their phones with a PIN, and faster correct answers score more. It's a friendly fork of [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) with a manager-driven design tab, gamification, team & solo play, and local AI images — keeping the classic colored-tile presenter + phone experience.

In 10.4, Raz, the turquoise question card, and Zoo, the orange dome, replace the mountain lake. They appear at the edge of the start page, lobby and selected game screens. Phones and the projector share flat surfaces, crisp corners and clear dividers.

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

Open `http://localhost:3000/manager` and sign in with the bootstrap admin. Under **Quiz**, create or import a quiz, then open its waiting room.

### Option 2: Docker (recommended for production)

Use [docker-compose.yaml](docker-compose.yaml) for PostgreSQL (`postgres:16.4-alpine`), the one-shot `migrate` service, and `app` (bound to an ephemeral `127.0.0.1` loopback port for internal port `3020`; query with `docker compose port app 3020`). Follow **[Self-Hosting](docs/Self-Hosting.md)** to configure the bootstrap admin and reverse proxy. Before starting the stack with an existing database, back it up and [verify the migration ledger](docs/operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases).

<div align="center">
<img src="docs/screenshots/start.webp" width="680" alt="Host lobby with the game PIN and QR code" />
</div>

Open `/manager` through the reverse proxy. The proxy must rewrite `/_rust/socket.io/` to `/socket.io/`. Opening the server port directly can load the page, but game joins and live controls require the rewrite.

---

## ✦ What Razzoozle adds over Razzia

| | Feature |
| --- | --- |
| 🎨 | **Design** — logo, main colour, sound, motion and figures with a preview of projector and phone. Colours too light for readable text are darkened. |
| 🖼️ | **Quiz covers** — choose a **Cover image** in the question editor or keep the **Automatic** suggestion. |
| ▲ ◆ ● ■ | The [design manifesto](docs/design/MANIFEST.md) explains how players recognise the same answers on their phones and on the big screen. |
| 🎯 | **Game screens** — the projector follows the phone layout, with the question above the answer tiles and a countdown bar. On choice questions, the same shapes identify answers on both screens. |
| 🧑‍🎨 | **Player avatars** — the default is a Raz or Zoo avatar in different colours and with accessories. Avatars appear in the lobby, standings, podium and awards. |
| 🏆 | **Trophies** — 13 achievements shown as square tiles, each with a symbol. The personal gallery separates earned trophies from those still to earn. Play also includes streaks, confetti and sound cues. |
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
| 🎛️ | **Bulk actions in Manager** — select several entries and act on them together. |

Release 10.5.1 recorded **8,982 passing tests** (6,885 web, 374 common, and 1,723 in the default Rust workspace run). Another 3,225 layout checks and 345 end-to-end tests run in Chromium, and PostgreSQL integration tests run separately under `rust/gate.sh`.

Server safeguards include path-traversal allowlisting, caps of 100 active games and 200 players per game, rate limits of 1,200 solo requests per minute per throttle key and 60 game creations per hour per account, login and PIN throttles, and server-issued host tokens. The Docker image includes a liveness check (`rust/Dockerfile`). Historically load-tested to **600 concurrent players**.

---

## Older phones

- **Build targets:** Vite targets `chrome100` and `ios16.0`. The reference devices are a 2018 Android phone running Chrome 100 and an iPhone 8 running iOS 16.0.
- **Layout coverage:** [Playwright](e2e/playwright.config.ts) runs Chromium. The [player viewport tests](e2e/live-answers.spec.ts) use portrait sizes of `375×667`, `390×844`, and `440×956` CSS pixels.
- **Physical devices:** Runtime compatibility and performance on those two reference devices are unverified.

## Game Experience

### Presenter & host screen

The projector lobby puts the join address, PIN and QR code in the centre, with player names on either side. During play, the solution appears in the same layout as the question. When the host pauses, the projector, paired display and phones show a break screen.

<div align="center">
<img src="docs/screenshots/presenter.webp" width="680" alt="Presenter screen with large answer tiles, timer, and answers-received counter" />
</div>

### Player phones & desktop clients

Players join from mobile devices or desktops and answer on a screen of their own, with the question, its answers and a countdown:

<div align="center">

| Mobile player | Desktop player |
| :---: | :---: |
| <img src="docs/screenshots/phone.webp" width="280" alt="Mobile player view with question and answer buttons" /> | <img src="docs/screenshots/desktop.webp" width="420" alt="Desktop player view with answer tiles" /> |

</div>

### Avatar selection

Players can change their avatar in the lobby, ask for another set of faces or upload a photo. With figures off, the picker offers DiceBear faces. Avatars saved in earlier games still display.

<div align="center">
<img src="docs/screenshots/avatar.webp" width="420" alt="Avatar selection in the player lobby" />
</div>

### Class assignments

Hand out a quiz to a class with a due date and a number of attempts. Children pick their name, enter their emoji PIN, and can stop and go on later. Solutions appear only if the teacher releases them and no open assignment uses the quiz:

<div align="center">

| Child | Teacher |
| :---: | :---: |
| <img src="docs/screenshots/assignment-child.webp" width="240" alt="Name list and emoji PIN on a phone" /> | <img src="docs/screenshots/assignment-report.webp" width="480" alt="Assignment results with the state and score of each child" /> |

</div>

---

## Manager

The **Quiz** menu opens **My quizzes**, the default page. Select a quiz on the left to prepare the next game on the right. Other workspaces, such as **Results**, show the selected entry's details beside the list. On narrow screens, the details open in a bottom sheet. Raz is the app icon.

<div align="center">
<img src="docs/screenshots/manager.webp" width="680" alt="My quizzes on the left and preparation for the next game on the right" />
</div>

---

## Design

Open **Design** from the **Administration** menu. Set the logo, main colour, sound and motion, with a preview of projector and phone. Under **Characters**, choose Full, Reduced or Off. A custom logo or app name defaults to Off until you make a choice.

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

Razzoozle is developed almost entirely by AI coding agents, directed by a human. Models from several vendors build, test and review it together.

| Agent | Role |
| --- | --- |
| Claude Opus 5.6 (Anthropic) | Orchestration, integration and implementation |
| Claude Sonnet 5.6 (Anthropic) | Smaller, well-defined work packages |
| Codex with GPT-6.2 Sol and GPT-6.3 Astra (OpenAI) | Implementation, design work and independent review |
| Grok 4.7 (xAI) | Implementation and bug hunting |
| Gemini 4 Carbon, Hydrogen and Neon (Google) | Second opinions, implementation and triage |
| Open models (Qwen, DeepSeek, Nemotron) | Small tasks and quick checks |
| Local inference | OpenVINO on Intel Arc |
| Playwright | End-to-end tests of whole games |

A human sets the direction and decides on design and releases. Larger changes by one model are reviewed by a model from another vendor, and the test suite has to pass before a release.

---

## Configuration & docs

Edit quizzes and game settings in the manager UI. The Rust server stores them in PostgreSQL (`quizzes` and `games_config`). Keep a backup of PostgreSQL and the `config` volume. See **[docs/](docs/)**: [Self-Hosting](docs/Self-Hosting.md) · [Configuration](docs/Configuration.md) · [Theming](docs/Theming.md) · [Low-latency mode](docs/LOW-LATENCY-MODE.md).

---

## Contributing

Issues and pull requests are welcome. Run `pnpm verify` (`tokens:gate`, typecheck, lint, and JS/TS tests), `pnpm i18n:check`, and `bash rust/gate.sh` (Rust fmt, clippy, workspace + DB tests) before opening a PR. See [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Credits & license

A fork of [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) — thanks to the upstream authors. The code is released under the **[MIT License](LICENSE)** (© 2024 Ralex, © 2026 Razzoozle contributors). The characters Raz and Zoo and the Razzoozle logo are not part of it: they may be used only as part of Razzoozle, not in other products.
