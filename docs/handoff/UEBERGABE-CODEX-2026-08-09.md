# Übergabe an codex — 2026-08-09, ~04:35 (Fable-Session am Limit)

## 0. NACHTRAG ~05:15 — Stand nach codex-Limit + Fable-Notfall-Integration

codex lief ins ChatGPT-Limit; Fable hat fortgeführt. `main` = `074e9b535`,
gepusht, alle Gates grün (tsc 0 · vitest 2596 · tokens 0 · hex 0 · rust GO).
INTEGRIERT sind jetzt: codex' Server-Welle (Finale WP2 + items authoritative +
Snapshot v10) inkl. seines gestrandeten Commits `d65e0d389`, die komplette
Client-Welle (fin-shell + fin-player + fin-modes gemergt, FinalePresenter an
die drei Modus-Komponenten verdrahtet, Wire-Mirror-Drift in
`packages/common/.../experience.ts` gefixt, beide Test-Suiten von
@testing-library — ist NICHT installiert — auf renderToStaticMarkup
umgeschrieben), sowie zwei Fixes aus dem agy-Gesamtreview
(WAVE-REVIEW: FINDINGS(4), Volltext siehe git-Historie / Sink):
Beamer-Finale-Routing in `display/play.tsx` und Zurück-Toggle in
`manager/$gameId.tsx`.

### Nachtrag 2 (~19:15) — „ja weiter"-Runde, Reste abgearbeitet

- **agy-F1 WIDERLEGT:** `git show d65e0d389 -- .../lifecycle/mod.rs` beweist —
  Spieler bekamen die volle `top`-Liste + `team_standings` schon VOR dem
  Commit (Legacy-Verhalten, Node-Parität leaderboard-flow.ts:225-231 im alten
  Kommentar). codex hat nur refactored und die sichere Terminal-Projektion
  ZUSÄTZLICH emittiert. Keine neue Exposition, kein Handlungsbedarf.
- **pyr-foreground GEMERGT** nach bestandenem drittem Sichtgate (Himmel sauber;
  Fix-Kette 747852340→996f91aab→11cf0d898). Gates tsc 0 · vitest 2624 ·
  tokens/hex 0. Issue #1343 geschlossen.
- **i18n erledigt:** `manager:showLeaderboard`/`manager:backToFinale` in 6
  Sprachen via locale-sync, deep parity grün.
