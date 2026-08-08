# pyratm-3 Planungs-Brief: Pyramiden-Bewohner (Vögel, Insekten, Greifvögel)

**Status**: NEUPLANUNG nach R17-Fehlschlag
**Erstellungsdatum**: 2026-08-08
**Quelle-Referenzen**: feat/pyratm-2-inhabitants-fix (gescheitert), docs/design/pyramid-wps/contracts/core7-atmosphere-contract.md

---

## Zusammenfassung

Der Branch `feat/pyratm-2-inhabitants-fix` trug 2026 die Vogel-, Insekten- und Greifvogel-Controller bei, versagte aber DREIFACH: (1) Modulexport-Bruch, (2) grüne Ellipsen statt dunkle M-förmige Silhouetten (Palette-Falle), (3) fehlgeschlagene Animation über vier Zoom-Frames (pyratm2-BLOCKED-zoom-serie.png zeigt bis Frame 3 grüne Ellipse statt Flügelschlag). 

Diese Neuplanung trennt die Aufgabe in **3 saubere Mikro-WPs** mit exakter Form-Spezifikation, um die **Palette-Falle** auszuschließen und die Zeichenroutinen konsistent zu dokumentieren.

---

## Root-Cause (R17)

**Das Fehler-Symptom**: Zoom-Serie `pyratm2-BLOCKED-zoom-serie.png`:
- **Frames 1–3**: Grüne Ellipse (FALSCH — palette.jungleMid statt palette.ink)
- **Frames 4–6**: Anfang von braunen Bogen-Linien (Flügelsilhouette beginnt zu greifen)

**Hypothese**: Der R17-Code initialisiert einen Graphics-Objekt mit einer Ellipse (grün, falsches Tint) und überschreibt sie mit `drawBird()` (die M-Kurven-Silhouette). Die Redraw-Konsistenz fehlte entweder:
- Init-Phase nutzt `palette.jungleMid` statt `palette.ink` → grüne Ellipse rendert first
- `drawBird()` wird nicht JEDEN Frame aufgerufen oder ist auf falschen Timings


**PREVENTION** (dieser Plan): Die Zeichenroutine MUSS exakt spezifiziert sein. Der Executor zitiert sie buchstabentreu statt nachzuerfinden.

---

## Die Zeichenroutine (aus dem funktionierenden Branch)

```typescript
/**
 * Draw a distant flying-bird mark: a shallow stroked "M" (two wingtips at
 * the baseline, a raised centre, wing peaks in between). This strokes the 
 * outline instead of filling a blob. `wingsUp` mirrors the arc vertically 
 * to fake a flap: wings raised above the body vs. swept below it.
 *
 * CRITICAL: Called EVERY frame when wingSwapAtMs has elapsed. 
 * `g.clear()` ensures no residual ellipse.
 */
function drawBird(
  g: Graphics,
  width: number,           // BIRDS_WIDTH: 16
  wingHeight: number,      // BIRDS_HEIGHT: 8
  wingsUp: boolean,        // current flap frame
  color: number            // opts.palette.ink (NEVER palette.jungleMid)
): void {
  g.clear()  // CRITICAL: erase old shape
  const halfW = width / 2
  const sign = wingsUp ? -1 : 1  // invert wing arc top/bottom
  g.moveTo(-halfW, 0)
  // Left wing: quadratic Bézier from (-halfW, 0) through control point to center
  g.quadraticCurveTo(-halfW * 0.45, sign * wingHeight, 0, sign * wingHeight * 0.3)
  // Right wing: mirror
  g.quadraticCurveTo(halfW * 0.45, sign * wingHeight, halfW, 0)
  // Stroke (NOT fill) with wing-proportional width
  g.stroke({
    color,
    width: Math.max(1.4, width * 0.14),  // ~2–3px for 16px wingspan
    cap: "round",
    join: "round",
  })
}
```

