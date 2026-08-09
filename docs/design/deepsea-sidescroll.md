# Tiefsee Side-Scrolling — Analyse, Design, WP-Zuschnitt

Issues: #1352 (Side-Scrolling-Map + Kamera), #1353 (Präsentator-Zeit doppelt).
Autor: Fable-5-Fork, 2026-08-09. Status: Design zur Abnahme, WPs dispatch-fertig.

## 1. IST-Befund (alle Anker nachgeschlagen, R18)

Die Tiefsee ist heute **ein einziger statischer Bildschirm**, kein Level:

- `packages/web/src/experiences/deep-sea/rendering/trenchLayers.ts:25-26` —
  `TRENCH_LOGICAL_WIDTH = 1920`, `TRENCH_LOGICAL_HEIGHT = 1080`. Jede
  Layer-Builder-Funktion (`buildWaterGradientLayer:114`,
  `buildLightRaysLayer:172`, `buildFarRockLayer:426`, `buildBioDecorLayer:638`
  …) zeichnet genau EINMAL auf diese feste Breite.
- `packages/web/src/experiences/deep-sea/rendering/fishLane.ts:30-36` — das
  ganze Rennen wird in eine Bildbreite gepresst:
  `RACE_X_MIN = 160`, `RACE_X_MAX = 1760`,
  `raceXForProgress(p) = 160 + p·1600`. Bei 12–17 Fragen rückt ein Fisch pro
  Frage nur ~94–133 logische Pixel vor — darum wirkt die Szene tot.
- `packages/web/src/experiences/deep-sea/rendering/TrenchScene.ts:259` —
  `targetX = raceXForProgress(player.progress)`; `progress` ist normalisiert
  0..1 (Wire liefert zusätzlich `proportionalStep` für Zwischenwerte, bereits
  gemergt). Glide/Boost der Fische macht `FishReactionController`
  (`fishSlot.ts:77`, `syncFishTransform:690`).
- **Kamera existiert nicht.** `attachTrenchPixiApplication.ts:59-67` setzt nur
  Letterbox-Offsets (`scene.root.position.set(letterbox.offsetX, offsetY)`),
  `TrenchScene.ts:174` dito. Kein Container wird je horizontal verschoben.
- Muster in Nachbar-Szenen: keine Szene scrollt. Parallax-ähnliche Tiefe gibt
  es nur als statische Ebenen (`buildJungleLayers.ts` Pyramide). Wir bauen das
  erste Scroll-System des Projekts — deshalb als eigene, reine Logik-Module.

Wire-Check (bevorzugte Lösung bestätigt): Der Fragen-Fortschritt liefert heute
schon alles, was die Kamera braucht (`progress` + `proportionalStep` +
`ExperiencePhase` im `game:experience`-Envelope). **Keine Wire-Änderung nötig.**

Referenzen des Owners gesichtet (AlexandreArcil/mario-rust — Bevy;
sugidaffection/super-mario-bros — Piston): Standard-Side-Scroller-Muster,
konzeptionell übernommen, kein Code: Kamera-X = `clamp(anchorX − screenAnchor,
0, worldWidth − viewportWidth)` mit Glättung; Level = aneinandergereihte
Abschnitte fester Breite.

## 2. SOLL-Design

### 2.1 Welt und Abschnitte

