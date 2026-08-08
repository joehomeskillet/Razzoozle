# W1 — Ziel-Pakete der sechs Gebiete (grok-goals)

**Stand:** 2026-08-07 spät · Entstanden aus: Recon (read-only) → agy-Plan →
grok-Ausführbarkeits-Review → agy-Revision der UNCLEAR-Pakete. Die Pakete
unten sind die **revidierten** Fassungen.

Gilt zusammen mit: `grok-campaign.md` (Wellen, Endziel) ·
`grok-workhorse-handoff.md` §2 (eiserne Regeln) · `LESSONS-lanes.md` (R1–R17).
Start-Prompt: `START-grok.md`. grok arbeitet die Pakete VORWÄRTS ab, minimax
RÜCKWÄRTS; `dependsOn` respektieren; Offenheit prüfen wie im Start-Prompt.


---

## G-A · Pyramide visuell

**Ziel:** Pyramiden-Szene auf AAA-Indie-Niveau bringen durch GameFailed-Handling, Reduced-Motion-Quality-Polish und Atmosphären-Animation-Fixes.

**Definition of Done:**
- GameFailed-Zustand wird von PyramidScene visuell behandelt (nicht wortlos einfrieren)
- reducedMotion bei Torch/Glyph implementiert (Prinzip 9: reduziert, nicht tot)
- antialias-Logik bei Reduced-Motion dokumentiert oder korrigiert
- Alle vitest + shot-series.mjs Tests bestehen für jeden WP
- Keine hard-coded Hex-Farben, nur Token-Utilities in neuen Codes
- Drei WPs fertig gemacht, pyrfx-1 BLOCKIERT bis Owner-Entscheidung
- Worktrees genutzt, kein Leak in shared main
- Reports mit Verdict-Zeile über claude-wp-report abgelegt

### pyrfail-1 · Pyramid GameFailed Handler
**Branch** `feat/pyrfail-1-gamefailed-handler` · **Lane** orca-coder · Port 5341
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts` · `packages/web/src/experiences/pyramid/rendering/__tests__/PyramidScene.gameFailed.test.ts`

**Schritte:**
1. Verifizieren: Fragt den Tester, ob Game-Server jemals game_failed-Phase sendet (falls nein, WP überspringen)
2. Z.65 neben GAME_COMPLETE_PHASE ergänzen: const GAME_FAILED_PHASE = "game_failed"
3. Z.270-277 Muster verstehen: Edge-Detection für phase-Wechsel mit lastPhase-Vergleich
4. Z.277 nach game_complete-Block: game_failed-Handler implementieren (Phase erkennen, fireFeedback("game-error"), climberReaction.ts-Pattern nutzen)
5. reducedMotion beachten: Fehler-Visuals dürfen nicht ruckeln (Vorbild Z.250: if (!reducedMotion) dustPool.burst)
6. Test schreiben PyramidScene.gameFailed.test.ts: gameFailed-Phase → Fehler-Pose, reducedMotion-Variante testen
7. Screenshots mit shot-series.mjs: game_failed-Phase, Kletterer-Fehlerpose, kein Flicker bei reducedMotion

**Fallen:**
- game_failed könnte vom Live-Server nie gesendet werden — mit Tester klären, ob erreichbar
- climberReaction.ts API nachlesen — nicht neu erfinden, bestehendes Pose-Pattern nutzen
- reducedMotion-Übergänge müssen glatt sein — keine Sprünge bei Motion-Reduktion

**Gate:** `cd packages/web && CI=true ./node_modules/.bin/vitest run rendering/__tests__/PyramidScene.gameFailed.test.ts && CI=true ./node_modules/.bin/vitest run experiences/pyramid && CI=true ../node_modules/.bin/tsc --noEmit -p packages/web`

**Abnahme:** Game-Server sendet game_failed → Szene zeigt Fehler-Pose (≠ game_complete-Pose). shot-series.mjs: kein Bewegungsartefakt. reducedMotion-Screenshot: Fehler-Pose sichtbar, keine Ruckler. Test grün. Bild + Satz im Report.

### pyrmo-1 · Pyramid Reduced-Motion Quality Polish
**Branch** `fix/pyrmo-1-reducedmotion-quality` · **Lane** orca-coder · Port 5343
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/pyramid/attachPyramidPixiApplication.ts`

**Schritte:**
1. Z.285 verstehen: antialias: antialias && !prefersReducedMotion — warum wird antialias bei reducedMotion abgeschaltet?
2. Grep nach Kommentaren oder Commit-Message für Grund (Perf? Design? Legacy?)
3. Screenshot-Test durchführen: zwei Renders (normal vs. reducedMotion), antialias-Unterschied visuell vergleichen (Torch/Glyph/Felsen scharf?)
4. Fall A (gleich sehend): Kommentar bei Z.283-285 ergänzen: Grund dokumentieren, OK da CPU-Einsparung
5. Fall B (unterschiedlich): Z.285 ändern zu: antialias: antialias (reducedMotion betrifft nur Bewegung, nicht Schärfe)
6. CreatePyramidPixiOptions JSDoc (Z.151-186) aktualisieren mit Note zur antialias-Entscheidung
7. Tests in attachPyramidPixiApplication.test.ts: Renderer-Config bei prefersReducedMotion=true/false unterscheidet sich? (erwartet oder nicht)

**Fallen:**
- antialias kostet GPU-Speicher — alte Hardware könnte Performance-Drops bekommen
- reducedMotion-Definition variiert zwischen Browsern — nicht immer exakt definiert
- antialias ist Renderer-Feature, nicht Scene-Feature — Auswirkung auf Perf sollte gemessen sein

**Gate:** `cd packages/web && CI=true ./node_modules/.bin/vitest run __tests__/attachPyramidPixiApplication.test.ts && CI=true ../node_modules/.bin/tsc --noEmit -p packages/web && pnpm tokens:validate && pnpm tokens:hex-lint && git status`

**Abnahme:** Zwei Screenshots (normal + reducedMotion) im Report zeigen. Satz: Visuell [gleich/unterschiedlich], Entscheidung: [antialias-Flag beibehalten/geändert], Grund: [Performance/Qualität/Legacy]. Test grün. Code-Kommentar dokumentiert.

### pyrgl-1 · Pyramid Torch/Glyph Reduced-Motion Animation
**Branch** `fix/pyrgl-1-reduced-motion-animations` · **Lane** orca-coder · Port 5343
**dependsOn:** pyrmo-1
**Dateien:** `packages/web/src/experiences/pyramid/rendering/atmosphere/PyramidAtmosphereController.ts` · `packages/web/src/experiences/pyramid/rendering/__tests__/PyramidAtmosphereController.reducedMotion.test.ts`

**Schritte:**
1. Prüfen: git log main..feat/pyratm-2-inhabitants-fix -- atmosphere/PyramidAtmosphereController.ts — falls Output: BLOCKED melden, Orchestrator sequenziert
2. Z.77-141 Leaves-Controller Muster verstehen: reducedMotion → early-return im update, aber Elemente bleiben sichtbar
3. Torch-Pulse finden: TORCH_PULSE_HZ oder ähnlich in Datei greppen, Update-Pfad lokalisieren
4. Glyph-Pulse finden: GLYPH_PULSE_HZ oder ähnlich greppen, Update-Pfad lokalisieren
5. Für beide: reducedMotion-Check hinzufügen: if (reducedMotion) { statischen Endzustand setzen (z.B. Alpha=mittel), return }
6. Beispiel-Logik: torchGraphic.alpha = TORCH_PULSE_MIN + (TORCH_PULSE_MAX - TORCH_PULSE_MIN) * 0.5
7. Test-Datei PyramidAtmosphereController.reducedMotion.test.ts erstellen: alpha ändert sich normal, bleibt konstant bei reducedMotion
8. Visual-Check shot-series.mjs: normal vs. reducedMotion, Torch/Glyph sichtbar in beiden, Animation nur im normalen Fall

**Fallen:**
- Torch und Glyph könnten separate Update-Pfade haben — nicht annehmen, dass beide gleich zu fixen sind
- reducedMotion-Flag muss bei Konstruktion übergeben sein (schon vorhanden Z.67)
- Das Endzustand zeigen ist Pflicht (Design §7 Prinzip 9: reduziert, nicht tot)

**Gate:** `cd packages/web && CI=true ./node_modules/.bin/vitest run rendering/__tests__/PyramidAtmosphereController.reducedMotion.test.ts && CI=true ./node_modules/.bin/vitest run experiences/pyramid && CI=true ../node_modules/.bin/tsc --noEmit -p packages/web && pnpm tokens:validate && pnpm tokens:hex-lint && git status`

