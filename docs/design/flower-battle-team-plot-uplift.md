# Flower Battle — Team Plot Visual Uplift

**Status:** Spec (verbindlich für Implementation-WPs) · **Owner:** Design/Architektur
**Trigger:** User-Kritik 2026-08-04 mit Live-Presenter-Screenshot (1280×720, 2 Teams,
Growth 0 vs. 6) + V3-§7.1-Anforderung. **Bindend:** `design.md` (Cream-Flat,
Token-only, kein Hex in Komponenten-Code).

---

## 1. Vorher-Analyse

### 1.1 Screenshot-Befund
Garten-Hintergrund (Wolken/Bäume/Zaun/Gras/Vögel/Schmetterlinge) ist üppig und
bleibt unangetastet. Die Team-Plots sind das Problem:

- **Team red** (growth 6): winziges Töpfchen ganz rechts am Zaun, kleine Blüte.
- **Team blue** (growth 0): nur ein brauner ovaler Erdfleck — kein Topf, keine
  Pflanze sichtbar.
- Beide Plots liegen **auf der Zaunlinie**, nicht im Vordergrund.
- Fortschritts-Infos sind zwei kleine Karten in den unteren Bildecken
  (`blue 0/10 · Sonnenpunkte 0%` / `red 6/10 · 33%`).
- Kein Inventar, keine Effekt-Anzeige am Beet.

### 1.2 Gemessene Ist-Werte (Datei:Zeile)

| Größe | Wert | Quelle |
|---|---|---|
| Logischer Viewport | 1920×1080 | `rendering/gardenViewport.ts:10-11` |
| `PLOT_GROUND_Y_RATIO` | 0.8 (groundY unabhängig von Teamzahl) | `rendering/plotAnchors.ts:45` |
| `PLOT_SIDE_MARGIN_RATIO` | 0.12 (nur X-Spacing hängt von Teamzahl ab) | `plotAnchors.ts:48,75-77` |
| groundY @ 1280×720, 2 Teams | 864 logical → **576px** (80% der Canvas-Höhe) | `plotAnchors.ts:79-84` |
| Fence-Bottom | 0.76×1080 = 821 logical → 547px (76%) | `rendering/gardenLayers.ts:829` |
| → Abstand Plot↔Zaun | nur ~29px Screen — Plot klebt am Zaun | abgeleitet |
| `FULL_HEIGHT_PX` (Vollblüte) | 335 logical → **223px** Screen (≈31% Canvas-Höhe) | `rendering/AssetPlantView.ts:28` |
| `POT_VISIBLE_WIDTH_PX` | 112 logical → **75px** Screen | `AssetPlantView.ts:32` |
| Growth=6 → Stage `bud`, Scale 0.65 | 335×0.65×0.6667 ≈ **145px** Screen (≈20% Canvas-Höhe) | `AssetPlantView.ts:39-64` |
| Growth=0 Verhalten | `pot.visible=false; sprite.visible=false; return` — **nichts** rendert außer Bodenmulde | `AssetPlantView.ts:169-181` (`applyStage`) |
| Soil-Sprite Zielbreite | 200 logical → 133px Screen | `gardenLayers.ts:1265-1266` (`syncPlotSoil`) |
| Soil-Textur-Inhalt | 1 Trapez-Pfad + 1 Highlight-Stroke + 10 Specks, kein Rand/Schatten | `soil-plot-team-01.svg` (1110 Bytes, viewBox 240×100) |
| HUD-Card-Breite | 14% Host-Breite, `top = groundY%` | `GardenTeamOverlay.tsx:80,214-219` |
| PlantTeamCard-Props | nur `teamName, teamKey, growthStage, sunPoints` — **kein** Inventar/Effekt-Slot | `PlantTeamCard.tsx:26-35` |