**Warum diese Form?**
- Distant birds = simple silhouettes, nicht Pixel-perfekt Federn
- M-shape = wing-lift-fallacy (wings up vs. swept down, mimics flap)
- stroke (nicht fill) = contour-first (docs/design/pyramid-polish-spec.md §X)
- Farbe IMMER `palette.ink` = dunkle Silhouette gegen hellen Himmel

---

## Konstanten (aus feat/pyratm-2-inhabitants-fix, gerettet)

Die neuen Konstanten werden zu `packages/web/src/experiences/pyramid/rendering/atmosphere/pyramid-atmosphere.constants.ts` hinzugefügt (nicht überschrieben):

```typescript
/* ─────────────────────────────────────────────────────────────────────────
 * BIRDS (soaring flocks, high sky, loose formation)
 * ───────────────────────────────────────────────────────────────────────── */
export const BIRDS_COUNTS: QualityCounts = { high: 6, low: 3, static: 0 }
export const BIRDS_MIN_Y = 0.05          // top 5% of stage
export const BIRDS_MAX_Y = 0.25          // down to 25%
export const BIRDS_SPEED = 80            // pixels/sec
export const BIRDS_BOB_AMPLITUDE = 12    // vertical undulation
export const BIRDS_BOB_FREQUENCY = 1.2   // Hz (slower than leaves)
export const BIRDS_WIDTH = 16            // logical pixels (wingspan)
export const BIRDS_HEIGHT = 8            // wing-raise amplitude (silhouette height)
export const BIRDS_WING_SWAP_MIN = 180   // ms — flap cadence
export const BIRDS_WING_SWAP_MAX = 280   // ms
export const BIRDS_SPAWN_DELAY_MIN = 800 // ms before bird enters from edge
export const BIRDS_SPAWN_DELAY_MAX = 4000

/* ─────────────────────────────────────────────────────────────────────────
 * RAPTORS (circling predators, thermal spirals)
 * ───────────────────────────────────────────────────────────────────────── */
export const RAPTOR_COUNTS: QualityCounts = { high: 2, low: 1, static: 0 }
export const RAPTOR_Y = 0.12              // ~120px from top
export const RAPTOR_HOVER_RADIUS = 120   // pixels around center
export const RAPTOR_CYCLE_TIME = 12000   // ms per full spiral
export const RAPTOR_BOB_AMPLITUDE = 20   // gentle rise/fall
export const RAPTOR_BOB_FREQUENCY = 0.4  // very slow oscillation
export const RAPTOR_WIDTH = 24           // larger than flock birds
export const RAPTOR_HEIGHT = 12

/* ─────────────────────────────────────────────────────────────────────────
 * INSECTS (swarming clouds, canopy edge)
 * ───────────────────────────────────────────────────────────────────────── */
export const INSECTS_COUNTS: QualityCounts = { high: 16, low: 8, static: 0 }
export const INSECTS_SPAWN_Y = 0.38           // canopy edge
export const INSECTS_SPAWN_Y_VARIANCE = 0.08  // ±4% height variance
export const INSECTS_SPAWN_X_MIN = 0.15       // left 15%
export const INSECTS_SPAWN_X_MAX = 0.85       // right 15%
export const INSECTS_DRIFT_SPEED = 18         // pixels/sec (slow drift)
export const INSECTS_BOB_AMPLITUDE = 25       // vertical dance
export const INSECTS_BOB_FREQUENCY = 2.4      // Hz (fast, jittery)
export const INSECTS_COHESION_RADIUS = 40     // swarm keeps together
export const INSECTS_TINY_SIZE = 1.5          // individual dots
export const INSECTS_COLLECTIVE_SIZE = 40     // swarm appears as coherent cloud
export const INSECTS_SPAWN_DELAY_MIN = 600    // ms
export const INSECTS_SPAWN_DELAY_MAX = 2400

/* ─────────────────────────────────────────────────────────────────────────
 * Palette tint mappings (CRITICAL: prevent green-ellipse fallacy)
 * ───────────────────────────────────────────────────────────────────────── */
export const BIRDS_TINT_PALETTE = "ink"       // dark silhouette
export const RAPTOR_TINT_PALETTE = "jungleFar" // dark, distant
export const INSECTS_TINT_PALETTE = "ink"     // tiny dark specks

/* ─────────────────────────────────────────────────────────────────────────
 * Safe-zone constraints (no repainting HUD/climbers/sun)
 * ───────────────────────────────────────────────────────────────────────── */
export const SAFE_ZONE_TOP_HUD_Y = 0.94       // birds/insects below this → hidden
export const SAFE_ZONE_CLIMBER_Y_MIN = 0.42
export const SAFE_ZONE_CLIMBER_Y_MAX = 0.95
export const SAFE_ZONE_CLIMBER_X_MIN = 0.25
export const SAFE_ZONE_CLIMBER_X_MAX = 0.75

/* ─────────────────────────────────────────────────────────────────────────
 * Reduced-motion fallbacks (static renders when motion disabled)
 * ───────────────────────────────────────────────────────────────────────── */
export const REDUCED_MOTION_BIRDS_STATIC_Y = 0.15
export const REDUCED_MOTION_INSECTS_STATIC_Y = 0.40
export const REDUCED_MOTION_RAPTORS_VISIBLE = true
```

