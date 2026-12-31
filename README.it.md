<div align="center">

<img src="docs/screenshots/hero.webp" width="640" alt="Schermata di benvenuto di Razzoozle con inserimento del PIN" />

# Razzoozle

### Quiz dal vivo open source sul proprio server, per il grande schermo e il telefono.

[English](README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [Français](README.fr.md) · 🌐 **Italiano** · [中文](README.zh.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-1A4460.svg)](LICENSE)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-CE422B?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?logo=pwa&logoColor=white)
![8982 test superati](https://img.shields.io/badge/tests-8982%20passed-26B6B0)

**[▶ Demo live](https://rust.razzoozle.xyz)** · **[🌐 Galleria](https://joehomeskillet.github.io/Razzoozle/)** · **[📚 Documentazione](docs/)** · **[Segnala un problema](https://github.com/joehomeskillet/Razzoozle/issues)** · *derivato da [Ralex91/Razzia](https://github.com/Ralex91/Razzia)*

</div>

---

## Cos'è Razzoozle?

Razzoozle è una piattaforma di quiz in tempo reale self-hosted per aule, eventi e serate di gioco. Un conduttore apre una partita sul grande schermo, i giocatori si uniscono dai loro telefoni con un PIN e le risposte corrette più veloci ottengono più punti. È un fork amichevole di [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) con una scheda Design per il conduttore, gamification, gioco in squadra e in solitaria, e immagini IA locali — mantenendo l'esperienza classica del presentatore di tessere colorate + telefono.

Nella versione 10.4, Raz, la scheda delle domande turchese, e Zoo, la cupola arancione, sostituiscono il lago di montagna. Compaiono sul bordo della pagina iniziale, della sala d’attesa e di alcune schermate di gioco. Telefono e proiettore condividono superfici piatte, angoli netti e separatori ben visibili.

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

Per la prima partita dal vivo, [prepara un database PostgreSQL locale vuoto e configura il primo amministratore](CONTRIBUTING.md#first-local-live-game). In un secondo terminale, imposta `DATABASE_URL` su quel database ed esegui `migrate`. Imposta `BOOTSTRAP_ADMIN_USER` e `BOOTSTRAP_ADMIN_PASSWORD` prima di `serve`, così il server crea il primo amministratore all’avvio. Vite inoltra `/api`, `/socket.io` e `/_rust` a `localhost:3020`.

```bash
cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- migrate
CONFIG_PATH=./config cargo run --manifest-path rust/Cargo.toml --bin razzoozle-server -- serve
```

Apri `http://localhost:3000/manager` e accedi con l’amministratore iniziale. In **Quiz**, crea o importa un quiz e poi apri la sua sala d’attesa.

### Opzione 2: Docker (consigliato per la produzione)

Usa [docker-compose.yaml](docker-compose.yaml) per PostgreSQL (`postgres:16.4-alpine`), il servizio `migrate` da eseguire una sola volta e il servizio `app` (associato a una porta loopback effimera su `127.0.0.1` per la porta interna `3020`; verificabile con `docker compose port app 3020`). Segui la guida al **[self-hosting](docs/Self-Hosting.md)** per configurare l’account amministratore iniziale e il proxy inverso. Prima di avviare i servizi con un database esistente, eseguine il backup e [verifica il registro delle migrazioni](docs/operations/migrations.md#pre-sqlx-baseline-initialization-for-existing-databases).

<div align="center">
<img src="docs/screenshots/start.webp" width="680" alt="Sala d’attesa dell’host con il PIN della partita e il codice QR" />
</div>

Apri `/manager` tramite il proxy inverso. Il proxy deve riscrivere `/_rust/socket.io/` come `/socket.io/`. L’accesso diretto alla porta del server può caricare la pagina. La riscrittura è necessaria per partecipare alle partite e gestirle in diretta.

---

## ✦ Cosa aggiunge Razzoozle rispetto a Razzia

| | Caratteristica |
| --- | --- |
| 🎨 | **Design** — logo, colore principale, suono, movimento e personaggi con anteprima di proiettore e telefono. I colori troppo chiari per un testo leggibile vengono scuriti. |
| 🖼️ | **Copertine dei quiz** — scegli una **Copertina** nell’editor delle domande o mantieni il suggerimento con **Automatica**. |
| ▲ ◆ ● ■ | Il [manifesto del design](docs/design/MANIFEST.md) spiega come riconoscere le stesse risposte sul telefono e sul grande schermo. |
| 🎯 | **Schermate di gioco** — il proiettore riprende la disposizione del telefono, con la domanda sopra le tessere di risposta e una barra del tempo. Nelle domande a scelta, le stesse forme identificano le risposte sui due schermi. |
| 🧑‍🎨 | **Avatar dei giocatori** — per impostazione predefinita ogni giocatore riceve un avatar di Raz o Zoo, in vari colori e con accessori. Gli avatar appaiono nella sala d’attesa, nella classifica, sul podio e nei premi. |
| 🏆 | **Trofei** — 13 traguardi rappresentati da tessere quadrate con un simbolo ciascuna. La raccolta personale distingue i trofei ottenuti da quelli ancora da conquistare. Il gioco include anche serie, coriandoli e segnali sonori. |
| 🥇 | **Riepilogo premi di fine partita** — una sequenza animata di superlativi (dito più veloce, scalatore più grande, serie più lunga, bambino che ritorna…) che mostra avatar e nome di ogni vincitore, auto-ritmo in autoplay. |
| 👥 | **Modalità di gioco e squadra** — quiz classico più 3 modalità visive (`pyramidClimb`, `deepSeaEscape`, `flowerBattle`), modalità squadra rosso / blu / verde / giallo (`self` o `auto` + bilanciamento), punteggio (`speed` vs `accuracy`), schermate finali (`full`/`top3`/`private`) e modalità bassa latenza (`lowLatencyMode`). |
| 📱 | **Solitaria, pratica e studio** — gioca da solo in `/quizz/:id/solo` (con storico dei punteggi) o `/quizz/:id/practice`. Lo studio (`/quizz/:id/study`) mostra le soluzioni fin dall’inizio. In solitaria appaiono dopo un errore. Proprietari e amministratori hanno sempre accesso. Con l’ID di un quiz `public`, `link` o `org` puoi vedere le soluzioni senza accedere, salvo quando è aperto un compito con voto o è in corso una partita dal vivo, già dalla sala d’attesa. L’elenco pubblico mostra solo i quiz `public`. |
| 🏫 | **Modalità classe per le scuole** — una modalità insegnante facoltativa: crea classi, gestisci un elenco di studenti (aggiungi studenti, spostali tra le classi, rimuovi), dai a ogni studente un PIN a 4 emoji e assegna un quiz a un'intera classe con scadenza, limite di tentativi e, se si vuole, soluzioni dopo la scadenza, tramite link o codice QR. I bambini possono continuare su un altro dispositivo. L’insegnante vede chi ha consegnato, ogni tentativo e, per ogni domanda, quanti alunni hanno risposto correttamente nel loro tentativo migliore, e può scaricare un file CSV. |
| ✍️ | **Diciassette tipi di domande** — `choice`, `boolean`, `slider`, `multiple-select`, `type-answer`, `sentence-builder`, `mathematik`, `wortarten`, `sequencing`, `fill-blank`, `matching`, `drop-pin` più 5 formati non valutati (`poll`, `word-cloud`, `brainstorm`, `confidence`, `micro-lesson`), oltre alle tessere di risposta colorate classiche. |
| 📳 | **Aptica mobile** — vibrazione opzionale sui telefoni dei giocatori per il conto alla rovescia e le risposte, con supporto del movimento ridotto. |
| 🔗 | **Risultati condivisibili** — anteprime di link per risultato ricche (dispiegamento Open Graph), pagina dei risultati con chiamate a "gioca da solo / ospita il tuo" e adesivi vincitori scaricabili. |
| 🤝 | **Domande comunitarie** — pagina di invio pubblica con coda di moderazione dell'host, più catalogo di domande riutilizzabile e archivio quiz. |
| 🖼️ | **Immagini IA locali** — genera immagini di domanda/tema sul dispositivo via ComfyUI (Z-Image), o collega provider cloud — le chiavi rimangono lato server. |
| 🌍 | **6 lingue + PWA** — inglese, tedesco, francese, spagnolo, italiano, cinese (`9` namespace ciascuna); installabile, offline-aware. |
| 📺 | **Chiosco proiettore + ripristino dopo riavvio** — viste `/display` e `/satellite`, modalità a bassa latenza, checkpoint automatici dello stato di gioco e della coda di invio dei risultati, tolleranza di riconnessione (`10 s`) e server MCP per il controllo tramite strumenti di IA. |
| 🎛️ | **Azioni di gruppo nella console** — seleziona più voci per gestirle insieme. |

La versione 10.5.2 ha registrato **8982 test superati** (6885 per il web, 374 per common e 1723 nell’esecuzione predefinita del workspace Rust). Si aggiungono 3230 controlli del layout e 345 test end-to-end in Chromium. I test di integrazione PostgreSQL si eseguono separatamente con `rust/gate.sh`.

Le protezioni del server includono una allowlist contro il path traversal, limiti di 100 partite attive e 200 giocatori per partita, limiti di 1200 richieste in solitaria al minuto per chiave e di 60 creazioni di partite all’ora per account, limitazioni su accessi e PIN e token host emessi dal server. L’immagine Docker include un controllo di liveness (`rust/Dockerfile`). Storicamente testato con **600 giocatori simultanei**.

---

## Telefoni datati

- **Obiettivi di build:** Vite punta a `chrome100` e `ios16.0`. I dispositivi di riferimento sono un telefono Android del 2018 con Chrome 100 e un iPhone 8 con iOS 16.0.
- **Copertura del layout:** [Playwright](e2e/playwright.config.ts) esegue Chromium. I [test dei viewport dei giocatori](e2e/live-answers.spec.ts) usano dimensioni verticali di `375×667`, `390×844` e `440×956` pixel CSS.
- **Dispositivi fisici:** compatibilità e prestazioni su questi due dispositivi di riferimento non sono verificate.

---

## Esperienza di gioco

### Schermata di presentatore e host

Nella sala d’attesa del proiettore, l’indirizzo di accesso, il PIN e il codice QR sono al centro, con i nomi dei giocatori ai lati. Durante la partita, la soluzione mantiene la disposizione della domanda. Quando l’host mette in pausa la partita, il proiettore, lo schermo associato e i telefoni mostrano una schermata di pausa.

<div align="center">
<img src="docs/screenshots/presenter.webp" width="680" alt="Schermata del presentatore con grandi tessere di risposta, timer e contatore di risposte ricevute" />
</div>

### Telefoni dei giocatori e client desktop

I giocatori si uniscono da dispositivi mobili o desktop e rispondono su una schermata propria, con la domanda, le risposte e un conto alla rovescia:

<div align="center">

| Giocatore mobile | Giocatore desktop |
| :---: | :---: |
| <img src="docs/screenshots/phone.webp" width="280" alt="Visualizzazione giocatore mobile con domanda e pulsanti di risposta" /> | <img src="docs/screenshots/desktop.webp" width="420" alt="Visualizzazione giocatore desktop con tessere di risposta" /> |

</div>

### Selezione avatar

Nella sala d’attesa, i giocatori possono cambiare avatar, vedere un’altra serie di volti o caricare una foto. Con i personaggi disattivati, il selettore propone volti DiceBear. Gli avatar salvati nelle partite precedenti restano visibili.

<div align="center">
<img src="docs/screenshots/avatar.webp" width="420" alt="Selezione dell’avatar nella sala d’attesa del giocatore" />
</div>

### Compiti per una classe

Assegna un quiz a una classe con una scadenza e un numero di tentativi. Gli alunni scelgono il loro nome, inseriscono il PIN di emoji e possono fermarsi e riprendere più tardi. Le soluzioni compaiono solo se l’insegnante le rende visibili e nessun compito aperto usa il quiz:

<div align="center">

| Alunno | Docente |
| :---: | :---: |
| <img src="docs/screenshots/assignment-child.webp" width="240" alt="Elenco dei nomi e PIN di emoji su un telefono" /> | <img src="docs/screenshots/assignment-report.webp" width="480" alt="Risultati di un compito con stato e punteggio di ogni alunno" /> |

</div>

---

## Console di gestione

Il menu **Quiz** apre **I miei quiz**, la pagina iniziale della console. Seleziona un quiz a sinistra per preparare la prossima partita a destra. In altre pagine, come **Risultati**, i dettagli della voce selezionata compaiono accanto all’elenco. Sugli schermi stretti il pannello dei dettagli si apre dal basso. Raz è l’icona dell’app.

<div align="center">
<img src="docs/screenshots/manager.webp" width="680" alt="I miei quiz a sinistra e preparazione della prossima partita a destra" />
</div>

---

## Design

Apri **Design** nel menu **Amministrazione**. Imposta logo, colore principale, suono e movimento, con un’anteprima del proiettore e del telefono. In **Personaggi** scegli la modalità completa, ridotta o disattivata. Con un logo o un nome dell’app personalizzato, i personaggi restano disattivati finché non scegli una modalità.

<div align="center">
<img src="docs/screenshots/admin.webp" width="680" alt="Pannello di controllo della progettazione dell'host con impostazioni di tema e anteprima dal vivo" />
</div>

---

## Server Rust

Il backend di Razzoozle è un **server Rust** (`axum` + `socketioxide`, sicuro per la memoria e leggero) che copre tutti i flussi di gioco, host, giocatore e display e comunica via Socket.IO con il client React. **PostgreSQL** memorizza i quiz creati nell’interfaccia dell’host, account, classi, assegnazioni, risultati, temi, media/plugin e la configurazione di gioco (`db/migrations/001`–`031`). All’avvio il server carica i file JSON dei quiz da `quizz/` sotto `CONFIG_PATH` solo se il database non fornisce alcun quiz.

Il server riprende le partite in corso dall’ultimo checkpoint utilizzabile sotto `CONFIG_PATH`. Un arresto brusco può far perdere le modifiche successive all’ultimo checkpoint riuscito. Se lo snapshot manca, è illeggibile, danneggiato o incompatibile, non vi viene ripristinata alcuna partita. Vedi [Backup e ripristino dopo riavvio](docs/Self-Hosting.md#backup-and-restart-recovery).

**→ Interna Rust, build & test: [`rust/README.md`](rust/README.md)**

---

## Sviluppato in modo agentico

Razzoozle è sviluppato quasi interamente da agenti di codifica IA, diretti da una persona. Modelli di diversi fornitori lo costruiscono, lo testano e lo revisionano insieme.

| Agente | Ruolo |
| --- | --- |
| Claude Opus 5.6 (Anthropic) | Orchestrazione, integrazione e implementazione |
| Claude Sonnet 5.6 (Anthropic) | Pacchetti di lavoro più piccoli e ben definiti |
| Codex con GPT-6.2 Sol e GPT-6.3 Astra (OpenAI) | Implementazione, design e revisione indipendente |
| Grok 4.7 (xAI) | Implementazione e ricerca di bug |
| Gemini 4 Carbon, Hydrogen e Neon (Google) | Secondi pareri, implementazione e smistamento |
| Modelli aperti (Qwen, DeepSeek, Nemotron) | Piccoli compiti e controlli rapidi |
| Inferenza locale | OpenVINO su Intel Arc |
| Playwright | Test end-to-end di partite intere |

Una persona stabilisce la direzione e decide su design e versioni. Le modifiche più grandi di un modello vengono revisionate da un modello di un altro fornitore, e i test devono passare prima di una versione.

---

## Configurazione e documentazione

Modifica quiz e impostazioni di gioco nell’interfaccia dell’host. Il server Rust li salva in PostgreSQL (`quizzes` e `games_config`). Esegui il backup di PostgreSQL e del volume `config`. Vedi **[docs/](docs/)**: [Self-Hosting](docs/Self-Hosting.md) · [Configurazione](docs/Configuration.md) · [Temi](docs/Theming.md) · [Modalità bassa latenza](docs/LOW-LATENCY-MODE.md).

---

## Contribuire

Issue e pull request sono benvenute. Esegui `pnpm verify` (`tokens:gate`, typecheck, lint e test JS/TS), `pnpm i18n:check` e `bash rust/gate.sh` (Rust fmt, clippy, test del workspace e del database) prima di aprire una PR. Vedi [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Crediti e licenza

Un fork di [**Ralex91/Razzia**](https://github.com/Ralex91/Razzia) — grazie agli autori originali. Il codice è rilasciato sotto la **[Licenza MIT](LICENSE)** (© 2024 Ralex, © 2026 contributori Razzoozle). I personaggi Raz e Zoo e il logo di Razzoozle non ne fanno parte: possono essere usati solo come parte di Razzoozle, non in altri prodotti.
