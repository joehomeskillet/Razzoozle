# Experience-Client-Framework — Referenz (Stand 2026-08-05)

**Zweck:** Übergabe-Grundlage für die Session, die das nächste Spiel/Experience
auf Blüten-Battle-Basis plant. Beschreibt den **tatsächlich gemergten Stand**
(Seasons V1, locust_swarm, Vote-Lifecycle-Fix #1208, AAA-Pflanze mit finalem
Skelett-Renderer, Vendor-Deko, Brand-Welle; Tip `c8118e10f`) — nicht ältere
SDD-Pläne. Wo SDDs vom Code abweichen, gilt der Code; Abweichungen sind unten
explizit markiert. Alle Anker im Format `datei:symbol` bzw. `datei:zeile`
(Zeilen auf Tip `c8118e10f`).

Leser-Annahme: kennt das Repo NICHT. Pfade sind relativ zum Repo-Root
(`source/`). Der gesamte Client-Experience-Code liegt unter
`packages/web/src/experiences/`; heute existiert dort genau **eine** volle
Experience (`flower-battle/`) plus ein kleines `shared/`-Paket. Pyramide und
Tiefsee sind geplant, aber **nicht** im Code vorhanden.

---

## 1. Experience-Container (packages/web/src/experiences/flower-battle/)

### 1.1 Render-Route: Envelope → Display → Canvas-Host

- `packages/web/src/features/game/components/display/ExperienceDisplay.tsx:25`
  brancht auf `data.mode === "flowerBattle"` und rendert
  `FlowerBattleDisplay`. Das ist der einzige Produktions-Einstieg.
- `packages/web/src/experiences/flower-battle/FlowerBattleDisplay.tsx:27`
  (`FlowerBattleDisplay`) ist **rein präsentational, kein lokaler State**:
  liest aus dem `game:experience`-Envelope (`ExperienceTransition`) nur
  `payload.data.state.teams`, `state.background.seed`,
  `state.background.recipeVersion` und `data.phase`. Content-frei per Design:
  nie Fragetext. Setzt Safe-Area-CSS-Variablen als Defaults
  (`--experience-safe-top` etc., Zeilen 47–51) und stapelt: Pixi-Canvas z=0,
  Atmosphäre-Overlay z=5, React-HUD z=20.
- Envelope-Typ: `packages/common/src/types/game/experience.ts:14`
  (`ExperienceTransition`) mit `payload.data.state: FlowerBattleState`
  (Zeile 66). **Hand-gespiegelt** aus `rust/protocol` — nicht generiert.

### 1.2 GardenBattleCanvasHost — Pixi-Lifecycle-Shell

`packages/web/src/experiences/flower-battle/GardenBattleCanvasHost.tsx:296`
(`GardenBattleCanvasHost`) besitzt Mount/Resize/Visibility/Destroy der
PixiJS-Application und ist die Grenze React ↔ Pixi:

- **Attach:** ein Effekt (Zeile 410) ruft
  `attachGardenPixiApplication(canvas, {...})` und hält `dispose` in einer
  Ref. `attachOptions`/`environment` laufen über Refs, damit Parent-Rerenders
  **nie** re-initialisieren (Kommentar Zeile 336, Dep-Array Zeile 483).
- **Qualität:** `resolveGardenRenderQuality` (Zeile 155): `static` gewinnt
  immer; `prefers-reduced-motion` stuft `high → low` ab. `static` oder
  Init-Fehler ⇒ DOM-Fallback `GardenStaticFallback` → `FlowerGardenScene`
  (DOM-Szene, kein WebGL). Zusätzlich eigener Error-Boundary
  (`GardenCanvasErrorBoundary`, Zeile 249) um den Canvas-Teilbaum.
- **Snapshot-Threading (der zentrale Datenpfad):** Effekt Zeile 486–497 ruft
  `scene.updateSnapshot({ teams: [{name, growthStage, effects}], phase,
  gameSeed: seed })` auf **derselben** Szenen-Instanz — nie Remount. `effects`
  wird seit dem Locust-Merge (`4b7ded7bd`) durchgereicht.
- **Roster-Puffer:** letzter nicht-leerer Team-Stand wird in einer Ref
  gehalten (Zeile 356–361), damit leere Wire-Pakete die HUD-Karten nicht
  blanken.
- **Event-Bubble:** abonniert `EVENTS.FLOWER_BATTLE.POWERUP_APPLIED`
  (Zeile 365) und rendert `FlowerEventBubble` (DOM, ersetzt statt stapelt).
- **E2E-Probe:** nur mit URL-Param `?gardenE2EProbe=1` (Zeile 57,
  `GARDEN_E2E_PROBE_PARAM`) wird ein nicht-enumerierbares Canvas-Property
  `__razzoozleGardenE2E` publiziert (Zeile 101–135) mit `getE2EIdentity()` /
  `getLayoutDiagnostics()` / `getExperienceLayoutDiagnostics()` — kein
  Window-Global.
- **DOM-Overlays über dem Canvas:** `GardenTeamOverlay` (Team-Karten,
  per ResizeObserver ans Canvas-Maß gekoppelt, Zeile 381–408). Der Canvas
  selbst ist strikt `block h-full w-full` — **kein** transform/filter
  (Blur-Falle, Kommentar Zeile 569–579).

