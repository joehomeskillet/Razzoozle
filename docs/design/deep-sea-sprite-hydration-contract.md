# Deep-Sea Sprite-Hydration — eingefrorener Contract

**Status:** bindend für die Arbeitspakete `dshyd-*`. Autor: Fable (Orchestrator).
**Datum:** 2026-08-07
**Revisions:** 2026-08-07 (dsbug-1) Flora-Gruppe in Korallen und Kelp getrennt, da alphabetische Sortierung Mismatches verursachte.

## Ausgangslage

Der Loader lädt 59 Texturen und die Szene wirft sie weg. `TrenchScene.ts:250`
enthält wörtlich `void assets`, mit dem Kommentar `:111-112`, dass die
Layer-Builder noch keine Asset-Parameter annehmen. Weder `createTrenchLayers`
(`trenchLayers.ts:531`, nimmt nur die Palette) noch `createFishSlot`
(`fishSlot.ts:447`) haben einen Textur-Parameter; `buildFishEnsemble`
(`fishSlot.ts:357-429`) zeichnet den Fisch vollständig aus `Graphics`.
`sharkView.ts` wird nirgends instanziiert.

Dieser Contract friert die Signaturen ein, damit die vier Arbeitspakete parallel
gebaut werden können, ohne aneinander vorbeizulaufen. Das ist die Lehre aus der
Vorsession: Registry, Loader und Renderer waren einzeln grün und passten
trotzdem nicht zusammen.

## 1. Form der Texturen

Der Loader liefert je Gruppe ein `Partial<Record<Alias, Texture>>`
(`loadDeepSeaSceneAssets.ts:235-249`, über `pickAliasGroup`). Die Renderer
bekommen stattdessen **Arrays**, weil sie per Index auswählen.

Die Umwandlung passiert an **genau einer** Stelle, in `TrenchScene`:

```ts
// alias-sortiert, damit die Zuordnung über Läufe hinweg deterministisch ist
function toTextureList(group: Partial<Record<string, Texture>>): Texture[]
```

Alias-Sortierung ist Pflicht — `Object.values` allein garantiert keine stabile
Reihenfolge über Ladepfade hinweg, und die Fisch-Zuordnung muss reproduzierbar
sein.

**Wichtig für Flora:** Da die Loader-Gruppen deterministisch sortiert werden,
müssen Motiv-Typen mit verschiedenen Präfixen (z.B. `coral_*` vs. `kelp_*`)
**getrennte Gruppen** sein. Sind sie gemischt, sortieren alle `coral_` vor
`kelp_` alphabetisch, und Index-basierte Zugriffe greifen den falschen Typ.

## 2. Eingefrorene Signaturen

```ts
// trenchLayers.ts
export interface TrenchLayerTextures {
  coral: Texture[]     // coral_*
  kelp: Texture[]      // kelp_*
  terrain: Texture[]   // rock_*
  decor: Texture[]     // decor_*
}
export function createTrenchLayers(
  palette: DeepSeaPalette,
  textures?: TrenchLayerTextures,   // fehlt sie, bleibt es beim prozeduralen Pfad
): TrenchLayerSet

// fishSlot.ts — die Textur wird ÜBERGEBEN, nicht im Slot gewürfelt
export function createFishSlot(
  palette: DeepSeaPalette,
  reducedMotion: boolean,
  playerId: string,
  initialTargetX: number,
  fishTexture?: Texture,            // fehlt sie, bleibt es bei buildFishEnsemble
): FishSlot

// sharkView.ts — bereits Gegenstand von dsfix-1
textures?: Texture[]                // vorher fälschlich Array<Sprite>
```

Alle Textur-Parameter sind **optional**. Damit laufen die bestehenden Aufrufe
und Tests unverändert weiter, und der prozedurale Pfad bleibt als Fallback
erhalten — er ist zugleich der `reducedMotion`-Pfad.

## 3. Zuständigkeiten (file-disjunkt)

| WP | Datei | Aufgabe |
|----|-------|---------|
| `dshyd-1` | `rendering/trenchLayers.ts` | `TrenchLayerTextures` mit coral/kelp (getrennt!) + terrain/decor als Sprites hydrieren statt prozedural malen. Die 9 Labels in `TRENCH_LAYER_LABELS:28-38` sind eingefrorener e2e-Contract und bleiben unverändert. |
| `dshyd-2` | `rendering/fishSlot.ts` | `fishTexture` annehmen und statt `buildFishEnsemble` verwenden. Label-Pill, Rang-Streifen und Bewegung bleiben. |
| `dshyd-3` | `rendering/TrenchScene.ts` | `toTextureList`-Adapter, `void assets` entfernen, Texturen an Layer und Slots verteilen (Fisch pro `playerId` deterministisch), `sharkView` einhängen. |
| `dshyd-4` | `assets/deep-sea-scene-asset-urls.ts` | `DEEP_SEA_SCENE_REQUIRED_ALIASES` ist `[]` (`:147-148`), dadurch ist `complete` **immer** true, auch wenn alle 59 Texturen fehlschlagen. Mit den tatsächlich benötigten Aliasen füllen. |

## 4. sharkView-Einhängung (Detail für `dshyd-3`)

Andockpunkt ist die Reaktions-Kante in `TrenchScene.ts:199-201`:

```ts
if (player.lastCorrect === false && slot.lastCorrect !== false) {
  slot.reaction.shake()
}
```

Dort verfügbar: `player` (playerId, progress, rank, streak, lastCorrect, name),
`slot` (u. a. `.laneY`, `.root`), `targetX` (`:176`), im Closure `palette`,
`reducedMotion`, `layers`. Ziel-Container ist der bereits vorhandene leere
Anchor `layers.predators` (`trenchLayers.ts:483`). `shark.update(deltaMs)`
gehört in den Ticker (`:142-154`), `shark.destroy()` in `destroy()` (`:237-246`).

## 5. Doppelte Implementierungen auflösen

`paintSeafloorDecor`, `drawStarfish` und `drawShell` (`trenchLayers.ts:249-294`)
malen prozedural dieselben Motive, die der Loader als `terrain`/`decor` liefert.
Bei vorhandenen Texturen gewinnt das Sprite; der prozedurale Zweig bleibt als
Fallback stehen und wird nicht zusätzlich gezeichnet — sonst entsteht dasselbe
Doppelungsproblem wie bei der Pyramide.

## 6. Gate

`pnpm vitest run packages/web/src/experiences/deep-sea`, `pnpm exec tsc --noEmit
-p packages/web`, `pnpm tokens:validate`. Der 9-Label-Contract muss unverändert
über `getE2EIdentity().layerLabels` (`TrenchScene.ts:226`) ausgeliefert werden.