---

## WP Mikroaufgaben

### pyratm-3a: Vögel-Zug (Wanderflüge mit Flügelschlag)

| Eigenschaft | Wert |
|---|---|
| **ID** | pyratm-3a |
| **Titel** | Soaring birds controller (flock migration) |
| **Branch** | aus main: `feat/pyratm-3-birds` |
| **Port** | 5427 |
| **Dateien** | <ul><li>`packages/web/src/experiences/pyramid/rendering/atmosphere/pyramid-birds.controller.ts` (NEU, ~200 Zeilen)</li><li>`packages/web/src/experiences/pyramid/rendering/atmosphere/pyramid-atmosphere.constants.ts` (APPEND: BIRDS_* Konstanten)</li><li>`packages/web/src/experiences/pyramid/rendering/atmosphere/__tests__/pyramid-inhabitants.test.ts` (RESCUE aus feat/pyratm-2, Vögel-Tests)</li></ul> |

**Schritte**:
1. Neuer sauberer Branch `feat/pyratm-3-birds` von main
2. Constants-Block hinzufügen (BIRDS_COUNTS bis BIRDS_SPAWN_DELAY_MAX)
3. `pyramid-birds.controller.ts` schreiben:
   - Export `createBirdsController(opts)` → AtmosphereController
   - Pool-basiert mit BIRDS_COUNTS[quality]
   - Zeichne NICHT mit Ellipse. **Exakt diese `drawBird()`-Routine kopieren** (siehe oben)
   - Jeden Frame redraw beim Wing-Swap Timing
   - Palette-Auflösung: `opts.palette.ink` (NIE jungleMid!)
   - Vertical Bob mit BIRDS_BOB_AMPLITUDE / BIRDS_BOB_FREQUENCY
   - Horizontal Drift mit Wind-Sampler + BIRDS_SPEED
   - Safe-Zone: sprite.visible = (sprite.y < STAGE_HEIGHT * SAFE_ZONE_TOP_HUD_Y)
4. Tests retten: `git checkout feat/pyratm-2-inhabitants-fix -- packages/web/src/experiences/pyramid/rendering/atmosphere/__tests__/pyramid-inhabitants.test.ts`
5. Aggregator-Integration: PyramidAtmosphereController.ts um birds-Controller erweitern (Anbindung an shared RNG/wind, update-Loop)

**Traps**:
- **Grüne Ellipse**: Wenn Init eine Ellipse malt → immer `g.clear()` vor `drawBird()`. Tint MUSS `palette.ink` sein.
- **Flügelstille**: Wing-Swap-Timer MUSS ticken. Überprüfe: wingSwapAtMs > elapsedMs vor redraw?
- **Module nicht geBootet**: Birds-Controller muss in PyramidAtmosphereController aggregiert werden, sonst ist der Export verwaist.