`attachGardenPixiApplication.ts` (gleicher Ordner): Application-Init →
`loadGardenSceneAssets` (SVG-Bundle) → `createGardenScene` mit Texturen →
ResizeObserver + Visibility-Pause → idempotentes Dispose. `quality` wird
verbatim in `atmosphere.quality` gespiegelt (Zeile 345–355).

### 1.3 GardenScene — prozedurale Szene, Snapshot-Diffing, Edge-Trigger

`packages/web/src/experiences/flower-battle/rendering/GardenScene.ts:355`
(`createGardenScene`) baut **einen** stabilen Root-Container mit geordneten
Layern und implementiert das Muster, das jede künftige Experience kopieren
sollte:

- **Snapshot-Contract:** `GardenSceneSnapshot` (Zeile 222): `teams[]`
  (`name`, `growthStage`, `effects?: string[]`), `phase?`, `gameSeed?`,
  `season?: GardenSceneSeasonSnapshot` (Zeile 120: `weather`, `finaleNight`,
  `mode`, `kind`). `updateSnapshot` (Zeile 990) mutiert nur bestehende
  Objekte; Anker/Root bleiben identitätsstabil (E2E-Probe SDD §30:
  `revision`-Zähler, Zeile 1104).
- **Edge-Trigger-Muster** (der wichtigste Idiom-Baustein — Setter feuern nur
  auf echten Übergängen, nie pro Snapshot):
  - Growth-Puff: `nextGrowth !== prevGrowth` ⇒ `growthPuffs[i].spawn(...)`
    mit Intensität 1.0 bei Makro-Stufenwechsel, sonst 0.45 (Zeile 1029–1035).
  - Locust: `team.effects.includes("locust_swarm")`-Flanke ⇒
    `locusts[i].attack(anchor)` / `.release(anchor)` (Zeile 1046–1054,
    Guard-Array `locustActive`).
  - Wetter: `lastWeatherKind`-Guard ⇒ `weatherController.setWeather(kind)`
    (Zeile 1062–1066). Nur `rain|thunderstorm|snow` werden hier gerendert
    (`GardenWeatherKind`, Zeile 97) — die 4 Powerup-Wetter laufen anderswo.
  - Finale-Nacht: `lastFinaleNight`-Guard ⇒ `setSkyFinaleNight` +
    `atmosphere.setNightMode` + Boden-Dim-Rampe (Zeile 1070–1083;
    reducedMotion snapt statt zu faden, Fade-Konstante Zeile 172).
  - Herbst-Laub: `computeSeasonalLeavesEnabled` (Zeile 148, pure Funktion,
    exportiert für Tests): `mode off/fehlt ⇒ true` (Wind-only-Verhalten),
    sonst nur `kind === "autumn"`.
- **Team-Slots:** `rebuildPlotsForCount` (Zeile 729) läuft **nur** bei
  Team-Count-Wechsel: `computePlotAnchors` (`plotAnchors.ts`, max 4 Teams),
  `syncPlotSoil`, Plant-Views wachsen/schrumpfen per Index-Reuse (parallel
  dazu `growthPuffs[]`, `locusts[]`, `locustActive[]`, `teamNames[]`).
  Layout-Minimum 2 Anker auch bei 1 Team (Zeile 996).
- **Plant-Seed:** `derivePlantSeed(gameSeed, teamIdentity)` (Zeile 197):
  `"{gameSeed}:{team_id-slug}"` durch `createSeededRandom` → int. Ohne
  gameSeed degradiert es dokumentiert auf Team-Identität allein.
- **Ticker:** ein `onTick` (Zeile 543) treibt alles: Wolken-Parallaxe,
  Boden-Nacht-Rampe, `atmosphere.update(deltaMs)`, Weather, Puffs, Locusts,
  `SkeletonPlantView.update`. Delta hart geklemmt auf `[0, 50] ms`.
- **Destroy-Ordnung** (Zeile 1107): Atmosphäre → WeatherController (besitzt
  gebackene Texturen!) → Ticker-Remove → Puffs → Locusts → Plants → Root.
  Reihenfolge ist Kontrakt (Racing-Kommentar je Schritt).
- **Viewport:** festes logisches 1920×1080
  (`rendering/gardenViewport.ts:10`), `fitLogicalViewport` = cover-fit
  (bewusst croppen statt Balken), `computeVisibleLogicalRect` liefert das
  sichtbare Band; `updateLayout` zieht Sky-Objekte + Anker dort hinein
  (Safe-Content-Contract §16.2, `getLayoutDiagnostics` Zeile 901).

### 1.4 Season-Threading — ehrlicher Stand (SDD-Korrektur)

Szenen-seitig ist Seasons V1 **fertig** (Weather-Controller, Finale-Nacht,
Herbst-Gate, HUD-Season-Zeile). Aber:

- Der Wire-Typ trägt Season: `rust/protocol/bindings/FlowerBattleState.ts:16`
  (`season: FlowerBattleSeasonState`).
- Der **hand-gespiegelte Client-Typ trägt sie NICHT**:
  `packages/common/src/types/game/experience.ts:66` (`FlowerBattleState`)
  hat kein `season`-Feld.
