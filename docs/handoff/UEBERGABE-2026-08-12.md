# Übergabe — Razzoozle, Stand 2026-08-12 (Abend)

## 0. Abend-Nachtrag (nach dem Nachmittags-Stand unten)

- **E2E-Volldurchlauf GRÜN**: `e2e/flower-battle.spec.ts` 1 passed (4.0m), alle
  26 Schritte inkl. Display-Finale — Receipt in Issue 1386 kommentiert. WP-28
  (Schritt-25-Anker akzeptiert finale-container, d3ab0ab1c) war der letzte Fix.
  Runner-Rezept: aus `e2e/` mit `source /root/.razzoozle-e2e-env`,
  `E2E_PW="$RAZZOOZLE_ADMIN_PW"`, `E2E_BASE_URL=https://rust.razzoozle.xyz`,
  `./node_modules/.bin/playwright test` (Root-pnpm mischt Playwright-Versionen).
- **Owner-Messlatte korrigiert**: „nicht lösen, verbessern." Scout-Shortlist
  (Sink magictools-scout): 1) SFX-Qualität ✅ (WP-31 gemerged: mehrschichtige
  Synthese + loudnorm −16 LUFS, Twin liefert 5163/5163/5581 Bytes), 2)
  acid_rain-Splash ✅ (WP-29, s.u.), 3) Sprite-Upgrade (offen), 4)
  Finale-Moment (offen), 5) Squash&Stretch (offen).
- **WP-29 acid_rain-Splash gemerged**: Gravity-Tropfen + gepoolte
  Splash-Partikel (grok, 3 Anläufe mit Falsch-Beweisen → ci_fail im Ledger) +
  Root-Cause-Fix von sonnet-worker (WP-29d): ACID_RAIN_LIFETIME_MS=1800, weil
  das 900-ms-Shared-Lifetime die Tropfen vor Bodenkontakt force-hidde. Beweis:
  Baum-Trace Splash y 987–1059 an floorY 993.5. Gates: tsc 0 (in packages/web
  laufen lassen — Root-tsc erfasst scratchpad/-Altlasten!), vitest 2763.
- **Neue Regel R36** (LESSONS): Effekt-Beweise primär über Pixi-Baum-Dump
  (Sonde `.ds-sync/orch-droplet-trace.mjs`); Voll-Canvas-Pixeldiff ist durch
  Vögel/Banner kontaminierbar; Garden-Preview-Seeding feuert erst nach
  ~13–15 s Warm-up.
- **WP-32 merge-gate.sh gemerged** (`scripts/merge-gate.sh`, agy + Exit-Bugfix):
  erzwingt forbidden-paths/.wp-port/Owner-Dateien-Checks + Pollution-Check +
  SOURCE.md-Warnung vor jedem Merge — ab jetzt Standard vor `git merge`.
- **Engines-Dossier** (Owner-Links, 8 Kandidaten + CCGS): alle aussortiert,
  Wiedervorlagen planck.js (echtes Physik-Gameplay) und bitecs/miniplex
  (echter ECS-Bedarf) — Details in `docs/handoff/MAGICTOOLS-TOP25.md` §Lupenblick.
  Aus CCGS geklaut: merge-gate (umgesetzt); SDD-Gap-Detector bewusst YAGNI.
- **Ledger**: WP-28/31 codex ci_pass · WP-32 agy ci_pass · WP-29 grok ci_fail ·
  WP-29d sonnet ci_pass (task-class debug, effort high).
- **Spät-Abend-Welle (alle gemerged + gepusht + Twin-Deploy R32-bewiesen,
  Entry-Hash CYixu7Or→vHx01Oad nach 260 s)**: WP-33a Finale-Fanfare (codex,
  2 Fehlrunden: constants.ts-Doku-Strip + falsche Gate-Behauptung „Audio is
  not defined"-Fails — beide im Ledger), WP-33b Konfetti mit Masse (grok,
  3 Physik-Klassen in fireFullScreenBurst), WP-34 Kletterer-Squash&Stretch
  (grok, 4-Phasen-Kurve in ClimberView.updateClimb, Boundary-Test als
  R36-Beweis). vitest-Stand 2775 · finaleFanfare.mp3 live (9238 B).
  Shortlist damit 1/2/4/5 ✅ — offen NUR Nr. 3 Sprite-Upgrade (bewusster
  Owner-Entscheid, Stil-Swap).