**Gate**:
- `pnpm verify` passt
- R20 Zoom-Serie: Vier Frames, alle zeigen dunkle M-förmige Silhouette, KEINE grünen Ellipsen
- Flügel wechseln auf/ab synchron zur Bewegung (sichtbar über die Frames)

**Acceptance Criteria**:
- Distant birds appear in sky, migrating horizontally
- Wing flap visible over 4+ frame series (not static silent gliding)
- Silhouette is dark (ink-tinted), not green
- Reduced-motion: static row at REDUCED_MOTION_BIRDS_STATIC_Y

**Abhängigkeiten**: Keine (basiert auf existierenden Pool/Wind/RNG)

---

### pyratm-3b: Insektenschwärme (Jellyfish-Wolke über Dschungel)

| Eigenschaft | Wert |
|---|---|
| **ID** | pyratm-3b |
| **Titel** | Insect swarm controller (canopy-edge cloud) |
| **Branch** | aus main: `feat/pyratm-3-insects` |
| **Port** | 5428 |
| **Dateien** | <ul><li>`packages/web/src/experiences/pyramid/rendering/atmosphere/pyramid-insects.controller.ts` (NEU, ~180 Zeilen)</li><li>`packages/web/src/experiences/pyramid/rendering/atmosphere/pyramid-atmosphere.constants.ts` (APPEND: INSECTS_* Konstanten)</li></ul> |

**Schritte**:
1. Neuer Branch `feat/pyratm-3-insects` von main
2. Constants-Block hinzufügen (INSECTS_COUNTS bis INSECTS_SPAWN_DELAY_MAX)
3. `pyramid-insects.controller.ts` schreiben:
   - Pool-basiert mit INSECTS_COUNTS[quality]
   - **Nicht einzelne Punkte zeichnen**; stattdessen eine kohärente Wolken-Silhouette pro Slot
   - Zeichne als kleine `circle(0, 0, 1.5)` mit stroke(`palette.ink`) — Insektenkörper, winzig
   - Aggregiert: ~16 Circles (high quality) bilden eine Schwarm-Wolke optisch
   - Drift horizontal mit INSECTS_DRIFT_SPEED
   - Bob vertikal mit INSECTS_BOB_FREQUENCY (schnell, 2.4 Hz) + INSECTS_BOB_AMPLITUDE (zitternd)
   - Spawn-Bereich: x ∈ [INSECTS_SPAWN_X_MIN, INSECTS_SPAWN_X_MAX] * STAGE.width; y ∈ [INSECTS_SPAWN_Y, INSECTS_SPAWN_Y + INSECTS_SPAWN_Y_VARIANCE]
   - Cohesion: Wenn Abstand zwischen Partikeln > INSECTS_COHESION_RADIUS → Schwarm zieht sich zusammen (einfach: soft-clamp auf Nachbarpartikel)
   - Safe-Zone: sprite.visible = (sprite.y < STAGE_HEIGHT * SAFE_ZONE_TOP_HUD_Y)

**Traps**:
- **Falsche Position**: Insekten MÜSSEN am Dschungelsaum (y=0.38) spawnen, nicht in der Vogel-Zone
- **Zu schnelle Bewegung**: INSECTS_DRIFT_SPEED ist langsam (18 px/s). Nicht verwechseln mit BIRDS_SPEED (80).
- **Keine Kohäsion**: Ohne Radius-Check driften die 16 Particles auseinander. Schwarm sieht aus wie Sternschnuppen statt Wolke.

**Gate**:
- `pnpm verify` passt
- Zoom auf Insektenschwarm: sieht aus wie dunkle Mini-Silhouetten-Cluster (nicht grüne Blobs)
- Schwarm bleibt zusammen, driftet langsam horizontal
- Bob-Bewegung ist schnell/zitternd (nicht sanft wie Vögel)

