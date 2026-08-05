# Plant-Skeleton — eingefrorener Vertrag (Phase-1-Spike)

Status: accepted, 2026-08-04. Grundlage für die Pflanzen-Neugestaltung im
Blüten-Battle. Alle Implementierungs- und Test-Pakete arbeiten gegen genau
diesen Text.

## Entscheidungen, die hier einfliessen

Vom Auftraggeber am 2026-08-04 entschieden:

- **Eine Pflanzenart.** Die Blüte trägt die Teamfarbe; sie ist das einzige
  Team-Unterscheidungsmerkmal. Die vier Fluent-Arten entfallen.
- **Direkter Ersatz.** Kein Parallelbetrieb, kein Umschalter — die neue Rig
  löst die gebackenen Stufen-Texturen ab (Spec §17: keine zweite Plant-Engine).
- **Voll stochastische Verzweigung, Tiefe 2–3.** Bewusst gewählt trotz des
  Risikos einer Busch-Silhouette. Deshalb ist die Begrenzungsbox unten
  nicht verhandelbar: der Generator darf sie unter keiner Seed-/Wachstums-
  Kombination verletzen.
- **Editor später**, nach Phase 2. Hier keine Regler-Oberfläche.

## Modul

`packages/web/src/experiences/flower-battle/rig/plant-skeleton.ts`

Rein rechnend. **Kein** Import aus `pixi.js`, keine DOM-Zugriffe, keine
Farben, keine Assets. Das Modul beschreibt, *wo* Teile sitzen — nicht, wie sie
aussehen.

## Typen

```ts
export type PlantSocketKind = "leaf" | "bloom"

export interface PlantSocket {
  /** Deterministisch und stabil: "bloom-0", "leaf-0", "leaf-1", … */
  id: string
  kind: PlantSocketKind
  /** Logische Pixel. Pflanzenbasis ist (0, 0), +y zeigt NACH OBEN. */
  x: number
  y: number
  /** Radiant. 0 = zeigt gerade nach oben, positiv = im Uhrzeigersinn. */
  angle: number
  /** 0..1, relativ zur natürlichen Grösse des jeweiligen Teils. */
  scale: number
  /** Auf welcher Seite des tragenden Zweigs. Bei "bloom" immer 0. */
  side: -1 | 0 | 1
  /** Index des Zweigs, an dem dieser Sockel hängt. */
  branchIndex: number
}

export interface PlantBranchSegment {
  /** Fortlaufend je Zweig, 0 = unterstes Segment dieses Zweigs. */
  index: number
  x0: number
  y0: number
  x1: number
  y1: number
  /** Stängelbreite am oberen Ende dieses Segments, logische Pixel. */
  width: number
}

export interface PlantBranch {
  /** 0 = Hauptstängel. */
  index: number
  /** 0 für den Hauptstängel, 1..3 für Seitentriebe. */
  depth: number
  /** Index des Elternzweigs; beim Hauptstängel null. */
  parentIndex: number | null
  segments: PlantBranchSegment[]
  /** Spitze des Zweigs — dort sitzt gegebenenfalls eine Blüte. */
  tipX: number
  tipY: number
}

export interface PlantSkeletonBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface PlantSkeleton {
  branches: PlantBranch[]
  sockets: PlantSocket[]
  /** Höhe von (0,0) bis zum höchsten Punkt, logische Pixel. */
  height: number
  bounds: PlantSkeletonBounds
}

export interface PlantSkeletonInput {
  /** Vom Server abgeleitet (Spiel-ID + Team-ID). Ganzzahl. */
  seed: number
  /** 0..1, stetig. Wird aus der Server-Stufe 0..10 abgeleitet. */
  growth: number
  /** 0..1, Default 0.5. Steuert Anzahl und Länge der Seitentriebe. */
  branchiness?: number
  /** Default 335. Harte Obergrenze für die Höhe. */
  maxHeight?: number
  /** Default 220. Harte Obergrenze für die Gesamtbreite. */
  maxWidth?: number
}

export function buildPlantSkeleton(input: PlantSkeletonInput): PlantSkeleton
```

## Regeln