**Kernbefund:** Die Pflanzengröße ist eine reine Funktion von `growthStage`,
unabhängig von Teamzahl/verfügbarer Breite — bei nur 2 Teams (viel Platz) bleibt
die Pflanze trotzdem winzig. Die Eckkarten-Optik ist kein Bug, sondern
emergente Folge aus Plot-X-Anchors nahe den Bildrändern (bei wenigen Teams)
kombiniert mit `cardTopPercent = groundY%` (Kommentar `GardenTeamOverlay.tsx:6-13`:
"PlantTeamCard direkt unter der Pflanze" — technisch korrekt umgesetzt, aber
bei 80%-Boden-Y + 14%-Breite ergibt sich optisch eine Ecken-Karte statt einer
Einheit mit dem Plot.

---

## 2. Zielbild in Worten

Der Plot wird visuelles Zentrum der Bühne, nicht Beiwerk am Zaun.

- **Vollblüte-Höhe:** von ~31% auf **~45–48% der Canvas-Höhe** (Faktor **~1.5×**,
  `FULL_HEIGHT_PX` 335 → **~500–520** logical). Bei 1280×720 → ~335–347px Screen
  statt 223px.
- **Topfbreite:** Faktor **~1.6–1.7×** (`POT_VISIBLE_WIDTH_PX` 112 → **~180–190**
  logical), proportional zur Pflanze, damit nichts disjunkt wirkt.
- **Bodenmulde:** gleicher Faktor (~1.6–1.7×) auf die Sprite-Zielbreite
  (200 → **~320–340** logical), damit Topf sichtbar *in* der Erde steht statt
  daneben zu schweben.
- **groundY nach vorne:** `PLOT_GROUND_Y_RATIO` 0.8 → **~0.88**, um den Plot vom
  Zaun zu lösen und in den Vordergrund/die "Bühne" zu holen (Abstand zum Zaun
  wächst von ~29px auf ~86px Screen bei 1280×720; `maxGroundY`-Constraint bleibt
  unverletzt: 0.88×1080=950 < 1056).
- **Komposition bei 2/3/4 Teams:** `PLOT_SIDE_MARGIN_RATIO` (0.12) unverändert.
  Bei 4 Teams ist der engste Anchor-Abstand `step ≈ 486 logical` — die neue
  Topfbreite (~190 logical) bleibt darin klar isoliert, keine Überlappung
  zwischen Nachbar-Plots auch am dichtesten Fall. Bei 2 Teams (`step=1459`) ist
  ohnehin reichlich Luft; die größere Pflanze füllt den bislang leeren Raum
  sinnvoll statt ihn zu vergrößern.
- **Eine visuelle Einheit:** Beet + Topf + Pflanze + Name + Wachstum + Sonne +
  Inventar + Effekte gruppieren sich direkt am Plot-Anchor (siehe §6), nicht
  mehr als isolierte Ecken-Karte.

---

## 3. Beet/Unterlage — Materialtiefe

Ziel: weg vom flachen Einzel-Trapez ohne Rand/Schatten, hin zu einem Beet mit
erkennbarer Tiefe — **ohne** neue Asset-Pipeline-Runde, YAGNI-konform.

**A. Bodenschatten (sofort verfügbar, kein neues Asset nötig):**
`assets/experiences/flower-battle/optimized/fixed/shared/ground-shadow.svg`
(399 Bytes) existiert bereits, ist aber **nirgends referenziert** (kein Treffer
in `assets/loadGardenSceneAssets.ts` / `garden-scene-asset-urls.ts`). Als Teil
dieses Uplifts: Alias registrieren (analog `env_soil_plot_01`-Pattern,
`loadGardenSceneAssets.ts:709,851`) und in `syncPlotSoil`
(`gardenLayers.ts:1242-1295`) **einen** Schatten-Sprite unter Erde+Topf zeichnen
— groß genug bemessen, dass er sowohl Erdmulde als auch Topfbasis unterfängt
(ein gemeinsamer Schatten für beide, kein zweites Objekt für den Topf nötig).

**B. Beet-Rand (Graphics-Primitive, kein Sprite-Redraw nötig):**
`syncPlotSoil` zeichnet bereits eine team-getönte Lippen-Ellipse
(`gardenLayers.ts:1268-1273`). Ergänzen um eine zweite, dunklere Rand-Ellipse
(Graphics-Stroke, kein Fill) knapp außerhalb der Mulde — reines Graphics-
Primitive nach demselben Muster wie die bestehende Lippe, kein neuer Asset.

**C. Körnung/Speck-Dichte:** Die aktuelle SVG hat nur 10 Specks
(`soil-plot-team-01.svg`). Erhöhung auf ~24–30 Specks mit variabler Größe
(1–3px) ist ein reiner Redraw **desselben** einzelnen Assets (kein neuer
Asset-Typ, keine neue Sorte) — optional/Stretch, nicht blockierend für den
Rand+Schatten-Kern.

**D. Nicht wiederverwenden:** `garden-bed.svg` und `garden-ground.svg` (beide
tot, keine Referenzen) passen weder Mulden-Geometrie noch Soil-Anchor-Semantik
— explizit **kein** Ziel, sie zu reaktivieren (siehe §7).

**Neue Tokens** (in `packages/web/src/index.css`, `@theme`-Block, nach
existierendem `--ink`/`--team-*`-Muster — Hex lebt hier zentral, wie bei
`--ink: #111827`, nicht in Komponenten):

```
--soil-rim:    <dunklerer Erdton, Stroke>
--soil-shadow: <Schwarz-Alpha oder eigener Ton, Cast-Shadow>
```

Konsum ausschließlich über `getThemeTokenCssVar()` (PixiJS/Canvas) bzw.
Tailwind-Klassen (DOM) — kein Inline-Hex in `gardenLayers.ts`.

---

## 4. Topf — Charakter statt Zylinder

Das Pot-Asset (`plants/shared/pot.svg`, 17998 Bytes, mit SVG-Blur-Filtern) ist
bereits das mit Abstand detailreichste Soil/Pot-Asset im Projekt — das
Kernproblem ist **Größe** (§2) und **fehlender Team-Bezug**, nicht die
Zeichnung selbst.

- **Größe:** siehe §2 (`POT_VISIBLE_WIDTH_PX` ×1.6–1.7).
- **Team-Akzent, kein Vollfärben:** `AssetPlantView.ts:100` tintet den Topf
  bewusst nicht (`sprite.tint = 0xffffff` bleibt Standing/Invariante — Standard-
  Pflanzen-SVGs sind gut, nicht anfassen). Statt Volltönung: **ein** kleines
  Graphics-Overlay (Rand-Stroke oder schmales Band am oberen Topfrand) in
  Team-Farbe via `--team-<key>` (bestehende Tokens, `index.css:110-118`),
  Alpha ~0.85–1.0 — reiner Akzent, keine neue Textur, kein neuer Asset.
- **Schatten:** siehe §3.A — derselbe `ground-shadow`-Sprite deckt Topfbasis
  mit ab, kein zweites Schatten-Objekt.
- **Highlight:** `pot.svg` enthält laut Byte-Inspektion bereits Blur-Filter
  (wahrscheinlich vorhandene Tiefe) — vor Neuzeichnen **visuell verifizieren**
  (Implementer-Task, nicht blind annehmen); fehlt ein Glanzlicht sichtbar, ein
  einzelnes statisches Highlight-Element ergänzen, sonst nichts tun (YAGNI —
  kein Redraw ohne bestätigten Bedarf).

---

## 5. Growth-0-Inszenierung — das leere-Fleck-Problem

**Ursache:** `AssetPlantView.applyStage` (`AssetPlantView.ts:169-181`) setzt bei
`stage === 0` sowohl `pot.visible = false` als auch `sprite.visible = false` —
es rendert buchstäblich nichts außer der separat gezeichneten Bodenmulde
(`syncPlotSoil`). Derselbe Verhalten existiert auch im (aktuell nicht aktiven)
Fallback `DummyPlantView.ts` (Head-Sprite nur bei `growthStage>0`).

**Fix (kleinstmöglicher Eingriff):**
1. **Topf immer sichtbar ab Growth 0** — `pot.visible` nicht mehr an
   `stage===0` koppeln, nur `sprite.visible` bleibt an die Pflanzen-Textur
   gebunden. Größter Einzel-Gewinn: sofort ein erkennbares Objekt statt nacktem
   Erdoval, ohne neuen Asset.
2. **Kleine Erd-Markierung im Topf** bei Growth 0: ein Graphics-Primitive
   (dunkler getönter Kreis/Dimple an der Topföffnung, kein neues Asset,
   kein Sprite) — signalisiert "bepflanzt, noch nicht gekeimt" statt leerer
   Topf. Kein Pennant/Flaggen-Asset, keine neue Sorte — reines Graphics-Element
   nach demselben Muster wie die Soil-Lippe (§3.B).
3. **Team-Identität kommt vom HUD** (§6), nicht von einem zusätzlichen Chip
   am Beet — vermeidet Doppelung.

DummyPlantView-Parität (Fallback-Pfad, aktuell nie aktiv da Fluent-Assets
vorhanden sind) ist **optional**, siehe WP6.

---

## 6. HUD am Beet — visuelle Einheit statt Ecken-Karte

**Entscheidung: DOM-Overlay bleibt DOM** (nicht nach Pixi migrieren).

Begründung:
- **Text-Rendering:** Browser-native Fonts/Hinting/Subpixel-AA schlagen
  Canvas-Text durchgängig bei Lesbarkeit kleiner UI-Schrift.
- **i18n:** DE/EN/FR haben unterschiedliche Stringlängen (`Sonnenpunkte` vs.
  `Sun points`) — DOM-Flow/Wrap ist kostenlos, Pixi-Text bräuchte manuelles
  Measure/Reflow pro Sprache.
- **A11y:** DOM-Cards sind bereits screenreader-/ARIA-erreichbar (bestehende
  Tests `PlantTeamCard.test.tsx`, `GardenTeamOverlay.test.tsx`); ein
  Pixi-Rewrite würde das komplett neu bauen müssen — Aufwand ohne
  funktionalen Zugewinn (verstößt gegen YAGNI für einen rein kosmetischen
  Auftrag).
- **Bestehende Investition:** Die Anchor-Projektion (`projectAnchor`,
  `GardenTeamOverlay.tsx:92-104`) teilt sich bereits mit dem Canvas-Pfad
  (`getPlotAnchors()`/`getLetterbox()`, Zeilen 168-184) — funktioniert korrekt,
  nur die Box-Geometrie muss sich ändern.

**Was sich ändert (Geometrie, `GardenTeamOverlay.tsx`):**
- `cardTopPercent` nicht mehr exakt auf `groundY%` legen (das erzeugt die
  Ecken-Optik), sondern mit kleinem Gap **unterhalb der (jetzt größeren)
  Topfbasis** verankern, sodass Karte optisch am Fuß des Plots "andockt"
  statt in die Bildecke zu rutschen.
- `OVERLAY_CARD_WIDTH_PERCENT` (aktuell 14, `GardenTeamOverlay.tsx:80`) bleibt
  in der Größenordnung 14–18% — bei 4-Team-Enge (`step≈486 logical ≈25%` der
  1920er Breite) weiterhin kollisionsfrei zu Nachbar-Plots, nicht vergrößern
  ohne Not.

**Was sich ergänzt (`PlantTeamCard.tsx`):**
- Zwei neue **optionale** Props: `inventory?: InventoryItemSummary[]`,
  `activeEffects?: ActiveEffectSummary[]` (aktuell nur 4 Props,
  `PlantTeamCard.tsx:26-35` — kein Slot vorhanden, strukturell bestätigt).
- Rendering als kompakte Icon-Reihe unter den bestehenden Growth/Sonne-Zeilen
  (Icon-only, kein Label-Stack — gleiches Muster wie bereits für Achievements
  etabliert: kompakte Icon-Displays statt hoher beschrifteter Stapel).
- Mapping-Erweiterung in `plantTeamCardPropsFromTeam` (`PlantTeamCard.tsx:184-
  195`) um die zwei neuen Felder aus `FlowerBattleTeamState` — **Abhängigkeits-
  Check als Teil des WP:** verifizieren, ob `FlowerBattleTeamState` Inventar/
  Effekt-Felder bereits führt; falls nicht, ist das Nachziehen dieser Felder
  Teil des gleichen WP (Datentyp gehört zum selben Contract).

---

## 7. Nicht-Ziele (YAGNI)

- **Keine prozeduralen L-System-Pflanzen** — laut Research explizit V2, nicht
  Teil dieses Uplifts.
- **Keine neuen Pflanzen-SVG-Sorten** — die 4 Fluent-Spezies (blue-tulip,
  green-blossom, orange-sunflower, violet-hibiscus) × bud/half-bloom/
  full-bloom bleiben unverändert; nur Skalierungs-Konstanten ändern sich.
- **Vögel unangetastet** — Standing: bleiben kubistisch, keine Datei unter
  `bird*`/`butterfly*` wird in diesem Uplift berührt.
- **Toolbar eingefroren** — keine Änderung an Toolbar-Komponenten.
- **Keine Filter-/Shader-Pflicht** — Tiefe entsteht durch Graphics-Primitive
  (Rand, Schatten) und Skalierung, nicht durch neue Pixi-Filter-Pipelines.
- **Keine Reaktivierung von `garden-bed.svg`/`garden-ground.svg`** — passen
  nicht zur aktuellen Mulden-Geometrie, Prüfung wäre Exploration ohne
  spezifizierten Nutzen (siehe §3.D).
- **`flower-rig-math`/`flower-rig-keyframes`-Rig** (4-Bone-FK, 11 Keyframes)
  bleibt unangetastet — nicht Teil des Texture-Swap-Produktionspfads, kein
  Grund, es in diesem Uplift zu aktivieren.

---

## 8. Micro-WPs (dispatch-fertig)

| id | files | task | effort | deps |
|---|---|---|---|---|
| **WP1-plot-geometry** | `rendering/plotAnchors.ts` | `PLOT_GROUND_Y_RATIO` 0.8→~0.88 anpassen (Konstante + Kommentar + `plotAnchors.test.ts`-Erwartungswerte); `maxGroundY`-Constraint-Test ergänzen für 4-Team-Fall | S | keine |
| **WP2-plant-pot-uplift** | `rendering/AssetPlantView.ts` | `FULL_HEIGHT_PX` 335→~500-520, `POT_VISIBLE_WIDTH_PX` 112→~180-190 (proportional, `STAGE_SCALE`-Tabelle unverändert lassen); Growth-0-Fix: `pot.visible` von `stage===0`-Gate entkoppeln + Erd-Dimple-Graphics; Team-Akzent-Overlay (Graphics-Stroke/Band, `--team-<key>`-Token) am Topfrand, kein Volltönen | M | WP1 (gemeinsame Sicht-Abnahme, kein Code-Dep) |
| **WP3-soil-bed-depth** | `rendering/gardenLayers.ts`, `assets/loadGardenSceneAssets.ts`, `assets/garden-scene-asset-urls.ts`, `packages/web/src/index.css` | `ground-shadow.svg`-Alias registrieren + in `syncPlotSoil` unter Erde+Topf zeichnen (ein Schatten für beide); zweite dunklere Rand-Ellipse (Graphics-Stroke) ergänzen; neue Tokens `--soil-rim`/`--soil-shadow` in `index.css` definieren; Sprite-Zielbreite 200→~320-340 | M | keine |
| **WP4-hud-plot-unit** | `experiences/flower-battle/GardenTeamOverlay.tsx`, `experiences/flower-battle/PlantTeamCard.tsx` (inkl. `plantTeamCardPropsFromTeam`), ggf. `flower-battle-scene.types.ts` falls Inventar/Effekt-Felder fehlen | Card-Anker von `groundY%` auf "unterhalb Topfbasis" umstellen; `PlantTeamCardProps` um `inventory?`/`activeEffects?` erweitern + Icon-Reihe rendern; Datentyp-Check/Nachzug falls Felder in `FlowerBattleTeamState` fehlen | L | keine (parallel zu WP1-3) |
| **WP5-tests-parity** | `rendering/__tests__/plotAnchors.test.ts`, `rendering/__tests__/AssetPlantView.test.ts`, `rendering/__tests__/gardenLayers.test.ts`, `experiences/flower-battle/__tests__/GardenTeamOverlay.test.tsx`, `experiences/flower-battle/__tests__/PlantTeamCard.test.tsx` | Testerwartungen an neue Konstanten/Props/Anker-Geometrie anpassen; neue Assertions für Growth-0-Sichtbarkeit (Topf sichtbar, Sprite nicht) und 4-Team-Kollisionsfreiheit | M | WP1, WP2, WP3, WP4 |
| **WP6-dummy-parity (optional)** | `rendering/DummyPlantView.ts` | Growth-0-Parität zum Fix in WP2 (Head-Sprite-Gate lockern) — reiner Fallback-Pfad, aktuell nicht aktiv (Fluent-Assets vorhanden); nur bei Kapazität | S | WP2 (gleiches Verhalten spiegeln) |

**Split-Check:** 6 WPs, dateidisjunkt (kein File in zwei Pflicht-WPs
gleichzeitig — `AssetPlantView.ts` exklusiv WP2/optional WP6-Spiegel auf
anderer Datei, `gardenLayers.ts`-Asset-Registrierung exklusiv WP3). Tests als
eigene Welle (WP5) nach Stack-Konvention. Ziel-Wellenbreite (≥3 paralleler
Worker) erreicht mit WP1+WP3+WP4 in Wave 0 parallel, WP2 danach/parallel
(nur visuelle Abnahme gekoppelt, kein Code-Dep zu WP1), WP5 als
Abschlusswelle.

---

## 9. Abnahme (messbare Kriterien)

1. **Plot-Größe:** Vollblüte-Höhe ≥45% der Canvas-Höhe bei 1280×720-Referenz
   (Ist: ~31%/223px) UND Topfbreite ≥1.5× Ist-Wert (112→≥168 logical).
2. **Growth-0-Sichtbarkeit:** Kein Team zeigt einen bloßen Erdfleck ohne Topf —
   `pot.visible===true` ab Growth 0 in `AssetPlantView` (per Test WP5
   verifiziert).
3. **Keine HUD-Überdeckung:** Team-Card überlappt nicht den Blüten-/Kopf-
   bereich der Pflanze (Card-Top liegt unterhalb der Topfbasis, nicht auf
   Bloom-Höhe) — visuell geprüft bei 2/3/4 Teams.
4. **2/3/4-Teams-Kollisionsfreiheit:** Bei 4 Teams (`step≈486 logical`)
   überschneiden sich weder Plot-Bounding-Boxes noch HUD-Cards benachbarter
   Teams (Test-Assertion in `plotAnchors.test.ts`/`GardenTeamOverlay.test.tsx`).
5. **Token-Gates grün:** `pnpm tokens:validate`, `pnpm tokens:hex-lint`,
   `pnpm tokens:ai-audit` clean — neue `--soil-rim`/`--soil-shadow`-Tokens in
   `index.css` registriert, kein Roh-Hex in `gardenLayers.ts`, `AssetPlantView.ts`,
   `PlantTeamCard.tsx`, `GardenTeamOverlay.tsx`.
6. **Reduced-Motion:** Uplift führt keine neue Animation ein (alle Ergänzungen
   sind statische Graphics/Sprites) — falls doch ein Grow-in für die Growth-0-
   Markierung ergänzt wird, muss es `prefers-reduced-motion`/`reveal.reduced`
   respektieren (bestehendes Gate-Muster).
7. **Invarianten erhalten:** Topf bleibt NICHT vollflächig teamgetönt (nur
   Akzent-Overlay); Vögel-, Toolbar- und Hintergrund-Dateien (Zaun/Bäume/
   Wolken/Gras) zeigen im Diff **keine** Änderung.

---

**Nicht gepusht.** Branch: `docs/team-plot-uplift`.
