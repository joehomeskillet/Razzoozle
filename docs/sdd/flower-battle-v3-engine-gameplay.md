# Blüten-Battle V3 — SDD: Engine & Gameplay

Quelle: Read-only Discovery-Flood 2026-08-04 (8 Sonnet-Agents, 7 Domänen + 1
Matrix-Agent, verifiziert gegen main-HEAD, keine Builds/Checkouts). Alle
Pfad-/Zeilenangaben stammen aus dieser Discovery-JSON — nichts hier ist
erfunden. Es existiert **keine echte V3-Spec-Datei im Repo** (kein §12-Dokument
unter `docs/`/`rust/`); das Zielbild unten ist aus den 34 dokumentierten Gaps
destilliert.

## Zielbild (kurz)

V3 hebt Blüten-Battle von "funktioniert" auf "produktionshart + erweiterbar":
DPR-gecapptes Rendering mit WebGL-Context-Loss-Recovery statt unlimitiertem
Backing-Store; RenderGroups + befüllter Event-Banner-Layer statt Einzel-Draws
und totem Anker-Container; ein typisierter `PendingItemVote`-Vertrag
(voteId/windowId/eligiblePlayerIds, Client-Acks, Snapshot-Persistenz) statt
untypisiertem `VoteState` ohne Recovery; typisiertes `offer_type` statt
Comma-String; ein tatsächlich gemounteter Mobile-HUD + Inventar-Drawer +
Initiator-Gating statt totem `FlowerBattlePlayerStatus`; und ein belegter
Freeze-Beweis für die presenter-toolbar statt impliziter Test-Coverage.

## Ist-Architektur pro Domäne (verifiziert 2026-08-04)

### 1. Renderer/Pixi-Init
- Zentrale Init: `attachGardenPixiApplication.ts` — `createDefaultApplication`
  (Z.113-129) ruft `app.init()` ohne `preference`/`powerPreference`; Resize
  läuft über eigenen `ResizeObserver` (Z.347-356) + `app.renderer.resize()`,
  nicht über Pixis `resizeTo`.
- `resolution` ist **ungecappt** (Z.182-188): `environment.devicePixelRatio || 1`.
  Kommentar bestätigt: ein früheres `Math.min(dpr,2)`-Cap wurde bewusst per
  WP3-Fix entfernt, um Presenter-Blur auf 3x-Displays zu beheben.
- `antialias` wird bei `prefersReducedMotion` abgeschaltet (Z.198); `autoDensity`
  hart `true` (Z.197), nicht konfigurierbar.
- Kein `webglcontextlost`/`webglcontextrestored`-Listener irgendwo im
  flower-battle-Ordner — nur Tab-Visibility via `document.visibilitychange`
  (Z.210-217, `app.ticker.stop()/start()`).
- Quality-Knob (`GardenRenderQuality` = high/medium/low/static,
  `garden-pixi.types.ts:15`) ist tief verdrahtet bis in
  Bird/Butterfly/Particle-Controller — **aber** `GardenBattleCanvasHost.tsx`
  (Z.424-444) spread't `attachOptionsRef.current` ohne `effectiveQuality`
  reinzumischen → `medium`/`low` wirkt de-facto nie, Szene bleibt bei `high`
  (`GardenScene.ts:360` Fallback).
- Kein `cacheAsTexture`/`cacheAsBitmap` im Repo; einzige Bake-Stelle
  `ButterflyTypeBake.ts` (Z.583-601) nutzt `renderer.generateTexture()` ohne
  explizite `resolution`. Keine Pixi-`Filter`-Nutzung irgendwo im Ordner.
- `resolveGardenRenderQuality()` (`GardenBattleCanvasHost.tsx:154-162`):
  `static` gewinnt immer, `high`+`prefersReducedMotion` → Downgrade `low`.

### 2. Asset-Pipeline
- Voller Asset-Root vorhanden: `optimized/{fixed,plants,atmosphere}`,
  `scripts/`, Manifeste (`garden-asset-manifest.json`,
  `texture-selection-manifest.json`) unter
  `packages/web/src/assets/experiences/flower-battle/`.
