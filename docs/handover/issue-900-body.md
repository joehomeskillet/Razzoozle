## Problem & Zielbild

Razzoozle bekommt zwei neue **kooperative** Spielmodi (Arbeitstitel, interne IDs):

- **Pyramiden-Expedition** (`pyramid_climb`) â 4 fixe Teams (rot/blau/grÃ¼n/gelb) klettern gemeinsam eine flache, frontale 10â12-Stufen-Pyramide. Teamantwort wird deterministisch aus Stimmen ermittelt (Mehrheit, dokumentierter Tie-Break, keine kÃ¼nstlichen Stimmen fÃ¼r Nicht-Antworter); Team-Confidence (niedrig/mittel/hoch) skaliert den Fortschritt (+1/0, +2/-1, +3/-2 â serverseitig, konfigurierbar, Position geclamped).
- **Tiefseejagd** (`deep_sea_escape`) â die ganze Gruppe steuert einen kleinen **Fisch** (ausdrÃ¼cklich **KEIN U-Boot**), der vor einem grossen comicartigen Verfolger flieht. `distance` (0..100, serverseitig) verÃ¤ndert sich deterministisch aus der Gruppenleistung (correctRatio + Beteiligung). `distance=0` â gewaltfreie Comic-Fresssequenz + Retry; Ziel erreicht â Schutzzone + Konfetti.

Kahoot dient nur als grobe Referenz fÃ¼r "Presenter zeigt Welt, Handy zeigt Fragen" â keine Asset- oder Interaktions-Kopie.

> ### MUSS-Regel Nr. 1 (nicht verhandelbar)
> **Fragen, Antworten, Medien und LÃ¶sungen erscheinen AUSSCHLIESSLICH auf den Player-GerÃ¤ten.** Der Presenter/das Display zeigt NUR die animierte Spielwelt + ein abstraktes HUD (Runde/Level, Zeit abstrakt, AntwortzÃ¤hler, Team-/Gruppenfortschritt, neutrale Statusmeldungen). Keine versteckten Frageinhalte im Display-DOM. Die Display-Payload darf keine Frage-/Antworttexte enthalten â das ist ein DTO-Split, kein CSS-Umschalten.

Tech-Leitplanken: SVG + vorhandenes `motion`-Paket + React-HUD + optional kleines Canvas. **Kein** Three.js/Phaser/PixiJS/Lottie/GIF/Video. Server sendet ZielzustÃ¤nde + Zeitanker, **nie** Frames. Gemeinsame Phasen-Envelope: `{ mode, phase, phaseStartedAt, phaseDurationMs, revision, payload }`. Gemeinsame Phasen: intro/question/answers_locked/resolution/world_transition/level_complete/game_complete/game_failed. Razzoozle-Design ist verbindlich (Tokens, Violett/Amber, Rubik, keine Hex) â wenige neue `experience-*`-Tokens sind erlaubt. Presenter-Viewports 1920Ã1080/1366Ã768/1280Ã720/1024Ã768; Player 375/390/440. Reduced Motion: Ãberblendungen statt SprÃ¼nge/Parallax/Lunge, Fortschritt immer zusÃ¤tzlich als Text/Zahl. Reconnect liefert sofort den Zielzustand, keine alten Animationen werden nachgespielt.

## Verbindliche Code-Anker