- Folglich befüllt `GardenBattleCanvasHost` `snapshot.season` **nicht**
  (updateSnapshot-Aufruf Zeile 488–497 hat kein `season`), und
  `FlowerBattleDisplay` reicht auch keine `season`-Prop an
  `FlowerBattlePresenterHud` (Aufruf Zeile 76–80: nur `teams`, `sunPoints`).
  `FlowerBattlePresenterHud.tsx` und `FlowerBattlePlayerStatus.tsx` haben die
  optionale `season?: FlowerBattleSeasonHudState`-Prop fertig implementiert
  (Sichtbarkeitsregel `shouldRenderSeasonRow`,
  `FlowerBattlePresenterHud.tsx:125`), aber kein Produktions-Caller setzt
  sie. Das ist der dokumentierte "Blind-Contract"-Zustand
  (`GardenScene.ts:115–138`); Tests treiben `season` direkt via
  `scene.updateSnapshot(...)`.
- **Erste offene Client-Aufgabe für Seasons:** `season` in den Payload-Mirror
  aufnehmen und in Display/Host/HUD durchfädeln. Die Szene braucht dafür
  keine Änderung.

Weitere SDD-Korrektur: `rendering/eventBanner.ts` **existiert längst**
(Pixi-Event-Banner im `layer-event-banner`, WP-PRESENTER-5) — entgegen
Seasons-SDD §8, das ihn als offen führte. Produktion nutzt für
Powerup-Events derzeit die DOM-`FlowerEventBubble`; der Pixi-Banner ist
gebaut und getestet, aber nicht der aktive Pfad.

### 1.5 gardenLayers — 18-Layer-Stack + Builder

`rendering/gardenLayers.ts:33` (`LAYER_LABELS`) ist der **z-Order-Kontrakt**
(Tests hängen an der Kind-Reihenfolge), 18 Layer:

```
layer-sky → layer-sky-life → layer-distant-hills → layer-distant-bushes
→ layer-sky-life-foreground → layer-grass → layer-far-trees → layer-mid-trees
→ layer-near-trees → layer-fence → layer-soil-plots → layer-flower-teams
→ layer-weather → layer-powerup → layer-ambient → layer-foreground-frame
→ layer-presenter-hud → layer-event-banner
```

- `createGardenLayers(palette, assets?)` (Zeile 1346) ruft je Layer einen
  `build*Layer`-Builder. Jeder Builder ist **Sprite-hydriert mit
  prozeduralem Fallback**: liegt die Textur im optionalen
  `LayerAssets`-Map (Zeile 102) vor, wird ein Sprite montiert, sonst
  Graphics-Zeichnung — dadurch bleiben Tests ohne Assets grün.
  Aliase `plots`/`actors` (Zeile 1418–1419) sind Rückwärts-Kompat für
  `soilPlots`/`flowerTeams`.
- `syncPlotSoil` (Zeile 1449): zeichnet Beet-Hügel an den Ankern neu (nur
  bei Team-Count-Wechsel), Kontakt-Schatten am **Topf-Fuß** via
  `potFootOffset` aus SkeletonPlantView — nicht am Roh-Anker (Hutkrempen-Bug,
  Kommentar Zeile 1466–1468).
- `setSkyFinaleNight` (Zeile 517): pure Sichtbarkeits-Toggles auf vorgebauten
  Kindern (`night-sky` vs `sky-sprite`, `moon-group` vs `sun-*`) — Hard-Cut,
  kein Rebuild, Position bleibt bei `layoutSkyForVisibleRect` (Zeile 474).
- `setGroundNightTintAmount(layers, t)` (Zeile 576): dimmt die 8
  Boden-Layer-Keys (`GROUND_NIGHT_TINT_LAYER_KEYS`, Zeile 550) per
  Container-`tint` (kaskadiert in PixiJS v8 auf alle Descendants — kein
  Re-Bake). FX/HUD-Layer bewusst ausgenommen. Rampe besitzt die Szene.

### 1.6 gardenPalette + Token-Pipeline