**Abnahme:** Tests grün (Torch/Glyph Update-Verhalten bei reducedMotion). Zwei Screenshots im Report: normal mit Animation, reducedMotion mit statischem Zustand, beide Elemente sichtbar. Satz: Torch-Pulse und Glyph-Pulse stoppen bei reducedMotion, zeigen statischen Endzustand (Design §7 Prinzip 9). Keine Bewegungsartefakte.


---

## G-B · Tiefsee visuell

**Ziel:** Beheben Sie 33 Type-Fehler auf main und drei kritische Visual-Bugs in der Tiefsee-Szene, damit die Szene AAA-Indie-Niveau erreicht.

**Definition of Done:**
- tsc -b --noEmit läuft grün durch (0 Fehler) nach allen Merges
- Deep-Sea-Preview: Sieg-Effekt zeigt 16+ leuchtende Motes mit Accent-Farbe bei quality=medium
- Reduced-Motion: TrenchLightRays statisch (kein Drift), TrenchPlankton sichtbar (nicht verschwindend)
- Atmosphere-Controller alle typ-clean (TrenchBubble, TrenchAtmosphere, TrenchKelp, trench-atmosphere.constants)

### ~~dstype-socket-1~~ — GESTRICHEN (Orchestrator)
Die Prämisse stimmt nicht: `tsc` ist auf main fehlerfrei, es gibt keinen
TS2305 für `DeepSeaPlayerStatus`. Der Wire-Typ existiert als ts-rs-Binding
(`rust/protocol/bindings/DeepSeaPlayerStatus.ts`) und wird von `player.ts` und
den Komponenten bereits benutzt. Eine handgepflegte Kopie in
`packages/common/.../socket.ts` wäre genau die Drift-Falle, gegen die der
Sprite-Hydration-Contract geschrieben wurde. Ob die Pyramiden-Handspiegelung
(`socket.ts:386`) auf das Binding umgestellt werden sollte, ist eine
Owner-/Architektur-Frage — siehe Owner-Fragen unten.

### dspal-pelagic-1 · Add pelagic color key to DeepSeaPalette interface and token mapping
**Branch** `fix/dspal-pelagic-1` · **Lane** orca-coder · Port 5349
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/deep-sea/rendering/deepSeaPalette.ts`

**Schritte:**
1. Öffnen Sie packages/web/src/experiences/deep-sea/rendering/deepSeaPalette.ts
2. Zeile 20-36: DeepSeaPalette Interface. Fügen Sie nach 'lightRay: number' das neue Feld ein: pelagic: number;
3. Zeile 39-54: DEEP_SEA_PALETTE_TOKENS Mapping. Fügen Sie nach 'lightRay' hinzu: pelagic: "--deep-sea-pelagic" as const,
4. Speichern Sie und lassen Sie tsc -b --noEmit prüfen (sollte noch Fehler wegen fehlender CSS-Token geben)
5. Die CSS-Variable '--deep-sea-pelagic' wird später durch den Tailwind-Theme-Build registriert (kein WP nötig, nur Typescript-Struktur jetzt)

**Fallen:**
- Alphabetische Ordnung in Interface und Mapping MUSS eingehalten werden (lightRay vor pelagic)
- CSS-Token wird noch nicht vom Browser erkannt, aber TypeScript-Check funktioniert danach
- palette.pelagic wird jetzt ein gültiger Type sein, auch wenn die Farbe noch undefined ist

**Gate:** `tsc -b --noEmit (wird noch --deep-sea-pelagic warn zeigen, ist aber structural ok)`

**Abnahme:** TypeScript: DeepSeaPalette.pelagic ist definiert als number-Feld. DeepSeaPalette Interface hat 15 Einträge (waterTop bis pelagic). Keine TS2339 'pelagic does not exist' Fehler mehr.

### dsfin-check-1 · Fix celebration effect: add medium quality tier and fix pelagic color reference
**Branch** `fix/dsfin-check-1` · **Lane** minimax-code · Port 5346
**dependsOn:** dspal-pelagic-1
**Dateien:** `packages/web/src/experiences/deep-sea/rendering/deepsea-celebration-effect.ts`

**Schritte:**
1. Öffnen Sie packages/web/src/experiences/deep-sea/rendering/deepsea-celebration-effect.ts
2. Zeile 16: Import ändern von 'import type { QualityCounts, AtmosphereQuality }' zu 'import type { QualityCounts } from "../../_core/atmosphere" und import type { TrenchRenderQuality } from "./atmosphere/trench-atmosphere.constants"'
3. Zeile 23: CELEBRATION_SPARKLE_COUNTS erweitern: { high: 20, medium: 16, low: 8, static: 0 }
4. Zeile 66: Funktions-Signature ändern von 'quality: AtmosphereQuality' zu 'quality: TrenchRenderQuality'
5. Zeile 68: palette.pelagic ist nun valid (nach dspal-pelagic-1)
6. tsc -b --noEmit sollte keine Fehler mehr zeigen

**Fallen:**
- KRITISCH: Vorher sicherstellen, dass dspal-pelagic-1 gemergt ist, sonst palette.pelagic Fehler
- TrenchRenderQuality hat 'medium' im Unterschied zu AtmosphereQuality
- CELEBRATION_SPARKLE_COUNTS MUSS alle 4 TrenchRenderQuality-Werte haben (high/medium/low/static)
- palette.pelagic wird die richtige Farbe sein (kein hardcodes Hex)

**Gate:** `tsc -b --noEmit`

**Abnahme:** Deep-Sea-Preview quality=medium mit Sieg-Effekt: ~16 leuchtende Funken-Motes in pelagic-Cyan sichtbar (nicht grau, nicht leer). tsc -b --noEmit zeigt 0 TS2339/TS2305 Fehler in dieser Datei.

### dsred-motion-1 · Fix prefers-reduced-motion: disable drift in LightRays, keep plankton visible but static
**Branch** `fix/dsred-motion-1` · **Lane** minimax-code · Port 5347
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/deep-sea/rendering/atmosphere/TrenchLightRaysController.ts` · `packages/web/src/experiences/deep-sea/rendering/atmosphere/TrenchPlanktonController.ts`

**Schritte:**
1. **TrenchLightRaysController.ts:**
2.   Zeile 98-101: update() Funktion. EARLY EXIT hinzufügen nach 'const dt = ...' Zeile:
3.     if (options.reducedMotion) { rays.forEach(r => { r.gfx.alpha = (LIGHT_RAY_ALPHA_MIN + LIGHT_RAY_ALPHA_MAX) / 2 }); return; }
4.   Damit werden Drift (Zeile 106-113) und Pulse-Animation (Zeile 116-124) komplett übersprungen bei reducedMotion
5. **TrenchPlanktonController.ts:**
6.   Zeile 70: gfx.visible Änderung: falsch → true (Plankton sollen von Anfang an sichtbar sein, nicht unsichtbar)
7.   Zeile 121: Ändern Sie 'if (destroyed || options.reducedMotion) return;' zu zwei separaten Checks:
8.     if (destroyed) return;
9.     if (options.reducedMotion) { if (particles.length > 0) particles[0].gfx.visible = true; return; }
10.   Dies macht eine statische Plankton-Subset sichtbar ohne Animation
11.   Testieren Sie mit: DevTools > Rendering > Emulate CSS media feature prefers-reduced-motion = reduce
12.   tsc -b --noEmit sollte fehlerfrei sein

**Fallen:**
- prefers-reduced-motion ist WCAG 2.1 Level AAA (Prinzip 2.3.3), nicht optional
- Early-return MUSS vor dem Drift-Update-Code (Zeile 106+) ausgeführt werden sonst Drift läuft trotzdem
- TrenchPlanktonController: visible=false auf false zu ändern (nicht auf true). Das ist das aktuelle Bug (Zeile 70)
- reducedMotion Test MUSS mit echter Emulation durchgeführt werden, nicht als Code-Assumption
- Plankton komplett unsichtbar machen (return ohne Subset anzeigen) ist falsches Pattern

**Gate:** `tsc -b --noEmit && manual test mit prefers-reduced-motion:reduce`

**Abnahme:** Deep-Sea-Preview mit reducedMotion=true (DevTools Emulation): TrenchLightRays statisch sichtbar (nur Alpha, kein Drift, kein Pulse), TrenchPlankton sichtbar (statisches Subset, keine Bewegung, keine Spawning). Keine Animationen erkennbar. tsc -b --noEmit: 0 Fehler.