| Datei | Rolle |
|---|---|
| `rust/protocol/src/game.rs:68-98` | `SelectedModes` â Muster fÃ¼r neue Mode-Flags (`pyramid_climb`/`deep_sea_escape`) |
| `rust/server/src/socket/game.rs:17-248` | `game:create`-Handler â Validierung/Clamping von `SelectedModes`, Snapshot in `Game` |
| `rust/server/src/socket/status_emit.rs:18-37` | einziger Chokepoint fÃ¼r `broadcast_status`/`send_status_to_manager` â Ansatzpunkt fÃ¼r den Display-DTO-Split |
| `rust/engine/src/state/mod.rs:20-29` | `GamePhase`-Enum â Erweiterungspunkt fÃ¼r `world_transition`/`level_complete` |
| `rust/server/src/socket/lifecycle/mod.rs:264-548` | `run_lifecycle_from()` â Orchestrierungs-Loop; `ShowRoundRecap` (391-441) ist das Muster fÃ¼r bedingt eingeschobene Zusatzphasen |
| `packages/web/src/features/game/audience.tsx` | `audienceFromWrapperProps` â `player`/`presenter`/`display` â steuert heute nur Typografie, nie Content |
| `packages/web/src/features/game/utils/constants.ts:26-47` | `GAME_STATE_COMPONENTS`/`GAME_STATE_COMPONENTS_MANAGER` â zentraler Erweiterungspunkt fÃ¼r neue Phasen-Komponenten |
| `rust/server/src/state/snapshot.rs` | `game_to_snapshot`/`game_from_snapshot`, `SNAPSHOT_VERSION` â jedes neue State-Feld braucht einen Versions-Bump + defensiven Restore-Zweig |
| `rust/engine/src/state/accum.rs:26-29` | `QuestionStat{correct,total}` â fertige `correctRatio`-Basis fÃ¼r die Tiefsee-Formel |
| `packages/web/src/features/game/animation/presets.ts` | `useReveal()` â Theme-aware, reduced-motion-sichere Motion-Bibliothek, direkt wiederverwendbar |
| `packages/common/src/constants.ts:600-632` | `SOUND_SLOTS`/`SOUND_DEFAULTS` â Muster fÃ¼r neue Experience-Sound-Slots |
| `packages/web/vite.config.ts:123-199` | `manualChunks` â Muster fÃ¼r Lazy-Chunk-Trennung neuer Experience-Bundles (analog dicebear/confetti) |
| ADR-010 (`rust/protocol/bindings/`) | Rust = Source of Truth, ts-rs-Bindings eingecheckt, `cargo build -p razzoozle-protocol` regeneriert |

## Kernbefunde der Analyse

1. **Display ist heute nicht content-frei.** Room-weites `game:status` trÃ¤gt vollen Fragetext/Antworten/Media (`ShowQuestionData`/`SelectAnswerData`) an ALLE Sockets im Room inkl. Display; `GAME_STATE_COMPONENTS_MANAGER` rendert auf Presenter dieselben `Question.tsx`/`Answers.tsx` wie auf dem Player-Handy. Ein echter DTO-Split ist zwingend, kein CSS-Trick.
2. **Manager-only-Phasen erreichen das Display evtl. nie + Display-Reconnect ohne Replay (PLAUSIBLE, unverifiziert).** `SHOW_RESPONSES`/`SHOW_ROUND_RECAP`/`SHOW_LEADERBOARD`(live)/`FINISHED` gehen nur an `manager_socket_id`, nicht an den Room. `manager:reconnect` verlangt `ctx.require_user()` (DB-Session) â Display/Satellite ohne Login bekommen wahrscheinlich keinen Zustands-Replay. **Deshalb WP-EXP-01 (Preflight-Verifikation) als allererster Schritt.**
3. **Team-Aggregation existiert nicht.** `team_standings` ist an JEDER Konstruktionsstelle `None`; `TeamStanding` wird nirgends gebaut; `TeamLeaderboard.tsx` ist toter Code; `GameResultPlayer` hat kein `teamId` (Persistenz-LÃ¼cke). Muss von Grund auf gebaut werden.
4. **Confidence ist heute ein exklusiver Fragetyp**, keine Zusatzschicht (`ConfidenceSelector.tsx`, Payload = `answerKey` 0/1/2 Ã¼ber normalen `SELECTED_ANSWER`, `eval.rs` wertet ihn nie). Die SDD-Doku `docs/design/sdd-469-confidence-rating.md` beschreibt ein nicht-implementiertes Overlay-Modell. **Aktiver Worktree `.claude/worktrees/wp-469-confidence-impl` MUSS vor Contract-Arbeit gesichtet werden** â Konfliktrisiko.
5. **`QuestionStat{correct,total}` ist eine fertige `correctRatio`-Basis** (`rust/engine/src/state/accum.rs:26-29`, befÃ¼llt in `state/mod.rs:535-548`, nur Nicht-Bots, snapshot-persistiert) â muss nur live gebroadcastet statt nur intern fÃ¼r den Endrecap verwendet zu werden.
6. **Der Player zeigt heute bereits vollen Fragetext + Medien + volle Antwort-UI** (`Question.tsx`/`Answers.tsx` laufen identisch auf Player- und Presenter-Route, `useGameAudience()` steuert nur Typografie). Die eigentliche Arbeit liegt beim content-freien Presenter, nicht beim Player.

## Fragetyp-Eignungs-Matrix

