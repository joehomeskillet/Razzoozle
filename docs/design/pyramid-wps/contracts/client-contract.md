# Pyramid Client-Contract (Wave-0-Freeze) — BACKLOG

**Status: vorformuliert 2026-08-06 (Anker live verifiziert). Bindend nach
pyr-p0-c-Freeze.** Implementer übernehmen verbatim; Abweichungen nur als
Issue-Kommentar mit Begründung. Design: `pyramid-maya-design.md` §3.

## 1. Token-Familie `--pyramid-*` (pyr-p2-a)

Einfügeort `packages/web/src/index.css`: direkt NACH dem
`--flower-battle-*`-Block (Zeilen ~49-63); liegt bis dahin ein
`--deep-sea-*`-Block (Tiefsee-Welle 3), dann nach diesem.
Union `packages/common/src/theme-tokens.ts`: nach `"--flower-battle-ink"`
(heute Zeile 177) bzw. nach den `--deep-sea-*`-Membern, falls vorhanden.
Hex NUR hier (sanktionierter Ort). 14 Tokens:

```css
    /* Maya pyramid scene (design: pyramid-maya-design.md §3) */
    --pyramid-sky: #7fd4c5;
    --pyramid-sky-horizon: #cfe8b5;
    --pyramid-sun: #ffd166;
    --pyramid-stone: #d9a15b;
    --pyramid-stone-shade: #b0763a;
    --pyramid-stone-deep: #8a5527;
    --pyramid-jungle-far: #2e6f4e;
    --pyramid-jungle-mid: #3f8a5a;
    --pyramid-jungle-near: #256242;
    --pyramid-gold: #e9b949;
    --pyramid-jade: #57c4a3;
    --pyramid-torch: #ff7b3d;
    --pyramid-glyph: #7a4a2b;
    --pyramid-ink: #2b1a12;
```

Union-Members exakt gleichnamig. Feinjustierung der Hex-Werte ist im WP
erlaubt (Owner-Crop entscheidet), Token-NAMEN sind eingefroren.

## 2. Palette (pyr-p2-b; `experiences/pyramid/rendering/pyramidPalette.ts`)

Mechanisch nach `gardenPalette.ts` (Map + Resolver-Loop,
`resolveGardenPalette` gardenPalette.ts:103) via `_core/color`
(`resolveThemeColor.ts`, verschoben in CORE-3):

```ts
export interface PyramidPalette {
  sky: number; skyHorizon: number; sun: number;
  stone: number; stoneShade: number; stoneDeep: number;
  jungleFar: number; jungleMid: number; jungleNear: number;
  gold: number; jade: number; torch: number; glyph: number;
  ink: number;
}
export const PYRAMID_PALETTE_TOKENS = { … } satisfies Record<keyof PyramidPalette, CssTokenName>
export function resolvePyramidPalette(resolver?: ThemeColorResolver): PyramidPalette
```

Header-Kommentar: dedizierter `ink`-Kanal für ALLE Konturen — nie
Fill-Kanäle (Grün-Token-Falle, gardenPalette.ts:77-87). Team-Tints kommen
NIE aus dieser Palette, sondern aus `--team-red/blue/green/yellow`
(theme-tokens.ts:180ff).

## 3. Layer-z-Kontrakt (pyr-p3-a; `pyramidLayers.ts`)

```ts
export const PYRAMID_LAYER_LABELS = [
  "layer-sky",
  "layer-sun",
  "layer-jungle-far",
  "layer-jungle-mid",
  "layer-pyramid",
  "layer-glyph-decor",
  "layer-team-climbers",
  "layer-jungle-foreground",
  "layer-particles",
  "layer-presenter-hud",
] as const
export function createPyramidLayers(palette: PyramidPalette): PyramidLayers
```

