<div align="center">

<img src="docs/screenshots/hero.webp" width="640" alt="Schermata di benvenuto di Razzoozle con inserimento PIN e sfondo animato" />

# Razzoozle

### Piattaforma di quiz live self-hosted e open source — un presentatore in stile Kahoot + gioco su telefono con design crema pulito.

[English](README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · 🌐 **Italiano** · [中文](README.zh.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-8B5CF6.svg)](LICENSE)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-CE422B?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?logo=pwa&logoColor=white)
![Tests](https://img.shields.io/badge/tests-6165+-3DBFA0)

**[▶ Demo live](https://rust.razzoozle.xyz)** · **[🌐 Galleria](https://joehomeskillet.github.io/Razzoozle/)** · **[📚 Documentazione](docs/)** · **[Segnala un problema](https://github.com/joehomeskillet/Razzoozle/issues)** · *derivato da [Ralex91/Razzia](https://github.com/Ralex91/Razzia)*

</div>

---

## Cos'è Razzoozle?

Razzoozle è una piattaforma di quiz in tempo reale self-hosted per aule, eventi e serate di gioco. Un conduttore apre una partita sul grande schermo, i giocatori si uniscono dai loro telefoni con un PIN e le risposte corrette più veloci ottengono più punti. È un fork amichevole di [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) con una cabina di temi controllata dal conduttore, gamification, gioco in squadra e in solitaria, e immagini IA locali — mantenendo l'esperienza classica del presentatore di tessere colorate + telefono.

> Progetto open source indipendente. Non affiliato a, approvato da, o collegato a Kahoot!® o qualsiasi altra piattaforma commerciale di quiz.

---

## Avvio rapido

### Opzione 1: Sviluppo locale

Richiede Node.js 22.13 o successivo, pnpm 11.5.1 e Rust (come da `rust/rust-toolchain.toml`).

```bash
git clone https://github.com/joehomeskillet/Razzoozle.git
cd Razzoozle
pnpm install
pnpm --filter @razzoozle/web run dev
```

In un secondo terminale, segui la [guida per la prima partita in locale](CONTRIBUTING.md#first-local-live-game) per predisporre PostgreSQL, eseguire le migrazioni e avviare il server Rust con il primo account amministratore.

Apri `http://localhost:3000` (client web con hot reload; il bundle punta a `chrome100` e `ios16.0` per smartphone datati).

### Opzione 2: Docker (consigliato per la produzione)

Usa [docker-compose.yaml](docker-compose.yaml) per PostgreSQL (`postgres:16.4-alpine`), il servizio `migrate` da eseguire una sola volta e il servizio `app` (associato a una porta loopback effimera su `127.0.0.1` per la porta interna `3020`; verificabile con `docker compose port app 3020`). Segui la guida al **[self-hosting](docs/Self-Hosting.md)** per configurare l’account amministratore iniziale e il proxy inverso. Prima di avviare i servizi con un database esistente, eseguine il backup e [verifica il registro delle migrazioni](docs/operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases).

<div align="center">
<img src="docs/screenshots/start.webp" width="680" alt="Schermata di avvio dell'host che mostra il PIN della partita e il codice QR per i giocatori" />
</div>

Apri `/manager` tramite il proxy inverso. Il proxy deve riscrivere `/_rust/socket.io/` come `/socket.io/`. L’accesso diretto alla porta del server può caricare la pagina. La riscrittura è necessaria per partecipare alle partite e gestirle in diretta.

---

## ✦ Cosa aggiunge Razzoozle rispetto a Razzia

| | Caratteristica |
| --- | --- |
| 🎨 | **Cabina di temi** — una scheda "Design" dell'host dal vivo con colori, sfondi per vista, logo, raggio, preset e selettori di colore consapevoli del contrasto. |
| ☕ | **Design crema piatto** — un'interfaccia crema piatta calda con uno sfondo animato vivente (gocce alla deriva + icone di scuola/conoscenza galleggianti), un logo piatto e tessere di risposta inchiostro-su-crema. |
| 🎯 | **Schermi di gioco fedeli a Kahoot** — tessere di risposta con le icone di forma classiche (triangolo / diamante / cerchio / quadrato), timer di conto alla rovescia circolare, contatore di risposte ricevute e podio animato. |
| 🧑‍🎨 | **Avatar dei giocatori** — ogni giocatore ottiene un avatar DiceBear generato (scegli uno stile + rinnova o carica il tuo); gli avatar galleggiano intorno alla lobby e appaiono su classifiche, podio e premi. |
| 🏆 | **Gamification** — 14 successi, medaglie, serie, coriandoli e campanelli sonori, più una galleria di trofei personale. |
| 🥇 | **Riepilogo premi di fine partita** — una sequenza animata di superlativi (dito più veloce, scalatore più grande, serie più lunga, bambino che ritorna…) che mostra avatar e nome di ogni vincitore, auto-ritmo in autoplay. |
| 👥 | **Modalità di gioco e squadra** — quiz classico più 3 modalità visive (`pyramidClimb`, `deepSeaEscape`, `flowerBattle`), modalità squadra rosso / blu / verde / giallo (`self` o `auto` + bilanciamento), punteggio (`speed` vs `accuracy`), schermate finali (`full`/`top3`/`private`) e modalità bassa latenza (`lowLatencyMode`). |
| 📱 | **Solitaria, pratica e studio** — esercitati su qualsiasi quiz tramite `/quizz/:id/solo` (con storico punteggi), `/quizz/:id/practice` o `/quizz/:id/study`. |
| 🏫 | **Modalità classe per le scuole** — una modalità insegnante facoltativa: crea classi, gestisci un elenco di studenti (aggiungi studenti, spostali tra le classi, rimuovi), dai a ogni studente un PIN a 4 emoji e assegna un quiz a un'intera classe con scadenza, limite di tentativi e tracciamento dei risultati pseudonimo consapevole della privacy. |
| ✍️ | **Diciassette tipi di domande** — `choice`, `boolean`, `slider`, `multiple-select`, `type-answer`, `sentence-builder`, `mathematik`, `wortarten`, `sequencing`, `fill-blank`, `matching`, `drop-pin` più 5 formati non valutati (`poll`, `word-cloud`, `brainstorm`, `confidence`, `micro-lesson`), oltre alle tessere di risposta colorate classiche. |
| 📳 | **Aptica mobile e telefoni datati** — build mirata a `chrome100` e `ios16.0` (verificata sui viewport verticali `375×667`, `390×844`, `440×956`), con vibrazione opzionale sui telefoni dei giocatori, consapevole del movimento ridotto. |
| 🔗 | **Risultati condivisibili** — anteprime di link per risultato ricche (dispiegamento Open Graph), pagina dei risultati con chiamate a "gioca da solo / ospita il tuo" e adesivi vincitori scaricabili. |
| 🤝 | **Domande comunitarie** — pagina di invio pubblica con coda di moderazione dell'host, più catalogo di domande riutilizzabile e archivio quiz. |
| 🖼️ | **Immagini IA locali** — genera immagini di domanda/tema sul dispositivo via ComfyUI (Z-Image), o collega provider cloud — le chiavi rimangono lato server. |
| 🌍 | **6 lingue + PWA** — inglese, tedesco, francese, spagnolo, italiano, cinese (`9` namespace ciascuna); installabile, offline-aware. |
| 📺 | **Chiosco proiettore + ripristino dopo riavvio** — viste `/display` e `/satellite`, modalità bassa latenza, checkpoint automatici ogni 5 s e allo spegnimento (`registry-rust.json` v17 con ripresa `resume_game_lifecycle` e `solo-wire-key`), grazia di riconnessione (`10 s`) e server MCP. |
| 🎛️ | **Console dell'host unificata** — un'interfaccia host riprogettata con sistema basato su righe, azioni multi-selezione, operazioni di massa e controlli coerenti in tutte le `17` schede integrate. |

Supportato da **6.165+ test automatizzati** (`@razzoozle/common` 229, `@razzoozle/web` 4.546 attivi, workspace Rust 1.390 test unitari/integrazione attivi più test DB sotto `rust/gate.sh`), allowlist anti path-traversal, superficie non autenticata indurita (`MAX_ACTIVE_GAMES = 100`, `MAX_PLAYERS_PER_GAME = 200`, `1.200 req/min` in solitaria, `60 partite/ora` per utente, `10` tentativi login falliti/min + `PASSWORD_SLOTS = 6`, limiti PIN, `hostToken` contro IDOR) e deploy Docker controllato (`rust/Dockerfile`). Storicamente testato fino a **600 giocatori simultanei**.

---

## Esperienza di gioco

### Schermata di presentatore e host

L'host controlla il gioco su uno schermo grande con le tessere di risposta in stile Kahoot classiche:

<div align="center">
<img src="docs/screenshots/presenter.webp" width="680" alt="Schermata del presentatore con grandi tessere di risposta, timer e contatore di risposte ricevute" />
</div>

### Telefoni dei giocatori e client desktop

I giocatori si uniscono da dispositivi mobili o desktop e vedono la stessa domanda con tessere, il loro punteggio attuale e un timer di conto alla rovescia:

<div align="center">

| Giocatore mobile | Giocatore desktop |
| :---: | :---: |
| <img src="docs/screenshots/phone.webp" width="280" alt="Visualizzazione giocatore mobile con domanda e pulsanti di risposta" /> | <img src="docs/screenshots/desktop.webp" width="420" alt="Visualizzazione giocatore desktop con tessere di risposta" /> |

</div>

### Selezione avatar

Ogni giocatore sceglie o genera un avatar prima di unirsi:

<div align="center">
<img src="docs/screenshots/avatar.webp" width="420" alt="Schermata di selezione avatar con opzioni di stile DiceBear e opzione di caricamento" />
</div>

---

## Cabina di temi dell'host

Personalizza completamente l'aspetto e la sensazione in tempo reale — colori, sfondi, animazioni e tipografia — senza toccare il codice:

<div align="center">
<img src="docs/screenshots/admin.webp" width="680" alt="Pannello di controllo della progettazione dell'host con impostazioni di tema e anteprima dal vivo" />
</div>

---

## Server Rust

Il backend di Razzoozle è un **server Rust** (`axum` + `socketioxide`, sicuro per la memoria e leggero) che copre tutti i flussi di gioco, host, giocatore e display comunicando via Socket.IO con il client React. Account, classi, assegnazioni, risultati, temi, media/plugin e configurazioni sono persistiti in **PostgreSQL** (`db/migrations/001`–`029`); quiz (`config/quizz/*.json`), modelli (`config/templates/*.json`) e snapshot di ripristino (`config/state/registry-rust.json` v17, `config/state/solo-wire-key`) risiedono sotto `CONFIG_PATH` con ripresa automatica al riavvio (`resume_game_lifecycle`).

**→ Interna Rust, build & test: [`rust/README.md`](rust/README.md)**

---

## Sviluppato in modo agentico

Razzoozle è sviluppato quasi interamente da agenti di codifica AI, orchestrati da supervisione umana. Un team diversificato di modelli e strumenti specializzati lavora insieme per costruire funzionalità, testare, rivedere e distribuire.

| Agente | Ruolo |
| --- | --- |
| Claude | Orchestrazione e revisione |
| Codex (GPT-5.6) | Implementazione full-stack |
| Cursor (GPT-5.6) | Raffinamento e correzione del codice |
| Grok (xAI) | Implementazione backend Rust |
| Gemini (Google) | Revisione contesto lungo e giudizio |
| Modelli aperti | Qwen, DeepSeek, Nemotron |
| Inferenza locale | OpenVINO su Intel Arc |
| QA Browser (Playwright) | Test di gioco end-to-end |

Gli umani revisionano e uniscono ogni commit. L'IA aumenta la velocità e la qualità, non sostituisce il giudizio.

---

## Configurazione e documentazione

I dati di runtime vivono nel volume `config`, seminati al primo avvio. Le impostazioni di gioco si modificano nell'interfaccia dell'host. Il server Rust le salva nella tabella `games_config` di PostgreSQL. I quiz sono creati nell'editor dell'host o come `config/quizz/*.json`. Vedi **[docs/](docs/)**: [Self-Hosting](docs/Self-Hosting.md) · [Configurazione](docs/Configuration.md) · [Temi](docs/Theming.md) · [Modalità bassa latenza](docs/LOW-LATENCY-MODE.md).

---

## Contribuire

Issue e pull request sono benvenute. Esegui `pnpm verify` (`tokens:gate`, typecheck, lint e test JS/TS), `pnpm i18n:check` e `bash rust/gate.sh` (Rust fmt, clippy e test) prima di aprire una PR. Vedi [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Crediti e licenza

Un fork di [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) — grazie agli autori originali. Rilasciato sotto la **[Licenza MIT](LICENSE)** (© 2024 Ralex, © 2026 contributori Razzoozle).