| Typ | Player-Komponente | player-only heute? | Eignung | Anmerkung |
|---|---|---|---|---|
| choice | ChoiceGrid.tsx | ja | GEEIGNET | lÃ¤uft heute unverÃ¤ndert auf Player-Route |
| boolean | ChoiceGrid.tsx (2 Kacheln) | ja | GEEIGNET | wie choice |
| slider | SliderInput.tsx | ja | GEEIGNET | Touch-Drag bereits Player-optimiert |
| poll | ChoiceGrid.tsx (unscored) | ja | GEEIGNET | reine Meinungsabfrage, keine Korrektur nÃ¶tig |
| multiple-select | MultiSelectGrid.tsx | ja | GEEIGNET | lÃ¤uft unverÃ¤ndert |
| type-answer | TypeAnswerInput.tsx | ja | GEEIGNET | Text-Input, Player-nativ |
| sentence-builder | SentenceBuilderBoard.tsx | ja | GEEIGNET | Chip-Drag bereits Touch-tauglich |
| mathematik | MathematikInput.tsx | ja | GEEIGNET | Zahlen-Input |
| wortarten | WortartenPicker.tsx | ja | GEEIGNET | POS-Picker lÃ¤uft bereits auf Handy |
| sequencing | SequencingBoard.tsx | ja | GEEIGNET | Chip-Reihenfolge Touch-tauglich |
| fill-blank | SlotDropdownBoard.tsx | ja | GEEIGNET | LÃ¼ckentext inkl. `segments` bereits im Leaf |
| matching | SlotDropdownBoard.tsx | ja | GEEIGNET | wie fill-blank |
| drop-pin | HotspotImage.tsx | ja | GEEIGNET | normierte 0-1-Koordinaten, voll responsiv, lÃ¤uft schon live auf Handy |
| word-cloud | WordCloudDisplay.tsx | teilweise | ANPASSBAR | Eingabe player-only; reiche Aggregat-Ansicht (Responses.tsx) ist presenter-exklusiv, abgespeckte Aggregation erreicht Player schon via Result.tsx |
| brainstorm | BrainstormBoard.tsx | teilweise | ANPASSBAR | gleiche LÃ¼cke wie word-cloud; Upvote-Prop ist zusÃ¤tzlich toter Code |
| confidence | ConfidenceSelector.tsx | ja | GEEIGNET | eigenstÃ¤ndiger unscored Typ, kein Presenter-Bezug |
| micro-lesson | MicroLessonViewer.tsx | ja (Ist-Zustand) / ANPASSBAR (echter Content) | GEEIGNET/ANPASSBAR | Component kann Multi-Slide, Call-Sites bauen heute immer nur 1 Slide |

Kein Typ ist UNGEEIGNET â die Architektur macht heute schon alle 17 Typen player-fÃ¤hig. **Empfehlung:** Experience-MVP startet mit den Kern-Typen `choice`/`boolean`/`slider`/`multiple-select`/`type-answer`; die ANPASSBAREN Typen (word-cloud, brainstorm, micro-lesson) werden dokumentiert nachgezogen.

## Work-Packages

