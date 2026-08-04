# Plant-Renderschicht — eingefrorener Vertrag (Phase-1b)

Status: accepted, 2026-08-04. Baut auf
[flower-battle-plant-skeleton-contract.md](./flower-battle-plant-skeleton-contract.md)
auf. Das Skelett rechnet bereits (`rig/plant-skeleton.ts`, 28 Vertragstests
grün); diese Schicht zeichnet es.

## Entscheidungen, die hier einfliessen

Vom Auftraggeber am 2026-08-04 entschieden:

- **Pflanzen deutlich grösser: 335 → 480 logische Pixel.** Nachgerechnet: bei
  vier Teams liegen die Beete 486 px auseinander
  (`PLOT_SIDE_MARGIN_RATIO = 0.12` auf 1920 Breite), eine 480 px hohe Pflanze
  ist rund 315 px breit — 171 px Abstand bleiben. Passt.
- **Der Zaun bleibt, wie er ist.** Die Verdeckung wird nicht per Layout
  behoben. Sie entschärft sich teilweise von selbst, weil die grössere
  Pflanze die Blüte weiter über die Zaunlinie hebt; der Stängel kreuzt sie
  weiterhin. Das ist bewusst so.
- **Eine Art, Teamfarbe auf der Blüte** (aus dem Skelett-Vertrag).
- **Direkter Ersatz** von `AssetPlantView` — keine zweite Engine, kein
  Umschalter.

## Kein neues Kunst-Asset

Alle Teile werden **prozedural** gezeichnet, nicht als SVG gemalt. Gründe:
Spec §15 erlaubt es ausdrücklich („einfache wiederverwendbare Formen optional
als `GraphicsContext`"); §6 verlangt eine Blüte, die von halb offen nach fast
offen *interpoliert*, was ein festes Bild nicht kann; und Jahreszeiten sowie
Effekte (§13, §14) sind dann Parameter statt Dateien. Auflösungsunabhängig
scharf ist es nebenbei auch.

## Modul 1 — `rig/plant-parts.ts`

Rein rechnend, **kein** Pixi-Import, keine Farben. Liefert Pfade in lokalen
Koordinaten, Ursprung am Ansatzpunkt des jeweiligen Teils, +y nach oben.

```ts
export type PathCommand =
  | { c: "M"; x: number; y: number }
  | { c: "L"; x: number; y: number }
  | { c: "Q"; cx: number; cy: number; x: number; y: number }
  | { c: "Z" }

export interface LeafPathInput {
  /** Länge in logischen Pixeln. */
  length: number
  /** 0..1 — 0 straff aufrecht, 1 stark hängend (Herbst, saurer Regen). */
  droop?: number
  /** Formvariation, damit Blätter nicht spiegelgleich sind. */
  seed: number
}

export interface BloomPathInput {
  /** Aussenradius in logischen Pixeln. */
  radius: number
  /** 5..7. */
  petalCount: number
  /** 0..1 — 0 geschlossene Knospe, 1 volle Blüte. */
  openness: number
  seed: number
}

export interface PotPathInput {
  width: number
  height: number
  seed: number
}

export interface PartPaths {
  /** Hauptfläche. */
  fill: PathCommand[]
  /** Eine einzige Schattenfläche (Spec §7/§9: maximal eine). */
  shade: PathCommand[]
  /** Optionale Akzentlinien (Blattadern) — höchstens drei. */
  detail: PathCommand[][]
}

export function buildLeafPath(input: LeafPathInput): PartPaths
export function buildBloomPath(input: BloomPathInput): PartPaths
export function buildPotPath(input: PotPathInput): PartPaths
```

Regeln: deterministisch über `createSeededRandom`, gleiche Eingabe →
tief-gleiche Ausgabe. Stetig in `droop` und `openness` — ein Sprung von 0.01
bewegt keinen Punkt um mehr als 4 % der jeweiligen Grundgrösse. Silhouetten
sind organisch und leicht unperfekt (Spec §1), nie exakt kreisrund oder
achsensymmetrisch. `openness = 0` ergibt eine geschlossene Knospenform, nicht
eine Blüte mit Radius 0. Modul unter 300 Zeilen.

## Modul 2 — `rendering/SkeletonPlantView.ts`

Pixi-Ansicht. **Die öffentliche API ist absichtlich identisch zu
`AssetPlantView`**, damit der Tausch in `GardenScene.ts` klein bleibt:

```ts
export interface SkeletonPlantViewOptions {
  /** Vom Server abgeleitet (Spiel-ID + Team-ID). */
  seed: number
  /** Teamfarbe, nur für die Blüte. Aus der Theme-Auflösung, kein Hex. */
  bloomTint: number
  /** Stängel-, Blatt-, Topf- und Konturfarbe aus der Palette. */
  palette: {
    stem: number
    leaf: number
    pot: number
    ink: number
  }
  maxHeight?: number   // Default 480
  maxWidth?: number    // vom Aufrufer aus dem Beetabstand abgeleitet
  reducedMotion?: boolean
  swayPhase?: number
  label?: string
}

export class SkeletonPlantView {
  readonly root: Container
  constructor(options: SkeletonPlantViewOptions)
  getGrowthStage(): number
  setGrowthStage(stage: number): void   // Server-Stufe 0..10
  update(deltaTime: number): void       // PixiJS ticker.deltaTime, frame-relativ
  destroy(): void
}
```

`setGrowthStage(0..10)` bildet auf `growth = stage / 10` ab und ruft
`buildPlantSkeleton`. Zwischen zwei Stufen wird über ~520 ms interpoliert,
mit derselben Overshoot-Ease, die `AssetPlantView` bereits benutzt — nicht
neu erfinden, von dort übernehmen.

Zeichnung: **ein** `Graphics` je Teil-Gruppe, nicht eines pro Blatt. Neu
gezeichnet wird nur, wenn sich die Geometrie ändert — nicht pro Frame. Der
Idle-Sway läuft über `computeFlowerRigIdleSway` (wie in `AssetPlantView`) und
wirkt als Rotation um den Fusspunkt, mit nach oben zunehmender Amplitude:
unten fast ruhig, Spitze am stärksten, Blütenkopf leicht verzögert (Spec §7).

Reihenfolge im Container, hinten nach vorn: Topf-Schatten, Erd-Kontakt,
hintere Blätter, Stängel, Topf, vordere Blätter, Blüten. Der Topf wird bei
Wachstum **nicht** mitskaliert (Spec §11) — er hat feste Grösse.

`reducedMotion` schaltet Sway und Overshoot ab; der Stufenwechsel ist dann
sofort. Modul unter 400 Zeilen.

## Modul 3 — Einbau

In `rendering/GardenScene.ts` ersetzt `SkeletonPlantView` die
`AssetPlantView`-Instanzen. Der Aufrufer übergibt `maxHeight: 480` und
`maxWidth` aus dem tatsächlichen Beetabstand (bei vier Teams 486 px → etwa
0.85 davon). Der Seed kommt aus Spiel-ID und Team-ID, damit alle Clients
dieselbe Pflanze zeichnen. `AssetPlantView` und die gebackenen Stufen-Texturen
werden **nicht** in diesem Schritt gelöscht — erst wenn der Auftraggeber die
neue Optik freigegeben hat.

## Was hier NICHT hingehört

Jahreszeiten, Powerup-Effekte, Heuschrecken, der Editor. Alles eigene Pakete.