Reihenfolge ist Test-Kontrakt (Kind-Reihenfolge === Array). Ein gelabelter
`Container` pro Eintrag; Builder-pro-Layer mit prozeduralen
Graphics-Platzhaltern (Muster gardenLayers.ts / trenchLayers.ts):
Stufenpyramide = `stepCount` gestapelte, nach oben schmaler werdende
Rechtecke (`stone`/`stoneShade` alternierend, `ink`-Kontur) + Tempel-Quader
(`stoneDeep`, `gold`-Akzent); Dschungel = Silhouetten-Polygone; Himmel =
Vertikal-Verlauf `sky`→`skyHorizon`; Sonne = Kreis `sun`. `stepCount` kommt
zur Laufzeit aus dem Snapshot (kein Magic-9 im Layer-Code).

**Datei-Split (Mikro-WPs, Signatur-Freeze — drei datei-disjunkte Module):**

```ts
// buildPyramidStructure.ts (pyr-p3-a2): Pyramide + Tempel + Glyph-Decor
export function buildPyramidLayer(palette: PyramidPalette, stepCount: number): Container   // label "layer-pyramid"
export function buildGlyphDecorLayer(palette: PyramidPalette): Container                    // label "layer-glyph-decor"

// buildJungleLayers.ts (pyr-p3-a3): drei Dschungel-Silhouetten-Ebenen
export function buildJungleFarLayer(palette: PyramidPalette): Container        // "layer-jungle-far"
export function buildJungleMidLayer(palette: PyramidPalette): Container        // "layer-jungle-mid"
export function buildJungleForegroundLayer(palette: PyramidPalette): Container // "layer-jungle-foreground"

// pyramidLayers.ts (pyr-p3-a1): Label-Array + Gerüst (Himmel/Sonne/Particles/HUD
// inline) + Verdrahtung der beiden Builder-Module in Kontrakt-Reihenfolge.
```

Hinweis Laufzeit-`stepCount`: das Gerüst baut den Pyramid-Layer initial mit
`PYRAMID_STEP_COUNT`-Default; die Szene (§5) rebuildet ihn bei abweichendem
Snapshot-`stepCount` (einmalig, kein Hot-Path).

## 4. stepMath (pyr-p3-b; `stepMath.ts` — pur, deterministisch)

```ts
export const PYRAMID_LOGICAL = { width: 1920, height: 1080 } as const
/** Kletter-Band: Basis-Y (step 0) und Tempel-Y (step = stepCount). */
export const CLIMB_BASE_Y = 950
export const CLIMB_TOP_Y = 190

/** Y der Terrassen-Standfläche für step (linear interpoliert, geklemmt). */
export function terraceYForStep(step: number, stepCount: number): number

/** X der Kletter-Bahn für Team-Slot i bei teamCount Teams (2..4),
 *  zentriert auf der Treppenflucht, überlappungsfrei, symmetrisch. */
export function laneXForTeamSlot(slot: number, teamCount: number): number

/** Wegpunkte Stufe-für-Stufe (nie diagonal) von fromStep nach toStep. */
export function climbWaypoints(
  fromStep: number, toStep: number, stepCount: number, laneX: number,
): ReadonlyArray<{ x: number; y: number }>
```

Kein Pixi, kein DOM, kein `Math.random()`; falls Jitter gewünscht: seeded
via `_core/random` (`createSeededRandom`, Muster `fishLane.ts` der
Tiefsee-Welle 3). Clamps auf [0, stepCount] in jeder Funktion.

## 5. Szenen-API (pyr-p3-c; `PyramidScene.ts`)

```ts
export interface PyramidSceneSnapshot {
  teamSteps: PyramidTeamState[]   // Mirror-Typ aus pyr-p1-d
  stepCount: number
  background: PyramidBackground
  phase?: string
}
export function createPyramidScene(
  app: Application,
  opts: { palette: PyramidPalette; reducedMotion: boolean; quality: "high" | "low" | "static" },
): {
  root: Container
  updateSnapshot(snap: PyramidSceneSnapshot): void
  getE2EIdentity(): { revision: number; teamIds: string[]; layerLabels: string[] }
  areClimbersSettled(): boolean
  destroy(): void
}
```