**Determinismus.** Gleiche Eingabe ergibt tief-gleiche Ausgabe, immer. Der
Zufall kommt ausschliesslich aus `createSeededRandom`
(`packages/web/src/experiences/shared/random/createSeededRandom.ts`), gespeist
mit `seed`. Kein `Math.random()`, kein `Date.now()`. Zwei Instanzen mit
unterschiedlichem Seed müssen sich sichtbar unterscheiden — gleiche Silhouette
bei verschiedenen Seeds ist ein Fehler.

**Stetigkeit.** Ein kleiner Sprung in `growth` darf keinen grossen Sprung in
der Geometrie erzeugen. Konkret: zwischen `growth` und `growth + 0.01` darf
sich kein Segment-Endpunkt um mehr als 8 logische Pixel bewegen, solange
dabei kein neuer Sockel entsteht. Neue Sockel dürfen erscheinen — das ist der
Wachstumsmoment, den die Renderschicht animiert.

**Hauptstängel.** Leicht gebogen, nie exakt senkrecht (Spec §7). Die Krümmung
kommt aus dem Seed und ist beschränkt: die Spitze weicht höchstens 18 % der
Höhe seitlich von der Basis ab. Der Stängel verjüngt sich nach oben —
`width` fällt monoton vom Fuss zur Spitze, Verhältnis Spitze zu Fuss zwischen
0.45 und 0.7.

**Segmente.** Der Hauptstängel hat bei `growth = 1` genau 20 Segmente. Bei
kleinerem Wachstum entsprechend weniger, mindestens 1 ab `growth > 0`.
Bei `growth = 0` ist `branches` leer, `sockets` leer, `height` 0, und alle
`bounds` sind 0.

**Verzweigung.** Seitentriebe entstehen ab `growth ≥ 0.35`, gewichtet
stochastisch, Tiefe höchstens 3 (Hauptstängel = Tiefe 0). Anzahl und Länge
skalieren mit `branchiness`. Ein Seitentrieb ist immer kürzer als sein
Elternzweig und setzt nie im untersten Viertel des Elternzweigs an. Zweige
dürfen sich nicht schneiden — zwei Zweige desselben Elternteils halten
mindestens 12° Winkelabstand.

**Blüten-Sockel.** Der Hauptstängel bekommt ab `growth ≥ 0.45` einen
Blüten-Sockel an seiner Spitze (`id` "bloom-0"). Dessen `scale` wächst von
0.35 bei 0.45 auf 1.0 bei `growth = 1`. Seitentriebe ab Tiefe 1 können ab
`growth ≥ 0.7` eigene Blüten-Sockel tragen, deren `scale` höchstens 0.55
beträgt — die Hauptblüte bleibt der Fokus (Spec §6).

**Blatt-Sockel.** Ab `growth ≥ 0.15`. Sie erscheinen nacheinander, nie alle
auf einmal. Zwei Blatt-Sockel am selben Zweig dürfen weder dieselbe Höhe noch
dieselbe `scale` noch denselben Betrag von `angle` haben — Spec §8 verlangt
ausdrücklich unterschiedliche Grössen, Winkel und Höhen und verbietet
Spiegelgleichheit. Sie wechseln die Seite streng abwechselnd (links/rechts), vertikal gestaffelt
über 30–85 % der jeweiligen Zweighöhe; der Hauptstängel trägt zusätzlich 1–2
frühe „Spross"-Blätter unterhalb dieses Bands, die schon ab Wachstum ~0.15–0.22
sichtbar werden.

**Begrenzung — nicht verhandelbar.** `height ≤ maxHeight` und
`bounds.maxX - bounds.minX ≤ maxWidth`, unter *jeder* Kombination aus Seed,
Wachstum und `branchiness`. Wenn die stochastische Verzweigung darüber
hinauswächst, wird das Ergebnis am Ende gleichmässig herunterskaliert, bis es
hineinpasst — nicht abgeschnitten, nicht verschoben. Die Beete stehen dicht
nebeneinander; eine Verletzung überlappt Nachbarbeete.

**`branchiness`** wird auf 0..1 geklemmt, `growth` auf 0..1, `seed` auf eine
Ganzzahl. Ungültige Zahlen (NaN, Infinity) werfen nicht, sondern fallen auf
den Default zurück.

## Was hier NICHT hingehört

Keine Farben, keine Teamfarbe, keine Jahreszeiten, keine Effektzustände, keine
Sway-Animation, keine SVG-Pfade, kein Pixi. Das sind eigene Schichten, die
dieses Skelett benutzen. Das Modul bleibt unter 300 Zeilen.