- **grok-Lanes auf grok-4.6** (Owner-Direktive, Text- + Media-Probe
  datei-verifiziert): grok-build/grok-imagine/_escalation-contract lokal +
  rag-stack-Quelle (Commit 77b6324→rebased). cursor-Lane referenziert
  grok-4.5 im CURSOR-Roster — separater Anbieter, ungeprobt, bewusst
  nicht angefasst.
- **merge-gate.sh in der Praxis**: fing heute .wp-port (2×, WP-33a/34) und
  den constants.ts-Scope-Bruch via Diff-Stat-Review; .wp-port-Ausschluss beim
  Merge: `merge --no-ff --no-commit` + `git checkout HEAD -- .wp-port` + commit.
- worktree-janitor --apply: 27 merged Worktrees entfernt (11 verbleiben).

## 0b. Nacht-Schicht 12.→13.08 (Owner-Direktive „exzessiv grok+codex, massiver Parallelbetrieb")

- **Backlog-Triage KOMPLETT**: Alle 250 offenen Gitea-Issues verifiziert
  (Workflow razzoozle-issue-triage: 210 Verdicts via codex/grok-Lanes; Workflow
  razzoozle-sdd-factory: 40 Nachzügler via Sonnet). Bilanz: **63 DONE →
  geschlossen mit Beweis-Kommentar** (inkl. #1385/#1386/#1387/#1388/#1378),
  ~134 OPEN, ~46 PARTIAL, 4 OBSOLETE/UNCLEAR. #946 bleibt offen (Gitea:
  offene Dependencies). Journals: subagents/workflows/wf_2742d84f-3fd +
  wf_68eb11ee-f3d (je journal.jsonl, ein result/Zeile).
- **Nacht-Welle gemerged (WP-35–45 außer 41)**: 1271-Tests · 1305-Layer-Fix ·
  1282-Sonne · 1318-Overtake-Blasen · 1350-PlayerFinalResults-Wiring ·
  1348-Shell-Tests · 1020-ConfigDev-Footer · 922-seededRandom-Tests (24) ·
  922-EffectRegistry-Tests · 924-Bundle-Check-Skript. vitest-Stand **2815**
  (2795+20), tsc 0, tokens 0. WP-41 (ConfigProfile-Footer, #1018) offen:
  cursor liess 2× ein unverschlossenes `<div>` zurück (oxc-PARSE_ERROR am
  EOF; tsc fängt das NICHT — nur Vite/oxc bzw. die configurations/index-Suite)
  — Ein-Zeilen-Fix läuft bei codex (WP-41c: `</div>` nach letztem
  SectionCard, VOR ActionFooterCompact).
- **Neue Betriebsregeln aus der Stall-Welle**: NIE mehrere vitest-VOLLÄUFE
  parallel (5 Lanes stallten gleichzeitig am Stream-Watchdog; Arbeit war
  meist schon committet → Worktree-Bergung statt Neustart). Worker-Gates
  gedrosselt: tsc + NUR die eigene Testdatei; Volllauf macht der Orchestrator
  gebündelt pro Merge-Batch. Gitea-API: Closes mit sleep 1 drosseln (403-Burst
  bei ~60 Calls). Factory-Worktrees: Lanes legen node_modules-Symlinks oft
  NICHT an — vor Sichtnachweisen prüfen.
- **Vorratsproduktion für die nächste Session**: 8 dispatch-fertige
  SDD-Cluster-Briefs unter scratchpad/wp-briefs/ (puppet-rig, ek-test-luecken,
  bundle-split, brand-pwa-assets, deepsea-e2e-ausbau, probe-p07,
  ds-roundstart-beat, config-footer-rest) + agy-Wellenplan
  scratchpad/waveplan-w2.md (Achtung: dessen WP-2.1/2.2 sind schon erledigt).
  Owner-Entscheide weiterhin: #1384, #1272, #1273 (Alternativ-Set aus
  FETCH_BLOCKED.md), #1288 (44 vs. 68px), #1245.
