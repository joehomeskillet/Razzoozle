<div align="center">

<img src="docs/screenshots/hero.webp" width="640" alt="Razzoozle Willkommensbildschirm mit PIN-Eingabe und animiertem Hintergrund" />

# Razzoozle

### Selbstgehostete, quelloffene Live-Quiz-Plattform — ein Kahoot-Stil-Präsentator + Handyspiel mit warmem Creme-Design.

[English](README.md) · 🌐 **Deutsch** · [Español](README.es.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [中文](README.zh.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-8B5CF6.svg)](LICENSE)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-CE422B?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?logo=pwa&logoColor=white)
![Tests](https://img.shields.io/badge/tests-6165+-3DBFA0)

**[▶ Live-Demo](https://rust.razzoozle.xyz)** · **[🌐 Showcase](https://joehomeskillet.github.io/Razzoozle/)** · **[📚 Dokumentation](docs/)** · **[Problem melden](https://github.com/joehomeskillet/Razzoozle/issues)** · *geforkt von [Ralex91/Razzia](https://github.com/Ralex91/Razzia)*

</div>

---

## Was ist Razzoozle?

Razzoozle ist eine selbstgehostete, echtzeitfähige **Quiz-Plattform** für Klassenzimmer, Events und Spieleabende. Ein Moderator öffnet ein Spiel auf dem großen Bildschirm, Spieler treten von ihren Handys mit einer PIN bei, und schnellere richtige Antworten erzielen mehr Punkte. Es ist ein freundlicher Fork von [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) mit einem moderatorgesteuerten Design-Cockpit, Gamification, Team- und Einzelspiel sowie lokalen KI-Bildern — mit dem klassischen Kahoot-Stil aus farbigen Antwort-Kacheln und Handyerlebnis.

> Unabhängiges Open-Source-Projekt. Nicht mit Kahoot!® oder einer anderen kommerziellen Quiz-Plattform verbunden.

---

## Schnelleinstieg

### Option 1: Lokale Entwicklung

Benötigt Node 22+, pnpm 11+ und Rust (gemäss `rust/rust-toolchain.toml`).

```bash
git clone https://github.com/joehomeskillet/Razzoozle.git
cd Razzoozle
pnpm install
pnpm dev
```

Starte in einem zweiten Terminal den Rust-Server auf `:3020` (Vite auf `http://localhost:3000` leitet `/api`, `/socket.io` und `/_rust` an `localhost:3020` weiter):

```bash
CONFIG_PATH=./config cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- serve
```

Öffne `http://localhost:3000` (Web-Client, Hot-Reload aktiviert; der Build zielt auf `chrome100` und `ios16.0` für ältere Smartphones).

### Option 2: Docker (empfohlen für Produktion)

Verwende [docker-compose.yaml](docker-compose.yaml) für PostgreSQL (`postgres:16.4-alpine`), den einmalig ausgeführten Dienst `migrate` und den Dienst `app` (gebunden an einen ephemeren `127.0.0.1`-Loopback-Port für den internen Port `3020`; Abfrage über `docker compose port app 3020`). Die Anleitung zum **[Self-Hosting](docs/Self-Hosting.md)** erklärt die Einrichtung des initialen Administratorkontos und des Reverse-Proxys. Sichere eine bestehende Datenbank vor dem Start und [prüfe den Migrationsstand](docs/operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases).

<div align="center">
<img src="docs/screenshots/start.webp" width="680" alt="Moderator-Startbildschirm mit Spiel-PIN und QR-Code zum Beitreten" />
</div>

Öffne `/manager` über den Reverse-Proxy. Er muss `/_rust/socket.io/` auf `/socket.io/` umschreiben. Der direkte Zugriff auf den Serverport kann die Seite laden. Spielbeitritte und Live-Steuerung brauchen die Umschreibung.

---

## ✦ Was Razzoozle gegenüber Razzia hinzufügt

| | Feature |
| --- | --- |
| 🎨 | **Design-Cockpit** — ein Live-Moderator-„Design"-Tab mit Farben, ansichtenabhängigen Hintergründen, Logo, Radius, Presets und kontrastbewusstem Farbwähler. |
| ☕ | **Flaches Creme-Design** — eine warme, flache Creme-Schnittstelle mit lebendigem animiertem Hintergrund (treibende Blobs + schwebende Schul-/Wissens-Icons), flachem Logo und Tinte-auf-Creme-Antwort-Kacheln. |
| 🎯 | **Kahoot-treue Spielbildschirme** — Antwort-Kacheln mit den klassischen Form-Icons (Dreieck / Diamant / Kreis / Quadrat), zirkulärer Countdown-Timer, Antwort-Zähler und animiertes Podium. |
| 🧑‍🎨 | **Spieler-Avatare** — jeder Spieler erhält einen generierten DiceBear-Avatar (Stil wählen + erneuern oder eigene hochladen); Avatare schweben in der Lobby und erscheinen auf Leaderboards, Podium und Auszeichnungen. |
| 🏆 | **Gamification** — 14 Erfolge, Medaillen, Serien, Konfetti und Soundklingel, plus persönliche Pokalgalerie. |
| 🥇 | **End-Game-Auszeichnungs-Recap** — eine animierte Superlative-Sequenz (schnellster Finger, größter Aufsteiger, längste Serie, Comeback-Kind…) mit Avatar und Namen jedes Gewinner, automatisch im Autoplay-Modus. |
| 👥 | **Spiel- & Teammodi** — klassisches Präsentations-Quiz plus 3 visuelle Erlebnis-Modi (`pyramidClimb`, `deepSeaEscape`, `flowerBattle`), Teammodus (`red`/`blue`/`green`/`yellow`, Zuweisung `self` oder `auto` + Ausgleich), Scoring (`speed` vs. `accuracy`), Endbildschirme (`full`/`top3`/`private`) sowie optionaler Low-Latency-Modus (`lowLatencyMode`). |
| 📱 | **Solo, Practice & Study** — jedes Quiz allein über `/quizz/:id/solo` (mit eigener Score-Historie), `/quizz/:id/practice` oder `/quizz/:id/study` üben. |
| 🏫 | **Klassenmodus für Schulen** — ein optionaler Lehrer-Modus: erstelle Klassen, verwalte Schülerlisten (Schüler hinzufügen, zwischen Klassen verschieben, entfernen), gib jedem Schüler eine eigene 4-Emoji-PIN und weise ein Quiz einer ganzen Klasse mit Fristablauf, Versuchslimit und datenschutzfreundlichem anonymen Ergebnis-Tracking zu. |
| ✍️ | **Siebzehn Fragetypen** — `choice`, `boolean`, `slider`, `multiple-select`, `type-answer`, `sentence-builder`, `mathematik`, `wortarten`, `sequencing`, `fill-blank`, `matching`, `drop-pin` sowie 5 unbewertete Formate (`poll`, `word-cloud`, `brainstorm`, `confidence`, `micro-lesson`), auf Basis der klassischen farbigen Antwort-Kacheln. |
| 📳 | **Mobile Haptik & ältere Smartphones** — Web-Build zielt auf `chrome100` und `ios16.0` (geprüft in Hochformat-Viewports `375×667`, `390×844`, `440×956`), plus optionales Vibrations-Feedback auf Spieler-Handys, mit Rücksicht auf reduzierte Bewegung. |
| 🔗 | **Teilbare Ergebnisse** — reichhaltige Vorschaulinks pro Ergebnis (Open Graph unfurl), Ergebnis-Seite mit „spiel es selbst / host dein eigenes"-Aufrufen und herunterladbare Gewinner-Sticker. |
| 🤝 | **Community-Fragen** — öffentliche Einreichungsseite mit moderator-gesteuerter Warteschlange, wiederverwendbarer Frage-Katalog und Quiz-Archiv. |
| 🖼️ | **Lokale KI-Bilder** — Frage-/Design-Bilder auf dem Gerät via ComfyUI (Z-Image) generieren oder Cloud-Anbieter einstöpseln — Schlüssel bleiben Server-seitig. |
| 🌍 | **6 Sprachen + PWA** — Englisch, Deutsch, Französisch, Spanisch, Italienisch, Chinesisch (je `9` Namespaces); installierbar, offline-bewusst. |
| 📺 | **Beamer-Kiosk + Neustart-Wiederherstellung** — `/display`- & `/satellite`-Ansichten, Low-Latency-Modus, automatische Snapshots & Outbox-Sicherung (`registry-rust.json` v17 alle 5 s und beim Beenden mit Lifecycle-Wiederaufnahme + `solo-wire-key`-Persistenz), `10 s` Reconnect-Grace und MCP-Server für KI-Tool-Steuerung. |
| 🎛️ | **Einheitliche Moderator-Konsole** — eine redesignete Moderator-UI mit zeilen-basiertem System, Multi-Select-Aktionen, Massenoperationen und konsistenten Kontrollen über alle `17` integrierten Management-Tabs. |

Unterstützt durch **6.165+ bestehende automatisierte Tests** (`@razzoozle/common` 229, `@razzoozle/web` 4.546 aktiv, Rust-Workspace 1.390 aktive Unit-/Integrationstests plus DB-Integrationstests unter `rust/gate.sh`), Path-Traversal-Allowlist, gehärtete unauthentifizierte Endpunkte (`MAX_ACTIVE_GAMES = 100`, `MAX_PLAYERS_PER_GAME = 200`, `1.200 Req/Min` Solo-Limit, `60 Spiele/h` pro Benutzer, `10` Login-Fehlversuche/Min + `PASSWORD_SLOTS = 6`, PIN-Brute-Force-Throttles, Server-geprägtes `hostToken` gegen IDOR) und ein Health-Gate-Docker-Deploy (`rust/Dockerfile`). Historisch lastgetestet auf **600 gleichzeitige Spieler**.

---

## Spielerlebnis

### Präsentator- & Moderator-Bildschirm

Der Moderator steuert das Spiel auf einem großen Bildschirm mit den klassischen Kahoot-Stil-Antwort-Kacheln:

<div align="center">
<img src="docs/screenshots/presenter.webp" width="680" alt="Präsentator-Bildschirm mit großen Antwort-Kacheln, Timer und Antwort-Zähler" />
</div>

### Spieler-Handys & Desktop-Clients

Spieler treten von mobilen Geräten oder Desktops bei und sehen die gleiche Frage mit Kacheln, ihren aktuellen Score und einen Countdown-Timer:

<div align="center">

| Mobile-Spieler | Desktop-Spieler |
| :---: | :---: |
| <img src="docs/screenshots/phone.webp" width="280" alt="Mobile Spieler-Ansicht mit Frage und Antwort-Buttons" /> | <img src="docs/screenshots/desktop.webp" width="420" alt="Desktop Spieler-Ansicht mit Antwort-Kacheln" /> |

</div>

### Avatar-Auswahl

Jeder Spieler wählt oder generiert einen Avatar vor dem Beitreten:

<div align="center">
<img src="docs/screenshots/avatar.webp" width="420" alt="Avatar-Auswahlbildschirm mit DiceBear-Stil-Optionen und Upload-Option" />
</div>

---

## Moderator-Design-Cockpit

Passe das gesamte Aussehen und Verhalten in Echtzeit an — Farben, Hintergründe, Animationen und Typografie — ohne Code zu schreiben:

<div align="center">
<img src="docs/screenshots/admin.webp" width="680" alt="Moderator-Designkontroll-Panel mit Theme-Einstellungen und Live-Vorschau" />
</div>

---

## Rust-Server

Das Backend von Razzoozle ist ein **Rust-Server** (`axum` + `socketioxide`, speichersicher und ressourcenschonend), der alle Spiel-, Moderator-, Spieler- und Display-Flows abdeckt und über Socket.IO mit dem React-Client kommuniziert. Konten, Klassen, Zuweisungen, Ergebnisse, Themes, Medien/Plugins und Spielkonfigurationen werden in **PostgreSQL** (`db/migrations/001`–`029`) persistiert; Quizze (`config/quizz/*.json`), Templates (`config/templates/*.json`) und Crash-Recovery-Checkpoints (`config/state/registry-rust.json` v17, `config/state/solo-wire-key`) liegen unter `CONFIG_PATH`. Nach einem Neustart laufen aktive Spiele inkl. Countdown-/Reveal-Zyklen automatisch weiter (`resume_game_lifecycle`), und DB-Medien/-Plugins werden beim Start neu geladen.

**→ Rust-Interna, Build & Tests: [`rust/README.md`](rust/README.md)**

---

## Agentisch entwickelt

Razzoozle wird fast ausschließlich von KI-Coding-Agenten entwickelt, orchestriert durch menschliche Aufsicht. Ein vielfältiges Team spezialisierter Modelle und Tools arbeitet zusammen, um Features zu bauen, zu testen, zu überprüfen und bereitzustellen.

| Agent | Rolle |
| --- | --- |
| Claude | Orchestrierung & Review |
| Codex (GPT-5.6) | Full-Stack-Implementierung |
| Cursor (GPT-5.6) | Code-Verbesserung & Fix |
| Grok (xAI) | Rust-Backend-Implementierung |
| Gemini (Google) | Langkontext-Review & Urteilsfindung |
| Open Models | Qwen, DeepSeek, Nemotron |
| Lokale Inferenz | OpenVINO auf Intel Arc |
| Browser QA (Playwright) | End-to-End-Spieltests |

Menschen überprüfen und mergen jeden Commit. KI verstärkt Geschwindigkeit und Qualität, ersetzt aber nicht das Urteil.

---

## Konfiguration & Dokumentation

Laufzeit-Daten leben im `config`-Volume, seeded beim ersten Boot. Spieleinstellungen werden in der Manager-Oberfläche bearbeitet. Der Rust-Server speichert sie in der PostgreSQL-Tabelle `games_config`. Quizze werden im Moderator-Editor oder als `config/quizz/*.json` verfasst. Siehe **[docs/](docs/)**: [Self-Hosting](docs/Self-Hosting.md) · [Konfiguration](docs/Configuration.md) · [Theming](docs/Theming.md) · [Low-Latency-Modus](docs/LOW-LATENCY-MODE.md).

---

## Mitwirken

Issues und Pull Requests sind willkommen. Führe `pnpm verify` (`tokens:gate`, Typcheck, Lint und JS/TS-Tests), `pnpm i18n:check` und `bash rust/gate.sh` (Rust fmt, Clippy, Workspace- + DB-Tests) vor dem Öffnen eines PR aus. Siehe [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Danksagung & Lizenz

Ein Fork von [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) — Danke an die upstream-Autoren. Veröffentlicht unter der **[MIT-Lizenz](LICENSE)** (© 2024 Ralex, © 2026 Razzoozle-Mitwirkende).