- `rendering/gardenPalette.ts:23` (`GardenPalette`): jede Farbe ist ein
  aufgelöster `--flower-battle-*`-Token (Map `GARDEN_PALETTE_TOKENS`,
  Zeile 69). Auflösung: `rendering/resolveThemeColor.ts`
  (`resolveThemeTokenColor`) über `getThemeTokenCssVar` + `getComputedStyle`;
  `color-mix()`-Ketten werden rekursiv aufgelöst (SDD #992), unauflösbare
  Tokens werfen `ThemeTokenColorError` ⇒ Host fällt auf DOM-Szene zurück.
  **Keine Hex-Literale im Szenen-Code** — Governance-Regel des Repos.
- **Die dreifach bewiesene Grün-Token-Falle:** mehrere semantisch
  verschiedene Palette-Kanäle lösen auf **dasselbe Grün** auf
  (`foreground`/`bushBack`/`bushMid`/`midground`/`plantStem`/`plantLeaf`
  ⇒ alle `--flower-battle-bush`, Zeile 77–87). Drei reale Bugs daraus:
  1. Team-Blüten aus Palette-Kanälen getönt ⇒ Teams 1–3 wuschen ins Grün;
     Fix: Team-Tints IMMER aus `--team-red/blue/green/yellow`
     (`resolveTeamPlotColors`, Zeile 116; `GardenScene.ts:651` /
     `ensureTeamTints`, Kommentar Zeile 653–655).
  2. Thunderstorm-Blitz in `foreground` gezeichnet ⇒ las sich pflanzengrün
     statt Ink (`GardenWeatherController.ts:389–393`).
  3. Deshalb existiert seit WP-SEASON-1B das **neue Feld
     `GardenPalette.ink`** (`gardenPalette.ts:47–55`, Token
     `--flower-battle-ink`): dedizierte dunkle Kontur-Farbe für
     Outlines/Strokes. Regel: alles, was als Tusche-Kontur lesen soll,
     nimmt `palette.ink` (auch `teamMeterFrame` mappt darauf), nie
     `foreground`.

---

## 2. Atmosphere-Framework (rendering/atmosphere/)

### 2.1 Controller-Muster (Kopiervorlage für jede neue Experience)

Jeder Controller folgt demselben Vertrag — nachlesbar in jedem Header:

1. **Fixer Pool, keine Laufzeit-Allokation:** Sprites/Slots werden bei
   Konstruktion angelegt und wiederverwendet (`GardenBirdController.ts:1–13`,
   `GardenLocustController.ts:1–14`).
2. **Seeded, deterministisch:** ausschließlich Mulberry32
   (`atmosphere/seededRandom.ts`, Interface `SeededRandom` mit
   `next/range/rangeInt/signed`); **kein `Math.random()`** im
   Animationspfad. Gleicher Seed ⇒ identische Sequenz (README §Determinism).
   Achtung: es gibt ZWEI `createSeededRandom` — das Atmosphere-lokale
   (number-Seed, `SeededRandom`-Objekt) und das shared
   `packages/web/src/experiences/shared/random/createSeededRandom.ts`
   (number|string-Seed,
   nackte `() => number`-Funktion, mit FORBIDDEN-USE-Doku: nur visuelle
   Determinismus, nie Game-Outcome).
3. **reducedMotion statisch bei Konstruktion:** wird als Option eingefroren,
   nie live umgeschaltet (Bird: Pool leer; Weather: statisch sichtbar statt
   versteckt; SkeletonPlantView: Transition snapt).
4. **Quality-Stufen als Datentabelle:** Pool-Größen pro Tier in
   `garden-atmosphere.constants.ts` (`BIRD_COUNTS`, `MOTE_COUNTS`,
   `GRASS_TUFT_COUNTS` …, ab Zeile 20). `static` ⇒ 0.
5. **`update(deltaMs)` + idempotentes `destroy()`**, getrieben vom
   Szenen-Ticker — Controller besitzen **nie** einen eigenen Ticker.

**Aggregator:** `GardenAtmosphereController.ts:203`
(`createGardenAtmosphere`) baut Wind → WindField → Eggs → Birds → Particles →
WindLines und gibt die Facade `BoundGardenAtmosphere` (Zeile 115) zurück.
`quality === "static"` ⇒ `createNoopAtmosphere()` (Zeile 311) — strikter
No-op mit identischer API, so bleibt der Szenen-Code verzweigungsfrei.
`GardenWindField` (Zeile 161) ist die geteilte Wahrheit für Windrichtung +
Korridor-Mittellinie (FU-Q), damit Speed-Lines und Gust-Leaves kohärent sind.

### 2.2 Controller-Roster (Code-Wahrheit)

| Controller | Aufgabe | Besonderheit |
|---|---|---|
| `GardenWindController` | Wind-Sample + Gust-Scheduler | pure Math, kein Pixi |
| `GardenBirdController` | Sky-Life-Vogel-Pool | Safe-Zones (Plot-Band, HUD-Streifen, `SUN_SAFE_RADIUS`), Spawn-Retry-Limit; `eggDropper`-Callback → Eier |
| `GardenEggController` (+ `GardenEggTextures`) | fallende Eier, Schalen, Dotter | Ei-Größe an Vogelbreite gekoppelt (FU-EGGPROP); Texturen werden auf Destroy freigegeben (C2) |
| `GardenParticleController` | Motes, Gust-Leaves, Grass-Tuft-Sweep | `setNightMode` (Firefly-Recolor), `setSeasonalLeavesEnabled` (Herbst-Gate, Soft-Stop: fliegende Blätter leben aus) |
| `GardenWindLineController` | 6 Bezier-Speed-Lines | reduced-motion-gated (C3), teilt WindField |
| `GardenWeatherController` | Regen/Schnee/Gewitter global | immer konstruiert (auch ohne Atmosphäre-Bind); Blitz max. 2 Events pro Aktivierung (WCAG 2.3.1); Bolt in `palette.ink` |
| `GardenGrowthPuffController` | Smoke+Spark bei Stufenwechsel | pro Pflanze, IM Plant-Root montiert (z-Order-Erbe) |
| `GardenLocustController` | Heuschrecken-Debuff-Schwarm | pro Team-Slot auf `layers.ambient` (Welt-Koordinaten, fliegt vom Rand ein); Body+Wing im Team-Tint |

**Nicht (mehr) existent:** ein `GardenButterflyController` wurde mit
`4b7ded7bd` **ersatzlos durch den Locust ersetzt** (Konstanten
`BUTTERFLY_*` liegen noch als Export-Leichen in
`garden-atmosphere.constants.ts:344ff`). Einen Rabbit-/Hasen-Controller gibt
es im Code **nicht** — falls Handover-Tabellen einen erwähnen, ist das ein
SDD-Traum.

### 2.3 Bake-Konventionen (SVG → Pixi-Textur)

Alles in `assets/loadGardenSceneAssets.ts`:

- `bakeSvgForPixi(raw, {fill, ink, accent?})` (Zeile 216): ersetzt
  `currentColor` und alle `var(--flower-battle-*)`-Vorkommen **textuell** im
  SVG, weil CSS-Vars beim standalone-Rasterisieren nicht auflösen
  (Header Zeile 5–7). Reihenfolge: lange `var(...)`-Muster vor kurzem
  `currentColor` (Zeile 226). Ergebnis wird als data-URI via Pixi Assets
  geladen.
- **Tint-Alternative:** Controller, die Farben zur Laufzeit brauchen
  (Locust, Puff, Weather), backen **weiß-alpha-Masken** und färben rein über
  `sprite.tint` (`GardenLocustController.ts:9–12`, Muster `bakeAlphaTexture`).
  Faustregel: statische Szenerie ⇒ `bakeSvgForPixi` mit Palette-Farbe;
  dynamische/team-getönte FX ⇒ Alpha-Maske + Tint.
- `targetRasterSize(alias, viewBox)` (Zeile 333): Raster-Budget je Alias.
  **×3-Heuristik**: bekannte maximale Anzeigegröße in logischen px × 3
  (DPR-Budget), gekappt bei 2048 (`Math.min(280*3, 2048)` etc., Zeilen
  375–433); Stem/Pot haben einen festen 256×512-Floor. Wer neue Assets
  einführt: Anzeigegröße messen, ×3, kappen — nicht raten.
- Diagnose: `GardenAssetDiagnostics` (Zeile 26) listet
  required/loaded/missing/failed/fallback-Aliase; die Szene ergänzt
  `usedSpriteAliases` durch echte Graph-Traversierung
  (`GardenScene.ts:381–400`) — geladen ≠ benutzt.

---

## 3. Pflanzen-System (rig/ + rendering/SkeletonPlantView.ts)

Dreischichtig, jede Schicht pur testbar. Eingefrorene Verträge:
`docs/sdd/flower-battle-plant-skeleton-contract.md`,
`docs/sdd/flower-battle-plant-render-contract.md`,
Stilregeln: `docs/sdd/flower-battle-plant-style-rules.md` (14 reale
Adventure-Time-Referenzen überschreiben recherchierte Regeln).

### 3.1 rig/plant-skeleton.ts — die Blaupause

`buildPlantSkeleton({seed, growth 0..1, branchiness?, maxHeight?, maxWidth?})`
(Zeile 283) → `PlantSkeleton` (branches, sockets, height, bounds). Pur:
kein Pixi/DOM/Farben — nur **wo** Äste/Blätter/Blüten sitzen.

- **Zweistufig:** (a) Seed-fixierte "Blueprint" in nominaler Größe
  (`buildBranchTree` Zeile 128: Hauptstamm 20 Segmente `buildMainStem`
  Zeile 100, Tiefe 0–3, `birthGrowth` je Kind erst wenn der Attach-Punkt am
  Parent stabil ist); (b) growth-getriebenes "Reveal" (`revealBranch`
  Zeile 220): fertige Segmente eingefroren, genau das aktuelle interpoliert
  0→voll.
- **Kontinuitäts-Netz:** Budget "kein Endpunkt bewegt sich > 8 px pro
  0.01 growth" ist in `rig/__tests__/plant-skeleton.test.ts` als Test
  verdrahtet; analog `plant-parts.test.ts:218–246` ("max 4 % der Basisgröße
  pro 0.01 droop/openness-Schritt über Seeds"). Determinismus: gleicher
  Seed ⇒ byte-gleiche Topologie; Wachstum ändert nie die Struktur, nur das
  Reveal.
- **Clamp:** am Ende uniform skaliert, falls bounds `maxHeight`/`maxWidth`
  reißen (Zeile 307–313). `maxWidth` kommt in Produktion aus dem realen
  Plot-Abstand × 0.85 (`GardenScene.ts:746–748`).
- Blatt-Rhythmus: strikt links/rechts alternierend im Band 0.3–0.85 der
  Astlänge (`LEAF_RHYTHM_*`, Zeile 167–168), Hauptstamm bekommt zusätzlich
  1–2 frühe Sprout-Blätter (Zeile 176ff).

### 3.2 rig/plant-parts.ts — Pfad-Geometrie

Pure Pfad-Generatoren (`PathCommand[]`-Gruppen `fill/shade/detail/center/
highlight`), Ursprung am Attach-Punkt, +y nach oben:

- `buildLeafPath` (Zeile 121): quadratische Spine + sinus-getaperte
  Halbbreite, ±25 % Seiten-Jitter, Droop = starre Rotation um (0,0).
- `buildBloomPath` (Zeile 206): 5–7 bauchige Petal-Lappen ("Mix: bauchig +
  Tip-Kick", Owner-Entscheid 2026-08-05) mit **Stern-Verbots-Clamp**: jedes
  Tal ≥ ~65 % des Nachbar-Tips (tip:valley ≤ 1.55) — keine Seed/Jitter-Kombi
  kann je als 5-Zack-Stern lesen (Kommentar Zeile 199–205, Tests aus
  `art/flb-plant-v-minimax@daf78e790` übernommen).
- `buildPotPath` (Zeile 378): klassischer Blumentopf, Rand garantiert
  breitester Punkt (Mid-Inset nur nach innen), asymmetrischer L/R-Jitter.

### 3.3 SkeletonPlantView — Draw-Pfad, Sink, Z-Ordnung, Cel-Regeln

`rendering/SkeletonPlantView.ts:439` (`class SkeletonPlantView`) verbindet
beides mit Pixi Graphics. Ersetzt seit Plant-Render-Contract Modul 3 den
Sprite-basierten `AssetPlantView` (entfernt in `a98481d4e`); Fallback ohne
Varianten-Texturen ist `DummyPlantView`.

- **Z-Ordnung (Kontrakt, Zeile 441–452):** pot-shadow → soil-contact →
  back-leaves → stem → front-leaves → **pot** → blooms. Stamm + beide
  Blattgruppen komplett HINTER dem Topf (Owner-Entscheid); nur die Blüte
  davor.
- **Sink:** Foliage-Gruppe sinkt via `plantSinkOffset` (Zeile 73, 85 % der
  Topfhöhe) in den Topf, gekappt auf 50 % der EIGENEN aktuellen
  Skeleton-Höhe (`PLANT_SINK_HEIGHT_CAP_FRAC`, Zeile 66) — reine
  `.position.y`-Verschiebung, Skeleton-y-Werte bleiben unberührt
  (Blüten-Sizing rechnet mit echter Stängellänge, Zeile 550–563).
  `potFootOffset` (Zeile 54) ist der Export, den `syncPlotSoil` für
  Schatten nutzt.
- **Draw-Pfad:** `rebuildFoliage` (Zeile 539) nur bei Transition;
  `drawPart` (Zeile 208) zeichnet je Part: Fill → Cel-Shade → Center →
  Highlight → **Ink-Kontur zuletzt** (Retrace, damit Shade unter der Kontur
  verschwindet statt sie auszudünnen) → Detail-Linien (72 % Konturbreite,
  Alpha 0.55).
- **Cel-Regeln (Regel-Nummern aus dem Style-Doc):** Kontur konstant 6 px
  (Regel 1, `CONTOUR_WIDTH_PX:46`); Shade via `deriveShadeColor`
  (Zeile 183): Hue richtungsbewusst ±8–9°, Sat +14 %, **Lightness relativ
  ×0.79** (nicht absolut — Absolutwert drückte dunkle Fills "Ink-nah");
  Blüten-Center nur heller, gleiche Hue/Sat (Zeile 194); max. 1 Highlight
  pro Part (Zeile 199). Stem:Bloom-Durchmesser 1.5:1 relativ zur
  SICHTBAREN Stängellänge des jeweiligen Sockets (Zeile 32–38, 617–618).
- **Motion:** Stage-Wechsel = Overshoot-Ease 520 ms, Cap 1.06
  (`easeOutBackClamped`, Zeile 90); Idle-Sway = reine Rotation um (0,0),
  Bloom sampelt 0.15 s in der Vergangenheit (Zeile 635–653);
  `reducedMotion` ⇒ Transition snapt (`transitionT = 1`), Sway aus.
  `isTransitionSettled()` (Zeile 489) speist
  `scene.arePlantTransitionsSettled()` — Screenshot-Gates warten darauf.
- Per-Part-Seeds: `derivePartSeed(baseSeed, "pot" | socket.id | …)`
  (Zeile 252) — stabile IDs aus dem Skeleton ⇒ Teile ändern sich nicht,
  wenn andere dazukommen.

---

## 4. Beweis-Infrastruktur (Screenshots als Evidenz, nicht Meinung)

### 4.1 capture-plant-baseline.mjs

`scripts/assets/capture-plant-baseline.mjs` — bootet einen **eigenen**
Vite-Dev-Server auf freiem Port (nie die laufende :3011/:3012, deren
Growth-Stage nicht pinnbar ist), fährt
`packages/web/garden-preview.html?teams=N&stage=S` mit Playwright ab
(Grid: teams 2/4 × stages 0/2/5/7/10, 1920×1080) plus einen
Bird-Frame (wartet bis ein `bird-*`-Sprite in `skyLifeForeground` sichtbar
ist, Zeile 350–372).

- **Envs (Zeile 57–61):** `PLANT_CAPTURE_RENDERER=skeleton` schaltet den
  Renderer-Beweis von "asset" (historische Baseline) auf SkeletonPlantView;
  `PLANT_CAPTURE_OUT_DIR=<dir>` trennt Output-Sets (Default
  `artifacts/flower-battle/plant-baseline/`; der aktuelle "After"-Satz lebt
  in `artifacts/flower-battle/plant-art/`).
- **Renderer-Beweis pro Frame** (`verifyRenderer`, Zeile 133): läuft durch
  den ECHTEN Szenen-Graph via `window.__gardenScene.getE2EIdentity()` und
  prüft Label-Descendants (`plant-stem`+`plant-blooms` vorhanden,
  `plant-sprite` abwesend). Asset-Diagnostics allein beweisen nur "geladen",
  nicht "welcher View gerendert hat".
- **manifest-commitSha-Ehrlichkeit:** `gitSha()` (Zeile 231) schreibt
  `git rev-parse HEAD` ins `manifest.json`. Konvention: **erst die
  Code-Änderung committen, dann capturen**, sonst lügt der Sha über den
  gerenderten Stand (siehe Commit `0011ff416` "commitSha matches parent";
  Capture-Refreshes sind eigene `chore(flb-plant)`-Commits wie `651e0ca79`).
  Output (PNGs, `contact-sheet.png`, `manifest.json`, `README.md`) ist
  **eingecheckt** (gitignore-Ausnahme) — die Artefakte sind Teil der
  Review-Historie.

### 4.2 Crop-Workflow (Owner-Review)

Für Detail-Entscheide werden aus den Full-Frames Ausschnitte geschnitten und
unter `artifacts/flower-battle/plant-art/crops/` eingecheckt
(z. B. `pot-rim-arc-fix-red-stage10.png`), im selben Commit wie der
Capture-Refresh (Muster: `651e0ca79`, `92f287730`). Zweck: Owner beurteilt
1–2 kleine Crops statt 10 großer Frames; Crops referenzieren im Namen den
Fix, den sie beweisen. Es gibt kein Crop-Skript — Ausschnitte entstehen
ad hoc (ImageMagick o. ä.), die Wahrheit ist der eingecheckte PNG + Commit.

### 4.3 Preview-Harness + E2E-Helper-Muster

- `packages/web/garden-preview.html` +
  `packages/web/src/dev/garden-preview-main.ts`: Standalone-Seite, publiziert
  `window.__gardenPreviewReady`, `window.__gardenPreviewDiag`,
  `window.__gardenScene` — nur im Dev-Harness; die Produktions-Route
  exponiert stattdessen die guarded Canvas-Probe (§1.2).
- E2E-Vollflow: `e2e/flower-battle.spec.ts` (24-Schritte-Szenario, 4
  Browser-Kontexte host/2 Player/Display) mit sämtlichen Helpern in
  `e2e/helpers/flower-battle.ts` (400-LOC-Budget pro Spec — Helper-Auslagerung
  ist Pflichtmuster). Content-Freiheit des Displays wird als eigener
  Gate-Schritt geprüft (`e2e/experience-display-content-free.spec.ts`).
- Muster für neue Experiences: (1) Ready-Flag vom Harness, (2)
  Szenen-Graph-Beweis über stabile Labels statt Pixel-Raten, (3) zwei
  unabhängige Signale pro Probe (SDD §30: `revision` + `teamNames` +
  Objekt-Referenzen).

---

## 5. Modularitäts-Karte Client — FLB-spezifisch vs. Framework

Ziel: nächstes Spiel BASIERT auf Blüten-Battle; gemeinsame Teile werden in
z. B. `packages/web/src/experiences/_core/` ausgelagert und von beiden
Spielen importiert. Bewertung pro Baustein (S/M/L = Extraktionsaufwand):

### 5.1 Schon generisch (liegt bereits in experiences/shared/)

`celebration/`, `effects/` (ParticleCanvas/Engine/Presets), `hud/`
(ExperienceHud, PhaseIndicator, CountdownDisplay …, inkl. Content-Guard-Test),
`stage/` (ExperienceStage/Viewport/SafeArea/Layer + z-index), `random/`
(`createSeededRandom` mit Forbidden-Use-Doku), `types/`. Neue Experience
nutzt das direkt — nichts zu tun.

### 5.2 Generisch gemeint, aber in flower-battle/ gefangen

| Baustein | Dateien | Harte FLB-Kopplungen (file:line) | Aufwand |
|---|---|---|---|
| **Viewport/Letterbox-Mathe** | `rendering/gardenViewport.ts` | keine echten — nur Namen + Konstanten 1920×1080 (`gardenViewport.ts:10–11`) | **S** |
| **Seeded-RNG (Mulberry32-Objekt)** | `rendering/atmosphere/seededRandom.ts` | keine | **S** |
| **Pixi-Host-Shell** (Canvas-Host + Attach + Types) | `GardenBattleCanvasHost.tsx`, `attachGardenPixiApplication.ts`, `garden-pixi.types.ts` | Fallback-Import `FlowerGardenScene` (`GardenBattleCanvasHost.tsx:45`); Event-Abo `EVENTS.FLOWER_BATTLE.POWERUP_APPLIED` + Bubble (`:365`, `:597`); Clear-Color-Token `GARDEN_CANVAS_BACKGROUND = "--flower-battle-sky"` (`garden-pixi.types.ts:172`); Asset-Loader-Aufruf im Attach (`attachGardenPixiApplication.ts:301`) | **M** — Fallback-Node, Event-Overlays, Background-Token und Scene/Asset-Factories als Props/Optionen injizieren; Lifecycle-Kern (Refs-gegen-Reattach, Error-Boundary, E2E-Probe, Quality-Resolver) ist bereits generisch |
| **Token→Pixi-Farb-Resolver** | `rendering/resolveThemeColor.ts` | keine (arbeitet auf beliebigen `CssTokenName`) | **S** |
| **SVG-Bake-Pipeline** | `assets/loadGardenSceneAssets.ts` (`bakeSvgForPixi:216`, `targetRasterSize:333`, `parseSvgViewBox`, data-URI-Loader) | `var(--flower-battle-*)`-Ersetzungstabelle hart codiert (`:227–252`); Alias-Union `GardenSceneAssetAlias` + Größen-Heuristik per Alias (`:333–433`) | **M** — Ersetzungs-Map und Raster-Budget als Parameter-Tabelle je Experience |
| **Atmosphere-Framework** | `rendering/atmosphere/*` | Konstanten importieren `GARDEN_LOGICAL_*` (`garden-atmosphere.constants.ts:9,340–341`); Controller nehmen `GardenPalette` als Typ (`GardenParticleController`, `GardenWeatherController.ts:46`); Layer-Verdrahtung erwartet die FLB-Layer-Namen (`GardenScene.ts:512–536`) | **L** — Muster (Pool+Seed+reducedMotion+Quality+Aggregator+Noop) ist die eigentliche Wiederverwendung; extrahierbar als `_core/atmosphere/` mit injizierter `{width, height}`-Bühne und schmalem `{ink, cloud, sun, …}`-Farb-Interface statt voller GardenPalette. Vogel/Ei/Locust sind Garten-Inhalte — die bleiben FLB |
| **Capture-Harness** | `scripts/assets/capture-plant-baseline.mjs`, `packages/web/garden-preview.html`, `packages/web/src/dev/garden-preview-main.ts` | Preview-URL + `#garden`-Selektor (`capture-plant-baseline.mjs:167,185`); Renderer-Beweis-Labels `plant-stem`/`plant-blooms` (`:150–161`); STAGES/TEAM_COUNTS-Grid (`:63–64`) | **M** — Server-Boot/Ready-Wait/Manifest/Contact-Sheet sind 1:1 wiederverwendbar; pro Experience eigene Preview-Seite + Beweis-Prädikat + Grid-Dimensionen |

### 5.3 FLB-spezifisch (bleibt im Spiel-Ordner)

- Layer-Stack-Inhalt: die 18 konkreten Layer + Builder (`gardenLayers.ts`) —
  Pyramide/Tiefsee haben eigene Stacks. **Generisch daran:** nur die Idiome
  (Label-Array als z-Kontrakt, Sprite-Hydration-mit-Fallback,
  `ordered`-Liste, Alias-Felder) — als Doku/Konvention übernehmen, nicht als
  Code.
- Palette-**Inhalt** (`gardenPalette.ts` Token-Map) — der **Mechanismus**
  (Token-Map `satisfies Record<keyof P, CssTokenName>` + Resolver-Schleife
  `resolveGardenPalette:103`) ist Kopiervorlage.
- Pflanzen-System komplett (rig/, SkeletonPlantView, DummyPlantView,
  plotAnchors, teamFlower*) — Garten-Content. Das **Muster**
  (pure Blueprint → Reveal → View; Kontinuitäts-Tests; Part-Seeds aus
  stabilen IDs) ist der übertragbare Teil.
- Snapshot-Typen (`GardenSceneSnapshot`, effects/season), HUD-Komponenten,
  Powerup/Vote-UI, eventBanner, Assets.

### 5.4 Empfohlene Extraktions-Reihenfolge

1. **(S) `_core/viewport/`**: `fitLogicalViewport`, `computeVisibleLogicalRect`,
   `LetterboxTransform`, mit `logicalSize` als Parameter statt Konstante.
   Kein Verhalten ändern, nur Import-Pfade — sofort machbar.
2. **(S) `_core/random/`**: Mulberry32-`SeededRandom` neben das bestehende
   shared `createSeededRandom` legen (oder dorthin mergen); Forbidden-Use-Doku
   mitnehmen.
3. **(S) `_core/color/`**: `resolveThemeColor.ts` unverändert verschieben.
4. **(M) `_core/pixi-host/`**: Canvas-Host + Attach generisch machen
   (Injektionspunkte aus §5.2). Erst hier lohnt ein zweiter Konsument —
   idealerweise zeitgleich mit dem ersten Pyramide/Tiefsee-WP, damit die
   Schnittstelle gegen zwei reale Szenen entworfen wird, nicht spekulativ.
5. **(M) `_core/svg-bake/`**: `bakeSvgForPixi` + `targetRasterSize` mit
   Token-Map/Budget-Tabelle als Input.
6. **(L) `_core/atmosphere/`**: Aggregator + Wind/WindField/Particle-Basis +
   Konstanten-Schema; Garten-Fauna bleibt FLB. Zuletzt, weil hier die
   Schnittstellen am unklarsten sind und das Muster auch per Copy+Anpassen
   tragfähig wäre (YAGNI-Abwägung im Refactoring-WP treffen).
7. **(M, parallel möglich) Capture-Harness generalisieren**
   (`EXPERIENCE_CAPTURE_*`-Envs, Preview-Seite + Beweis-Prädikat pro
   Experience) — sobald das neue Spiel seine erste sichtbare Szene hat.

**Nicht-Ziele dieser Karte:** Server/Engine-Seite (eigenes Doku-WP),
GameWrapper/Routing außerhalb `ExperienceDisplay`, und ein spekulatives
Plugin-System — zwei konkrete Spiele gegen `_core/` sind der Beweis, mehr
Abstraktion erst bei Spiel Nr. 3.