### dstypes-chain-1 · Resolve remaining type-check errors in atmosphere controllers
**Branch** `fix/dstypes-chain-1` · **Lane** orca-coder · Port 5348
**dependsOn:** dstype-socket-1, dspal-pelagic-1, dsfin-check-1
**Dateien:** `packages/web/src/experiences/deep-sea/rendering/atmosphere/TrenchBubbleController.ts` · `packages/web/src/experiences/deep-sea/rendering/atmosphere/TrenchAtmosphereController.ts` · `packages/web/src/experiences/deep-sea/rendering/atmosphere/TrenchKelpController.ts` · `packages/web/src/experiences/deep-sea/rendering/atmosphere/trench-atmosphere.constants.ts`

**Schritte:**
1. Nach den vorherigen WP-Merges: tsc -b --noEmit ausführen. Verbleibende TS2305/TS2339-Fehler in den vier Dateien dokumentieren
2. Für jeden TS2305 (no exported member): Import-Pfade in socket.ts oder deepSeaPalette.ts überprüfen und korrigieren
3. Für jeden TS2339 (Property does not exist): Interface-Definitionen (DeepSeaPalette, TrenchRenderQuality) überprüfen oder fehlende Properties hinzufügen
4. TrenchBubbleController.ts: Überprüfen Sie DeepSeaPlayerStatus, TrenchRenderQuality, DeepSeaPalette Importe
5. TrenchAtmosphereController.ts: Wie oben
6. TrenchKelpController.ts: Wie oben
7. trench-atmosphere.constants.ts: Überprüfen Sie, dass alle QualityCounts-Typen TrenchRenderQuality-kompatibel sind (high/medium/low/static)
8. Nach allen Fixes: tsc -b --noEmit sollte grün (0 Fehler) sein

**Fallen:**
- Zirkuläre Importe vermeiden: atmosphere modules sollten nicht game-logic importieren
- Kaskaden-Fehler möglich: wenn ein Type/Interface in deepSeaPalette geändert wird, alle 4 Dateien durchprüfen
- Typen in constants.ts sind read-only und sollten nicht mutiert werden

**Gate:** `tsc -b --noEmit`

**Abnahme:** tsc -b --noEmit: 0 TS2305/TS2339/TS2694 Fehler. Alle vier Dateien kompilieren erfolgreich. Keine Type-Fehler mehr in der Deep-Sea-Atmosphäre-Gruppe.


---

## G-C · Referenz-Politur Blüten-Battle

**Ziel:** Der Blüten-Battle-Sieg ist unübersehbar durch Scale-Tween, Sparkle-Burst und optionale Verlierer-Reaktion

**Definition of Done:**
- Sieger-Moment ist durch Scale-Tween (1.0 → 1.15, 150ms ease-out) und Sparkle-Burst (8 Gold-Partikel bei low-Quality) deutlich erkennbar
- Verlierer-Pflanzen zeigen subtile Reaktion (scale 0.95, Sättigung ~40% reduziert)
- Nur EINE Flanke triggert die Feier pro game_complete-Phase-Wechsel (keine Retrigger auf Re-connect)
- Alle Gate-Tests laufen durch (pnpm verify)
- Preview-Abnahme mit Screenshot-Serie durchgeführt und akzeptiert

### pyrfx-2 · Sieger-Moment durch Scale-Tween und Sparkle-Burst sichtbar machen
**Branch** `feat/pyrfx-2-winner-celebration` · **Lane** grok-build · Port 3000
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/flower-battle/rendering/GardenScene.ts` · `packages/web/src/experiences/flower-battle/rendering/SkeletonPlantView.ts` · `packages/web/src/experiences/flower-battle/rendering/celebrationSparklePool.ts`

**Schritte:**
1. 1. Neue Datei celebrationSparklePool.ts anlegen: Port climberCelebrationEffect.ts vollständig (CELEBRATION_SPARKLE_COUNTS {high:20,low:8}, sparkleBurst-Logik, lightenColor-Utility). Anpassung: createCelebrationSparklePool() erwartet palette.gold (statt PyramidPalette, nutze die generische GardenPalette).
2. 2. SkeletonPlantView.ts: Public-Methode celebrateWin(sparklePool: CelebrationPool) hinzufügen. Diese tweent this.root.scale von aktueller zu 1.15 über 150ms mit ease-out Easing (nutze requestAnimationFrame mit Zeitstempel-basierten Progress, da Pixi kein natives Tween-Objekt hat).
3. 3. SkeletonPlantView.ts: Public-Methode reactToLoss(): void definieren als Stub (Implementation folgt in pyrfx-3).
4. 4. GardenScene.ts, Zeile 1105-1125 (Winner-Block): Ersetze plant.root.scale.set(isWinner ? 1.1 : 1.0) durch: if (isWinner) plant.celebrateWin(this.sparklePool); else plant.reactToLoss();
5. 5. GardenScene.ts, updateSnapshot(): Initialisiere this.sparklePool einmalig im createGardenScene-Funktionsrumpf mit createCelebrationSparklePool(layers.particles, palette, qualityTier).
6. 6. GardenScene.ts, Zeile 1105-1125: Phase-Detection konkretisieren: if (snapshot.phase === 'game_complete' && winnersChanged) { /* celebrate */ }. Nur auf Phase-Wechsel triggern, nicht jeden Frame.
7. 7. Edge-Trigger via lastWinnerTeamIds-Set sicherstellen: Vergleiche nextWinnerTeamIds mit lastWinnerTeamIds. Nur wenn sich die Menge ändert (size oder Inhalt), triggere die Celebration. Nach Celebration: lastWinnerTeamIds = nextWinnerTeamIds. Damit kein Retrigger bei Re-connect/Snapshot-Replay.

**Fallen:**
- Scale-Tween kann mit bestehenden Animationen in SkeletonPlantView konfliktieren (growth-animation, Zeilen 488-517). Prüfe, dass celebrateWin() keine parallelen Tweens on this.root.scale provoziert — animiere NUR scale in celebrateWin(), nicht in update().
- Sparkle-Pool braucht gültige Palette (palette.gold). climberCelebrationEffect.ts Zeile 79 lesen; Farb-Token nutzen, nie hardcoded Hex. GardenPalette hat gold-Feld? Wenn nicht, fallback auf palette.stem.
- Retrigger-Trap: lastWinnerTeamIds Set muss EXAKT Set-Vergleich durchführen (size + Inhalt). Zeilen 1107-1116 zeigen den Pattern; bestehende Logik beibehalten, nur den Scale.set() ersetzen.
- Sparkle-Burst-Quality konkretisieren: Bei 'low'-Quality = 8 Sparkles; 'high' = 20. Welche Quality ist im snapshot? Wahrscheinlich in GardenRenderQuality abgeleitet. Acceptance sagt 8, daher 'low' annehmen, aber im Code flexibel sein (quality-param durchreichen).
- Sparkle-Pool Bounds: parent-Container (layers.particles) ist bereits Teil des GardenScene-Layer-System. Keine zusätzliche Bounds-Prüfung nötig — Pixi-Culling funktioniert per Layer.

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && pnpm verify`

**Abnahme:** Preview http://localhost:3000/?scene=flower-battle&phase=game_complete&winners=team_1 (oder Snapshot mit state=complete). Screenshots via Playwright/shot-series.mjs: (t=0ms) Sieger scale 1.0, Sparkles unsichtbar; (t=75ms) scale ~1.075, erste Sparkles erscheinen; (t=150ms) scale 1.15 + 8 Gold-Sparkles vollständig sichtbar ringsum Pflanze; (t=250ms) Sparkles verblasst/unsichtbar. Verlierer-Pflanzen (scale 0.95, entsättigt) sichtbar. Kein Retrigger bei Re-connect: toggle phase=game_complete → snapshot-Vergleich zeigt keine doppelten Sparkle-Bursts.

### pyrfx-3 · Verlierer-Pflanzen durch Scale-Reduktion und Entsättigung unterscheidbar machen
**Branch** `feat/pyrfx-3-loser-reaction` · **Lane** minimax-code · Port 3000
**dependsOn:** pyrfx-2
**Dateien:** `packages/web/src/experiences/flower-battle/rendering/SkeletonPlantView.ts` · `packages/web/src/experiences/flower-battle/rendering/GardenScene.ts`

