# CORE-7 `_core/atmosphere/` Contract (Wave-0-Freeze) — BACKLOG

**Status: vorformuliert 2026-08-06. Bindend für pyr-p4-a/b/c/d/e.**
Begründung der Extraktion: Karte §2 (Spiel Nr. 3 — Referenz-Bedingung aus
`experience-client-framework-reference.md` §5.4 Punkt 6 + Schlusszeile
erfüllt). Quelle des Musters: FLB `rendering/atmosphere/*`
(Controller-Vertrag Referenz §2.1; Aggregator/Noop
`GardenAtmosphereController.ts:203/311`).

**Scope-Grenze (bindend):** Basis-Typen + Noop + Particle-Pool + pure
Wind-Mathe. Fauna/Wetter/konkrete Controller bleiben je Spiel (Vogel/Ei/
Locust/Weather = FLB; Blätter/Glut/Wolken/Glyphen = Pyramid). DeepSea-Retrofit
ist NICHT Teil dieser Wellen.

## 1. Typen + Noop (pyr-p4-a; `_core/atmosphere/{types,noop,index}.ts`)

```ts
/** Ein Controller: kein eigener Ticker, Pool bei Konstruktion fix,
 *  reducedMotion bei Konstruktion eingefroren (Referenz §2.1, Punkte 1-5). */
export interface AtmosphereController {
  update(deltaMs: number): void
  destroy(): void          // idempotent
}

export type AtmosphereQuality = "static" | "low" | "high"

export interface AtmosphereBaseOptions {
  quality: AtmosphereQuality
  reducedMotion: boolean
  /** Seeded RNG aus _core/random — NIE Math.random() im Animationspfad. */
  random: SeededRandom
  /** Injizierte logische Bühne statt GARDEN_LOGICAL_*-Konstanten. */
  stage: { width: number; height: number }
}

/** Quality-Tabelle als Daten: Pool-Größen pro Tier, "static" ⇒ 0. */
export type QualityCounts = Readonly<Record<AtmosphereQuality, number>>

/** Aggregator-Facade einer Experience-Atmosphäre. */
export interface ExperienceAtmosphere extends AtmosphereController {
  setNightMode?(on: boolean): void        // optionaler gemeinsamer Hook
}

/** Strikter No-op mit identischer API — Szenen-Code bleibt verzweigungsfrei
 *  (Muster createNoopAtmosphere, GardenAtmosphereController.ts:311). */
export function createNoopAtmosphere(): ExperienceAtmosphere
```

## 2. Particle-Pool + Wind (pyr-p4-b; `particlePool.ts`, `wind.ts`)

```ts
/** Fixer Sprite-/Slot-Pool: Größe bei Konstruktion aus QualityCounts,
 *  Wiederverwendung statt Laufzeit-Allokation, seeded Phasen. */
export interface ParticleSlot { active: boolean; phase: number; x: number; y: number; data: Record<string, number> }
export function createParticlePool(opts: {
  counts: QualityCounts
  quality: AtmosphereQuality
  random: SeededRandom
  init(slot: ParticleSlot, index: number): void
}): {
  slots: ReadonlyArray<ParticleSlot>
  forEachActive(fn: (slot: ParticleSlot) => void): void
  destroy(): void
}

/** Pure Wind-Mathe — 1:1 aus GardenWindController gehoben („pure Math, kein
 *  Pixi", Referenz §2.2); Bühne injiziert. Byte-gleiche Sequenzen bei
 *  gleichem Seed sind Testpflicht (pyr-p4-e). */
export function createWindSampler(opts: { random: SeededRandom }): {
  sample(tMs: number): { dirX: number; strength: number }
  scheduleGust(tMs: number): void
}
```

## 3. FLB-Umstellung (pyr-p4-c) — Regeln

- NUR Import-Pfade + dünne Adapter; `GardenPalette`/Fauna bleiben in FLB.
- Null Verhaltens-Delta; ZERO test-file edits — muss ein FLB-Test angepasst
  werden, ist der Adapter falsch (CORE-4-Regel der Tiefsee-Welle 3).
- FLB-Konstanten (`BIRD_COUNTS` etc.) bleiben in
  `garden-atmosphere.constants.ts`, tippen aber auf `QualityCounts`.

## 4. Pyramid-Atmosphäre (pyr-p4-d) — Roster

| Controller | Pool (high/low/static) | Verhalten |
|---|---|---|
| Blätter (jungle leaves) | 12 / 6 / 0 | Wind-getrieben (createWindSampler), `jungleMid`-Tint, driftet über die Bühne |
| Fackel-Glut (torch embers) | 8 / 4 / 0 | Puls + aufsteigende Funken an Terrassen-Fackelpunkten, `torch`/`gold`; kein Blinken < 3 Hz (WCAG 2.3.1, FLB-Blitz-Präzedenz) |
| Wolken | 3 / 2 / 0 (statisch sichtbar) | langsame Parallaxe im `layer-sky` |
| Glyphen-Puls | 4 / 2 / 0 | Alpha-Puls auf `layer-glyph-decor`-Kindern, `glyph`/`jade` |

Aggregator `createPyramidAtmosphere(opts): ExperienceAtmosphere`;
`quality === "static"` ⇒ `createNoopAtmosphere()`. Einhängung: PyramidScene-
Ticker ruft `atmosphere.update(deltaMs)` (Szene besitzt den Ticker).
reducedMotion ⇒ statisch-sichtbar (Wolken/Glut stehen, nichts versteckt).