- Vogel-PNGs (`optimized/atmosphere/bird-distant-wings-{up,down}.png`,
  259×146 RGBA) **gemessen**: alle 4 Ecken beider Dateien = `(0,0,0,0)`
  vollständig transparent, `alpha.getbbox()` gut inset. **Kein
  Opake-Ecken-Defekt am aktuellen main-HEAD reproduzierbar.**
- `generate-manifest.mjs` (Z.24-49) deckt **nur** `optimized/fixed/*.svg`
  ab (15 Aliase, 26 Assets) — die 8 Atmosphäre-Assets, ~14 Fluent-Plant-Sets
  und alle Kenney-PNGs fehlen im Manifest-Tracking.
- `loadRasterTexture()` (`loadGardenSceneAssets.ts:475-501`) upscaled **jede**
  PNG mit `maxSide<512` pauschal 2x via Canvas — ohne Prüfung gegen
  vorhandene höher aufgelöste Quelle oder Ziel-Displaygröße. Betrifft ~15
  Assets (Bäume, Wolken, Zaun, Sonne, Vögel, Gras-Tufts), nicht nur Vögel.
- SVG-Rastergrößen-Policy (`targetRasterSize()`, Z.333-391) ist konsistent
  (Plant-Köpfe 512², Stämme/Töpfe 256×512, Bühnenstreifen bis 2048 maxSide)
  — kein Änderungsbedarf.

### 3. Scene-Graph/Komposition
- 13-Layer Z-Stack (`gardenLayers.ts` Z.32-59, `LAYER_LABELS`) plus 5 weitere
  Container = 18 total; Reihenfolge über generischen Array-Vergleich
  geschützt (`GardenScene.test.ts:97`, `LAYER_LABELS`), **kein** benannter
  Test für den historischen "Vordergrund verdeckt HUD"-Bug.
- Team-Plot-Anchors (`plotAnchors.ts:58-95`) sind reine Punkt-Koordinaten,
  keine Bounding-Box pro Plot.
- Team-Plot ist heute über **zwei getrennte Rendersysteme** verteilt: Pflanze
  in Pixi (`GardenScene.ts:502-587`, layer `flower-teams`), Name/Wachstum/
  Sonnenpunkte als reines DOM-Overlay (`PlantTeamCard.tsx` via
  `GardenTeamOverlay.tsx`, Screen-%-Projektion jeden Frame). Kein Inventar-
  oder Effekt-Slot pro Plot existiert (weder Pixi noch DOM).
- `layer-event-banner` existiert nur als **leerer Anker-Container**
  (`gardenLayers.ts:1061-1065`) — nie in `GardenScene.ts` befüllt; das
  tatsächliche Event-Banner läuft komplett über DOM
  (`FlowerEventBubble`, `StatusBanner`).
- `TeamPlantPlot.tsx` + `garden-team-slot-layout.ts` sind **toter Code**
  (0 produktive Imports außer `rendering/index.ts`-Reexport) — bekannter,
  bereits dokumentierter Bug ("misaligned the cards", Kommentar
  `GardenTeamOverlay.tsx:7-13`), durch `computePlotAnchors()` ersetzt.
- **0% RenderGroups**: `grep -rn RenderGroup` findet nur einen toten Fallback
  in `TeamPlantPlot.tsx:144`, nie erreicht.

### 4. Battle-Domain (Rust)
- 4 Powerups (`powerups/mod.rs`): fertilizer/sunbeam/umbrella_shield/
  acid_rain, `valid_option_sets` (L190-210: genau 3 Optionen, ≥1 positiv,
  ≤1 negativ), `is_option_available` (L176-188: umbrella⊥sunbeam,
  acid_rain braucht Ziel). Deterministischer Offer-Seed via FNV-1a+LCG
  (L90-139), reconnect-stabiler Registry-Cache (L295-318).
- Effekte (`effects.rs`): fertilizer +2 sofort (L15,209-217), sunbeam +1
  bei nächstem Growth (L17,292-296), acid_rain −1 konsumiert (L19,298-309),
  umbrella blockt 1 Negativ-Effekt (L21,300-369). Idempotent via
  `applied_offers`-Map (L74,201-203).
- Wire-Contract (`protocol/src/experience.rs`): `PowerupOffer{id,offer_type,
  expires_at}` (L217-222) — `offer_type` ist **Comma-Joined-String, kein
  typed enum** (Kommentar L213: "typed options array lands later").
