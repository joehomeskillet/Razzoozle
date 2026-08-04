# Research: Pyramiden-Aufstieg — PixiJS-Szenegraph-Anforderungen

**Status:** Research (kein ADR)
**Stand:** 2026-08-04
**Bezug:** `docs/adr/013-pixi-spine-hybrid-presenter.md` (v2), `docs/design/pyramid-climb-pixi-motion-sdd.md`
**Zweck:** Konsumiert ADR-013 und die SDD für den konkreten WP-05-Zuschnitt (Pyramid Scene) und
zeigt, welche Teile der bestehenden flower-battle-Atmosphäre-Infrastruktur direkt wiederverwendet
werden — ohne neue Abstraktion vorwegzunehmen (ADR-013 §„Shared-Core: Extraction ab zwei Nutzern").

Kein neues ADR. Keine Codeänderung. Reine Recherche- und Anpassungsgrundlage für WP-05/WP-06/WP-11.

---

## 1. Fixed Logical Viewport & Cover-Fit

flower-battle rendert auf einer festen logischen Fläche (`GARDEN_LOGICAL_WIDTH/HEIGHT` =
1920×1080, `packages/web/src/experiences/flower-battle/rendering/gardenViewport.ts`) und skaliert
per `object-fit: cover` (`fitLogicalViewport`) auf die reale Canvas-Größe. Ein zweiter Helper
(`computeVisibleLogicalRect`) liefert das nach dem Crop tatsächlich sichtbare Rechteck — Sun-Holder
und Wolken werden per `layoutSkyForVisibleRect` in dieses Rechteck zurückgeklemmt, damit ein
4:3- oder Ultrawide-Host nichts amputiert.

**Für Pyramiden-Aufstieg:** dieselbe 1920×1080-Konvention übernehmen (`PyramidViewport.ts` gemäß
SDD §5 spiegelt `gardenViewport.ts` 1:1). Die Pyramide selbst muss vollständig innerhalb des von
`computeVisibleLogicalRect` gelieferten Bandes liegen — insbesondere Summit und unterste Stufe
dürfen bei Cover-Crop nicht abgeschnitten werden. `PyramidStepAnchor`-Koordinaten (SDD §10) sind
daher gegen das sichtbare Rechteck zu klemmen, nicht gegen die volle logische Fläche.

---

## 2. Layer-Modell

flower-battle nutzt eine feste, getestete Reihenfolge aus 13 `Container`n
(`gardenLayers.ts::LAYER_LABELS`, z. B. `layer-sky` → `layer-distant-hills` → `layer-grass` →
`layer-soil-plots` → `layer-flower-teams` → `layer-weather` → `layer-ambient` →
`layer-presenter-hud`). Zwei Prinzipien sind bindend und für Pyramide direkt zu übernehmen:

- **Opazität pro Layer, nie pro Sprite** — Tiefenstaffelung (z. B. Far/Mid/Near-Trees) läuft über
  `layer.alpha`, damit ein näherer Layer einen ferneren nie durchscheinen lässt (SDD-Analogon:
  `FAR_TREE_LAYER_OPACITY` / `NEAR_TREE_LAYER_OPACITY` in `gardenLayers.ts`).
- **Leere Anker-Container für hostgesteuerte Systeme** — Layer wie `layer-soil-plots` oder
  `layer-ambient` starten leer; der Host (Scene-Composer bzw. Atmosphere-Aggregator) befüllt sie
  zur Laufzeit. Das hält den Layer-Builder synchron testbar ohne Laufzeitzustand.

**Pyramid-Climb-Layer-Modell** (Zuordnung SDD §6 → konkrete Container-Labels, analog
`LAYER_LABELS`):

```text
layer-sky                  (Background: Himmel, Sterne, Lichtstrahlen)
layer-sky-life             (reserviert, analog flower-battle)
layer-mountains            (Background: Bergsilhouetten)
layer-temple-back          (Temple: Säulen, Silhouetten, Fackeln — hinter der Pyramide)
layer-pyramid              (Pyramid: step_01..step_10, Highlights, Summit-Relic)
layer-team                 (Team: teamPuppet_1..4 — Anker-Container, Puppets werden vom Host gemountet)
layer-weather              (Effects: Staub/Sterne-Pools, geteilt mit shared WindField)
layer-effects              (Effects: Overtake-Trails, Summit-Effekte)
layer-ambient              (Effects: Umgebungspartikel, analog garden ambient motes)
layer-foreground           (Foreground: Blätter, Steine, Vignette)
layer-presenter-hud        (leer — DOM-HUD liegt außerhalb der Canvas, siehe §3)
layer-event-banner         (temporäre Ergebnis-Banner, analog garden event-banner)
```

Reihenfolge = Z-Order-Vertrag; wie bei `gardenLayers.ts` per Snapshot-Test (`ordered`-Array)
absichern, sobald WP-05 den Builder implementiert.

---

## 3. Responsive Anchors & Safe-Area für DOM-HUD

flower-battle definiert vertikale Safe-Zone-Bänder als reine Prozentwerte
(`garden-scene-safe-zones.ts`): HUD-Zone 0–16 %, Background-Zone 16–64 %, Actors-Zone 64–100 %,
plus ein umlaufender `GARDEN_SCENE_SAFE_AREA_MARGIN_PERCENT = 5` Rand auf allen vier Kanten. Diese
Prozentbänder sind die einzige Quelle der Wahrheit für Platzierungsvalidierung — kein Pixel-Wert
ist hartkodiert außerhalb dieser Konstanten.

**Für Pyramiden-Aufstieg:** SDD §10 fordert „DOM-HUD ausserhalb der Safe Area" und „Stufennummern
nicht verdecken". Das lässt sich direkt auf dasselbe Zonen-Schema abbilden: eine
`pyramid-scene-safe-zones.ts` mit denselben drei Bändern (HUD oben, Pyramide/Temple im mittleren
Band, Team-Fußzeile im unteren Aktionsband) plus demselben 5-%-Randmargin. `PyramidStepAnchor.x/y`
(SDD §10) wird gegen diese Zonen validiert, analog zur bestehenden
`SafeZoneValidationResult`-Prüfung für Flower-Plots. Der DOM-HUD (Fragen/Antworten bleiben laut
SDD §1 ausschließlich auf den Spielergeräten, nicht im Presenter) benötigt daher primär die
Presenter-seitigen HUD-Elemente (Rang, Rundenzähler, Zeit) — die reservierte `layer-presenter-hud`
bleibt wie bei flower-battle ein leerer Anker; das eigentliche HUD ist DOM, nicht Pixi.

---

## 4. Reduced-Motion-Degradation

Zwei Mechanismen aus flower-battle sind direkt übertragbar:

1. **`quality === "static"` als harter Kurzschluss.** `createGardenAtmosphere()` gibt in diesem
   Fall ein reines No-op-Objekt zurück (`createNoopAtmosphere()`), statt Controller bedingt zu
   deaktivieren. Für `PyramidQualityController` (SDD-Modul, Client-Liste §5) bedeutet das: der
   Low/Fallback-Pfad aus SDD §12 sollte denselben No-op-Aggregator-Trick nutzen, statt jede
   Puppet-Animation einzeln zu gaten.
2. **`prefersReducedMotion` muss JEDEN motion-getriebenen Sub-Controller erreichen, nicht nur den
   Aggregator.** Ein realer Vorfall in flower-battle (Fix „gate wind speed-lines behind
   reduced-motion", C3) zeigt die Falle: die Windlinien-Animation wurde ursprünglich nicht an das
   `prefersReducedMotion`-Flag gekoppelt und lief trotz aktivierter Systemeinstellung weiter. Für
   Pyramide heißt das: jede Sequenz aus SDD §8 (Jump, Squash/Stretch, Slip/Fall, Celebration) MUSS
   ihr `AbortSignal`/Reduced-Motion-Gate individuell prüfen — ein globales Flag am Aggregator allein
   reicht nicht, wenn Sub-Controller eigene `animate()`-Aufrufe starten.

Zusätzlich gilt aus der SDD (§12, Degradationsreihenfolge): Partikel zuerst reduzieren, dann
Lichtmasken, dann Wächter deaktivieren, dann Parallaxe, dann Gesichtsanimation, erst zuletzt Puppet
→ Spritesheet. Diese Reihenfolge ist bewusst so gestaffelt wie flower-battles Quality-Profile
(High/Medium/Low/Fallback in `GardenRenderQuality`) und sollte 1:1 als `PyramidQualityController`-
Stufenkette übernommen werden statt neu erfunden zu werden.

---

## 5. Wiederverwendung der flower-battle-Atmosphäre-Infrastruktur

### 5.1 `seededRandom.ts`

`packages/web/src/experiences/flower-battle/rendering/atmosphere/seededRandom.ts` liefert einen
deterministischen Mulberry32-PRNG, geseedet über einen Splitmix32-Schritt
(`createSeededRandom(seed)` → `{ next, range, rangeInt, signed, state }`). Die Regel ist strikt:
**kein `Math.random()`** irgendwo im Animationspfad — jede Zufallsentscheidung (Wind-Richtung,
Vogel-Spawns, Partikel-Timing) läuft über diese eine Quelle, damit eine Szene bei gleichem Seed
reproduzierbar abspielbar bleibt (Tests, Replays, Debugging).

**Für Pyramide:** direkt importieren, kein Nachbau. `PyramidMotionPolicy` /
`PyramidMovementPlanner` (SDD §5) sollten denselben `SeededRandom`-Typ für jede visuelle
Zufallsentscheidung nutzen (z. B. Streuung der Landeposition bei Overtake, Timing von
Umgebungspartikeln). `DEFAULT_ATMOSPHERE_SEED` kann als Namensvorbild für einen analogen
`DEFAULT_PYRAMID_SEED` dienen — der Seed-Wert selbst ist modusspezifisch frei wählbar.

### 5.2 Controller-Muster

Jede Atmosphäre-Facette in flower-battle ist ein eigenständiges Modul (`GardenWindController`,
`GardenBirdController`, `GardenParticleController`, `GardenButterflyController`,
`GardenWindLineController`, `GardenEggController` — je 200–800 Zeilen), das eine einheitliche
Mini-API implementiert:

```text
update(deltaMs: number): void   // pro Pixi-Ticker-Frame
destroy(): void                 // idempotent — mehrfacher Aufruf ist sicher
```

Ein einzelner Aggregator (`GardenAtmosphereController.ts::createGardenAtmosphere()`) besitzt alle
Sub-Controller, ruft `update()`/`destroy()` reihum durch und ist die einzige Schnittstelle, die die
Szene kennt. Das hält Sub-Controller isoliert unit-testbar, ohne dass die Szene deren interne
Struktur kennen muss. Ein zusätzliches Muster lohnt sich hervorzuheben: `GardenWindField` ist eine
einzelne geteilte Zustandsinstanz (Richtung + Mittellinie), die vom Aggregator einmal erzeugt und
in zwei unabhängige Controller (`GardenWindLineController`, `GardenParticleController`) injiziert
wird, damit Windlinien und Gust-Blätter dieselbe Richtung/Korridor-Mitte zeigen, ohne dass beide
Controller direkt voneinander wissen.

**Für Pyramide:** `PyramidMotionPolicy`, `PyramidMovementPlanner`, `PyramidQualityController`
(SDD §5) sollten exakt diesem Schnitt folgen — je ein fokussierter Controller pro Facette
(Bewegungs-Sequenzen, Overtake-Reaktionen, Umgebungspartikel, Wächter-Puppet), aggregiert durch
eine einzige `createPyramidAtmosphere()`-Facade analog `createGardenAtmosphere()`. Ein geteilter
Zustand wie `GardenWindField` ist ein gutes Vorbild für z. B. eine gemeinsame
„aktuelle Stufenhighlight"-Instanz, die sowohl das Pyramid-Layer-Glow als auch Partikel-Spawns am
Zielstufen-Anker steuert.

### 5.3 Refcounted Bake-Caches

`ButterflyTypeBake.ts` bäckt einmalig pro Session 16 Texturen (8 Falter-Typen × 2 Frames) und hält
sie in einem modulweiten `Map<TypeId, CacheEntry>`. Da mehrere `GardenButterflyController`-Instanzen
(z. B. bei Szenenwechsel/Remount) dieselben gebackenen Texturen teilen, gibt es zusätzlich ein
paralleles `Map<TypeId, number>` für Referenzzählung:

- `acquireButterflyTextures(typeIds)` — je Consumer beim Start (+1 pro genutztem Typ)
- `releaseButterflyTextures(typeIds)` — je Consumer beim `destroy()` (−1 pro Typ)
- Erreicht ein Zähler 0, werden die **eigenen** Texturen zerstört (`entry.ownedUp/ownedDown`-Flags
  unterscheiden GPU-gebackene Texturen von geteiltem `Texture.WHITE`-Fallback, der nie zerstört
  werden darf) und der Cache-Eintrag entfernt.
- `clearButterflyTextureCache()` ist ein reiner Test-Seam, der Cache **und** Refcounts hart
  zurücksetzt.
- `getButterflyTextureCacheSource()` liefert einen Diagnose-Snapshot (welcher Bake-Pfad —
  Renderer/Canvas/White-Fallback — pro Typ gewählt wurde).

Dieses Muster entstand aus einem realen Leck (Fix „refcount shared butterfly bake cache", C4):
ohne Refcounting hätte ein zweiter Controller beim `destroy()` die von einem noch lebenden
Controller genutzten Texturen zerstört.

**Für Pyramide:** `PyramidPuppetFactory` / `TeamClimberRig` (SDD §5, §7) bauen vier Team-Varianten
(`TeamPuppetSkin`) aus einer gemeinsamen Rig-Geometrie mit unterschiedlichen Texture-Sets/Tints.
Sobald mehrere `TeamClimberPuppet`-Instanzen (bis zu vier Teams gleichzeitig, SDD §14 „vier Teams
auf einer Stufe") aus demselben gebackenen Texturen-Pool lesen — oder ein Wächter-Puppet dieselben
Basis-Frames wie die Teamfiguren teilt — ist ein modulweiter Bake-Cache mit genau diesem
Acquire/Release-Vertrag (ownership-Flags je Textur, Test-Seam zum Reset, Diagnose-Accessor) direkt
zu übernehmen statt neu zu entwerfen. Ohne Refcounting wiederholt sich sonst exakt der C4-Fehler
beim Team-Reconnect oder Szenenwechsel.

---

## 6. Nicht in Scope dieser Recherche

- Kein neues ADR — ADR-013 v2 bleibt die einzige Architekturentscheidung.
- Keine Implementierung von `PyramidScene.ts`, `PyramidAtmosphereController` o. Ä. — das ist
  WP-05/WP-06/WP-11.
- Keine Entscheidung über konkrete Pixelwerte der Pyramiden-Stufenanker — nur der
  Validierungsmechanismus (Safe-Zone-Bänder) wird empfohlen.
- Keine Aussage zu Backend-/Event-Schema — das ist SDD §4/§8 (`WP-08`).

---

## 7. Quellen

- ADR-013 v2: `docs/adr/013-pixi-spine-hybrid-presenter.md`
- SDD: `docs/design/pyramid-climb-pixi-motion-sdd.md`
- `packages/web/src/experiences/flower-battle/rendering/gardenViewport.ts`
- `packages/web/src/experiences/flower-battle/rendering/gardenLayers.ts`
- `packages/web/src/experiences/flower-battle/garden-scene-safe-zones.ts`
- `packages/web/src/experiences/flower-battle/rendering/atmosphere/seededRandom.ts`
- `packages/web/src/experiences/flower-battle/rendering/atmosphere/GardenAtmosphereController.ts`
- `packages/web/src/experiences/flower-battle/rendering/atmosphere/ButterflyTypeBake.ts`
- PixiJS Scene Objects: https://pixijs.com/8.x/guides/components/scene-objects
- Motion `animate()`: https://motion.dev/docs/animate