**Schritte:**
1. 1. SkeletonPlantView.ts, reactToLoss()-Methode implementieren: Setzt this.root.scale auf 0.95 sofort (kein Tween). Wende ColorMatrix-Filter mit Desaturation auf this.root an: neue Pixi.ColorMatrixFilter() mit adjustSaturation(0.4) (= Sättigung auf 40% reduzieren, nicht auf 0 = Grauheit).
2. 2. ColorMatrix-Filter im Constructor oder als Lazy-Init: const desatFilter = new ColorMatrix(); desatFilter.adjustSaturation(0.4); this.root.filters = [desatFilter]; (Nur für Verlierer setzen, nicht standardmäßig).
3. 3. GardenScene.ts Zeile 1122 (else-Fall des isWinner Blocks): plant.reactToLoss() aufrufen. Nur NACH phase === 'game_complete'-Prüfung, damit reactToLoss() nicht versehentlich in anderen Phasen aufgerufen wird.
4. 4. Performance-Bench durchführen: Starte `pnpm dev:web`, öffne Devtools (F12), wechsle zu Performance-Tab, fahre einen game_complete-Snapshot mit ColorMatrix-Filtern (6 Pflanzen × Desaturate). Miss FPS-Delta vor/nach ColorMatrix-Anwendung. Ziel: >= 55 FPS auf Mindestauflösung 1920x1080, >=45 FPS auf Mobile 375x812. Bench-Result dokumentieren.
5. 5. Sichtbarkeitskriterium prüfen (Screenshot-Serie): Auf 1920x1080: scale 1.15 vs 0.95 = 20% Differenz. Pflanze ~270px Höhe → ~54px visueller Delta (groß genug). Auf 375x812 (Mobile): Pflanze ~120px → ~24px Delta (immer noch erkennbar, aber subtil). Screenshot-Vergleich via Playwright oder shot-series.mjs zeigt: Sieger visuell ~15-20% größer als Verlierer.