- Vote-Vertrag heißt heute `VoteState` (`votes.rs:44-59`) — **kein**
  `voteId`, **kein** `windowId`, **kein** persistiertes
  `eligiblePlayerIds` (Eligibility wird live per `is_eligible_voter()` zum
  Vote-Zeitpunkt geprüft, nicht beim Öffnen eingefroren).
- SEC-01 playerToken-Gate vor jedem Vote (`powerup_vote.rs` L134,L257) —
  kein Änderungsbedarf.
- `max-one-active-offer-per-team` wird laut Kommentar erst "at game-state
  layer (WP #932+)" durchgesetzt — **kein sichtbares Enforcement** in den
  gesichteten Domänen-Dateien selbst.
- Wertung (`win_check.rs`): Das Spiel läuft bis zur letzten Frage. Mehrere
  Teams können die maximale Wachstumsstufe 10 erreichen. Im Finale und
  beim Beenden durch den Host nach gewerteten Runden gewinnt die höchste
  Wachstumsstufe, bei Gleichstand entscheiden die Quizpunkte. Sind auch
  diese gleich, teilen sich die Teams den Sieg.

### 5. Server/Recovery (Rust)
- 7 S2C + 2 C2S Event-Konstanten (`protocol/src/constants.rs:26-48`) —
  **keine ACK-Konstante** für die flower_battle-Familie (Vergleich:
  `player::ANSWER_ACK`).
- Erfolgspfade in `powerup_vote.rs` (L192-217, L339-364) loggen nur
  `debug!` — **kein Erfolgs-Ack** an den Client, nur `emit_denied` bei
  Fehler (L32-34).
- `flower_battle_emit.rs`: EIN globaler `u64`-Revision-Counter pro Game/
  Batch (L20-30), kein `eventSeq`/`BattleEvent`-Log — Snapshot-weites LWW,
  nicht pro-Event.
- Snapshot (`state/snapshot.rs` L164-172, `SNAPSHOT_VERSION=8`) persistiert
  6 Felder, aber **nicht** `flower_battle_votes` und
  `flower_battle_previous_attacker` — Restore-Pfad setzt beide hart auf
  `HashMap::new()` (L676-677). Ein Server-Restart mitten in einem offenen
  Vote-Fenster verliert alle Stimmen **kommentarlos**, und die
  Anti-Repeat-Target-Historie wird zurückgesetzt.
- Reconnect: Player bekommt nur eigenes Team (`session.rs:360-367`);
  Manager/Display bekommt Snapshot + Status ALLER Spieler
  (`status_emit.rs:592-652`) — laut Discovery vermutlich gewolltes
  Host-Privileg, aber ungeschrieben als Governance-Regel.

### 6. Mobile-UX (Player)
- `FlowerBattlePlayerStatus.tsx` (Team/Blüte/Sonne/Effekt-Chip-HUD)
  existiert und ist getestet, wird aber **in Produktion nie gerendert** —
  weder `pages/party/$gameId.tsx` noch `GameWrapper.tsx` importieren die
  Komponente (nur Store-Wiring, L3,82-84,179,189,240,391). Kommentar in
  `Answers.tsx:796-798` behauptet fälschlich, sie sei gemountet.
- `FlowerPowerupVote.tsx` (Offer→Vote) und `TargetTeamVote.tsx`
  (Ziel-Vote) sind produktiv gemountet und funktionsfähig (Radix-Dialog,
  server-authoritatives Timing, Exactly-once via `votedOfferIdRef`) — kein
  Änderungsbedarf.
- Gating in `$gameId.tsx` (L367-380): beide Dialoge rendern nur wenn
  `flowerBattleGameplay && flowerBattlePlayerStatus`, Status-Whitelist
  SHOW_QUESTION/SELECT_ANSWER/SHOW_RESULT/PAUSED/FINISHED.
- **Kein** Inventar-UI (0 Treffer für Inventory/Drawer), **kein**
  Initiator-Sonderpfad — jeder Spieler inkl. Auslöser sieht denselben
  Vote-Dialog (`filterVoteCandidates` schließt nur das eigene Team aus,
  `flower-battle.types.ts:118-121`).

### 7. Toolbar-Baseline + QA-Infra
- `GameWrapper.tsx` definiert 3 Toolbar-Varianten (flow mit Controls
  L307-459, flow-Fallback L461-532, overlay L534ff.) mit
  `data-toolbar-variant`-Attribut; Tests prüfen Anwesenheit/Varianten/
  Klassen-Substrings (`GameWrapper.test.tsx` L278,306,496-497,521-522,
  547-549,572) — **kein** dediziertes Freeze-/Baseline-Artefakt (0 Treffer
  für "freeze"/"baseline" im Repo).
- 16 DPR-Baseline-PNGs existieren (`visual-output/fb-hud3/`, 4 Viewports ×
  DPR 1-4) — fotografieren aber die `flower-battle-presenter-hud`-Fixture,
  **nicht** den GameWrapper-Toolbar-Subtree.
- `pnpm verify` = `tokens:gate && -r run types && oxlint && -r --if-present
  run test` (`package.json:13`) — deckt **weder** die FB-HUD-3
  Playwright-Visual-Spec **noch** die e2e/Stagehand-Suite **noch**
  `garden:manifest` ab (Letzteres ist nur `packages/web/package.json:13`,
  nicht im Root).

## Gap-Liste (V3-Soll vs. Ist)

| # | Domäne | Gap |
|---|---|---|
| G1 | Renderer | `resolution` ungecappt seit WP3-Fix — Cap-Wiedereinführung würde Presenter-Blur-Fix regressieren, braucht höheren Cap statt Revert |
| G2 | Renderer | Kein `preference`/`powerPreference` in `app.init()` |
| G3 | Renderer | `quality`-Forwarding Host→attach ist toter Pfad, `medium`/`low` wirkt nie |
| G4 | Renderer | Kein Context-Loss-Handling (`webglcontextlost`/`restored`) |
| G5 | Renderer | `generateTexture` in Butterfly-Bake ohne explizite `resolution` |
| G6 | Asset | Kein Audit-Script für PNG-Alpha/Ecken/Auflösung |
| G7 | Asset | `generate-manifest.mjs` deckt nur `optimized/fixed/*.svg` (15/vieles fehlt) |
| G8 | Asset | `loadRasterTexture` upscaled pauschal 2x ohne Source-/Ziel-Guard (~15 Assets betroffen) |
| G9 | Asset | Manifest zuletzt aus Worktree-Pfad generiert, nicht reproduzierbar von main |
| G10 | Scene | 0% RenderGroups im produktiven Code |
| G11 | Scene | Kein Team-Plot als visuelle Einheit (Beet+Pflanze+Name+Sonne+Inventar+Effekte in 1 Container) |
| G12 | Scene | `layer-event-banner` nie befüllt, Banner läuft komplett über DOM |
| G13 | Scene | Kein benannter Regressionstest für "HUD bleibt über Laub sichtbar" |
| G14 | Scene | `TeamPlantPlot.tsx`/`garden-team-slot-layout.ts` toter Code |
| G15 | Battle | Kein `PendingItemVote`-Vertrag (voteId/windowId/eligiblePlayerIds) |
| G16 | Battle | Kein Team-Inventar/Item-Limits — nur Sun-Point-Threshold→1-Offer |
| G17 | Battle | Kein `eventSeq`/`BattleEvent`-Log, nur 1 globaler Revision-Counter |
| G18 | Battle | `offer_type` Comma-String statt typed enum |
| G19 | Battle | `max-one-active-offer-per-team` ohne sichtbares Enforcement in Engine |
| G20 | Server | Kein Ack-Event für `submitPowerupVote`/`submitPowerupTargetVote` |
| G21 | Server | Kein `clientMessageId`, kein Dedup — Retry würde als neuer Vote gewertet |
| G22 | Server | `flower_battle_votes`/`previous_attacker` nicht im Snapshot persistiert |
| G23 | Server | Restore setzt Vote-Maps hart leer — offene Votes verloren nach Restart |
| G24 | Mobile | `FlowerBattlePlayerStatus` nie gemountet (Dead Code + irreführender Kommentar) |
| G25 | Mobile | Kein Inventar-Button/Drawer (§14) |
| G26 | Mobile | Kein Initiator-ohne-Popup-Gating |
| G27 | QA | Kein Freeze-Beweis für presenter-toolbar |
| G28 | QA | fb-hud3-PNGs — Versionierung/Git-Tracking ungeklärt |
| G29 | QA | `garden:manifest` + Visual-Spec nicht Teil von `verify`/CI |

## Verantwortungsmatrix

| Verantwortung | Datei | Change? | Lane |
|---|---|---|---|
| Pixi-Init (app.init) | `attachGardenPixiApplication.ts` | ja | renderer-assets |
| DPR/resolution capping | `attachGardenPixiApplication.ts` | ja | renderer-assets |
| WebGL/WebGPU preference+powerPreference | `attachGardenPixiApplication.ts` | ja | renderer-assets |
| Context-Loss Recovery | `attachGardenPixiApplication.ts` | ja | renderer-assets |
| ResizeObserver + manuelles resize | `attachGardenPixiApplication.ts` | nein | renderer-assets |
| Quality-Prop-Forwarding Host→attach | `GardenBattleCanvasHost.tsx` | ja | renderer-assets |
| Butterfly-Bake generateTexture-resolution | `ButterflyTypeBake.ts` | ja | renderer-assets |
| Bird-PNG Ecken-Regressionsschutz | `optimized/atmosphere/bird-distant-wings-up.png` | ja (Test, kein Asset-Fix — siehe Override a) | renderer-assets |
| Asset-Manifest-Abdeckung | `scripts/generate-manifest.mjs` | ja | renderer-assets |
| loadRasterTexture Upscale-Guard | `assets/loadGardenSceneAssets.ts` | ja | renderer-assets |
| SVG raster-size Policy | `assets/loadGardenSceneAssets.ts` | nein | renderer-assets |
| 13-Layer Z-Stack + Order-Test | `rendering/gardenLayers.ts` | nein | renderer-assets |
| RenderGroups auf Team-Plot-Layern | `rendering/GardenScene.ts` | ja | renderer-assets |
| Event-Banner-Layer befüllen | `rendering/GardenScene.ts` | ja | renderer-assets |
| Toter Code TeamPlantPlot/slot-layout | `rendering/TeamPlantPlot.tsx` | ja (entfernen) | renderer-assets |
| Named Test "HUD über Laub" | `rendering/__tests__/GardenScene.test.ts` | ja | qa-performance |
| 4 Powerups + Regeln | `powerups/mod.rs` | nein | battle-domain |
| max-one-offer Enforcement | `powerups/mod.rs` | ja | battle-domain |
| Effekt-Werte/Verbrauch | `effects.rs` | nein | battle-domain |
| VoteState→PendingItemVote-Vertrag | `votes.rs` | ja | battle-domain |
| clientMessageId Dedup | `votes.rs` | ja | battle-domain |
| offer_type typed statt String | `protocol/src/experience.rs` | ja | battle-domain |
| Wire-Contract PowerupOffer/Effect-Basis | `protocol/src/experience.rs` | nein | battle-domain |
| Win-Check/Victory idempotent | `win_check.rs` | nein | battle-domain |
| SEC-01 playerToken-Gate | `socket/player/powerup_vote.rs` | nein | server-recovery |
| Erfolgs-Ack für Votes | `socket/player/powerup_vote.rs` | ja | server-recovery |
| Ack-Event-Konstante | `protocol/src/constants.rs` | ja | server-recovery |
| Votes/previous_attacker im Snapshot | `state/snapshot.rs` | ja | server-recovery |
| Restore-Pfad Vote-Maps | `state/snapshot.rs` | ja | server-recovery |
| Player-Reconnect (eigenes Team) | `socket/player/session.rs` | nein | server-recovery |
| FlowerBattlePlayerStatus mounten | `pages/party/$gameId.tsx` | ja | mobile-ux |
| Irreführender Kommentar korrigieren | `states/Answers.tsx` | ja | mobile-ux |
| Initiator-ohne-Popup-Gating | `pages/party/$gameId.tsx` | ja | mobile-ux |
| FlowerPowerupVote Modal | `player/FlowerPowerupVote.tsx` | nein | mobile-ux |
| TargetTeamVote Modal | `player/TargetTeamVote.tsx` | nein | mobile-ux |
| Inventar-UI (§14, NEU) | `player/PowerupInventoryDrawer.tsx` (neu) | ja | mobile-ux |
| Toolbar Freeze-Beweis | `GameWrapper/GameWrapper.test.tsx` | ja | qa-performance |
| fb-hud3 PNG-Versionierung | `visual-output/fb-hud3/` | ja | qa-performance |
| garden:manifest in verify/CI | `package.json` | ja | qa-performance |
| verify-Gate-Komposition | `package.json` | nein | qa-performance |

## WP-Wellen-Plan

**Wave 0 — Contract-Freeze (additiv, nicht verdrahtet):**

| ID | Lane | Aufgabe | Dateien | Effort | Deps |
|---|---|---|---|---|---|
| WP-CONTRACT-01 | battle-domain | `PendingItemVote`-Vertrag (voteId/windowId/eligiblePlayerIds) einfrieren | `protocol/src/experience.rs` | S | — |
| WP-CONTRACT-02 | server-recovery | Ack-Konstanten + Payload (clientMessageId/accepted/revision) einfrieren | `protocol/src/constants.rs`, `protocol/src/experience.rs` | S | — |

**Wave 1 — Kern-Fixes:**

| ID | Lane | Aufgabe | Effort | Deps |
|---|---|---|---|---|
| WP-DPR-01 | renderer-assets | DPR-Cap setzen (z.B. `Math.min(dpr,3)`), WP3-Fix nicht regressieren | M | — |
| WP-QUALITY-01 | renderer-assets | `effectiveQuality` real in `attachOptions.quality` mischen | S | — |
| WP-BUTTERFLY-01 | renderer-assets | `generateTexture` mit expliziter `resolution` | S | — |
| WP-BIRDASSET-01 | renderer-assets | Audit-Skript + Test für Alpha-Ecken/Dimensionen (Regressionsschutz, kein Sprite-Fix) | S | — |
| WP-RASTERUPSCALE-01 | renderer-assets | `loadRasterTexture` gegen Ziel-/Manifest-Auflösung guarden | M | — |
| WP-VOTE-RENAME-01 | battle-domain | `VoteState` um voteId/windowId erweitern, `eligiblePlayerIds` beim Öffnen einfrieren | M | WP-CONTRACT-01 |
| WP-VOTE-PERSIST-01 | server-recovery | Votes + previous_attacker in Snapshot persistieren, `SNAPSHOT_VERSION` bumpen | M | WP-VOTE-RENAME-01 |
| WP-VOTE-ACK-01 | server-recovery | Erfolgs-Ack statt nur `debug!`-Log emitten | M | WP-CONTRACT-02 |

**Wave 2 — Ausbau:**

| ID | Lane | Aufgabe | Effort | Deps |
|---|---|---|---|---|
| WP-VOTE-DEDUP-01 | battle-domain | `clientMessageId` + serverseitiges Dedup | M | WP-CONTRACT-01, WP-VOTE-ACK-01 |
| WP-CONTEXTLOSS-01 | renderer-assets | `webglcontextlost`/`restored`-Recovery | M | WP-DPR-01 |
| WP-POWERPREF-01 | renderer-assets | `preference`/`powerPreference` konfigurierbar | S | WP-DPR-01, WP-CONTEXTLOSS-01 |
| WP-MANIFEST-01 | renderer-assets | `generate-manifest.mjs` auf atmosphere/plants/fixed-PNGs erweitern | M | — |
| WP-OFFERTYPE-01 | battle-domain | `offer_type` auf typed enum umstellen (Rust+TS-Bindings) | M | WP-CONTRACT-01 |
| WP-OFFERCAP-01 | battle-domain | `max-one-active-offer-per-team` explizit in Engine durchsetzen + Test | S | — |
| WP-HUD-MOUNT-01 | mobile-ux | `FlowerBattlePlayerStatus` mounten, Kommentar in `Answers.tsx` korrigieren | M | — |
| WP-INITIATOR-01 | mobile-ux | `isInitiator`-Flag, Vote-Modal für Auslöser unterdrücken | M | WP-HUD-MOUNT-01 |
| WP-HUDTEST-01 | qa-performance | Benannter Test "foreground-frame < presenter-hud < event-banner" | S | — |
| WP-TOOLBARFREEZE-01 | qa-performance | Baseline/Freeze-Test presenter-toolbar (Button-Reihenfolge+Anzahl je Variante) | M | — |
| WP-BASELINE-COMMIT-01 | qa-performance | fb-hud3-PNGs Git-Tracking klären | S | — |

**Wave 3 — Aufräumen/Erweitern:**

| ID | Lane | Aufgabe | Effort | Deps |
|---|---|---|---|---|
| WP-RENDERGROUP-01 | renderer-assets | `isRenderGroup:true` auf flower-teams/soil-plots + Perf-Test | M | WP-CONTEXTLOSS-01, WP-POWERPREF-01 |
| WP-EVENTBANNER-01 | renderer-assets | `layer-event-banner` befüllen, DOM-Banner migrieren/verdrahten | M | WP-RENDERGROUP-01 |
| WP-DEADCODE-01 | renderer-assets | `TeamPlantPlot.tsx`/`garden-team-slot-layout.ts` entfernen | S | — |
| WP-INVENTORY-UI-01 | mobile-ux | §14 Powerup-Inventar-Drawer (neu), an Sun-Point/Offer-Store anbinden | L | WP-HUD-MOUNT-01 |
| WP-VERIFY-GATE-01 | qa-performance | `garden:manifest`+FB-HUD-3-Spec als dokumentiertes separates CI-Gate | S | WP-MANIFEST-01 |

## Konfliktdateien (mehrere WPs schreiben hier)

Diese Dateien tauchen in mehr als einer WP/Welle auf — sequenziell planen,
nicht parallel gegen dieselbe Datei dispatchen:

- `packages/web/src/experiences/flower-battle/attachGardenPixiApplication.ts`
- `packages/web/src/experiences/flower-battle/rendering/GardenScene.ts`
- `packages/web/src/pages/party/$gameId.tsx`
- `rust/protocol/src/experience.rs`
- `rust/protocol/src/constants.rs`
- `rust/engine/src/flower_battle/votes.rs`
- `rust/server/src/socket/player/powerup_vote.rs`
- `rust/server/src/state/snapshot.rs`

## Standing-Overrides (2026-08-04, binden über die WP-Liste hinaus)

**(a) Vögel bleiben kubistisch.** Lead-Decision: die drei kubistischen
Vögel im Live-Screenshot sind **gewollter Look**, kein Bug. Die
Alpha-Ecken-Messung in ASSET-PIPELINE bestätigt zusätzlich, dass die
PNG-Ecken bereits transparent sind — es gibt also auch technisch keinen
Opake-Ecken-Defekt zu fixen. `WP-BIRDASSET-01` bleibt gültig als reiner
**Regressionsschutz** (Audit-Skript gegen künftigen Asset-Reimport), ist
aber **kein** Auftrag, die Vogel-Silhouette/-Form zu verändern.

**(b) Team-Plot-Visual-Uplift = User-P0.** Zusätzlich zu den oben gelisteten
WPs (die primär Plumbing/RenderGroups/Recovery betreffen) hat der User
priorisiert: Pflanzen, Blumentöpfe und Beet im Team-Plot sollen deutlich
aufgewertet werden. Dafür fehlt aktuell ein Design-Spec — Zielfläche ist
`packages/web/src/experiences/flower-battle/rendering/GardenScene.ts`
(`rebuildPlotsForCount`, layer `flower-teams`/`soil-plots`) und die
Plant-View-Assets (`optimized/plants/`). Dieser Uplift ist **nicht** durch
`WP-RENDERGROUP-01`/`WP-EVENTBANNER-01` abgedeckt — separate WP nach
Design-Spec, keine vorzeitige Asset-Arbeit ohne Spec.

**(c) Presenter-Toolbar ist eingefroren.** User hat den aktuellen Zustand
der presenter-toolbar (`GameWrapper.tsx`) per Screenshot am 2026-08-04
bestätigt. `WP-TOOLBARFREEZE-01` ist entsprechend **kein** Redesign-Auftrag,
sondern ausschließlich das Nachrüsten eines Freeze-**Beweises**
(Button-Reihenfolge+Anzahl-Snapshot je Variante) gegen den bestätigten
Ist-Zustand — siehe `docs/qa/flower-battle-v3-baseline.md` für die
Referenz.