**Acceptance Criteria**:
- Insect swarm forms coherent cloud near canopy edge
- Tiny silhouettes visible only when swarm zoomed in
- Drift is slow (18 px/s), jitter is fast (2.4 Hz)
- Cohesion keeps particles within 40px radius
- Reduced-motion: static cluster at REDUCED_MOTION_INSECTS_STATIC_Y

**Abhängigkeiten**: Keine

---

### pyratm-3c: Greifvögel im Thermikkreis (Optional, falls Zeit)

| Eigenschaft | Wert |
|---|---|
| **ID** | pyratm-3c |
| **Titel** | Raptor circling controller (thermal spiral) |
| **Branch** | aus main: `feat/pyratm-3-raptors` |
| **Port** | 5429 |
| **Dateien** | <ul><li>`packages/web/src/experiences/pyramid/rendering/atmosphere/pyramid-raptors.controller.ts` (NEU, ~160 Zeilen)</li><li>`packages/web/src/experiences/pyramid/rendering/atmosphere/pyramid-atmosphere.constants.ts` (APPEND: RAPTOR_* Konstanten)</li></ul> |

**Schritte**:
1. Neuer Branch `feat/pyratm-3-raptors` von main
2. Constants hinzufügen (RAPTOR_COUNTS bis RAPTOR_HEIGHT)
3. `pyramid-raptors.controller.ts`:
   - Pool-basiert mit RAPTOR_COUNTS[quality] — weniger Raptoren als Vögel (2 high, 1 low)
   - Zeichne mit größerer Version der `drawBird()`-Routine (RAPTOR_WIDTH=24, RAPTOR_HEIGHT=12)
   - **Thermal-Spirale**: Berechne X/Y mit `Math.cos/sin(elapsedMs / RAPTOR_CYCLE_TIME * 2*PI) * RAPTOR_HOVER_RADIUS` um Zentrum (STAGE.width/2, RAPTOR_Y)
   - Vertikale Bob zusätzlich zur Spirale: `+ Math.sin(...) * RAPTOR_BOB_AMPLITUDE`
   - Palette: `opts.palette.jungleFar` (nicht ink — Raptoren sind weiter weg)
   - Reduzierte Aktivität: Seltene Erscheinung (nur wenn Pools initialisiert)

**Traps**:
- **Zentrum überschreiben**: Spirale muss um Bildschirm-Zentrum kreisen, nicht lokal
- **Tint-Fehler**: RAPTOR_TINT_PALETTE = "jungleFar" (dunkles, entferntes Grün), nicht ink
- **Zu schnelle Spirale**: RAPTOR_CYCLE_TIME = 12000ms (20s pro Runde). Nicht in Frames verwechseln.

**Gate**:
- `pnpm verify` passt
- Raptor spirals smoothly in arc (not stuttering)
- Silhouette visible and larger than flock birds
- Circling motion is slow/majestic (12s per rotation)

**Acceptance Criteria**:
- Occasional raptors circle in thermal pattern
- Wing flap during spiral
- Larger silhouette than flock birds
- Reduced-motion: static raptor visible at RAPTOR_Y

**Abhängigkeiten**: Keine

---

## Aggregator-Integration (PyramidAtmosphereController.ts)

Nach Abschluss aller WPs MUSS der Hauptcontroller angepasst werden:

```typescript
// In PyramidAtmosphereController.ts, am Ende von createPyramidAtmosphere():

const birds = createBirdsController({ ...shared, container: options.sky })
const insects = createInsectsController({ ...shared, container: options.sky })
const raptors = createRaptorsController({ ...shared, container: options.sky })

// Aggregator update:
function update(deltaMs: number): void {
  // ... existing (leaves, torch, clouds, glyphs) ...
  birds.update(dt)
  insects.update(dt)
  raptors.update(dt)  // optional
}

// Getters:
getBirdsCount: () => BIRDS_COUNTS[options.quality],
getInsectsCount: () => INSECTS_COUNTS[options.quality],
getRaptorsCount: () => RAPTOR_COUNTS[options.quality],
```