**Fallen:**
- ColorMatrix-Filter kann GPU-Hit haben bei vielen Pflanzen. Bench-Result muss >=5% FPS-Delta zeigen. Wenn >10%, fallback auf scale-only (kein Filter). Aber Owner-Direktive sagt entsättigt, also nur als Fallback.
- Desaturate-Grad: 0.4 (= 40% Sättigung) ist die Schwelle. Zu hoch (z.B. 0.1) → zu grau/unspielbar. Zu niedrig (z.B. 0.7) → kaum sichtbar. Acceptance-Test muss zeigen, dass Verlierer immer noch farbig erkennbar sind, aber entsättigt.
- Scale 0.95 + Desaturate zusammen: Scale ist sofort (kein Tween), Desaturate auch sofort. Beide Effekte zeitgleich. Visuell sollte das 'Niederlage-Signal' in <50ms ankommen — Owner-Bericht bestätigen?
- Phase-Detection wie in pyrfx-2: reactToLoss() darf NICHT in anderen Phasen aufgerufen werden. if (snapshot.phase === 'game_complete') check MUSS stehen, sonst verlaufen Pflanzen beim Mitanspielen der Frage auch bei Phase 'answering'.
- Mobile-Sichtbarkeit: 24px Delta auf 375px ist grenzwertig. Eventuell scale 0.90 statt 0.95 erwägen (= 30% Delta), aber Owner hat scale 0.95 vorgeschlagen — im Acceptance-Test explizit Mobile-Screenshot machen und akzeptieren/ablehnen lassen.

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && pnpm verify`

**Abnahme:** Preview http://localhost:3000/?scene=flower-battle&phase=game_complete&winners=team_1 auf 1920x1080 UND 375x812 (Mobile). Screenshots zeigen: Sieger scale 1.15, normal farbig; Verlierer scale 0.95, entsättigt (~40% Grauanteil sichtbar, aber immer noch Farbe erkennbar). Kein Flicker/Lag bei game_complete-Wechsel. Performance-Bench: FPS-Delta <=10% acceptable, >=55 FPS @ 1920x1080. Performance-Report in `docs/superpowers/performance/pyrfx-3-bench-result.md` dokumentieren (Date, Device, FPS-Before/After, ColorMatrix-Overhead-µs). Mobile-Akzeptanz: Delta >= 20px visuell erkennbar, kein Schnee-Blind-Effekt.


---

## G-D · Spielmechanik sichtbar

**Ziel:** Pyramide und Tiefsea zeigen sichtbare Auswirkungen von Spieler-Entscheidungen (Confidence-Ergebnis, Finale-Ankündigung).

**Definition of Done:**
- pyrfx-1: Confidence-Ergebnis visuell in PyramidScene mit Kletterer-Reaktion
- hud-finale-1: Schlussrunden-Ansage im gemeinsamen HUD beider Szenen
- Beide WPs gemerged auf main, Tests grün (vitest, tsc, tokens:validate)
- Keine harten Hex, alle Design-Tokens aus theme-tokens und resolveThemeTokenColor
- Sichtprüfung bestätigt: alle Breakpoints (920/600/375px), z-index-Freiheit

### pyrfx-1 · Pyramide: Vertrauenswette-Ergebnis visuell anzeigen
**Branch** `feat/pyrfx-1-confidence-display` · **Lane** grok-build · Port 5351
**dependsOn:** conf-1
**Dateien:** `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts` · `packages/web/src/experiences/pyramid/rendering/confidenceResultDisplay.ts`

**Schritte:**
1. 1. PyramidSceneSnapshot (packages/web/src/experiences/pyramid/rendering/PyramidScene.ts, Z. 96–102): Erweitere Interface um optional finaleScoreMultiplier-Ready-Feld oder nutze direkt snapshot.teamSteps[i].confidenceResult (conf-1 fügt PyramidTeamState.confidenceResult: PyramidConfidenceOutcome hinzu)
2. 2. PyramidScene.ts updateSnapshot (Z. ~264): Bei confidenceResult-Präsenz auf Snapshot: prüfe auf Wert-Änderung pro teamId (Edge-Trigger, nicht per-Frame); wenn Delta != null, triggere confidenceResult-Moment
3. 3. confidenceResultDisplay.ts (neu): PixiJS Graphics-Modul (kein React). Export: createConfidenceResultDisplay(layer, palette, resolveColor). Rendert ephemeren Moment (Text '+50' / '-30', Farben aus resolveColor(token), 2s Fade-out), Position über Kletterer
4. 4. Kletterer-Reaktion: Bei confidenceResult Änderung nutze bestehenden ClimberReactionController (Z. 237–238 PyramidScene.ts) — erweitere oder triggere neue Reaktions-Tween (gsap.to), Kletterer ±1–2 Ebenen für 0.5s eased (gewinnen: oben, verlieren: unten), nach 3s zurück
5. 5. i18n: Schlüssel zur Modul-Nutzung vorbereiten. Text-Strings in packages/web/src/locales/{de,en}/experience_hud.json: confidence.win ('+%d Punkte'), confidence.lose ('-%d Punkte'), confidence.neutral ('Neutral'); oder in game.json unter game:confidence.* (Koordination mit Team)
6. 6. Farbauflösung: nutze resolveColor('--state-correct') für +Punkte (Grün), resolveColor('--rank-down') für -Punkte (Rot) — beide Tokens existieren in theme-tokens.ts. Kein Hard-Hex.
7. 7. Null-Guard: snapshot.teamSteps[i].confidenceResult kann undefined sein (pre-resolve) — optional chaining verwenden (team.confidenceResult?.delta).

**Fallen:**
- confidenceResult undefined bis conf-1 gemergt — Code graceful mit undefined/null
- Edge-Trigger muss sich merken lastTeamStates[teamId].confidenceResult um nur bei Wechsel zu feuern (nie permanent loop)
- gsap.to() muss auf Existenz der Kletterer-Referenz prüfen; slot null → skip
- Timing-Überlapp mit dsmech-2 Antwort-Feedback (beide können im gleichen Frame feuern) → z-index & Stagger-Delay prüfen, konfligierende Anims coordieren
- Score-Negativ möglich (delta < 0)? Ja, Owner-Design zeigt ±Szenarien. Code muss beide Richtungen graceful handhaben (Kletterer geht runter, nicht nur oben).
- Text-Rendering in PixiJS (nicht React) braucht BitmapText oder TextMetrics; wenn keine bitmap-fonts verfügbar, fallback zu Canvas-gerendertem Text oder procedurales Glyph-Placement.

**Gate:** `cd packages/web && vitest 'PyramidScene|confidenceResult' --run; tsc --noEmit packages/web/src/experiences/pyramid/rendering; pnpm tokens:validate`

**Abnahme:** Dev: pyramid-Modus + DevTools setzen snapshot.teamSteps[0].confidenceResult = {delta:50}; beobachte Nachricht 2s fade-out + Kletterer-Tween (oben); setzen delta:-30; beobachte Nachricht '-30' + Kletterer-Tween (unten); kein console-error; sichtbar auf 920/600/375px breakpoints; pnpm tokens:ai-audit clean (keine unmapped Tokens)

### hud-finale-1 · HUD: Schlussrunden-Ansage (beide Szenen)
**Branch** `feat/hud-finale-1-announcement` · **Lane** minimax-code · Port 5352
**dependsOn:** tens-1
**Dateien:** `packages/web/src/features/game/components/stage/GameHud.tsx` · `packages/web/src/features/game/components/states/Answers.tsx`

**Schritte:**
1. 1. Analyse Eingangsdaten: tens-1 fügt PyramidState.finaleScoreMultiplier: FinaleScoreMultiplier (optional) hinzu. isFinalRound ist nicht direkt vorhanden — muss abgeleitet werden: isFinalRound = typeof finaleScoreMultiplier !== 'undefined'. Dieser Check findet in Answers.tsx oder parent Status-Container statt.
2. 2. GameHud.tsx Prop erweitern: füge zu GameHudProps (Z. 5–13) neue Prop hinzu: isFinalRound?: boolean. Keine andere Änderung am Interface.
3. 3. GameHud.tsx Rendering: in return() (Z. 29–71), nach Timer/Answers/Submitted Slots ein neues Block für Finals-Badge. Bedingung: if (isFinalRound). Rendere: '<div className="...">🔥 FINALE</div>' oder mit i18n t('game:hud.finalRound').
4. 4. Style des Badges: Position top-center über Punktestand (fixed Overlay, kein Reflow). Plus Jakarta Sans 20px, Sage-Akzent (--state-correct grün) auf Papier-Crème BG (CSS-Var aus theme-tokens, z.B. background-color: var(--scaffold-bg)). Z-index >100 (über Spielfeld), <1000 (unter Modals). Animate mit Fade-in 0.3s (isFinalRound true), Fade-out 0.3s (false).
5. 5. i18n: Schlüssle zu game.json packages/web/src/locales/{de,en}/game.json hinzufügen. Vorschlag Keys: game:hud.finalRound. DE: 'Schlussrunde', EN: 'Final Round'. Wenn weitere Sprachen im scope: es/fr/it/zh ebenfalls. (Status quo: nur DE/EN).
6. 6. Answers.tsx Integration: Am Top der Komponente (nach destructure data, Z. ~50–80) den isFinalRound-Wert berechnen aus der Payload. Pattern: const isFinalRound = !!data.data?.finaleScoreMultiplier? oder ähnlich — der genaue Pfad hängt davon ab, wie Answers.tsx die experience-Daten bekommt (könnte über gameState-Store oder Prop sein).
7. 7. Answers.tsx GameHud-Call (Z. 808–817): neue Prop übergeben: <GameHud ... isFinalRound={isFinalRound} />. Alle anderen Props bleiben unverändert.
8. 8. Responsive: Font 20px skaliert auf allen Breakpoints (920/600/375px). Padding 16px, Touch-Target mind. 44px. Layout stabil, keine Reflow-Tics.

**Fallen:**
- isFinalRound undefined/false pre-resolve (before tens-1 gemergt) — Code graceful mit falsy default
- Datenfluss: woher kommt finaleScoreMultiplier zu Answers.tsx? Status-Store, Prop von parent, oder Payload-Destructure? Muss vor Step 6 geklärt werden. Kurz prüfen: usePlayerStore? useQuestionStore? oder neue Prop in Answers Props-Interface.
- z-index-Collision: GameHUD-Badges müssen über Spielfeld (z>100) liegen; aber unter Pause/Menu-Modals (z>1000). Stack prüfen vs. existing overlays (timer, answer-submitted pill).
- Timing-Loop: finaleScoreMultiplier hat mehrere Phasen in tens-1. Ansage nur bei Phase-Start (z.B. first round with multiplier), nicht permanent wiederholend.
- Locales: i18n keys müssen mit dem bestehenden game.json namespace koexistieren. Keys wie game:hud.finalRound müssen eindeutig sein, darf nicht mit timer/answers/submitted Keys kollidieren.
- Layout-Reflow: fixed Overlay nutzen, damit die Ansage nicht das Spielfeld oder Score-Reihe verkleinert. Positioning top-center, width auto, padding sym.

**Gate:** `cd packages/web && tsc --noEmit packages/web/src/features/game/components/stage/GameHud.tsx packages/web/src/features/game/components/states/Answers.tsx; vitest 'GameHud|Answers' --run; pnpm tokens:validate`

**Abnahme:** Dev: isFinalRound=true setzen (DevTools oder Payload-Inject); sehe Badge Top-Center 'Schlussrunde'; Fade-In/Out smooth 0.3s; alle 3 Breakpoints (920/600/375px) lesbar ohne Layout-Bruch; z-index frei (Badge unter Modals, über Spielfeld); tokens:ai-audit cleanpage (keine harten Hex im Badge); i18n Schlüssel vorhanden DE/EN.


---

## G-E · Qualitätsnetz

**Ziel:** Integrate visibility assertions and deterministic shot-series validation into E2E tests so visual regressions (undetected layer draws, unvalidated animations) cannot pass unnoticed.

**Definition of Done:**
- WP e2evis-1 (Visibility Assertions) merged to main
- WP e2eshot-1 (Shot-Series Runner) merged to main
- WP e2erun-1 (Runner Isolation) merged to main
- pnpm e2e runs all 8 specs without crash
- pnpm e2e:scenes:shots produces PNG sequences (60 total: 30 pyramid + 30 deep-sea)
- Manual slideshow: animations show expected transitions (climbers move, fish swim, transitions are smooth)

### e2evis-1 · Extend E2E Identity Probes with Visibility Assertions
**Branch** `feat/e2evis-1-visibility-probes` · **Lane** minimax-code · Port 3000
**dependsOn:** —
**Dateien:** `e2e/helpers/pyramid.ts` · `e2e/helpers/deep-sea.ts`

**Schritte:**
1. 1. In e2e/helpers/pyramid.ts, modify getPyramidE2EIdentity return type (lines 46–82): add two new fields to the existing return type. New fields: visibleElementCount: number (sum of layer children with alpha > 0.5), layerAlphas: Record<string, number> (map each PYRAMID_LAYER_LABELS entry to its current alpha value, 0.0–1.0). Keep existing { revision, teamIds, layerLabels } fields unchanged (additive change only).
2. 2. Implement new fields by querying the canvas probe API after getE2EIdentity() call. For visibleElementCount: iterate all scene layers, count children where sprite.alpha >= 0.5 (not just > 0, which catches ghost elements). For layerAlphas: extract alpha from each named layer. No breaking changes to contract.
3. 3. In e2e/helpers/deep-sea.ts, modify getDeepSeaE2EIdentity return type (lines 48–80): add ONLY the two visibility fields (visibleElementCount, layerAlphas) to the existing return type { layerLabels }. DO NOT add revision/teamIds — they do not exist in deep-sea and would break the contract. This is additive-only.
4. 4. In e2e/pyramid.spec.ts (around line 120–150 area where layer verification happens), add a new test case after verifyLayerStructure call: capture 'before' identity, simulate a quiz question answer (e.g. click an answer button), wait 500ms for answer animations, capture 'after' identity, then assert: expect(after.visibleElementCount).toBeGreaterThanOrEqual(before.visibleElementCount) (visibility can stay same or increase, but never decrease during gameplay).
5. 5. Repeat step 4 in e2e/deep-sea.spec.ts (add similar test after verifyLayerStructure, check that visibleElementCount changes during quiz flow).
6. 6. Run pnpm tsc --noEmit to verify TypeScript correctness on both helpers and test files.
7. 7. Run pnpm run verify to ensure tokens:gate, types, oxlint, and unit tests all pass.

**Fallen:**
- Alpha threshold: use alpha >= 0.5 for 'visible' classification. Alpha between 0.0–0.49 indicates ghost/fading elements and should not count.
- Layer-Label frozen contract: PYRAMID_LAYER_LABELS and TRENCH_LAYER_LABELS are immutable. Add visibleElementCount and layerAlphas only; never reorder or rename existing labels.
- Frame-to-frame variation: visibleElementCount may fluctuate by ±1 or ±2 during transitions (elements fade in/out). Use .toBeGreaterThanOrEqual() not strict equality in assertions to avoid false failures.
- Single screenshot misses transitions: the answeredCheckmark fade-in or other animations take 200–300ms. The shot-series runner (WP e2eshot-1) will provide full animation sequence for validation; this WP only validates that visibility changed, not the specific frames.
- Deep-Sea contract difference: deep-sea.ts currently has no revision or teamIds fields. Do not attempt to add them — only add visibleElementCount and layerAlphas. The two scenes have different probe structures by design.

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && pnpm tsc --noEmit e2e/helpers/pyramid.ts e2e/helpers/deep-sea.ts e2e/pyramid.spec.ts e2e/deep-sea.spec.ts && pnpm run verify`