- Neues reines Logik-Modul `trenchWorld.ts`:
  `SECTION_WIDTH = 1440` (¾ Screen), `INTRO_PAD = 480`, `FINISH_PAD = 640`.
  `worldWidth(questionCount) = INTRO_PAD + questionCount·SECTION_WIDTH + FINISH_PAD`
  (bei 12 Fragen ≈ 18 400 px, bei 17 ≈ 25 600 px — „riesig wie Mario").
- Fisch-Welt-X bleibt DIESELBE Formel, nur auf Weltbreite skaliert:
  `worldXForProgress(p, questionCount) = WORLD_X_MIN + p·(worldWidth − WORLD_X_MIN − FINISH_PAD)`.
  Damit rückt das Feld pro Frage ~einen Abschnitt vor, `proportionalStep`
  und Ranking-Reihenfolge (wer weiter ist, steht weiter rechts) funktionieren
  unverändert; die Fische „bleiben in der richtigen Reihenfolge stehen".
- Jeder Abschnitt bekommt seeded Variation (Seed = Abschnittsindex, vorhandenes
  `createSeededRandom`-Muster aus `fishLane.ts:5`): Fels-Silhouetten, Kelp,
  Deko variieren pro Abschnitt, damit man SIEHT, dass man weiterkommt.

### 2.2 Kamera

- Neues reines Logik-Modul `trenchCamera.ts`:
  - Ziel: `targetCameraX = leaderWorldX − 0.6·viewportWidth` (Führungsfisch bei
    60 % Bildbreite, Feld dahinter sichtbar — Mario-Vorwärtsbias).
    Empfehlung Führungsfisch statt Feldmitte: die Kamera erzählt das Rennen von
    vorn, Zurückfallen einzelner bleibt sichtbar, und das Ziel ist stetig
    (Feldmitte springt beim Überholen nicht).
  - Glättung: `cameraX += (target − cameraX)·CAMERA_LERP` pro Tick
    (`CAMERA_LERP ≈ 0.06`), Deadzone ±48 px gegen Idle-Sway-Jitter,
    `clamp(0, worldWidth − viewportWidth)`.
  - Phasen-Gating: pant nur in `Resolution`/`WorldTransition` (nach dem
    Antwort-Boost), steht still in `Question` (Lesbarkeit), eased in
    `GameComplete` zum Zielabschnitt und stoppt (Finale-Ansicht von WP-FIN
    ersetzt die Szene ohnehin DOM-seitig, Szene bleibt montiert/pausiert —
    kein Konflikt mit `docs/design/finale-wire-contract.md`).
  - Reduced Motion: `snapTo(target)` statt Lerp (Muster
    `FishReactionController.snapTo`, `TrenchScene.ts:286`).

### 2.3 Parallax und Ebenen-Zuordnung

`TrenchScene` bekommt einen `worldRoot`-Container mit Parallax-Gruppen; eine
Gruppe rendert bei Kamera-X `x = −cameraX·factor`:

| Gruppe | Inhalt (heutige Builder, trenchLayers.ts) | Faktor |
|---|---|---|
| viewport-fix | `buildWaterGradientLayer:114`, `buildLightRaysLayer:172`, HUD | 0 |
| fern | `buildFarRockLayer:426` | 0.15 |
| Atmosphäre | `TrenchMidwaterController` (aus `fix/ds-midwater-review`) | 0.25 |
| mittel | Steine/Kelp (`:312`, `:539`) | 0.45 |
| Spielfeld | Boden, `buildBioDecorLayer:638`, `buildPlayerFishLayer:667`, Bubbles, Predators | 1.0 |

- Builder werden abschnittsfähig: Signatur `build…(sectionIndex, sectionWidth,
  palette, …)`, ein Container pro Abschnitt, X-Versatz `sectionBaseX`.
- Culling: Abschnitts-Container `visible = intersects(cameraX ± 1 Screen)`.
  Budget: nie mehr als 3 Abschnitte gleichzeitig sichtbar → Sprite-Anzahl
  bleibt in der Größenordnung von heute; kein Re-Layout pro Frame.

### 2.4 Konflikt-Abgleich laufende Lanes

- `fix/ds-midwater-review` (vor Merge): Controller zeichnet viewport-fest oben
  rechts. Nach dem Kamera-Umbau: in Parallax-Gruppe 0.25 hängen (ein
  Registrierungs-Hunk in `TrenchAtmosphereController.ts` — als Folge-WP C1
  eingeplant, entwertet die Lane-Arbeit nicht).
- `feat/fin-modes` / `feat/fin-shell` (Finale): DOM-Ersatzansicht, Szene wird
  nur pausiert/verborgen — kompatibel; Kamera friert in `GameComplete` ein.
- `feat/items-server`: berührt keine Renderer-Dateien — kein Konflikt.

## 3. Timer-Diagnose (#1353): „Zeit bis zur nächsten Frage doppelt"

Zwei belegte Code-Fakten erklären den Befund gemeinsam:

1. **Zwei gestapelte 6-Sekunden-Fenster pro Frage.**
   `rust/server/src/socket/status_emit.rs:324-336`: `AnswersLocked`,
   `Resolution` UND `LevelComplete` melden je `phase_duration_ms = 6_000`;
   `result_window_experience_phases` (`:261-277`) sequenziert nach jedem
   Reveal `answers_locked` → `resolution`. Der Auto-Advance wartet zusätzlich
   `AUTO_RESULT_MS = 6000` ab ShowResult
   (`rust/server/src/socket/manager/game_flow/mod.rs:25,483-484`). Netto
   stehen zwischen Frage-Ende und nächster Frage zwei 6-s-Anzeigen
   (+ ggf. `WorldTransition` 5 s, `status_emit.rs:335`) — der Präsentator
   erlebt ~das Doppelte des intendierten einen 6-s-Fensters.
2. **Die Anzeige tickt nicht.** `DeepSeaDisplay.tsx:104-107` rendert statisch
   `phaseDurationMs/1000`; `CountdownDisplay.tsx:40` ist bewusst tick-frei
   („seconds arrives ready-made"). Jede neue Phase zeigt also wieder volle
   „6 Sekunden" — gefühlt verdoppelt sich der Countdown selbst dann, wenn die
   Server-Wartezeit stimmt.

**Fix-WP (dispatch-fertig, NICHT hier implementiert):** WP-TIMER-1 unten —
erst am Twin messen (Timestamps SHOW_RESULT→SHOW_QUESTION + Envelope-Phasen via
`.ds-sync/diag-deepsea-live.mjs`-Muster), dann (a) Ergebnis-Fenster für
Experience-Modi auf EIN 6-s-Fenster kollabieren (Resolution behält die
Rest-Dauer des Fensters statt neu 6 000 zu melden — Ort:
`experience_progress`, `status_emit.rs:324-336`, plus Prüfung, ob der
Auto-Advance-Sleep parallel statt seriell zum Resolution-Fenster startet,
`game_flow/mod.rs:469-484`) und (b) den Präsentator-Countdown aus
`phaseStartedAtServerMs + phaseDurationMs` ableiten (tickende Restzeit statt
statischer Dauer, `DeepSeaDisplay.tsx:104`).

## 4. WP-Zuschnitt (1 WP ≈ 1 Datei ≈ <150 LOC; Tests eigene WPs)

**Welle A — parallel, keine Abhängigkeiten (Contract = dieses Dokument §2):**

| WP | Ziel | Dateien | Abnahme |
|---|---|---|---|
| A1 `trenchWorld` | Welt-/Abschnitts-Mathe rein | NEU `rendering/trenchWorld.ts` | Unit-WP A2 rot→grün; worldWidth(12/17) exakt |
| A2 Tests A1 | Vitest | NEU `trenchWorld.test.ts` | erst rot (R-Regel), dann grün |
| A3 `trenchCamera` | Lerp/Deadzone/Clamp/Phasen-Gating/ReducedMotion rein | NEU `rendering/trenchCamera.ts` | Unit-WP A4 rot→grün; Clamp-Ränder exakt |
| A4 Tests A3 | Vitest | NEU `trenchCamera.test.ts` | erst rot, dann grün |
| A5 `fishLane`-Welt | `worldXForProgress(p, questionCount)` zusätzlich zu `raceXForProgress` (bleibt als Fallback) | `rendering/fishLane.ts` | bestehende Tests grün + neue Fälle |
| WP-TIMER-1 | §3: Messen am Twin, dann Fenster kollabieren + tickender Countdown | `status_emit.rs`, `game_flow/mod.rs`, `DeepSeaDisplay.tsx` | Messprotokoll vorher/nachher: 1 Frage-Lücke ≈ 6 s; Countdown tickt sichtbar |

**Welle B — nach Merge A (Reihenfolge B1→B2→B3, gleiche Dateifamilie):**

| WP | Ziel | Dateien | Abnahme |
|---|---|---|---|
| B1 Layer abschnittsfähig (Hintergrund) | `buildFarRockLayer`/Steine/Kelp nehmen `sectionIndex, sectionWidth`; seeded Variation | `rendering/trenchLayers.ts` (Teil 1) | tsc/vitest grün; Screenshot zweier Abschnitte unterscheidet sich |
| B2 Layer abschnittsfähig (Boden/Deko) | `buildBioDecorLayer` etc. | `rendering/trenchLayers.ts` (Teil 2) | dito |
| B3 Szene-Integration | `worldRoot` + Parallax-Gruppen + Kamera-Tick + Culling in `TrenchScene.ts`; `updateSnapshot` nutzt `worldXForProgress` | `rendering/TrenchScene.ts` | Sichtnachweis: Serie über eine Frage-Flanke zeigt Kamera-Pan; Culling-Zähler ≤3 Abschnitte |

**Welle C — nach B:**

| WP | Ziel | Dateien | Abnahme |
|---|---|---|---|
| C1 Atmosphäre einhängen | Midwater/Atmosphäre in Parallax-Gruppe 0.25 | `atmosphere/TrenchAtmosphereController.ts` | Sichtnachweis: Midwater wandert langsamer als Boden |
| C2 Abnahme + Messung | Frame-Diff + Pageerror + Motiv-Crops (R20/R26), Perf-Vergleich vorher/nachher | `.ds-sync`-Läufe, keine Produktdatei | Frame-Diff über Frage-Flanke ≫ heute; kein Pageerror; FPS-Budget gehalten |

Render-WPs: Sichtnachweis aus der laufenden App ist Teil der Abnahme
(R5/R6/R7); WebGL-Crops via Playwright `screenshot({clip})` (R26).

## 5. Offene Owner-Entscheidungen (nur echte Weggabelungen)

1. **Kamera-Anker:** Führungsfisch bei 60 % Bildbreite (Empfehlung, §2.2) —
   oder Feldmitte (ruhiger, aber Überhol-Momente weniger lesbar)?
2. **Zwischen-Fragen-Fenster:** Ziel EIN 6-s-Fenster gesamt (Empfehlung,
   halbiert die heutige Lücke) — oder heutige ~12 s behalten und nur den
   Countdown tickend/ehrlich machen?
