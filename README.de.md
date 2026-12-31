<div align="center">

<img src="docs/screenshots/hero.webp" width="640" alt="Razzoozle-Startseite mit PIN-Eingabe" />

# Razzoozle

### Selbstgehostete, quelloffene Live-Quizze für Beamer und Handy.

[English](README.md) · 🌐 **Deutsch** · [Español](README.es.md) · [Français](README.fr.md) · [Italiano](README.it.md) · [中文](README.zh.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-1A4460.svg)](LICENSE)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-CE422B?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?logo=pwa&logoColor=white)
![9210 bestandene Tests](https://img.shields.io/badge/tests-9210%20passed-26B6B0)

**[▶ Live-Demo](https://rust.razzoozle.xyz)** · **[🌐 Showcase](https://joehomeskillet.github.io/Razzoozle/)** · **[📚 Dokumentation](docs/)** · **[Problem melden](https://github.com/joehomeskillet/Razzoozle/issues)** · *geforkt von [Ralex91/Razzia](https://github.com/Ralex91/Razzia)*

</div>

---

## Was ist Razzoozle?

Razzoozle ist eine selbstgehostete, echtzeitfähige **Quiz-Plattform** für Klassenzimmer, Events und Spieleabende. Ein Moderator öffnet ein Spiel auf dem grossen Bildschirm, Spieler treten von ihren Handys mit einer PIN bei, und schnellere richtige Antworten erzielen mehr Punkte. Es ist ein freundlicher Fork von [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) mit einem moderatorgesteuerten Design-Reiter, Gamification, Team- und Einzelspiel sowie lokalen KI-Bildern — mit dem klassischen Kahoot-Stil aus farbigen Antwort-Kacheln und Handyerlebnis.

In 10.4 ersetzen Raz, die türkisfarbene Fragenkarte, und Zoo, die orange Kuppel, den Bergsee. Sie erscheinen am Rand der Startseite, des Warteraums und ausgewählter Spielansichten. Handy und Beamer verwenden flache Flächen, eckige Formen und klare Trennlinien.

> Unabhängiges Open-Source-Projekt. Nicht mit Kahoot!® oder einer anderen kommerziellen Quiz-Plattform verbunden.

---

## Schnelleinstieg

### Option 1: Lokale Entwicklung

Benötigt Node.js ab 22.13, pnpm 11.5.1 und Rust (gemäss `rust/rust-toolchain.toml`).

```bash
git clone https://github.com/joehomeskillet/Razzoozle.git
cd Razzoozle
pnpm install
pnpm --filter @razzoozle/web run dev
```

Für das erste Live-Spiel [richte eine leere lokale PostgreSQL-Datenbank ein und konfiguriere den ersten Administrator](CONTRIBUTING.md#first-local-live-game). Setze in einem zweiten Terminal `DATABASE_URL` auf diese Datenbank und führe `migrate` aus. Setze vor `serve` die Variablen `BOOTSTRAP_ADMIN_USER` und `BOOTSTRAP_ADMIN_PASSWORD`, damit der Server beim Start den ersten Administrator anlegt. Vite leitet `/api`, `/socket.io` und `/_rust` an `localhost:3020` weiter.

```bash
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate
CONFIG_PATH=./config cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- serve
```

Öffne `http://localhost:3000/manager` und melde dich mit dem Bootstrap-Administrator an. Erstelle oder importiere unter **Quiz** ein Quiz und öffne seinen Warteraum.

### Option 2: Docker (empfohlen für Produktion)

Verwende [docker-compose.yaml](docker-compose.yaml) für PostgreSQL (`postgres:16.4-alpine`), den einmalig ausgeführten Dienst `migrate` und den Dienst `app` (gebunden an einen ephemeren `127.0.0.1`-Loopback-Port für den internen Port `3020`; Abfrage über `docker compose port app 3020`). Die Anleitung zum **[Self-Hosting](docs/Self-Hosting.md)** erklärt die Einrichtung des initialen Administratorkontos und des Reverse-Proxys. Sichere eine bestehende Datenbank vor dem Start und [prüfe den Migrationsstand](docs/operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases).

<div align="center">
<img src="docs/screenshots/start.webp" width="680" alt="Warteraum des Moderators mit Spiel-PIN und QR-Code" />
</div>

Öffne `/manager` über den Reverse-Proxy. Er muss `/_rust/socket.io/` auf `/socket.io/` umschreiben. Der direkte Zugriff auf den Serverport kann die Seite laden. Spielbeitritte und Live-Steuerung brauchen die Umschreibung.

---

## ✦ Was Razzoozle gegenüber Razzia hinzufügt

| | Feature |
| --- | --- |
| 🎨 | **Design** — Logo, Hauptfarbe, Ton, Bewegung und Figuren mit einer Vorschau für Beamer und Handy. Farben, die für lesbaren Text zu hell sind, werden abgedunkelt. |
| 🖼️ | **Titelbilder für Quiz** — wähle im Frageneditor ein **Titelbild** oder behalte den Vorschlag mit **Automatisch**. |
| ▲ ◆ ● ■ | Das [Designmanifest](docs/design/MANIFEST.de.md) zeigt, wie man dieselben Antworten am Handy und am Beamer erkennt. |
| 🎯 | **Spielansichten** — der Beamer folgt dem Aufbau des Handys, mit der Frage über den Antwortkacheln und einem Zeitbalken. Bei Auswahlfragen kennzeichnen dieselben Formen die Antworten auf beiden Bildschirmen. |
| 🧑‍🎨 | **Spieler-Avatare** — standardmässig erhält jeder Spieler einen Raz- oder Zoo-Avatar in verschiedenen Farben und mit Zubehör. Avatare erscheinen im Warteraum, in der Rangliste, auf dem Podest und bei Auszeichnungen. |
| 🏆 | **Trophäen** — 13 Erfolge als quadratische Kacheln mit je einem Symbol. Die persönliche Sammlung trennt erreichte Trophäen von denen, die noch zu holen sind. Zum Spiel gehören auch Serien, Konfetti und Signaltöne. |
| 🥇 | **End-Game-Auszeichnungs-Recap** — eine animierte Superlative-Sequenz (schnellster Finger, grösster Aufsteiger, längste Serie, Comeback-Kind…) mit Avatar und Namen jedes Gewinner, automatisch im Autoplay-Modus. |
| 👥 | **Spiel- & Teammodi** — klassisches Präsentations-Quiz plus 3 visuelle Erlebnis-Modi (`pyramidClimb`, `deepSeaEscape`, `flowerBattle`), Teammodus (`red`/`blue`/`green`/`yellow`, Zuweisung `self` oder `auto` + Ausgleich), Scoring (`speed` vs. `accuracy`), Endbildschirme (`full`/`top3`/`private`) sowie optionaler Low-Latency-Modus (`lowLatencyMode`). |
| 📱 | **Solo, Üben und Lernen** — spiele allein über `/quizz/:id/solo` (mit Punkteverlauf) oder `/quizz/:id/practice`. Im Lernmodus (`/quizz/:id/study`) siehst du die Lösungen sofort, im Solo-Spiel nach einer falschen Antwort. Eigentümer und Admins haben immer Zugriff. Mit der Quiz-ID kannst du bei `public`, `link` und `org` auch ohne Anmeldung lernen. Für alle ohne Verwaltungsrecht sind die Lösungen gesperrt, solange ein bewerteter Auftrag offen ist oder ein Live-Spiel läuft, einschliesslich Warteraum. Die öffentliche Liste zeigt nur `public`. |
| 🏫 | **Klassenmodus für Schulen** — ein optionaler Lehrer-Modus: erstelle Klassen, verwalte Schülerlisten (Schüler hinzufügen, zwischen Klassen verschieben, entfernen), gib jedem Schüler eine eigene 4-Emoji-PIN und weise ein Quiz einer ganzen Klasse mit Frist, Versuchslimit und, falls gewünscht, Lösungen nach der Frist zu, per Link oder QR-Code. Die Kinder können auf einem anderen Gerät weitermachen. Die Lehrperson sieht, wer abgegeben hat, jeden Versuch und je Frage, wie viele Kinder sie in ihrem besten Versuch richtig haben, und kann eine CSV-Datei herunterladen. |
| ✍️ | **Siebzehn Fragetypen** — `choice`, `boolean`, `slider`, `multiple-select`, `type-answer`, `sentence-builder`, `mathematik`, `wortarten`, `sequencing`, `fill-blank`, `matching`, `drop-pin` sowie 5 unbewertete Formate (`poll`, `word-cloud`, `brainstorm`, `confidence`, `micro-lesson`), auf Basis der klassischen farbigen Antwort-Kacheln. |
| 📳 | **Mobile Haptik** — optionales Vibrations-Feedback auf Spieler-Handys für Countdown und Antworten, mit Rücksicht auf reduzierte Bewegung. |
| 🔗 | **Teilbare Ergebnisse** — reichhaltige Vorschaulinks pro Ergebnis (Open Graph unfurl), Ergebnis-Seite mit „spiel es selbst / host dein eigenes"-Aufrufen und herunterladbare Gewinner-Sticker. |
| 🤝 | **Community-Fragen** — öffentliche Einreichungsseite mit moderator-gesteuerter Warteschlange, wiederverwendbarer Frage-Katalog und Quiz-Archiv. |
| 🖼️ | **Lokale KI-Bilder** — Frage-/Design-Bilder auf dem Gerät via ComfyUI (Z-Image) generieren oder Cloud-Anbieter einstöpseln — Schlüssel bleiben Server-seitig. |
| 🌍 | **6 Sprachen + PWA** — Englisch, Deutsch, Französisch, Spanisch, Italienisch, Chinesisch (je `9` Namespaces); installierbar, offline-bewusst. |
| 📺 | **Beamer-Kiosk + Neustart-Wiederherstellung** — `/display`- & `/satellite`-Ansichten, Low-Latency-Modus, automatische Checkpoints für Spielstand und Ergebnis-Outbox, Reconnect-Grace (`10 s`) und MCP-Server für KI-Tool-Steuerung. |
| 🎛️ | **Sammelaktionen im Manager** — wähle mehrere Einträge aus und bearbeite sie gemeinsam. |

Für Release 10.5.3 sind **9210 bestandene Tests** dokumentiert (7089 Web, 374 Common und 1747 im Standardlauf des Rust-Workspace). Dazu kommen 3349 Layoutprüfungen und 345 End-to-End-Tests in Chromium. Die PostgreSQL-Integrationstests laufen separat über `rust/gate.sh`.

Zu den Schutzmassnahmen des Servers gehören eine Allowlist gegen Path-Traversal, Obergrenzen von 100 aktiven Spielen und 200 Spielern pro Spiel, Rate-Limits von 1200 Solo-Anfragen pro Minute und Schlüssel sowie 60 Spielerstellungen pro Stunde und Konto, Login- und PIN-Drosseln und vom Server ausgestellte Host-Tokens. Das Docker-Image enthält eine Liveness-Prüfung (`rust/Dockerfile`). Historisch lastgetestet auf **600 gleichzeitige Spieler**.

---

## Ältere Smartphones

- **Build-Ziele:** Vite zielt auf `chrome100` und `ios16.0`. Referenzgeräte sind ein Android-Smartphone von 2018 mit Chrome 100 und ein iPhone 8 mit iOS 16.0.
- **Layout-Abdeckung:** [Playwright](e2e/playwright.config.ts) läuft mit Chromium. Die [Tests der Spieler-Viewports](e2e/live-answers.spec.ts) verwenden die Hochformatgrössen `375×667`, `390×844` und `440×956` CSS-Pixel.
- **Physische Geräte:** Laufzeitkompatibilität und Leistung auf diesen beiden Referenzgeräten sind nicht geprüft.

---

## Spielerlebnis

### Präsentator- & Moderator-Bildschirm

Im Beamer-Warteraum stehen Beitrittsadresse, PIN und QR-Code in der Mitte, die Namen der Spieler auf beiden Seiten. Im Spiel erscheint die Lösung im gleichen Aufbau wie die Frage. Wenn der Moderator pausiert, zeigen Beamer, gekoppelter Bildschirm und Handys eine Pausenansicht.

<div align="center">
<img src="docs/screenshots/presenter.webp" width="680" alt="Präsentator-Bildschirm mit grossen Antwort-Kacheln, Timer und Antwort-Zähler" />
</div>

### Spieler-Handys & Desktop-Clients

Spieler treten von mobilen Geräten oder Desktops bei und antworten auf einer eigenen Ansicht mit der Frage, ihren Antworten und einem Countdown:

<div align="center">

| Mobile-Spieler | Desktop-Spieler |
| :---: | :---: |
| <img src="docs/screenshots/phone.webp" width="280" alt="Mobile Spieler-Ansicht mit Frage und Antwort-Buttons" /> | <img src="docs/screenshots/desktop.webp" width="420" alt="Desktop Spieler-Ansicht mit Antwort-Kacheln" /> |

</div>

### Avatar-Auswahl

Spieler können im Warteraum ihren Avatar ändern, weitere Gesichter anzeigen oder ein Foto hochladen. Sind Figuren ausgeschaltet, bietet die Auswahl DiceBear-Gesichter an. Gespeicherte Avatare aus früheren Spielen bleiben sichtbar.

<div align="center">
<img src="docs/screenshots/avatar.webp" width="420" alt="Avatar-Auswahl im Warteraum der Spieler" />
</div>

### Aufträge an Klassen

Teile ein Quiz mit Abgabefrist und Anzahl Versuche an eine Klasse aus. Die Kinder wählen ihren Namen, tippen ihre Emoji-PIN und können unterbrechen und später weitermachen. Die Lösungen erscheinen nur, wenn die Lehrperson sie freigibt und kein offener Auftrag zum Quiz sie sperrt:

<div align="center">

| Kind | Lehrperson |
| :---: | :---: |
| <img src="docs/screenshots/assignment-child.webp" width="240" alt="Namensliste und Emoji-PIN auf dem Handy" /> | <img src="docs/screenshots/assignment-report.webp" width="480" alt="Auswertung eines Auftrags mit Stand und Punktzahl je Kind" /> |

</div>

---

## Manager

Der Menüpunkt **Quiz** öffnet die Startseite **Meine Quiz**. Wähle links ein Quiz und bereite rechts das nächste Spiel vor. Auf weiteren Seiten wie **Ergebnisse** stehen die Details zum gewählten Eintrag neben der Liste. Auf schmalen Bildschirmen öffnen sich die Details von unten. Raz ist das App-Symbol.

<div align="center">
<img src="docs/screenshots/manager.webp" width="680" alt="Meine Quiz links und die Vorbereitung für das nächste Spiel rechts" />
</div>

---

## Design

Öffne **Design** im Menü **Verwaltung**. Lege Logo, Hauptfarbe, Ton und Bewegung fest, mit einer Vorschau für Beamer und Handy. Unter **Figuren** wählst du Voll, Reduziert oder Aus. Bei einem eigenen Logo oder App-Namen gilt Aus, bis du eine Auswahl triffst.

<div align="center">
<img src="docs/screenshots/admin.webp" width="680" alt="Moderator-Designkontroll-Panel mit Theme-Einstellungen und Live-Vorschau" />
</div>

---

## Rust-Server

Das Backend von Razzoozle ist ein **Rust-Server** (`axum` + `socketioxide`, speichersicher und ressourcenschonend), der alle Spiel-, Moderator-, Spieler- und Display-Abläufe abdeckt und über Socket.IO mit dem React-Client kommuniziert. **PostgreSQL** speichert die im Manager erstellten Quizze, Konten, Klassen, Zuweisungen, Ergebnisse, Themes, Medien/Plugins und die Spielkonfiguration (`db/migrations/001`–`031`). Beim Start lädt der Server Quiz-JSON-Dateien aus `quizz/` unter `CONFIG_PATH` nur dann, wenn die Datenbank keine Quizze liefert.

Der Server setzt laufende Spiele vom letzten verwendbaren Checkpoint unter `CONFIG_PATH` fort. Bei einem harten Abbruch können Änderungen seit dem letzten erfolgreichen Checkpoint verloren gehen. Fehlt der Snapshot oder ist er unlesbar, beschädigt oder inkompatibel, werden daraus keine Spiele wiederhergestellt. Siehe [Backup und Wiederherstellung nach Neustart](docs/Self-Hosting.md#backup-and-restart-recovery).

**→ Rust-Interna, Build & Tests: [`rust/README.md`](rust/README.md)**

---

## Agentisch entwickelt

Razzoozle wird fast ausschliesslich von KI-Coding-Agenten entwickelt, geleitet von einem Menschen. Modelle mehrerer Hersteller bauen, testen und prüfen es gemeinsam.

| Agent | Rolle |
| --- | --- |
| Claude Opus 5.6 (Anthropic) | Orchestrierung, Integration und Umsetzung |
| Claude Sonnet 5.6 (Anthropic) | Kleinere, klar umrissene Arbeitspakete |
| Codex mit GPT-6.2 Sol und GPT-6.3 Astra (OpenAI) | Umsetzung, Gestaltung und unabhängige Prüfung |
| Grok 4.7 (xAI) | Umsetzung und Fehlersuche |
| Gemini 4 Carbon, Hydrogen und Neon (Google) | Zweitmeinungen, Umsetzung und Sichtung |
| Offene Modelle (Qwen, DeepSeek, Nemotron) | Kleine Aufgaben und schnelle Kontrollen |
| Lokale Inferenz | OpenVINO auf Intel Arc |
| Playwright | End-to-End-Tests ganzer Spiele |

Ein Mensch gibt die Richtung vor und entscheidet über Gestaltung und Releases. Grössere Änderungen eines Modells prüft ein Modell eines anderen Herstellers, und vor einem Release müssen die Tests bestehen.

---

## Konfiguration & Dokumentation

Quizze und Spieleinstellungen werden in der Manager-Oberfläche bearbeitet. Der Rust-Server speichert sie in PostgreSQL (`quizzes` und `games_config`). Sichere PostgreSQL und das `config`-Volume. Siehe **[docs/](docs/)**: [Self-Hosting](docs/Self-Hosting.md) · [Konfiguration](docs/Configuration.md) · [Theming](docs/Theming.md) · [Low-Latency-Modus](docs/LOW-LATENCY-MODE.md).

---

## Mitwirken

Issues und Pull Requests sind willkommen. Führe `pnpm verify` (`tokens:gate`, Typcheck, Lint und JS/TS-Tests), `pnpm i18n:check` und `bash rust/gate.sh` (Rust fmt, Clippy, Workspace- + DB-Tests) vor dem Öffnen eines PR aus. Siehe [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Danksagung & Lizenz

Ein Fork von [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) — Danke an die upstream-Autoren. Der Code steht unter der **[MIT-Lizenz](LICENSE)** (© 2024 Ralex, © 2026 Razzoozle-Mitwirkende). Die Figuren Raz und Zoo und das Razzoozle-Logo gehören nicht dazu: Sie dürfen nur als Teil von Razzoozle verwendet werden, nicht in anderen Produkten.