| Reihenfolge | Issue-Link | WP | Modus | Effort | Wave | AbhÃ¤ngigkeiten | Parallel |
|---|---|---|---|---|---|---|---|
| 01 | #875 | Preflight: Display-Phasen-Erreichbarkeit + Reconnect-Replay laufzeit-verifizieren | gemeinsam | low | W0 | keine | G1 (mit 02,06,07) |
| 02 | #876 | Phasen-Envelope-Contract + neue Status-Variante (Events beidseitig constants.ts/constants.rs) | gemeinsam | medium | W0 | keine | G1 (mit 01,06,07) |
| 03 | #877 | Display-DTO-Split: content-freies GameStatus fÃ¼r Presenter/Display | gemeinsam | high | W1 | 01, 02 | G2 (mit 04) |
| 04 | #878 | Team-Antwort-Aggregationsfundament: TeamDecision-Typ, Mehrheits-Tally, Tie-Break, compute_team_standings | pyramid | high | W1 | 02 | G2 (mit 03) |
| 05 | #879 | Team-Confidence-Fortschrittsformel: ConfidenceâStufen-Scaling serverseitig, clamped | pyramid | medium | W1 | 02, 04 | G3 (mit 08) |
| 06 | #880 | SelectedModes-Erweiterung: pyramid_climb/deep_sea_escape-Flags + games_config-Migration + Manager-Toggle | gemeinsam | medium | W0 | keine | G1 (mit 01,02,07) |
| 07 | #881 | QuestionStat live-Broadcast: correctRatio pro Frage live verfÃ¼gbar machen | gemeinsam | low | W0 | keine | G1 (mit 01,02,06) |
| 08 | #882 | Welt-State-Fundament: Team-Progress/Distanz-Feld auf Game + Snapshot-Persistenz (SNAPSHOT_VERSION-Bump) | gemeinsam | high | W1 | 02, 06 | G3 (mit 05) |
| 09 | #883 | Lifecycle-Integration Pyramide: world_transition/level_complete-Phaseneinschub | pyramid | medium | W2 | 08 | G4 (mit 10,11,13) |
| 10 | #884 | Reconnect/Late-Join-Pfad Experience-Modi: Zielzustand-Replay statt WAIT-Lobby | gemeinsam | high | W2 | 02, 03, 06, 07, 08 | G4 (mit 09,11,13) |
| 11 | #885 | Tiefsee-Distanz-Engine: Gruppenleistungsformel (correctRatio+Beteiligung) â distance 0..100 | deep-sea | medium | W2 | 02 | G4 (mit 09,10,13) |
| 12 | #886 | Presenter-Weltanimation Tiefsee: SVG-Szene (Fisch/Verfolger/Distanzleiste) + HUD | deep-sea | high | W3 | 10, 11 | G5 (mit 14,15,16,17) |
| 13 | #887 | Lifecycle-Integration Tiefsee: Fresssequenz/Retry + Zielzonen-Trigger | deep-sea | medium | W2 | 07, 10 | G4 (mit 09,10,11) |
| 14 | #888 | Presenter-Weltanimation Pyramide: SVG-Szene, Team-Marker, Event-Banner-HUD | pyramid | high | W3 | 10, 12, 13 | G5 (mit 12,15,16,17) |
| 15 | #889 | Player-Kern-UI Pyramide: Team-Antwort-Anzeige + Team-Confidence-Buttons | pyramid | medium | W3 | Wave W1 (02,04,05) | G5 (mit 12,14,16,17) |
| 16 | #890 | Player-Kern-UI Tiefsee: Fresssequenz-Feedback + Schutzzone-Konfetti-Trigger | deep-sea | medium | W3 | Wave W1 (02,08) | G5 (mit 12,14,15,17) |
| 17 | #891 | Sound-Slots + Asset-Lizenzmanifest (SOUND_SLOTS-Erweiterung, THIRD_PARTY_LICENSES.md) | gemeinsam | low | W3 | Wave W1 | G5 (mit 12,14,15,16) |
| 18 | #892 | UI-Generator-Scaffolding + experience-*-Token-Erweiterung | gemeinsam | medium | W3 | 02, 03 | G6 (mit 19,20,21,22,23) |
| 19 | #893 | Presenter-SVG-Assets: pyramid-scene.svg + small-fish/predator-fish.svg (getrennte animierbare Gruppen) | gemeinsam | medium | W3 | 18 | G6 |
| 20 | #894 | Player-Map-Erweiterung: SHOW_RESPONSES/ROUND_RECAP-Aggregat wo nÃ¶tig (Entscheid im WP) | gemeinsam | low | W3 | 02 | G6 |
| 21 | #895 | Presenter-HUD-Komponente: Ereignis-Banner + Fortschrittsleiste/Pyramide-Stufen | gemeinsam | medium | W3 | 18, 20 | G6 |
| 22 | #896 | Reduced-Motion & A11y-Pass fÃ¼r Experience-Presenter | gemeinsam | medium | W3 | 18 | G6 |
| 23 | #897 | e2e-Suite: Display-Content-Leak-Negativ-Gate + Multi-Client-Koop-Flow | gemeinsam | high | W3 | 21, 22 | G6 (letztes in G6) |
| 24 | #898 | Locale-Erweiterung: i18n-Keys Pyramide/Tiefsee (nur via locale-sync.mjs) | gemeinsam | low | W3 | keine (optional) | G7 (parallel zu W3) |
| 25 | #899 | Gesamt-Integrationswelle: Feature-Flag-Aktivierung + Regression-Gate klassische Modi | gemeinsam | high | W4 | alle vorherigen | G7 (zuletzt) |

## AbhÃ¤ngigkeitsgraph & Wellen

- **W0 / G1** (sofort parallel, keine AbhÃ¤ngigkeiten): 01, 02, 06, 07
- **W1 / G2**: 03 (nach 01+02), 04 (nach 02)
- **W1 / G3**: 05 (nach 02+04), 08 (nach 02+06)
- **W2 / G4**: 09 (nach 08), 10 (nach 02+03+06+07+08), 11 (nach 02), 13 (nach 07+10)
- **W3 / G5**: 12 (nach 10+11), 14 (nach 10+12+13), 15/16/17 (nach Wave W1)
- **W3 / G6**: 18 (nach 02+03), 19 (nach 18), 20 (nach 02), 21 (nach 18+20), 22 (nach 18), 23 (nach 21+22)
- **W3âW4 / G7**: 24 (optional parallel zu W3), 25 (zuletzt, nach allen)

