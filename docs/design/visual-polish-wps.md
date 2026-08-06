# Visual-Polish-Flut: Tiefsee + Pyramide auf Blüten-Battle-Niveau (2026-08-06)

**Owner-Direktive:** „optisch aufpolieren wie blüttenbattle … keine assets usw."
Beide Szenen wirken flach (Flat-Fills, harte Outlines, leere Flächen). Messlatte
ist die Garden-Szene (FLB): Dichte, Tiefenstaffelung, weiche Übergänge, Licht,
Atmosphäre. Politur ist **rein prozedural** (Pixi Graphics) — keine Sprites,
keine Texturen, keine neuen Bild-Assets, keine Asset-Loader.

## Referenz-Dateien (Idiome ÜBERNEHMEN, nicht neu erfinden)

- `packages/web/src/experiences/flower-battle/rendering/gardenLayers.ts` — Kulissen: Himmel, Wolkenbänke, Hügelstaffelung, Baum-Silhouetten, Boden-Streuung
- `packages/web/src/experiences/flower-battle/rendering/gardenPalette.ts` — Token→Pixi-Farb-Handling, Abtönungen
- `packages/web/src/experiences/flower-battle/flower-battle-motion.ts` — Sway/Bob-Idiome (sin + Phasen-Offset pro Instanz)
- `packages/web/src/experiences/_core/atmosphere/` — particlePool + wind (Partikel IMMER hierüber)
- `packages/web/src/experiences/_core/random/` — SeededRandom (Mulberry32)

## Was FLB visuell ausmacht (Checkliste je WP anwenden)

1. **Keine leeren Flächen** — jede Zone trägt Detail (Streu-Elemente, Silhouetten, Nuancen).
2. **Tiefe über Staffelung** — 2–3 Silhouetten-Ebenen desselben Motivs in abgestuften Farben/Helligkeiten (fern = heller/entsättigter, nah = dunkler/satter).
3. **Weiche Übergänge** — Verläufe über gestapelte Alpha-Shapes statt harter Bandkanten.
4. **Licht als Moment** — ein Glow/Halo-Punkt (Sonne/Bio-Licht) mit Alpha-Falloff-Kreisen, kein Filter.
5. **Outlines zurücknehmen** — keine schwarzen 100 %-Konturen; wenn Kontur, dann dunklere Tönung der Füllfarbe mit reduzierter Alpha.
6. **Organische Kanten** — bezier/arc statt reiner Rechtecke, Unregelmäßigkeit via SeededRandom.
7. **Leben** — dezente Dauerbewegung (Sway/Bob/Drift) mit Phasen-Offsets; `reducedMotion` = Endzustand ohne Animation.

## Harte Verbote (jedes WP)

- KEINE neuen Assets/Sprites/Texturen/`Assets.load`/SVG-Importe.
- KEINE Pixi-Filter (BlurFilter etc.) — nur Graphics, Alpha, `blendMode`.
- KEINE neuen Layer-Labels; Layer-Contracts (`trenchLayers` 9 Labels, `pyramidLayers` 10 Labels) und Snapshot-APIs bleiben eingefroren. Politur findet INNERHALB bestehender Layer-Painter statt.
- KEIN `Math.random`/`Date.now` — nur SeededRandom mit Szenen-Seed.
- Bestehende exportierte Signaturen unverändert (additive optionale Parameter erlaubt).
- Farben NUR über Palette-Token (deepSeaPalette/pyramidPalette; neue Töne als abgeleitete Mischung bestehender Token oder neues Token via theme-tokens — kein hartes Hex im Painter).
- Bestehende Tests müssen grün bleiben; deterministische Painter-Tests anpassen ist ok, Assertions-Abschwächung ohne Grund nicht.

## WP-Tabelle

### Welle A (datei-disjunkt, parallel)

