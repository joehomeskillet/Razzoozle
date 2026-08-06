# Verdrahtungs-Contract: Pyramid-Assets aktivieren (2026-08-06)

**Befund (Fable-5-Fixplan, verifiziert):** Loader, `ClimberView` und
`PyramidAtmosphereController` sind fertig gebaut — und haben **null Aufrufer**.
Die Vecteezy-Figuren und Glyphen liegen ungenutzt im Repo, die Szene malt
Ersatz-Primitive. Diese Welle schreibt **keinen neuen Renderer**, sie verdrahtet
nur das Vorhandene.

Belege:
- `rendering/PyramidScene.ts:166` ruft `createPyramidLayers(palette, stepCount)` — der dritte Parameter `assets?` existiert seit p5-c2, wird nie befüllt.
- `rendering/climberSlots.ts` enthält 0 Referenzen auf `ClimberView` — malt eigene Ellipsen.
- `attachPyramidPixiApplication.ts` enthält 0 Referenzen auf `loadPyramidSceneAssets`.
- `PyramidAtmosphereController` wird außerhalb seines eigenen Ordners/Tests nirgends erwähnt.

## Eingefrorene Signaturen (Wave-0-Freeze — alle WPs bauen dagegen)

Vorhanden, unverändert nutzen:

```ts
// assets/loadPyramidSceneAssets.ts
export async function loadPyramidSceneAssets(): Promise<PyramidSceneLoadedAssets>
export interface PyramidSceneLoadedAssets {
  layers: PyramidLayerAssets           // → createPyramidLayers 3. Parameter
  figures: PyramidFigureTextures       // { climberPose?, chiefDancer?, rainDancer? }
  texturesByAlias: Partial<Record<PyramidSceneAssetAlias, Texture>>
  diagnostics: PyramidAssetDiagnostics
  complete: boolean
  release?: () => void
}

// rendering/pyramidLayers.ts (bereits additiv)
export function createPyramidLayers(palette, stepCount, assets?: PyramidLayerAssets): PyramidLayerSet

// rendering/ClimberView.ts
export class ClimberView {
  constructor(options: {
    teamTint: number; teamName: string; teamSymbol: string; ink: number
    sheets?: Partial<Record<PyramidFigureAssetAlias, Texture>>
  })
}
```

Neu einzufrieren (additiv, optional — kein bestehender Aufrufer bricht):

```ts
// rendering/climberSlots.ts
export function createClimberSlots(
  parent: Container,
  palette: PyramidPalette,
  resolveColor: ThemeColorResolver = resolveThemeTokenColor,
  sheets?: Partial<Record<PyramidFigureAssetAlias, Texture>>,   // NEU, letzter Parameter
): { reconcile(...): void; get(...): ClimberSlot | undefined; all(): …; destroy(): void }

// rendering/PyramidScene.ts — Konstruktor-/Factory-Optionen
interface PyramidSceneOptions {
  …bestehende Felder unverändert…
  assets?: PyramidSceneLoadedAssets   // NEU, optional
}

// attachPyramidPixiApplication.ts — AttachPyramidPixiOptions
interface AttachPyramidPixiOptions {
  …bestehende Felder unverändert…
  /** Test-Injektion; ohne Angabe lädt der Attach-Pfad selbst. */
  assets?: PyramidSceneLoadedAssets
  /** Default true; false = rein prozedural (Preview/Tests). */
  loadAssets?: boolean
}
```

## Regeln für alle WPs dieser Welle

1. **Fehler-Toleranz ist Pflicht.** `loadPyramidSceneAssets()` darf nie werfen; schlägt es fehl oder fehlt eine Textur, rendert der prozedurale Pfad unverändert weiter. Kein `await` blockiert den ersten Frame — Szene startet prozedural, Sprites hydrieren nach.
2. **Layer-Labels, Snapshot-API und `getE2EIdentity` bleiben byte-identisch.** e2e-Tests (`e2e/helpers/pyramid.ts`, 10-Label-Contract) dürfen nicht brechen.
3. Keine neuen Assets beschaffen (das läuft separat), kein `Math.random`, kein hartes Hex, `reducedMotion` respektieren, `destroy` idempotent und vollständig (inkl. `release?.()` des Loaders).
4. Gates je WP: `vitest run src/experiences/pyramid/` · `-r run types` · `run tokens:validate` — Ausgaben verbatim in den Report.

## WPs (datei-disjunkt, parallel dispatchbar)

| WP | Zieldatei | Inhalt |
|---|---|---|
| **W-1** | `attachPyramidPixiApplication.ts` | `loadPyramidSceneAssets()` aufrufen (nicht-blockierend, try/catch → undefined), Ergebnis in die Scene-Optionen geben; `assets`/`loadAssets` aus dem Freeze ergänzen; `release?.()` im dispose-Pfad. |
| **W-2** | `rendering/PyramidScene.ts` | `assets` aus den Optionen an `createPyramidLayers(palette, stepCount, assets?.layers)` und an `createClimberSlots(…, assets?.figures)` durchreichen. Sonst nichts. |
| **W-3** | `rendering/climberSlots.ts` | Eigene Ellipsen-Zeichnung durch `ClimberView` ersetzen (Team-Tint/Name/Symbol/ink wie bisher), optionalen `sheets`-Parameter durchreichen. Fallback bleibt ClimberViews eigener Graphics-Pfad. |
| **W-4** | `rendering/PyramidScene.ts` (nach W-2) | `onTick`-Stub durch Mount des `PyramidAtmosphereController` ersetzen (update im Ticker, destroy im Cleanup, reducedMotion-Pfad). |
| **W-5** | `__tests__/` | Tests: Loader-Fehler → prozeduraler Fallback rendert; Sprites erscheinen bei vorhandenen Texturen; Layer-Contract unverändert. |