WP-02 ist der zentrale Contract-Freeze â praktisch alle Folge-WPs hÃ¤ngen direkt oder transitiv daran. WP-01 ist der Preflight-Gate fÃ¼r alles Display-bezogene und sollte als allererstes abgeschlossen werden, bevor an WP-03 gearbeitet wird.

## Programm-Kopplungen

- **#469 / Worktree `.claude/worktrees/wp-469-confidence-impl`** â Confidence-Overlay-Architektur evtl. bereits in Arbeit. **Vor WP-EXP-05 (Team-Confidence-Formel) zwingend sichten**, um Doppelarbeit/Konflikt zu vermeiden.
- **#854 (Quiz-Editor-Inspector)** â getrennter Bereich (Editor vs. Game), keine Datei-Kollision erwartet.
- **#855 (Sehbehinderten-Modus)** â A11y-Synergien bei HUD/`aria-live`; WP-EXP-22 sollte dort abgestimmt statt dupliziert werden.
- **#824 (Manager-Registry)** â `Responses.tsx` wird dort umgebaut; Koordination nÃ¶tig bei WP-EXP-20 (word-cloud/brainstorm-Aggregat-Reveals betreffen dieselbe Komponente).

## Gesamt-Akzeptanzkriterien

- [ ] Presenter/Display zeigen in KEINER Phase Fragetext, Antwortoptionen, Medien oder LÃ¶sungen (DOM- und Payload-Ebene geprÃ¼ft)
- [ ] Fisch-Charakter in Tiefseejagd ist ausdrÃ¼cklich **kein U-Boot**
- [ ] Kein Kahoot-Asset/-Layout kopiert, keine 3D-Engine (Three.js/Phaser/PixiJS) verwendet
- [ ] Server sendet ausschliesslich ZielzustÃ¤nde + Zeitanker, nie einzelne Frames
- [ ] Klassische Spielmodi laufen ohne Regression (bestehende e2e-Suiten grÃ¼n)
- [ ] Reduced Motion: Ãberblendungen statt SprÃ¼nge/Parallax/Lunge, Fortschritt zusÃ¤tzlich immer als Text/Zahl abrufbar
- [ ] Reconnect liefert in beiden Modi sofort den Zielzustand (kein Nachspielen alter Animationen), sowohl Player als auch Presenter/Display
- [ ] Team-Antwort-Ermittlung ist deterministisch (Mehrheit + dokumentierter Tie-Break, keine kÃ¼nstlichen Stimmen)
- [ ] Team-Confidence-Scaling und Tiefsee-Distanzformel sind serverseitige Source of Truth, konfigurierbar, Werte geclamped

## Standing Rules fÃ¼r Abarbeitungs-Sessions

- **Worktree-Pflicht:** jeder Write-Worker in eigenem Worktree (`.claude/worktrees/agent_wt-*`), nie im shared main tree.
- **1 WP = 1 Branch = 1 PR.** Kein Push auf `main` durch Worker â Merge macht ausschliesslich der Orchestrator.
- **`wp-issue report`/`close`** nach jedem Worker-Report bzw. Merge.
- **Gate-Ausgaben verbatim** im Report (Rust: `bash rust/gate.sh`; UI: `pnpm tokens:validate`/`tokens:ast`/`tokens:neural`/`tokens:ai-audit` + `pnpm verify`).
- **Locale-Edits ausschliesslich via `scripts/locale-sync.mjs`**, nie textuell/manuell.
- **Generator-Pflicht** fÃ¼r neue UI-Komponenten (`pnpm g:display`/`g:player`/`g:console`), Verschiebungen dokumentieren.
- **monolith-guard:** neue Dateien < 400 LOC, single-responsibility Module.
- **e2e:** `workers=1`, bei LIVE-BASE_URL besondere Vorsicht (kein produktiver State verÃ¤ndern).
- **Events IMMER beidseitig** pflegen (`packages/common/src/constants.ts` UND `rust/protocol/src/constants.rs`) + Handler-Registrierung gegen `register_all`/`manager::register` greppen â ein fehlender Handler lÃ¤sst Client-Emits still verpuffen.
- **Snapshot-Zweige nie vergessen:** jedes neue State-Feld braucht einen `json!`-Zweig in `snapshot.rs` + defensiven Restore + `SNAPSHOT_VERSION`-Bump â sonst stiller Datenverlust bei Crash-Recovery.
- **Rust-Gate nach jedem Rust-WP** (`bash rust/gate.sh`), verbatim im Report.