| WP | Datei (1 pro WP) | Politur-Checkliste |
|---|---|---|
| DS-V1 | `deep-sea/rendering/trenchLayers.ts` | Wasser: mehrstufiger Vertikal-Verlauf statt 3 harter Bänder (gestapelte Alpha-Shapes, weiche Kanten via überlappende Zonen). Licht-Shafts: schräge Trapeze mit Alpha-Falloff, 2 Helligkeiten. Felsen: 2 Silhouetten-Ebenen mit organischen bezier-Kanten + Farbstaffelung. Boden: Sand-Wellenlinie, Stein-Streuung, vereinzelte Seestern-/Muschel-Formen. bio-decor: Kelp-Stängel (bezier, 3–5 Segmente) in Gruppen + Korallen-Fächer, Bio-Glows verfeinern. |
| DS-V2 | `deep-sea/rendering/fishSlot.ts` | Fischkörper als Tropfenform (bezier) statt Ellipse; Schwanzflosse separat mit Wedel-Sway (sin, Phase pro Fisch); Rücken-/Bauchflosse; Auge mit Pupille + Glanzpunkt; Kiemenlinie; Streak-/Streifen-Nuance aus Team-/Rank-Ton; Reaktions-Mimik (happy hüpft, sad sinkt kurz) verfeinern; Label-Lesbarkeit (dezenter dunkler Halbtransparenz-Pill hinter Text). |
| PY-V1 | `pyramid/rendering/buildPyramidStructure.ts` | Schwarze Outlines ersetzen durch dunklere Ton-Kontur mit Alpha ≤0.35; Stufen: Stein-Fugen (vertikale Kurz-Linien versetzt je Reihe, SeededRandom), Verwitterungs-Nuancen (hellere/dunklere Patches), Moos-Akzente an Kanten (kleine grüne Bögen); zentrale Treppe vom Fuß zur Kappe; Gold-Kappe mit Glanz-Facette; Frieze-Dreiecke in Stein-Ton integrieren (statt Türkis-Konfetti-Look). |
| PY-V2 | `pyramid/rendering/buildJungleLayers.ts` | Jungle nach FLB-Vorbild: 2–3 Baum-Silhouetten-Ebenen (Rund- und Kegelkronen gemischt, Farbstaffelung fern→nah), Farn-/Blattwedel im Vordergrund-Layer, Boden-Streuung (Gras-Büschel, Steine, Büsche) über die ganze Bodenzone, vereinzelte Blüten-Akzente. Leere Flächen links/rechts der Pyramide füllen. |
| PY-V3 | `pyramid/rendering/pyramidLayers.ts` | Himmel: Vertikal-Verlauf (Zenit→Horizont) statt Flat; Wolkenbänke nach FLB-Idiom (überlappende Rundformen, hellerer Rim, 2 Ebenen mit Drift); Sonne: Kern + 2 Halo-Ringe mit Alpha-Falloff + dezente Strahlen; Horizont-Dunst (helle Alpha-Zone überm Jungle). Nur die sky/sun/Hintergrund-Painter dieser Datei anfassen — Struktur/Jungle-Builder-Aufrufe unverändert. |

### Welle B (nach Welle A)

| WP | Datei(en) | Inhalt |
|---|---|---|
| DS-V3 | `deep-sea/rendering/sharkView.ts` (neu) + `TrenchScene.ts` (Hook) | Prozeduraler Hai (Graphics-Silhouette: Torpedo-Körper, Rückenflosse, Schwanz, Kiemen; Token `--deep-sea-predator`). Idle: langsame Patrol im `layer-predators` (seeded Bahn, hinter den Fischen). Reaktion: bei `lastCorrect === false`-Edge (Andockpunkt `TrenchScene.ts:191`) beschleunigter Vorbeizug nahe der Lane des Spielers + Fisch-Shake bleibt. reducedMotion: statische Silhouette am Rand. |
| DS-V4 | `deep-sea/rendering/deepSeaAtmosphere.ts` (neu) + `TrenchScene.ts` (Hook, NACH DS-V3-Merge) | Marine-Schnee/Plankton via `_core/atmosphere` particlePool (langsames Sinken + Drift), dezente Leucht-Punkte in der Tiefe; Vignette (Rand-Abdunklung via Alpha-Shapes im HUD-nahen Layer, kein Filter). |
| PY-V4 | `pyramid/rendering/ClimberView.ts` | Prozeduraler Fallback-Pfad aufwerten: kleine Figur (Kopf, Rumpf, Arme/Beine als Kapsel-Shapes, Team-Tint, Stirnband-Akzent) statt Kreis; Kletter-Bob (Arm-/Bein-Pendel via sin) beim Step-Wechsel; Jubelpose bei `final`. Sprite-Zweig unangetastet lassen. |
| PY-V5 | `pyramid/rendering/atmosphere/PyramidAtmosphereController.ts` | Partikel-Tuning: Staub-Motes im Sonnenlicht, 1–2 Vogel-Silhouetten-Züge (V-Form, seltener Durchflug), Blatt-Flattern nahe Jungle-Kanten. Budgets klein halten (Pool-Limits beachten). |

## Gates (jedes WP, verbatim in den Report)

1. `pnpm --config.verify-deps-before-run=false --filter web exec vitest run src/experiences/<szene>/`
2. `pnpm --config.verify-deps-before-run=false -r run types`
3. `pnpm --config.verify-deps-before-run=false run tokens:validate`

Visuelles Gate macht der Orchestrator (Preview-Screenshot vor/nach Merge, Vergleich gegen Garden-Referenz). Worker liefern KEINE Screenshots.