**Typ-Update**: `BoundPyramidAtmosphere`-Interface um drei neue Getter erweitern.

---

## Wave-Review + Acceptance (Host-seitig)

Nach Merge aller drei WPs:

1. **R20 Motion-Test**: Jede Bewohner-Klasse über 4–6 Frames zoomen. Erwartungen:
   - Vögel: M-förmige dunkle Silhouette, Flügel oben/unten wechselnd
   - Insekten: Mini-Silhouetten-Cluster, schnelles Zittern
   - Greifvögel: Größere Silhouette in Spirale (optional)

2. **Palette-Validierung**: `palette.ink` muss dunkle Skins produzieren, nicht grün

3. **Reduced-Motion-Gate**: Wenn `prefers-reduced-motion: reduce`, Bewegung stoppt, statische Reihen/Silhouetten bleiben sichtbar

4. **Performance**: `pnpm verify` & `pnpm tokens:*` ganz durch

---

## Handoff-Notizen (für Executor)

- **Der Vogel-Code ist RICHTIG im Branch**: Entweder retten (`git checkout feat/pyratm-2-inhabitants-fix -- <file>`) oder buchstabentreu nachschreiben. NICHT neu erfinden.
- **Palette-Falle vermeiden**: Immer `palette.ink` für Vogel/Insekt-Konturen. `jungleFar` NUR für Raptoren.
- **Zeichenroutinen sind Pflicht**: Jedes Tile (Bird, Insect, Raptor) nutzt `g.stroke()`, nicht `g.fill()`. Das ist visuelle Direktive.
- **Pool-Konsistenz**: Alle drei Controller nutzen `createParticlePool()` + `SeededRNG` (nicht Math.random)
- **Redraw-Timer kritisch**: Wing-Flap und andere looped-Animationen MÜSSEN JEDEN Frame redraw, außer wenn timers nicht feuert.

---

## Handoff-Anhang: Gescheiterte R17-Branch-Lektionen

**Lehre 1: Ellipse vor M-Shape?**
Die Zoom-Serie zeigt grüne Ellipsen Frames 1–3, dann braune Bogen. Das bedeutet wahrscheinlich:
- Init zeichnete eine `circle()` oder `ellipse()` mit falschem Tint
- `drawBird()` wurde nicht jeden Frame aufgerufen oder war auf falschen Koordinaten
- **Prevention**: Exakte Spec oben. Executor übernimmt buchstabentreu.

**Lehre 2: Export-Bruch?**
Controller wurden nicht aus `index.ts` exportiert → Module-Init fehlgeschlagen.
- **Prevention**: Aggregator-Integration oben. Executor muss explizit in PyramidAtmosphereController hinzufügen.

**Lehre 3: Quality-Tiers**:
BIRDS_COUNTS / INSECTS_COUNTS / RAPTOR_COUNTS nutzen QualityCounts { high, low, static }.
- high → mehr particles (6 Vögel, 16 Insekten, 2 Raptoren)
- low → weniger (3, 8, 1)
- static → 0 (keine Motion)

---

## Status + Zeitleiste

- **2026-08-08**: Plan erstellt, Ready für Dispatch
- **Geschätzter Aufwand**: pyratm-3a ~4h, pyratm-3b ~3h, pyratm-3c ~2h (optional)
- **Test-Gate**: R20 Zoom + pnpm verify
- **Zieltermin Merge**: 2026-08-10 (3 Tage für 3 WPs)

---

**Plan-Autor**: Claude Fable 5 (Planungs-Agent)
**Quellen**: feat/pyratm-2-inhabitants-fix (R17), core7-atmosphere-contract.md, pyratm-1-birds-wrong.png, pyratm2-BLOCKED-zoom-serie.png