- **items-server-Branch SUPERSEDED** (#1344 geschlossen): main hat codex'
  vollständige Mechanik + Test-Modul `items/tests/{authz,push_down,skip}.rs`;
  der Branch enthält zudem ein `game.rs.orig`-Artefakt — nicht mergen.
- **E2E:** `finale.spec.ts` gegen den Twin gelaufen — 6/6 Timeouts, Ursache:
  Spec erwartet `data-testid=finale-container` u. ä., Hooks fehlen in den
  Komponenten. Folge-WP #1354 (`test/fin-e2e`) an minimax dispatcht
  (Anthropic-Lanes seit 6:20 wieder verfügbar).

**Frühere Rest-Liste (Stand ~05:15, inzwischen grösstenteils erledigt — nur
Classic-Finale-Entscheid noch offen):**
- **agy-F1 (Bewertung offen):** `personalize_finished_reconnect` /
  `build_player_finale_replay` (status_emit.rs:241) schickt beim
  Player-Reconnect die VOLLE `top`-Liste + `team_standings` des
  Manager-Status an den Spieler. Klären: bekamen Spieler das Legacy-seitig
  schon immer (dann ok), oder ist das eine neue Exposition (dann Projektion
  statt FinishedData)? Vertrag: docs/design/finale-wire-contract.md.
- **i18n-Folge-WP:** `manager:backToFinale` + `manager:showLeaderboard` als
  echte Schlüssel in 6 Sprachen via `scripts/locale-sync.mjs` (heute nur
  defaultValue).
- **Classic-Finale:** FinalePresenter rendert für mode=classic bewusst nichts;
  Beamer fällt via `isExperienceImmersive` auf den Legacy-Endscreen zurück.
  Falls ein natives Classic-Finale gewünscht ist: eigenes WP.
- **§2.5 items-server-Branch:** codex hat auf main EIGENE Items-Mechanik
  gebaut (`c30cae739`); Branch `feat/items-server` (2 Lane-Commits) dagegen
  diffen — vermutlich obsolet, ggf. nur Test-Deltas übernehmen, dann Branch
  schliessen (#1344).
- **§2.9 pyr-foreground:** unverändert offen (Ranken-Stängel-Rest-Fix,
  Issue #1343).
- E2E `e2e/finale.spec.ts` gegen den Twin ausführen, sobald der CD-Timer
  `074e9b535` deployt hat (Übergabe-Vorsession §7 für das E2E-Rezept).

Adressat: codex (gpt-5.6-sol xhigh) als Orchestrator-Nachfolger. Diese Datei ist
selbsttragend. Bindend zusätzlich: `docs/handoff/LESSONS-lanes.md` (R1–R28) und
`docs/handoff/RETTUNGSPLAN-lanes.md`. Owner-Dateien nicht anfassen
(`.claude/state/HANDOFF.md`, `AGENTS.md`, `CLAUDE.md`, `docs/handoff/GROK-DONE-BOARD.md`).

## 1. Lage

`main` = `d83c0e351`, lokal == origin, CD-Timer deployt origin/main automatisch.
Heute Nacht bereits gemergt + gepusht: i18n-Fix `064284b59` (Issue #1342),
Wire-Vertragsdatei `docs/design/finale-wire-contract.md` (spark-Review CLEAN,
Issue #1341), Rettungsplan.

Die Finale-Welle WP2–5 und weitere WPs sind FERTIG auf Branches, aber NICHT
gemergt — das ist deine Hauptarbeit (§2). Alle Worker-Reports liegen als
Kommentare an den Gitea-Issues (agent-claude/Razzoozle #1341–#1353) und im Sink
(`claude-wp-report list`).

**Gate-Grundregeln:** Exit-Codes NIE hinter einer Pipe (`cmd > /tmp/x.out 2>&1; echo $?`).
Vor jedem Merge `git status --porcelain` im Haupt-Tree (dirty ausser
Owner-Dateien → erst klären, R22). tsc/vitest: `./node_modules/.bin/tsc --noEmit -p packages/web`
bzw. `cd packages/web && ./node_modules/.bin/vitest run`. Rust: `bash rust/gate.sh`.
Web-UI zusätzlich `pnpm tokens:validate && pnpm tokens:hex-lint`. Push nur nach
grünen Gates auf dem GEMERGTEN Stand.

## 2. Merge-Warteschlange (von oben abarbeiten)

1. **`docs/items-sdd`** (1 Commit, docs-only): Item-Mechanik-SDD von agy
   (IST-Inventar, Wave-Plan 0–3). Direkt mergen. Danach ist es die Grundlage für §4b.
2. **`docs/ds-sidescroll`** (Commit `0bfc26dc2`, docs-only:
   `docs/design/deepsea-sidescroll.md`): Tiefsee-Sidescroller-Design + Timer-Diagnose
   vom Fable-Fork. Direkt mergen. Achtung: Datei liegt in gitignoretem Pfad,
   wurde mit `git add -f` committet — beim Merge normal.
3. **`fix/ds-midwater-review`** (3 Commits): Tiefsee-Mittelwasser. agy-Review:
   mergebar; MINOR-Cast-Fix ist drin (`8177f9ef4`); Sichtgate vom
   Fable-Orchestrator BESTANDEN (richtige Szene, Partikel sichtbar, nichts
   verdeckt — Belege `/tmp/dsfin-preview-*.png`). Standard-Gates auf Merge-Stand
   (tsc+vitest), dann mergen. Hinweis: Preview-Parameter heisst `players=`,
   nicht `teams=`; die „zeigt Flower-Battle"-Meldung einer früheren Lane war ein
   Artefakt (falscher Port/stale Server).
4. **`feat/fin-server`** (4 Commits, WP2 Finale): `bash rust/gate.sh` auf
   Merge-Stand; Snapshot ist auf v10 gehoben — Reconnect-Tests beachten.
5. **`feat/items-server`** (2 Commits): ⚠️ ZWEI Lanes haben nacheinander
   implementiert (`71fc86b47` von mmx-items-2, `cbb4e41b3` von der wiederbelebten
   Erstwellen-Lane — beide melden DONE). VOR dem Merge beide Commits diffen:
   dupliziert/überschreibt der zweite den ersten? Eine kohärente Fassung
   herstellen (R28: pro Datei EINE Basis wählen), dann rust-Gate. Nach 4.+5.
   zusammen einmal komplett rust-Gate + tsc + vitest.
6. **`feat/fin-shell`** (1 Commit, WP3) und **`feat/fin-player`** (3 Commits,
   WP5): Web-Gates (tsc, vitest, tokens). fin-player hat i18n-Schlüssel in 6
   Sprachen via locale-sync + `e2e/finale.spec.ts` (Entwurf, im CI noch nicht
   pflichtig).
7. **`feat/fin-modes`** (WP4, Lane mmx-finmodes lief beim Session-Ende noch):
   Branch-Stand prüfen (`git log main..feat/fin-modes`), Report im Sink suchen.
   Fertig → Gates + mergen. Tot/unfertig → RETTUNGSPLAN-SOP §2 (Worktree
   `.claude/worktrees/fin-modes` weiterführen; Auftrag = Issue #1349).
8. **Nach der Gesamt-Finale-Integration (4.–7.): unabhängiges Review des
   kombinierten Diffs** (Übergabe-§4-Mandat der Vorsession) — als codex kannst
   du das selbst mit frischem Kontext machen oder eine zweite codex-Instanz
   (spark-Profil `gpt-5.3-codex-spark`) darauf setzen. Linsen: Vertrags-Treue
   (`docs/design/finale-wire-contract.md`), kein FinishedData-Leak, Sync
   Host/Display/Satellit, Reconnect in allen drei Modi, „Zurück ohne
   erneute Animation".
9. **`feat/pyr-foreground-v2`**: Fix `747852340` ist committet und hat das
   ZWEITE Sichtgate teilweise bestanden — Outline + Lobenform da, freie Ellipse
   weg. VERBLEIBENDER DEFEKT (voller Befund am Issue #1343): links oben hängt
   eine vertikale Kette aus 3 konturierten Blattformen frei im Himmel — als
   Ranke gedacht, aber der verbindende Stängel FEHLT. Rest-Fix ist klein:
   Blattketten an den oberen Ecken mit gezeichnetem Ranken-Bogen (gleiche
   Outline) an die Bildkante anbinden, ODER Spawns oberhalb der
   Vegetationslinie clampen. Danach Abnahme mit neuem Sichtnachweis:
   Dev-Server, `cd .ds-sync && node shot-series.mjs 'http://localhost:<port>/pyramid-preview.html?teams=4&figure=masked' /tmp/pf '900,1400'`,
   R20-Crops links/rechts/HIMMEL (frei schwebende Elemente = fail). Erst dann
   mergen. Worktree: `.claude/worktrees/mm-pyr-fg-v2`.

Nach jedem Merge: zugehöriges Issue schliessen
(`wp-issue close --repo agent-claude/Razzoozle --issue <n> --comment "<beleg>" --verify-receipt "PASS: <gates>"`)
und `routing-outcome record --agent <lane> --task-class <tc> --outcome ci_pass --repo agent-claude/Razzoozle --issue <n>`.
Transiente Lane-Tode NIE recorden.

## 3. Beim Session-Ende noch laufende Lanes

`mmx-finmodes` (WP4) und `mmx-pyrfix` (Pyramiden-Fix) waren aktiv; sie sterben
mit der Fable-Session. Ihre Zwischenstände liegen auf den Branches
(R2-Commits) und ggf. im Sink. Weiterführung per RETTUNGSPLAN §2
(Zustands-Übergabe-Vorlage) — als codex führst du sie am einfachsten selbst zu
Ende (Worktrees `.claude/worktrees/fin-modes` bzw. `mm-pyr-fg-v2`).

## 4. Danach: nächste Wellen (Owner-Aufträge von heute Nacht)

a) **Tiefsee-Sidescroller** (`docs/design/deepsea-sidescroll.md`, Issues
   #1352/#1353): 10 Mikro-WPs in 3 Wellen, dispatch-fertig in §4 des Dokuments.
   Welle A parallel (trenchWorld, Kamera-Modul, fishLane-Welt-X, Tests,
   WP-TIMER-1), Welle B sequenziell (trenchLayers, TrenchScene), Welle C
   (Atmosphäre-Parallax, Abnahme). ZWEI OFFENE OWNER-FRAGEN (im Doc, mit
   Empfehlung): Kamera-Anker (Führungsfisch@60 % empfohlen) und
   Zwischen-Fragen-Fenster (auf EIN 6-s-Fenster halbieren empfohlen). Owner
   fragen, bevor Welle A startet — der Timer-Teil hängt an Frage 2.
b) **Item-Welle** aus dem SDD (`docs/items-sdd`-Merge, Issue #1346 offen):
   Blüten-Battle-Effekt-Items (saurer Regen, Sonnenstrahlen, Sonnenschirm)
   brauchen Animationen + präsentator-konformen Text. Assets dürfen lokal via
   Z-Image/ComfyUI erzeugt werden (Pipeline @image-prompt-enhancer →
   @image-zturbo; Herkunft je Asset in SOURCE.md, Muster
   `packages/web/public/items/SOURCE.md`).
c) **E2E Slider-Schritt** (Vorsession §5.3) und Politur-Runde 3 danach.

## 5. Lane-Erkenntnisse dieser Nacht (für Dispatching relevant)

- **cursor-luna-Erprobung (Owner-Auftrag) ist DREIMAL gescheitert und steht
  noch aus:** Der cursor-gpt5-Lane-Harness (Haiku) machte die Arbeit jeweils
  selbst statt `cursor-run` zu treiben (2×), bzw. nutzte `CURSOR_MODEL` (wird
  ignoriert; richtig: `CURSOR_API_MODEL`/`CURSOR_CLI_MODEL`). Es gibt noch KEIN
  Urteil über `gpt-5.6-luna-xhigh-fast` — dem Owner ehrlich melden. Wer es
  nachholt: direkt `CURSOR_API_MODEL=gpt-5.6-luna-xhigh-fast CURSOR_CLI_MODEL=gpt-5.6-luna-xhigh-fast cursor-run …` aufrufen.
- **API-Sterbewellen:** ~02:00 starben 5 Lanes gleichzeitig; Muster + SOP im
  RETTUNGSPLAN. `ListAgents` ist als Lebend-Check unbrauchbar; Transcript-mtime
  + tail zählt.
- agy (gemini-3.1-pro, effort high) hat als Cross-Vendor-Reviewer und
  SDD-Autor sauber geliefert — weiter so einsetzen (Owner-Direktive).
- minimax-code-Lanes: 5 WPs heute Nacht ohne inhaltliche Beanstandung an den
  Gates vorbei — aber der Pyramiden-Fall zeigt: Sichtgate des Orchestrators
  bleibt Pflicht bei allem Sichtbaren.

## 6. Offener Sicherheitsbefund (Owner-Entscheidung, unverändert)

Gitea-Token im Klartext in `.git/config` + `credential.helper store` —
Rotation angeraten (Vorsession §5.6). Nichts davon anfassen ohne Owner.

---

## NACHTRAG 2026-08-10 abends — Tiefsee-Sidescroller LIVE + Owner-Direktiven umgesetzt

`main` = `f102007d4`. Alle Gates grün (tsc 0 · vitest 2709 · rust GO · tokens 0).

### Umgesetzte Owner-Direktiven (alle gemergt + deployt)
- **Sidescroller (Welle A+B komplett):** `trenchWorld.ts` (Weltmathe/Abschnitte/Culling),
  `trenchCamera.ts` (Lerp 0.06, Deadzone 48, Führungsfisch@60 %), `fishLane.worldXForProgress`,
  `trenchLayers` abschnittsfähig (B1 Hintergrund, B2 Boden/Deko, seeded), `TrenchScene`
  (worldRoot + 5 Parallax-Ebenen + Kamera-Tick + Section-Manager).
  **Kernlektion (2 Fehlrunden minimax, 1 Sonnet):** Jede Parallax-Ebene braucht ihre EIGENE
  Kamera-Position — `visibleSectionIndices(cameraX * factor)`. Mit der Welt-Kamera gerechnet
  driftet die Deko aus dem Bild (Symptom: „Szene eingefroren", tatsächlich leere Welt).
  Ebenso: Fisch-X IMMER Weltkoordinaten (`?? DEFAULT_QUESTION_COUNT`), nie Legacy-Fallback —
  sonst laufen Kamera und Fische auseinander.
- **Recap nur am Spielende:** `PER_ROUND_RECAP_ENABLED=false` (lifecycle/mod.rs), Awards-Erzeugung
  bleibt (speist End-Recap).
- **Kein Frühsieg:** `EARLY_FINISH_ENABLED=false` (flower_battle_tick.rs) — Spiel läuft bis zur
  letzten Frage, Sieger via Finale-Flow.
- **Fische blicken rechts, Haifisch entfernt:** `SHARK_ENABLED=false` (TrenchScene.ts, 5 Pfade).
- **Timer:** EIN 6-s-Fenster zwischen Fragen + tickender Countdown.

### Offen
- **#1372 (spark, läuft):** E2E Schritt 15 — `flb-target-vote` erscheint nicht. Verdacht (a)
  Mount-Gate `flowerBattleGameplay` in `party/$gameId.tsx` (dieselbe Falle wie beim Powerup,
  dort gefixt), (b) Vote-Auflösung erst „before reveal" der nächsten Frage.
- **#1373 (minimax, läuft):** Welle C1 — Midwater-Atmosphäre in Parallax-Ebene 0.25.
- **Welle C2:** Abnahme/Messung (Frame-Diff über Frage-Flanke, Perf-Budget).
- **Item-Welle** aus `docs/items-sdd` (#1346): Blüten-Battle-Effekte (saurer Regen/Sonnenstrahlen/
  Sonnenschirm) brauchen Animationen + präsentator-konformen Text; Assets via Z-Image erlaubt.

### Merge-Disziplin (R29, hart erarbeitet)
Merge-Ketten NIE verketten: Merge-Exit prüfen → Gates → erst dann Issue schliessen.
Haupt-Tree-Leaks vor dem Verwerfen IMMER gegen den Branch diffen (kann die neuere Fassung sein).
Sichtnachweis ist bei Render-WPs nicht verhandelbar — drei Lanes meldeten DONE mit grünen Tests
und toter/leerer Szene.

---

## NACHTRAG 2026-08-11 — Item-Kette repariert, Politurwelle, vier neue Regeln

`main` = `5e96ae0ef`+. Alle Gates grün (tsc 0 · vitest 2727 · rust GO · tokens/hex 0).

### Zwei echte Produktfehler in der Powerup-Kette (beide gefixt)
1. **Status-Push fehlte nach Effekt-Apply** (`flower_battle_votes_tick.rs`):
   `emit_player_statuses()` wurde nach `apply_and_emit()` nicht gerufen — Effekte
   erreichten den Client erst mit der nächsten Frage.
2. **`locust_swarm` verpuffte wirkungslos** (`hooks/useTargetTeamVote.ts`): Der
   Ziel-Dialog öffnete nur bei `acid_rain`, obwohl `locust_swarm` serverseitig
   identisch zielgerichtet ist. Fix: `TARGETED_POWERUP_IDS` + Regressionstest.

### E2E-Fortschritt
`flower-battle.spec.ts` lief zu Beginn bis Schritt 12, jetzt bis Schritt 20.
Belegte, funktionierende Kette: Angebot → Auswahl → Zielwahl → Anwendung.
Offen nur noch die Effekt-Chip-Anzeige (WP #1383, Hypothesen dort dokumentiert).

### Politurwelle (Owner-Auftrag, Referenz Blüten-Battle)
- **Spieler-UI angeglichen** (#1381, gemergt): Ladezustände mit Spinner, Icon
  statt Emoji, einheitliche Pill-Anatomie; Referenzkomponente nachweislich
  unverändert (MD5), Screenshots bei 390 px.
- **Design-Audit** (#1382, gemergt): Fullscreen über 12 Viewports sauber, keine
  Pageerrors. ACHTUNG: Die Animationsmessung der Lane verglich PNG-Dateigrössen
  statt Pixeldifferenzen — Aussage „nur 1/4 Szenen animiert" ist falsch.
- **Presenter-HUD** (#1380, LÄUFT): Erster Anlauf zurückgerollt (Syntaxschaden
  legte alle drei Previews lahm + Fassaden-Integration ohne Aufruf). Komponente
  liegt auf `feat/pol-hud`, codex baut Wiring und Sichtnachweis.

### Neue Regeln in LESSONS-lanes.md
- **R29** Merge-Ketten schrittweise; Leaks vor dem Verwerfen gegen den Branch diffen.
- **R30** Testanzahl vor/nach jedem Merge vergleichen — sinkt sie, ist das ein Blocker.
- **R31** Abwesenheit von Fehler-Logs beweist nichts, wenn der Erfolgspfad nicht loggt.
- **R32** Vor Client-Abnahmen am Twin das ausgelieferte Bundle auf einen Marker prüfen.