## Start-Prompt fÃ¼r eine neue Claude-Code-Session

```
Lies zuerst dieses Programm-Issue VOLLSTÃNDIG inkl. aller Kommentare
(SDD-Volltext, Mockup-Referenz, Analyse-Digest hÃ¤ngen als Kommentare/
AnhÃ¤nge). PrÃ¼fe den Status jedes WP-EXP-01..25 (offen/ready/in-progress/
merged) und die AbhÃ¤ngigkeitsgraph-Sektion oben.

1. Ermittle die Menge der READY-WPs: alle WPs deren AbhÃ¤ngigkeiten
   bereits gemergt sind, gruppiert nach Parallel-Gruppe (G1..G7).
   Setze sie ggf. explizit auf 'ready' im jeweiligen Gitea-Issue.
2. Dispatche die aktuelle Welle als Fan-out â pro WP ein eigener
   Worker in eigenem Worktree, kleine WPs (â1 Datei, <150 LOC Diff)
   bevorzugt an den Free-Pool, grÃ¶ssere/kritische WPs (Contract-
   Freeze, Display-DTO-Split, Team-Aggregation) an Subscription-
   Lanes/Sonnet-Worker.
3. Nach jedem Worker-Report: claude-wp-verify --branch <branch>
   --base main, dann Gates fahren (siehe Standing Rules oben).
4. Bei â¥2 Free-Pool-Write-Workern in derselben Welle: EINE Wave-
   Review vor dem Merge (grok-build, read-only, Schlusszeile
   WAVE-REVIEW: CLEAN|FINDINGS(n)).
5. Merge NUR durch den Orchestrator, git -C main-tree, danach
   wp-issue close + Umbrella-Tabelle (Abschnitt 'Work-Packages'
   oben) mit den echten Issue-Links aktuell halten.
6. Wiederhole pro Welle (W0âW1âW2âW3âW4), bis WP-EXP-25 gemergt ist.

Wichtig: WP-EXP-01 (Preflight) und der Confidence-Worktree
(.claude/worktrees/wp-469-confidence-impl) MÃSSEN vor WP-EXP-03 bzw.
WP-EXP-05 gesichtet sein â sonst Architektur-Konflikt-Risiko.
```

## GrÃ¶sste Risiken

| Risiko | Gegenmassnahme |
|---|---|
| Frageinhalt leakt trotzdem ans Display (DOM oder Payload) | DTO-Split (WP-EXP-03) strikt am Chokepoint `status_emit.rs`; e2e-Negativ-Gate (WP-EXP-23) mit `expect(getByTestId('question-text')).toHaveCount(0)` Ã¼ber alle Phasen gepollt |
| Preflight-Befunde (manager-only-Phasen, Reconnect ohne Replay) verÃ¤ndern die Architektur nachtrÃ¤glich | WP-EXP-01 lÃ¤uft zuerst und blockiert WP-EXP-03/10, bevor tiefer investiert wird |
| Team-Aggregation muss von Grund auf neu gebaut werden (kein Teil-Stand vorhanden) | Eigenes W0/W1-Fundament (WP-EXP-04/05) + dedizierte Tests, kein Aufsatteln auf vermeintlich bestehende Logik |
| Snapshot-Datenverlust bei neuen State-Feldern (Team-Progress/Distanz) | Versions-Bump-Disziplin als Standing Rule, jeder Snapshot-WP prÃ¼ft `SNAPSHOT_VERSION` + defensiven Restore-Zweig |
| Animation/Weltdarstellung blockiert den Spielfluss oder driftet vom Server-Zustand ab | Server bleibt strikt autoritativ (ZielzustÃ¤nde + Zeitanker, keine Frames), Presenter-AuflÃ¶sungen client-seitig < 2s Ziel |
| Scope-Explosion bei der Spezialphasen-Inszenierung (Event-Banner, Pyramide, Fresssequenz) | Getrennt in Wave W3 (G5/G6) isoliert, MVP-Fragetypen zuerst (siehe Fragetyp-Matrix-Empfehlung), Rest dokumentiert nachziehen statt in W0-W2 zu vermischen |