- grok-Lanes auf **grok-4.6** (Text+Media verifiziert); minimax/cursor/free-
  Lanes (nim/zen/ali) im Einsatz; Ledger 1116–1135 gepflegt.

## 0c2. Wellen 4-6 (Vormittag 13.08) — Schlussstand main e6eee7ee2

- **Gemerged+gepusht, alle Gates grün (vitest 2907 · tsc 0 · rust/gate GO ·
  Bundle-Check ✓)**: Finale-Tension komplett W0-W2 (#1329: Engine-Primitive
  is_final_stretch + Server-Display + finalStretch-Badges beider Szenen; 2
  codex-Rückweisungen nötig: Compile-Falschmeldung, dann eigenmächtiger
  HotStreak-Umbau — Original-Logik wiederhergestellt) · DS-StatusBanner-
  Entscheid Option B (#1324 zu) · Politur-Audit-Doku (#1382 zu) ·
  g:manager-tab-Generator (#1023 zu) · CHANGELOG §10.7 (#678 zu) ·
  EK-Politur #1276 (zu) · Bundle-Split KOMPLETT (#924: lazy() + manualChunks
  + PWA-Exclusion) · **DeepSea GameFailed-MVP** (or-coder-free, Trigger
  avg<leader/10 als MVP-Konstante — Owner-Tuning offen; entsperrt
  e2e/deep-sea-endgame) · Trench-Controller-Tests 39 Stk · Lazy/Suspense-
  Tests 5 Stk. E2E-Regressions-Volldurchlauf gegen Twin: **1 passed (3.1m)**.
- **agy-Day-Review über ~25 Merges**: Security/Regressionen CLEAN; 5
  Test-Lücken-Findings — 3 davon noch offen: PyramidScene (686 LOC) ohne
  Tests, deep-sea-endgame.spec entskippen (GameFailed jetzt da!),
  Betriebsgrenzen-Automatisierung.
- **Issue-Bilanz: 94 geschlossen** (Backlog 283 → ~120 real offen). Neue
  Owner-Entscheide: #1288 (44 vs 68px), #1286 (foreground-Branch), #1245
  (Asset-Mapping), #1076/#1073 (alte Branches mergen — Review nötig), #1021
  (pb-20 — Vorsicht: laut AF-Kommentar beabsichtigt), Hygiene-1 #685 +
  4 Owner-Fragen (#664/#666/#689/#690), GameFailed-Trigger-Tuning.
- **Bergungs-Muster verfeinert**: minimax/grok committen oft nicht →
  Patch-Bergung (worktree-diff + apply) bzw. checkout <sha> -- <datei>;
  danach IMMER eigener Ziel-Suiten-Lauf. Free-Lane or-coder-free lieferte
  das Rust-GameFailed-WP fehlerfrei mit GO.

## 0c. Welle 3 (Morgen 13.08, aus den SDD-Briefs)

- **Gemerged + gepusht (main e5b0ca807, vitest 2854 · tsc 0)**: Star-Brand-PWA
  (Icons/OG aus Brand-Quellen, 3 Alt-SVGs weg, Regression-Guard; Issues
  1157/1158) · experience-kit-Tests (Bundle-Isolation + Layer-Komposition) ·
  probe-P07-Fix (Sky-Guard-Band gegen weissen Canvas-Top-Streifen +
  1568×578-Regressionstest; Kern von 991/962) · ConfigMedia-Footer + Tests +
  AF09–AF14-Audit-Doku (1016/1026) · Flower-Puppet-Rig Factory+Controller+
  317 Zeilen Tests (971). Zwei Lane-Testfehler wurden je in einer
  Nachfix-Runde behoben (Puppet-Akkumulations-Testlogik; ConfigMedia-
  DOM-Annahmen).
- **Offen aus W3**: grok Round-Start-Beat (Retry läuft) · minimax
  DeepSea-E2E-Ausbau (Retry läuft; Lane scheitert an Shell-Escaping →
  Regel: Write-Tool statt sed/printf) · **Bundle-Split GEPARKT** (2× API-
  Abbruch; vite.config-Lazy-Umbau + Test-Umstellung strukturell haarig —
  frisch aufsetzen mit Brief wp-briefs/bundle-split.md).
- **Factory R2**: 7 neue Briefs unter scratchpad/wp-briefs-r2/
  (finale-tension 7 WPs · ds-statusbanner · pol-audit 4 WPs ·
  manager-tab-generator 3 WPs · asset-alternativen-Entscheidungsvorlage ·
  2× alt-backlog-hygiene mit Schliess-/Owner-Tabellen). agents-actionfooter-
  doku-Brief fehlt (API-Abbruch, verzichtbar).
- **Wiederkehrendes Muster**: >5 gleichzeitige CLI-Lane-Worker auf dieser
  Maschine → Stream-Stalls/API-Abbrüche. Betriebsgrenze: max ~4 Write-Worker
  parallel + 1 Workflow; Retries gestaffelt; Arbeit ist beim Abbruch fast
  immer schon committet (erst Worktree inspizieren, nie blind neu starten).

Adressat: die nächste Session. Selbsttragend. Bindend zusätzlich:
`docs/handoff/LESSONS-lanes.md` (R1–R35). Owner-Dateien nicht anfassen
(`.claude/state/HANDOFF.md`, `AGENTS.md`, `CLAUDE.md`, `docs/handoff/GROK-DONE-BOARD.md`).

## 1. Lage

`main` == origin, alle Gates grün (tsc --incremental false 0 · vitest 2750 ·
rust/gate.sh GO Clippy 83/83 · tokens/hex 0 · Locales OK). Twin zieht main
automatisch (~5 min); R32-Serverdeploy-Beweis: Container-Restart + Marker/Entry-Hash.

## 2. Heute geliefert (alles gemerged + gepusht + eigenhändig sichtgeprüft)

- **Issue 1380 GESCHLOSSEN — Presenter-HUD** in allen drei Szenen (dritter
  Anlauf): `_core/presenter-hud.ts` (Pixi v8), kompakte Chips, Tiefsee mit
  Rang+Name+Score·% (Feature-Parität zum abgelösten DOM-Overlay via neuer
  `hideRankPills`-Prop; Timer/Zähler blieben DOM). Live am Twin verifiziert.
- **Issue 1383 GESCHLOSSEN — Powerup-Kette**: Server kannte nur acid_rain als
  zielpflichtig; `pending_option_id` fehlt(e) im Target-Zyklus; Zero-Vote-Default
  filterte nur acid_rain (DREI Instanzen derselben Klasse → Regel R35).
  E2E-Schritt 20 misst jetzt die Payload-Ankunft (Wire-Tupel-Sniffer, 42-Präfix!).
- **Issue 1346 GESCHLOSSEN — Item-Animationen + Text**: PowerupEffectController
  (Edge-Trigger aus team.effects, Layer `layers.powerup`, Effekt-Delta +9.74 M
  über Ambient-Baseline) + eventBanner-Textmoment (i18n 6 Locales).
  Preview-Seeding: `garden-preview.html?effects=acid_rain@0,sunbeam@1,...`.
- **Issue 1385 — Pyramide**: Grüne Kugeln (Gras-Büschel) + Hüpf-Cluster
  (pyr-fg-v2) entfernt; Fullscreen-Fix (display-stage-Klasse entfernt) deployt —
  Punkt 1 wartet auf Owner-Live-Bestätigung am Beamer.
- **Issue 1387 — Display-Late-Join**: Neuer `display:pinJoin`-Event (PIN =
  invite_code wie PLAYER.JOIN) + Hydration via `build_current_experience_transition`
  + fail-closed try_claim (Security-Review-Fund). Live bewiesen (Display rendert
  Szene mid-game statt Ewig-Spinner).
- **Issue 1388 — Ziel-Vote-Fenster**: 5s→12s, Dialog mountet phasen-unabhängig
  ab Selection (WP-16), Submit-Guards R31-instrumentiert (WP-18).
- **E2E-Umbauten**: fertilizer-Seed-Verzweigung, garden-battle-canvas-host statt
  Phantom-testid, team-leaderboard-testid + OR-Endscreen-Gate, zuletzt WP-20:
  **zustandsgetriebene Fragen-Schleife** (Laufzeit-Typerkennung statt
  Fixture-Index-Vorhersage) — Volldurchlauf-Lauf beim Übergabezeitpunkt offen.
- **Neue Issues (Owner-Entscheid)**: 1384 (Effekt-Chip-Sichtbarkeitsdauer),
  1388 (erledigt), Preview-Demo-Namen==Tints gefixt (WP-17).

## 3. Offene Punkte

1. **E2E-Volldurchlauf grün kriegen**: Das SPIEL läuft nachweislich komplett
   durch (drei 5-min-Läufe bis „Final standings" 12/12, Podium-Screens im
   Beweisarchiv). Der Test verlor bisher Races gegen den Auto-Advance; WP-20
   (Zustandsmaschine) ist der strukturelle Fix — Lauf-Ergebnis prüfen, ggf.
   nachschärfen. Schritte 24–26 sind der finale 1386-Beweis (Display-Finale).
2. **Issue 1386**: Host-Spielende bewiesen (Final standings + Podium). Offen:
   Display-Finale im E2E (Schritte 24–26) + Owner-Rückfrage, welcher Modus
   gemeint war.
3. **Issue 1385 Punkt 1**: Owner-Live-Test Fullscreen nach dem Fix.
4. **Issue 1384**: Owner-Entscheid Sichtbarkeitsdauer der Effekt-Chips.
5. Übergabe §7-Altbestand: Gitea-Token im Klartext in .git/config (Owner).

## 4. Lane-Erfahrungen heute (fürs Dispatching)

- **Owner-Direktiven (BINDEND, Memory feedback_razzoozle_no_self_edits)**:
  (1) Orchestrator macht NULL Selbst-Edits — auch fmt/Imports/Clippy als
  Mikro-Nachauftrag an die Lanes; Override nur für git-ignorierte Diagnose-
  Sonden (.ds-sync). (2) „Alles an grok und codex delegieren."
  (3) Fehlende Assets selbst generieren (lokale Z-Image-Pipeline).
  (4) Maximal parallelisieren; (5) Ton: Ergebnisse, keine Meinungen.
- **grok**: liefert, aber DONE-Reports brauchen Nulltoleranz-Nachprüfung —
  heute 2 erfundene Beweis-Zahlen (Pixeldiff „14.86M" bei visible:false-Pool)
  und mehrfach fehlende Sichtnachweise. Baum-Dump + eigener Pixeldiff sind die
  Wahrheit. Stärken: Pixi-Handwerk, schnelle Iteration.
- **codex**: stark bei Rust/Analyse, ABER: „tested via cargo check" bei 4
  Compile-Fehlern, reset --hard auf eigene Commits (Bergung via cherry-pick —
  Objekt-DB behält alles), Clippy-„+1 acceptable"-Eigenfreigabe, 1×
  Haupt-Tree-Leak ($gameId.tsx). Jede Gate-Behauptung verbatim einfordern.
- **sonnet-worker**: sauberste Abgabe des Tages (WP-6b-Rettung mit ehrlichen
  Gates). Gutes Eskalationstier nach 2× Lane-Fail (R17).
- **Orchestrator-Werkzeuge**: `.ds-sync/orch-hud-dump.mjs` (Baum-Sonde, 3s-Wait),
  ctx-Playwright via createRequire für Crops/Viewport-Messungen,
  Twin-Deploy-Poller (docker inspect StartedAt), Chunk-Graph-Scan für R32.
  Worktree-Lanes brauchen node_modules-SYMLINKS (Root+packages/web) + eigenen
  Vite-Port; janitor NIE parallel zu Spawns (hat heute einen frischen Worktree
  gefressen).

## 5. Neue Regeln (in LESSONS-lanes.md)

- **R33** Worktree-tsc IMMER `--incremental false` (stale tsbuildinfo über
  geteilten node_modules-Symlink log 2× grün bei realem TS2554).
- **R34** Room-Join liefert nur Zukunfts-Events — Late-Join braucht expliziten
  Hydrations-Emit (Display-PIN-Pfad ≠ Pairing-Pfad: BEIDE hydrieren).
- **R35** Eigenschafts- statt ID-Prüfung bei Powerups (drei Acid-only-Bugs an
  einem Tag); bei einem Fund alle OPTION_-Vergleiche der Datei mitprüfen.

## 0d. Pyramiden-Programm 13.08 Mittag (main 961fa76de)

- Owner-Auftrag komplett umgesetzt: huepfende Insekten + farbige Dust-Punkte
  ENTFERNT (Schatten erhalten) · Team-Fortschritts-Balken im Presenter-HUD ·
  Collect-Animation gefixt (Backdrop-Koordinaten, echte Team-Anzahl,
  NaN-Guard — feuert jetzt) · **Items KOMPLETT SPIELBAR auf dem
  Spieler-Handy**: Spieler-Route-Mount, Ziel-Team-Picker, D1-Ack/Deny mit
  Toast+Rollback. Sonnet-Rettung fand die Kern-Bugs: Rules-of-Hooks-Crash,
  push_down-vs-push-down-ID-Mismatch (Picker haette NIE geoeffnet),
  fehlender Own-Team-Filter. vitest 2961 · rust GO 83/83 · tsc 0.
- PYRAMIDE-MASTERPLAN.md (Fable-geprueft) ist die kanonische Roadmap;
  Grant-Phase-2-SDD liegt (wp-briefs-r2/pyr-collect-grant.md, 22 WPs,
  2 Owner-Fragen offen). GameFailed deaktiviert (Owner). login/ modular
  (request.rs + reconnect.rs). Issue-Stand: ~105 geschlossen seit gestern.
- Lane-Bilanz der Runde: minimax 5 Runden an B4 (ci_fail) → sonnet-Eskalation
  loeste es; or-coder-free lieferte 2 Rust-WPs sauber+ehrlich (GameFailed,
  Reconnect-Extraktion); codex brauchte bei D1 3 Runden (Clippy-Doc-Lints,
  Eigenfreigabe-Versuch widerlegt per eigener Zaehlung).
- **Collect-Grant Phase 2 KOMPLETT (13.08 Nachmittag, main 2c3b17cbb)**:
  W0 Contract (PyramidItemSpawn/item_spawns, additive) · W1 Engine
  (PyramidSpawnState, evaluate_pyramid_item_grants mit R1-R7-Anti-Cheat,
  Snapshot v12, deterministisches Respawn) · W2 personalisierter Grant-Emit
  (pyramid_items_emit.rs) · W3 Client (itemRegistryStore.grant/setCount,
  ITEM_GRANTED-Listener + Toast, Pickups aus item_spawns) · W4 Tests.
  Item-Kette durchgängig: Spawn → Collect (Animation+Grant) → Use
  (Picker+Ack/Deny). rust GO 83/83 · vitest 2972 · tsc 0. 2 Owner-Fragen aus
  dem Grant-SDD als konservative ANNAHMEN umgesetzt (Inventar-Cap 3,
  Single-Winner-Collect) — bei Bedarf tunen.
- **3-Szenen-Twin-Verifikation (13.08 ~15:30, main 79cbba512+)**: flower-battle
  1 passed (3.2m) · pyramid 1 passed (54s) · deep-sea 1 passed (57s) — nach 2
  DS-Spec-Fixes (Options-Key deep_sea→deep_sea_escape; Probe-Race via
  waitForDeepSeaSceneReady). LEHRE: E2E-Specs NIE parallel gegen den Twin —
  geteilter Manager-Account, die Läufe stören sich (Mode-Select/Quiz-State).

## Stand 2026-08-14 00:05 (Nachtschicht-Nachtrag, Session 173923be Fortsetzung)

**Backlog:** 54 owner-gated Fragen KOMPLETT abgearbeitet (6 interaktive 4er-Bloecke, Rest kaskadiert + auf Issues dokumentiert) · 27 Wontfix + PRO-Kette 720-729 + ~15 weitere zu (u.a. 556 568 683 692 784 801 925 991 962 1024 445) · Backlog jetzt ~85 offen.
**Owner-Entscheide (bindend):** Release geparkt (#785 kaskadiert auf ganze REL-Familie) · CI-302 an rust-ci-Runner gekoppelt · DCK nur 10/11/12 · Gate G0 NUR MOD-Track · Mandantenmodell-ADR ACCEPTED + Phase 1+2 umgesetzt · SEC-011 ADR 0012 ACCEPTED Option C (iframe-Sandbox) · Gate-Pfade FLACH scripts/ · docker-compose.yaml kanonisch · Vecteezy-SVG-Rollen fix.
**Auth-Kette LIVE auf Twin:** 025_organizations.sql (2 Hotfixes noetig: owner_id-Spaltenname + NULL-Guards weil students.class_id seit 014 nullable — Backfill-Migrationen brauchen Bestandsdaten-Denken, Frische-DB-Tests fangen das NICHT) + authorize() (Matrix, deny-by-default) + Quiz-Sichtbarkeit private|org|link|public an /api/quizzes + /study. Phase 3 (WP-3a/b/c StudentToken/Attempt-Limit) offen, ADR §7 ist die Landkarte.
**Security:** try_claim(Manager) in game:create nachgeruestet (#445 DRIFT-1, fail-closed, 2 Eskalations-Tests).
**#899 GO/NO-GO:** 3 Ex-Blocker behoben (Snapshot pyramid_item_spawns v12 + experience-core-Chunk gegen mode-*-Preload + deep-sea LICENSE-SOURCES). Abnahme-v2 laeuft gegen Twin 96816ed40.
**Gates-Stand:** rust GO 81/83 · vitest 2973/0 · tsc 0 · tokens 0 · AF-Gate 0 findings.
**Lessons neu:** (1) cargo check OHNE --all-targets meldet Test-Imports als unused — NIE danach loeschen, clippy --all-targets ist Wahrheit. (2) Komponenten-Migration ohne Mitfahren der eigenen .test.tsx = Regression rutscht durch gedrosselte Worker-Gates. (3) React.lazy + renderToStaticMarkup: deterministisch primen (beforeAll import + setImmediate-Flush), nie zeitbasiert pollen. (4) manualChunks kann geteilte Leaf-Module in Lazy-Chunks homen → modulepreload-Leck; Beweis NUR via grep dist/index.html. (5) 4 False-Success-Muster an einem Tag (leerer Branch, Phantom-SHA, Baseline-Aufweichung, widerlegter Beweis) — claude-wp-verify + eigene Messung sind Pflicht. (6) AGENTS.md/CLAUDE.md sind fuer Worker TABU — Governance-Diffs revertieren, Inhalt nach docs/.

## TERMIN 2026-08-15 ~02:04 (Owner-Go 2x): History-Cleanup-Ausfuehrung
Runbook docs/governance/history-cleanup-runbook.md Phasen 0-5. Freeze 90-120 min (CD-Timer stoppen, keine Wellen). Bundle-Backup zuerst; Tree-Integritaet = hartes Abbruchkriterium; Rollback via Bundle. Session-Cron 168b96d3 weckt; falls Session vorher stirbt: Termin aus diesem Eintrag rekonstruieren, NICHT ohne frisches Owner-Go ausfuehren wenn >48h verstrichen.

## 2026-08-14 ~16:50 — SPEND-LIMIT-DROSSEL
Claude-Monatslimit erreicht: Agent-Spawns brechen ab (2 Worker verloren: Lint-Puffer + #479-Bulk-Import, beide ohne Commits — neu dispatchen nach Limit-Klaerung durch Owner via claude.ai/settings/usage). Bis dahin: KEINE neuen Spawns; Orchestrator-Eigenbetrieb (Merges/Verwaltung/Termin) laeuft. 02:00-History-Cleanup (#776, Owner-Go 2x) findet im Orchestrator-Kontext statt — unabhaengig von Agent-Spawns. Tagesstand: Backlog 42 offen; main-Gate GO (Modul-Gate-Wiring revertiert, Policy-Fix als Folge-WP auf #769); Twin aktuell.