Edge-Trigger (nur Flanken, nie pro Snapshot): `step`↑ ⇒ climbWaypoints-Fahrt
(reducedMotion: snap); `rank`-Wechsel ⇒ Überhol-Marker; `lastRatio`
undefined→gesetzt mit `delta === 0` ⇒ Verschnaufen. Sinkender step wird
geklemmt (defensiv). Slots per `teamId` mit Index-Reuse
(`rebuildPlotsForCount`-Muster); ein Ticker, Delta [0,50] ms;
Destroy-Ordnung kommentiert (GardenScene.ts:1107-Muster).

## 6. Display + Preview (pyr-p2-c, pyr-p3-e/f)

- `PyramidDisplay({ data }: { data: ExperienceTransition })` — content-frei,
  Safe-Area-Defaults, z-Stapel 0/5/20; diese Welle Standings-Streifen
  (`data-testid="pyramid-standings"`, li mit `data-step`/`data-rank`),
  Canvas-Slot `data-testid="pyramid-canvas-slot"` (Muster DeepSeaDisplay,
  Tiefsee-Welle-3-Plan Task 2).
- Branch in `ExperienceDisplay.tsx`: `if (data.mode === "pyramid") …` vor dem
  generischen Fallback. **Fallback-Fixture-Umzug:** der Generic-Fallback-Test
  nutzt (nach Tiefsee-Welle 3) `mode: "pyramid"` — Coverage auf einen
  Nicht-Modus-String wie `mode: "unknownFutureMode"` umziehen.
- Canvas-Mount (pyr-p3-e): `ExperienceCanvasHost` aus `_core/pixi-host`
  (CORE-4), snapshot = §5-Shape, fallback = Standings-Streifen,
  backgroundToken = `"--pyramid-sky"`.
- Preview (pyr-p3-f): `packages/web/pyramid-preview.html` +
  `src/dev/pyramid-preview-main.ts`; Params `?teams=2|3|4&spread=1`;
  publiziert `window.__pyramidPreviewReady`, `window.__pyramidScene`,
  `window.__pyramidDispose`; Demo-Teams `Team A..D`, seeded Steps, ein Team
  mit frischer delta-Flanke. Beweis-Prädikat: Labels `layer-pyramid` +
  `climber-<teamId>` via `getE2EIdentity()` — zwei unabhängige Signale.

## 7. Climber-Slots (Label-Konvention + API-Freeze, pyr-p3-c1/p5-d)

Slot-Container-Label: `climber-<teamId>`; Kinder: `climber-figure`
(Platzhalter: Ellipse+Kopf in Team-Tint aus `--team-*`), `climber-label`
(Text, `ink`-Stroke, Team-Name), `climber-marker` (Überhol-Feder, initial
unsichtbar). Posen-Zustände (pyr-p5-d ersetzt Platzhalter durch
Alpha-Masken-Sprites): idle | ready | climb | rest | cheer | final.

**API-Freeze `climberSlots.ts` (eigenes Split-WP pyr-p3-c1; die Szene
pyr-p3-c2 konsumiert NUR diese API):**

```ts
export type ClimberPose = "idle" | "ready" | "climb" | "rest" | "cheer" | "final"
export interface ClimberSlot {
  readonly teamId: string
  readonly container: Container            // label `climber-<teamId>`
  setPose(pose: ClimberPose): void
  setPosition(x: number, y: number): void  // Szene rechnet via stepMath
  setMarkerVisible(on: boolean): void
  destroy(): void
}
/** Index-Reuse per teamId (rebuildPlotsForCount-Muster): reconcile() legt
 *  fehlende Slots an, entfernt verwaiste, erhält Objekt-Identität. */
export function createClimberSlots(parent: Container, palette: PyramidPalette): {
  reconcile(teamIds: ReadonlyArray<{ teamId: string; name: string }>): void
  get(teamId: string): ClimberSlot | undefined
  all(): ReadonlyArray<ClimberSlot>
  destroy(): void
}
```