**Abnahme:** ✓ getPyramidE2EIdentity() TypeScript type shows { revision, teamIds, layerLabels, visibleElementCount, layerAlphas } (git diff confirms new fields added, existing fields preserved)
✓ getDeepSeaE2EIdentity() TypeScript type shows { layerLabels, visibleElementCount, layerAlphas } (NO revision/teamIds fields)
✓ Both helpers pass TypeScript compilation without errors
✓ pyramid.spec.ts contains new visibility test with before/after capture and .toBeGreaterThanOrEqual() assertion (visible in git diff as new test block)
✓ deep-sea.spec.ts contains identical visibility test pattern (visible in git diff)
✓ Manual verification: http://localhost:3000/dev/pyramid-preview-main with ?pyramidE2EProbe=1 → open browser console, poll getE2EIdentity() returns visibleElementCount > 0 and layerAlphas object with ≥10 keys

### e2eshot-1 · Create Scenes Shot Series Runner Script
**Branch** `feat/e2eshot-1-scenes-shots` · **Lane** minimax-code · Port 3000
**dependsOn:** —
**Dateien:** `package.json` · `e2e/scripts/scenes-shot-series.mjs`

**Schritte:**
1. 1. In /nvmetank1/projects/Razzoozle/source/package.json (root), add new script entry at line 16 (right after 'e2e' script): 'e2e:scenes:shots': 'node e2e/scripts/scenes-shot-series.mjs' (use exact string, double-quoted). This allows running `pnpm e2e:scenes:shots` from the monorepo root.
2. 2. Create new file e2e/scripts/scenes-shot-series.mjs (using CommonJS/ES modules hybrid, ~120 LOC). Start with: #!/usr/bin/env node, import { chromium } from '@playwright/test', and async main() { ... } pattern.
3. 3. In main(): establish Playwright browser instance (headless:true), then create three screenshots directories: e2e/screenshots/scenes/pyramid (will hold pyramid-0000.png, pyramid-0001.png, ... pyramid-0029.png) and e2e/screenshots/scenes/deep-sea (deep-sea-0000.png ... deep-sea-0029.png). Use fs.mkdirSync(..., { recursive:true }).
4. 4. For each preview URL (only TWO: http://localhost:3000/dev/pyramid-preview-main?pyramidE2EProbe=1 and http://localhost:3000/dev/deep-sea-preview-main?deepSeaE2EProbe=1): open page via browser.newPage(), navigate to URL, wait for canvas to load (page.waitForSelector with 30s timeout), then capture 30 frames @ 100ms interval via page.screenshot({ fullPage:false }). Save each as e2e/screenshots/scenes/<scene>-<frame:04d>.png. Log progress to stdout after each frame.
5. 5. After all frames captured, write e2e/screenshots/scenes/MANIFEST.txt with: timestamp, list of URLs tested, frame counts per scene (should be 30 each), and total duration (should be ~6s for both scenes).
6. 6. Implement error handling: if port 3000 is not responding, retry up to 3 times with 2s delay between attempts, then exit(1) with clear error message 'Port 3000 not responding; ensure pnpm dev is running.' Add handler for page.on('error') to log but continue (transient page errors should not abort entire run).
7. 7. Compress PNG files after capture using node package 'pngquant' (if available, else skip gracefully): run 'pngquant --speed 1 --quality 50-70 <png>' to reduce from ~2MB per frame to ~300KB, saving ~1.8GB total.

**Fallen:**
- Preview servers must be running externally: this script assumes pnpm dev is running in a separate terminal and serving on port 3000. Document this in script output and add clear error if port is unreachable.
- Determinism: preview pages may auto-start animations. If no seed parameter is available, ensure the preview URLs themselves have deterministic starting state (check pyramid-preview-main.ts and deep-sea-preview-main.ts to confirm). If animations start instantly, first screenshot will miss initial frames — that's acceptable as long as subsequent frames capture the full motion.
- Frame rate timing: 30 frames @ 100ms = 3s per scene. Verify this is sufficient by manual run: if climber/fish animations last >3s, increase to 40 frames or decrease interval to 75ms. Document the chosen rate in MANIFEST.txt.
- PNG storage: 2 scenes × 30 frames × ~2MB (uncompressed) = 120MB. After pngquant: ~36MB. Ensure e2e/screenshots/scenes/ is git-ignored (check .gitignore) so snapshot PNG blobs don't bloat the repo.
- Diff-frames trap: single screenshot may show stable frame even if double-draw or layer-skip occurred in prior frame. Shot-series provides sequence to spot transitions; individual frames are inspection aids, not definitive truth.

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && pnpm exec prettier --check e2e/scripts/scenes-shot-series.mjs && pnpm tsc --noEmit e2e/scripts/scenes-shot-series.mjs && test -f e2e/scripts/scenes-shot-series.mjs && grep -q 'pyramid-preview-main' e2e/scripts/scenes-shot-series.mjs && grep -q 'deep-sea-preview-main' e2e/scripts/scenes-shot-series.mjs`

**Abnahme:** ✓ e2e/scripts/scenes-shot-series.mjs is created and passes prettier + tsc checks
✓ package.json has new script entry 'e2e:scenes:shots' with correct command (git diff shows line added)
✓ Manual run (with pnpm dev active): pnpm e2e:scenes:shots exits with code 0
✓ Manual run produces e2e/screenshots/scenes/pyramid/ directory with pyramid-0000.png through pyramid-0029.png (30 files, each ~2MB uncompressed or ~300KB compressed)
✓ Manual run produces e2e/screenshots/scenes/deep-sea/ directory with deep-sea-0000.png through deep-sea-0029.png (30 files)
✓ Manual run writes e2e/screenshots/scenes/MANIFEST.txt with timestamp and frame counts
✓ Slideshow inspection (convert -delay 10 -loop 0 pyramid-*.png pyramid-animation.gif && open it): climbers are visible and moving smoothly across frames

### e2erun-1 · Create Scenes E2E Test Runner with Visibility + Shot Series Validation
**Branch** `feat/e2erun-1-scenes-runner` · **Lane** minimax-code · Port 3000
**dependsOn:** e2evis-1, e2eshot-1
**Dateien:** `e2e/e2e-scenes-runner.spec.ts`

**Schritte:**
1. 1. Create new test file e2e/e2e-scenes-runner.spec.ts (~150 LOC). This spec file will be the 8th in the e2e/ directory (joining the existing 7: answer-flow.spec.ts, deep-sea.spec.ts, experience-display-content-free.spec.ts, flower-battle.spec.ts, pyramid.spec.ts, verify-525-unscored-types.spec.ts, verify-qei-13-inspector-flow.spec.ts).
2. 2. In e2e-scenes-runner.spec.ts, import Playwright and the E2E helpers: import { test, expect } from '@playwright/test', import { getPyramidE2EIdentity, verifyLayerStructure: verifyPyramidLayers } from './helpers/pyramid', import { getDeepSeaE2EIdentity, verifyLayerStructure: verifyDeepSeaLayers } from './helpers/deep-sea'.
3. 3. Create test.describe('Scenes E2E Runner with Visibility', () => { ... }) block. Inside: test('pyramid preview + visibility isolation', async ({ browser }) => { ... }) test case. Test logic: (a) create browser context, open page to http://localhost:3000/dev/pyramid-preview-main?pyramidE2EProbe=1, (b) call getPyramidE2EIdentity() and verify it has visibleElementCount > 0 and layerAlphas is an object, (c) verify layer count == 10 (exact), (d) simulate a quiz step by waiting 2s, (e) capture identity again and assert visibleElementCount has not decreased (same or increased is OK), (f) close context.
4. 4. Create second test case: test('deep-sea preview + visibility isolation', ...), mirroring step 3 but using getDeepSeaE2EIdentity(), verify layerAlphas has 9 entries (TRENCH_LAYER_LABELS), and call verifyDeepSeaLayers() for structure check.
5. 5. Add test.afterAll hook that checks if e2e/screenshots/scenes/MANIFEST.txt exists and is readable (indicates shot-series runner was executed). If found, log its contents to stdout. If not found, log a note: 'Shot-series runner has not been executed; run pnpm e2e:scenes:shots separately for frame validation.'
6. 6. Ensure test isolation: each test case creates its own browser context and closes it after (no context reuse between tests). This prevents state leakage.
7. 7. Run pnpm tsc --noEmit on this new file to verify TypeScript correctness.
8. 8. Run pnpm run verify to ensure all gates pass (tokens:gate, types, oxlint, unit tests).

**Fallen:**
- Headless environment considerations: If CI/CD runs this spec, ensure Playwright is configured for headless mode (it is, by default in playwright.config.ts). Port 3000 must be available; if the spec runs before pnpm dev starts, add a 10s retry loop in beforeAll hook to wait for port 3000 to become reachable.
- No statehand/canvas probe in CI: The .pyramidE2EProbe=1 and .deepSeaE2EProbe=1 query params enable the probe handles on canvas. If the preview pages don't export these handles, the test will fail with 'E2E probe not found' error. Verify that pyramid-preview-main.ts and deep-sea-preview-main.ts both attach __razzoozleE2EE and __razzoozleDeepSeaE2E handles when the query param is present.
- Frame-level timing: shot-series takes ~6s to run (3s per scene × 2). This runner spec is lightweight (~3s) and should run BEFORE or AFTER shot-series, not concurrently. playwright.config.ts has fullyParallel: false, so specs run sequentially — no race condition expected.
- MANIFEST.txt optional: The afterAll hook checking MANIFEST.txt is defensive; if shot-series hasn't been run, the spec will still pass (shot-series is a separate pnpm script, not a dependency of this test). Document that running pnpm e2e:scenes:shots separately is optional but recommended for full visual validation.

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && pnpm tsc --noEmit e2e/e2e-scenes-runner.spec.ts && pnpm run verify`

**Abnahme:** ✓ e2e/e2e-scenes-runner.spec.ts is created (new 8th spec file alongside the 7 existing .spec.ts files)
✓ File passes TypeScript compilation (pnpm tsc --noEmit succeeds)
✓ pnpm e2e loads all 8 spec files and reports '8 test files' in output (or equivalent)
✓ pnpm e2e runs both test cases (pyramid preview + deep-sea preview) without crashing
✓ Both test cases pass (expect visibleElementCount > 0 and layerAlphas object assertions succeed)
✓ Manual inspection: http://localhost:3000/dev/pyramid-preview-main?pyramidE2EProbe=1 → browser console → window.__razzoozleE2EE.getE2EIdentity() returns object with visibleElementCount field (not undefined)
✓ Manual run: pnpm e2e passes all 8 specs including the new e2e-scenes-runner.spec.ts


---

## G-F · Fluss-Härtung

**Ziel:** Ensure no device remains stuck on a waiting screen when joining or reconnecting during any game phase, especially game_complete

**Definition of Done:**
- Paired Display can reconnect and receive state backfill during game_complete phase
- Display scene finale effects (pyrfin-1 Krone, dsfin-1 Sparkles) visible on all Presenter routes
- E2E test verifies Display paired during game_complete reaches Podium without blank screen
- All three Presenter routes (Display, Manager, Satellite) show consistent choreography: scene finale → Podium

### disprecon-1 · Enable paired Display to reconnect and receive status backfill during game_complete
**Branch** `feat/disprecon-1-paired-display-auth` · **Lane** grok-build
**dependsOn:** —
**Dateien:** `rust/server/src/socket/manager/auth.rs` · `rust/server/src/socket/auth.rs` · `rust/server/src/socket/display.rs`

**Schritte:**
1. 1. In rust/server/src/socket/auth.rs (~line 35–60, is_satellite_authenticated): Verify the Socket struct or HandlerCtx has a field to store paired_room_id when DISPLAY.PAIR is received. If missing, add paired_room_id: Option<String> to the socket session state.
2. 2. In rust/server/src/socket/display.rs (~line 386–427, DISPLAY.PAIR handler): After successfully accepting the pairing, store the paired_room_id in the socket state (e.g., ctx.paired_room_id = Some(room_id.clone());).
3. 3. In rust/server/src/socket/manager/auth.rs, reconnect_auth_allowed (~line 53): Modify the boolean logic to also accept paired Display sockets. Change from `has_user || satellite_ok` to `has_user || satellite_ok || has_paired_room_id`. Add a new parameter to the function.
4. 4. In register_reconnect (~line 74–96): Extract paired_room_id from ctx and pass it to reconnect_auth_allowed. Verify the paired_room_id matches the game_id from the reconnect payload before authorizing.
5. 5. Run `cd rust && cargo test --lib socket::manager::auth --lib socket::auth` to verify the auth logic passes with paired Display.
6. 6. Run `cd rust && cargo build` to ensure no compilation errors.

**Fallen:**
- Socket state must persist paired_room_id across the socket lifecycle; if the Socket is dropped and recreated, the pairing reference will be lost (test this explicitly)
- The pairing code from /display must map to a room_id on the server; ensure the lookup is exact (no case sensitivity issues, no stale room references)
- Client side (web/src/pages/display/play.tsx ~95–106): Currently has no listener for manager:unauthorized event; reconnect failure is silent. After this WP succeeds, verify that the client receives SUCCESS_RECONNECT (not UNAUTHORIZED) and handles it correctly; if client still doesn't listen, no backfill will reach the UI
- Satellite token and paired room should be independent auth paths; verify that adding paired_room_id doesn't accidentally let unpaired sockets through

**Gate:** `cd rust && cargo test --lib socket::manager::auth --lib socket::auth --lib socket::display; cd rust && cargo build`

**Abnahme:** Unit test `test_paired_display_reconnect_succeeds`: Socket with paired_room_id matching game_id → reconnect_auth_allowed returns true. Unit test `test_paired_display_reconnect_wrong_room`: Socket with paired_room_id not matching game_id → reconnect_auth_allowed returns false. E2E scenario: Start a game, connect Display via DISPLAY.PAIR during phase='game_in_progress' or phase='game_complete', Display sends MANAGER.RECONNECT, server responds with SUCCESS_RECONNECT (not UNAUTHORIZED), Display receives status backfill and navigates to correct screen (Podium if game_complete, or in-game if still playing). Assertion: no 'unauthorized' warning in server logs, no blank/waiting screen on Display client.

### disppod-2 · Finale-Fenster: Szene zeigt ihren Schluss, DANN Podium
**Branch** `fix/disppod-2-finale-hold` · **Lane** grok-build · Port 5356
**dependsOn:** — (die W2-Durchspiel-Specs prüfen es später e2e)
**Dateien:** `packages/web/src/pages/display/play.tsx` (+ zugehöriger Test)

**Der echte Befund (vom Orchestrator verifiziert):** `play.tsx:129-133` rendert

```tsx
{experienceTransition && experienceTransition.phase !== "game_complete" ? (
  <ExperienceDisplay data={experienceTransition} />
) : (
  CurrentComponent && <CurrentComponent data={status.data as never} />
)}
```

Beim Wechsel auf `game_complete` wird die Szene **im selben Frame** demontiert,
in dem Krönung (pyrfin-1) und Zieleinlauf (dsfin-1) feuern — die heute gebauten
Finali sind auf dem Display nie zu sehen. Der Podium-Vorrang (f5233d2b4) war
richtig gegen das Kleben der Szene, ist aber zu abrupt.

**Schritte:**
1. Flanken-Erkennung einbauen: vorherige Phase in einem `useRef` halten. Nur
   wenn die Phase VON etwas anderem AUF `game_complete` wechselt UND vorher
   eine Szene lief, startet ein Finale-Fenster:
   `const FINALE_HOLD_MS = 5000` (benannte Konstante, Begründung im Kommentar:
   Krönung/Zieleinlauf brauchen ~2-3 s, plus Ausklang).
2. Während des Fensters weiter `<ExperienceDisplay>` rendern, danach die
   bestehende Podium-Logik unverändert.
3. **Kalt-Mount-Regel:** pairt ein Display, wenn `game_complete` schon aktiv
   ist (Reconnect/Late-Join), gibt es keine Flanke → KEIN Fenster, sofort
   Podium. Sonst hängt ein reconnectendes Display 5 s in einer Szene, deren
   Finale es nie gesehen hat.
4. Timer im Cleanup räumen (unmount während des Fensters darf keinen
   setState-nach-unmount-Fehler werfen).
5. Test (vitest, fake timers) in `src/pages/display/`: (a) Flanke → Szene
   bleibt 5 s, dann Podium; (b) Kalt-Mount in game_complete → sofort Podium;
   (c) unmount im Fenster → kein Fehler.

**Fallen:**
- `play.tsx` trägt zwei heutige kritische Fixes (Warte-Gate `!status &&
  !experienceTransition`, Podium-Vorrang) — beide müssen unangetastet
  weiterfunktionieren; die bestehenden Tests dazu vorher lesen.
- Kein `Date.now()` in Render-Logik — `setTimeout` + State genügt.
- Betrifft alle drei Modi; Blüten-Battle hat sein eigenes Sieg-Rendering in
  der Szene — das Fenster gilt dort genauso.

**Gate:** `cd packages/web && CI=true ./node_modules/.bin/vitest run src/pages/display && cd ../.. && CI=true pnpm exec tsc --noEmit -p packages/web`

**Abnahme:** Tests (a)-(c) grün. Sichtprüfung: da die Preview-Harnesses kein
Display-Routing haben, gilt hier der Test als primärer Beleg; der visuelle
Beweis kommt aus WP-E1/E2 (Durchspiel-Specs: Assertion „Finale sichtbar,
DANACH Podium"). Im Report explizit machen, dass die Kette
Szenen-Finale → 5 s → Podium in den Fake-Timer-Tests nachgewiesen ist.


---

## Offene Owner-Fragen (nicht planen, nur entscheiden lassen)

> **Orchestrator-Nachtrag:** Zwei Fragen oben haben sich erledigt bzw. verschärft:
> `disppod` ist kein offener Punkt mehr, sondern als disppod-2 geplant (Finale-Fenster 5 s —
> falls dir eine andere Dauer vorschwebt, sag es). NEU dazu: soll die Pyramiden-Handspiegelung
> `PyramidPlayerStatus` in `packages/common/.../socket.ts:386` auf das ts-rs-Binding umgestellt
> werden (eine Wahrheit statt zwei)? Kein Bug heute, aber eine Drift-Falle.

- Aufholmechanik (§7.3): Richtungsentscheidung steht weiter aus — ohne Spannungserhalt ist die zweite Spielhälfte entschieden; nur führen, nicht geplant (Vorgabe eingehalten).
- GameFailed: Kann die Pyramide den Wire-Zustand game_failed überhaupt erreichen, und wenn ja — soll die Szene ihn visuell behandeln (heute: wortloses Einfrieren)?
- Vendor-Figur-Assets (figur_*): endgültig ausbauen (Loader + Durchreich-Plumbing entfernen, spart Ladezeit) oder als Option für ein späteres Sprite-Upgrade der Kletterer behalten?
- Finale-Aufbau-Signal für WP-G7: Protokoll um eine echte Letzte-Runde-Ankündigung erweitern oder Client-Ableitung aus LevelComplete/Fragen-Restzahl akzeptieren? Betrifft die agy-Planung von pyrbuild-1.
- Aufholmechanik (Direktion §7.3): weiterhin offene Owner-Entscheidung — der Führende steht in der Tiefsee per Definition bei progress=1.0 und bewegt sich nie; ohne irgendeinen Spannungserhalt ist die zweite Spielhälfte entschieden. Nicht geplant, nur geführt.
- Finale-Aufbau Tiefsee (Direktion §5): Es gibt kein Wire-Signal für 'letzte Runde' (ExperiencePhase hat kein final_round). Soll dafür eine Protokolländerung kommen (neue Phase oder round/totalRounds im Envelope — kollidiert potenziell mit Lane tens-1, die in rust/engine scoring.rs + state/ arbeitet), oder reicht eine Client-Heuristik? Betrifft Pyramide (WP-G7) und Tiefsee gleichermaßen — eine Entscheidung für beide.
- main ist im echten Type-Gate rot (33 Fehler, tsc -b): Sofort-Fix-Welle vor allen weiteren Feature-WPs? Und soll das Handoff-Gate-Kommando auf `tsc -b --noEmit` korrigiert werden, damit Worker nicht weiter gegen ein Null-Gate 'grün' melden?
- Umfang des Sieger-Moments der Referenzszene: reicht Pixi-seitige Feier an der Pflanze (Sparkle-Burst nach Pyramiden-/Tiefsee-Muster + animierter Scale-Tween + Leuchtakzent gegen die Finale-Nacht), oder soll zusaetzlich eine DOM/HUD-Sieger-Anzeige mit Teamnamen entstehen (das generische Podium wird auf dem Display bewusst nicht gezeigt)?
- Verwaistes teamFlowerFactory-System (Winner-Face mit Gold-Krone, Halo-Layer, TeamPlantPlot — vollstaendig gebaut, nie in Produktion gerendert): in den SkeletonPlantView-Produktionspfad ueberfuehren, oder streichen und den Sieg-Look neu direkt an SkeletonPlantView bauen?
- Sollen Verlierer eine sichtbare Reaktion bekommen (Haengenlassen/Entsaettigen), oder bleibt das Schlussbild bewusst neutral ausser dem Sieger?
- Reconnect-Sichtbarkeit des Siegers erfordert eine Protokoll-/Server-Aenderung (Winner-Feld ins Experience-Envelope ODER Display-seitiges SNAPSHOT-Listening): Rust-seitig liegt das nahe an den laufenden Lanes conf-1/tens-1 — Prioritaet und Reihenfolge (dependsOn) bitte festlegen.
- Aufholmechanik (§7.3) bleibt wie angewiesen offene Owner-Entscheidung — nicht geplant, nur weitergefuehrt.
- Aufholmechanik (§7.3): Soll es überhaupt eine geben — und wenn ja, welche Richtung: keine (Quiz bleibt Quiz), nur der bereits entschiedene Finale-Doppler (tens-1), oder eine aktive Mechanik (z.B. Bonus für Zurückliegende, Angriffe bevorzugt gegen den Führenden)? tens-1 verschiebt die Rechnung bereits: zwei doppelt zählende Schlussrunden lassen einen 1-Runden-Rückstand theoretisch aufholbar werden.
- Confidence-Wette (conf-1): WANN darf gewettet werden? Der Branch widerspricht sich — Server akzeptiert nur NACH der Auflösung (ShowResult), das Player-UI bietet die Wette aber schon direkt nach dem Antworten an (vor der Auflösung). Vor der Auflösung = echtes Risiko auf die eigene Antwort; nach der Auflösung = Wette auf die Teamquote der nächsten Projektion. Das ist eine Spielgefühl-Entscheidung, kein reiner Bugfix.
- Sichtbarer Absturz an der Pyramide: conf-1 erlaubt negatives delta (verlorene Wette = Stufe runter) und bricht damit die bisher garantierte 'Score kann nie fallen'-Zusage des Protokolls. Gewollt? Wenn ja, braucht der Kletterer eine Abstiegs-Animation (heute: Teleport nach unten) und die Protokoll-Doc eine Vertragsänderung.
- Tiefsee-Entscheidungstiefe: Die Tiefsee hat nach conf-1 weiterhin null Entscheidungen ausser der Antwort (Confidence ist pyramidgebunden). Soll die Tiefsee eine eigene Mechanik bekommen (eigene Protokoll-Erweiterung nötig), die Confidence-Wette generalisiert werden, oder bleibt sie bewusst das entscheidungsfreie Renn-Spektakel?
- Finale-Doppler auch für Blüten-Battle? tens-1 aktiviert die Verdopplung nur für Pyramide und Tiefsee ('every mode that opts in — currently Pyramid, DeepSea'); Blüten-Battle nutzt dieselbe Finale-Erkennung bislang nur für die Nacht-Dramaturgie, nicht fürs Scoring.
- Soll die visuelle Abnahme automatisiert werden (Pixel-Baseline/golden screenshots mit Toleranz gegen die drei Preview-Seiten, erfordert deterministische Seeds/Zeit-Freeze in den Szenen), oder bleibt §8.0 bewusst ein menschlicher Blick und das Werkzeug liefert nur reproduzierbar die Bilder (Drei-Szenen-Shot-Runner ohne Diff)?
- Sollen die drei Szenen-e2e-Specs in die Gitea-CI verdrahtet werden — das erfordert extern laufende Twins, Postgres und E2E_PW als CI-Infrastruktur — oder bleiben sie ein manuelles Vor-Merge-Gate mit eigenem Runner-Eintrag (z.B. pnpm e2e:scenes)?
- Spielende-Choreographie: Was soll jede Presenter-Fläche am game_complete zeigen — Szenen-Finale (pyrfin-1-Krone / dsfin-1-Sparkles / Blüten-Sieger), Podium, oder Sequenz Finale→Podium mit welcher Dauer? Aktuell divergieren die drei Routen: /display/play springt (wenn überhaupt möglich) sofort aufs Podium bzw. wird blank, Manager- und Satellite-Route zeigen das Szenen-Finale endlos und nie ein Podium.
- Soll ein per Pairing-Code verbundener Display-Socket als autorisiert für den manager:reconnect-Backfill gelten (Pairing-basiertes Vertrauen), oder soll alternativ DISPLAY.PAIR selbst den aktuellen Zustand (Status/Transition) replizieren? Ohne eines von beidem bleibt ein Display, das während game_complete oder einer Broadcast-Pause pairt, dauerhaft leer — das betrifft auch die WP-877-Sicherheitslinie (roher Status auf dem Display-Wire).
- Handy-HUD Pyramide/Tiefsee: Soll er wie beim Blüten-Battle auf Gameplay-Phasen begrenzt werden (nicht in Lobby/über dem Podium), und soll eine Live-Update-Lane pro Frage kommen — oder ist Reconnect-only-Hydration bewusst so gewollt (dann ist der eingefrorene Stand nach Reconnect in Kauf genommen)?
- Aufholmechanik (Direction §7.3): bleibt wie angewiesen ungeplant — Entscheidung liegt beim Owner; hier nur als offener Punkt geführt.
