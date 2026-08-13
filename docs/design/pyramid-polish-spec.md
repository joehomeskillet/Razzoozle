# Pyramiden-Szene — verbindliche Politur-Spec (Synthese)

**Status:** bindend. Ersetzt die drei Direktoren-Entwürfe unter
`docs/handoff/pyramid-polish-spec-{agy,grok,minimax}.md`, die ab hier nur noch
als Quellenmaterial gelten.
**Autor:** Fable (Orchestrator), aus Cross-Review von agy, grok, minimax
(Reviewer: grok-build, minimax-cli, qw-reasoner) plus eigener Code- und
Bildanalyse.
**Datum:** 2026-08-07

---

## 0. Der Befund, den keine der drei Vorlagen hatte

Alle drei Entwürfe planen, die **prozedurale** Vegetation umzusortieren: von ~35
Motiven auf 25 (agy), 13–17 (minimax) oder 38–42 (grok). Diese Frage ist seit
Commit `af212113c` gegenstandslos.

Der Backdrop `vendor/structure/pyramid-scene-bg.png` liefert bereits fertig
gezeichnet: Himmel, Wolkenbänke, die Dschungel-Baumreihe am Horizont, die Wiese
ab 75,7 % Höhe und die komplette neunstufige Pyramide mit Tempel. Jedes
prozedurale Motiv, das zusätzlich gezeichnet wird, ist entweder eine Doppelung
oder eine Konkurrenz — und genau das sind die vom Owner gemeldeten Fehler
„doppelter Vordergrund" und „blasse Randflächen".

**Die Antwort ist daher nicht Umsortieren, sondern Abschalten.** Das macht den
Großteil aller drei Vorlagen hinfällig; was übrig bleibt, steht unten.

---

## 1. Stil-Kanon (aus dem Backdrop abgeleitet, bindend)

Der Backdrop ist flacher Cartoon: gleichmäßige Füllflächen, dunkle Kontur an
den Formkanten, keine Verläufe innerhalb einer Fläche, gedeckte Grau-Beige-Töne
am Stein, kräftiges Laubgrün, heller Himmel. Alles, was zusätzlich gezeichnet
wird, folgt diesem Kanon.

Die Pyramide im Bild ist **grau-beige**, nicht terrakotta. Sämtliche
Kontrastrechnungen der drei Vorlagen gehen von braunem Stein (`#C67C4E`) aus und
sind damit ungültig. Kletterer müssen gegen **hellen Stein** lesbar sein: satte,
dunkle bis mittlere Farbwerte funktionieren, helles Gelb und Weiß nicht.

## 2. Farbregel (bindend, nicht verhandelbar)

Alle drei Vorlagen schlagen harte Hex-Werte vor (`#E63946`, `#457B9D`,
`#FF6B6B`, `#FF6B35`, `#8DD9CF`, …). Keiner davon wird übernommen.

- Renderer beziehen Farben **ausschließlich** über `resolvePyramidPalette()`
  (`rendering/pyramidPalette.ts`, 14 semantische Kanäle) beziehungsweise für
  Team-Farben über die bestehenden `--teams-{red,blue,green,yellow}-base`.
- Wird ein Farbkanal gebraucht, den die Palette nicht hat, wird er **als Token
  angelegt**: Eintrag in `packages/web/src/index.css` (dort ist Hex die
  Definitionsschicht und erlaubt), Feld in `PyramidPalette` und
  `PYRAMID_PALETTE_TOKENS`, bei Bedarf Spiegel in `_core/svg-bake/configs.ts`.
  Erst dann darf der Renderer ihn lesen.
- Kein Hex, kein `rgb()`, kein `hsl()` in Renderer-Code. `pnpm tokens:validate`
  und `pnpm tokens:hex-lint` sind das Gate.

## 3. Layer-Politik bei aktivem Backdrop

Reihenfolge unverändert (`pyramidLayers.ts:51-62`). Was jeder Layer bei aktivem
Backdrop noch tun darf:

| # | Layer | Bei aktivem Backdrop |
|---|-------|----------------------|
| 1 | `layer-sky` | leer (bereits abgeschaltet) |
| 2 | `layer-sun` | leer (bereits abgeschaltet) |
| 3 | `layer-jungle-far` | **leer** — Sprite-Hydration entfällt |
| 4 | `layer-jungle-mid` | **leer** — Sprite-Hydration entfällt |
| 5 | `layer-pyramid` | leer (bereits abgeschaltet) |
| 6 | `layer-glyph-decor` | **leer** — Fries sitzt auf toten Koordinaten |
| 7 | `layer-team-climbers` | **aktiv** — der eigentliche Spielinhalt |
| 8 | `layer-jungle-foreground` | **leer** — Ursache des doppelten Vordergrunds |
| 9 | `layer-particles` | aktiv, aber nur Fackelglut/Staub als Spielfeedback |
| 10 | `layer-presenter-hud` | aktiv |

**Motiv-Budget für prozedurale Vegetation: 0.** Nicht 25, nicht 17. Der
Backdrop hat seine Vegetation schon. Damit entfallen sämtliche Zonen-,
Größen-, Abstands- und Tint-Regeln der drei Vorlagen ersatzlos.

Der Atmosphären-Controller darf keine Blätter in `jungleForeground` und keine
Wolken in `sky` mehr streuen (`PyramidAtmosphereController.ts:361-363`); die
Wolken sind gebacken, die Blätter fielen vor einer Wiese, die es prozedural
nicht mehr gibt. Fackeln bleiben, müssen aber auf die **Backdrop**-Koordinaten
aus `stepMath.ts` gehen, nicht auf die prozeduralen Terrassenanker.

## 4. Randflächen (ersetzt „Nahtkanten" und „blasse Ränder")

Das alte PNG war 1920 breit, der echte Bildinhalt sass aber nur bei x=210…1710
(10,94 % / 89,06 %); links und rechts standen flach gefüllte, ausgewaschene
Bänder (Luminanz 182–194 gegen 160–176 in der Bildmitte). Daher die sichtbaren
senkrechten Kanten.

**Verworfener Zwischenstand (2026-08-07):** Der erste Versuch legte zwei
deckende Flächen über die Bänder. Das Ergebnis war schlechter als das Problem —
eine flache Fläche kann einen Himmel mit Wolken nicht fortsetzen, und die
gewählten Palette-Kanäle (`sky`, `jungleNear`) treffen die Bildfarben nicht.
Owner-Urteil: „die erweiterung sieht nicht sauber aus".

**Verbindliche Lösung:** Das Backdrop wird aus der Quell-SVG neu gerendert, in
voller Zielbreite, sodass gar keine Erweiterung nötig ist:

```
rsvg-convert -w 1920 -h 1920 211685_maya-pyramids.svg   # randlos, quadratisch
Crop (0, 700, 1920, 1780)                               # 16:9-Streifen
```

Ergebnis: randlos, nahtfrei, Pyramide unverzerrt, Dschungel bis an beide Ränder.
Nahttest über alle Spalten bestanden — die grössten Sprünge liegen bei
Bildinhalten (x≈792, 1187, 1576) statt bei x=210/1710.

Folgen, die dazugehören:
- Ein **Generator-Skript** `scripts/build-pyramid-backdrop.sh` kommt ins Repo.
  Bisher existierte keines; die Erzeugung stand nur als Prosa in
  `LICENSE-SOURCES.md:229-252` und war dadurch nicht reproduzierbar.
- **Alle Koordinaten in `frame-map.md` werden neu erhoben** — die alten gelten
  für das alte Bild. `stepMath.ts` (`BACKDROP_STEP_Y_PERCENT`,
  `backdropLaneXForStep`) zieht nach.
- Die Randflächen-Deckung wird ersatzlos entfernt.

## 5. Kletterer

Die Ursache ist **nicht** das Raster-Budget — `configs.ts:120` setzt
`figure_`-Aliase inzwischen fest auf 768×768, die Frames passen. Die Ursache ist
`ClimberView.ts:227`: `sprite.tint = teamTint` multipliziert die Teamfarbe auf
ein PNG, das zu 100 % opak ist und einen **weißen** Hintergrund hat. Das Ergebnis
ist zwangsläufig ein gefüllter Farbklotz.

Verbindlich:

- Der weiße Sprite-Hintergrund muss transparent werden, bevor getönt wird.
  Kein Vollflächen-`tint` auf einem opaken Frame.
- Die Team-Zugehörigkeit wird **nicht** über die Einfärbung der ganzen Figur
  transportiert, sondern über ein eigenes Merkmal neben der Figur: farbiger
  Sockel und/oder Ring, in `--teams-*-base`.
- Zielhöhe **68 logische px** (Owner-Entscheid 2026-08-13: verbesserte Lesbarkeit
  am Beamer; Code-Quelle `ClimberView.ts:FIGURE_DISPLAY_HEIGHT=68` ist massgeblich).
  Breite proportional zum Frame, nicht separat gesetzt.
- Eine Schattenellipse unter den Füßen verankert die Figur auf der Stufe.
- `fontFamily: "inherit"` (`ClimberView.ts:107`, `:121`) ist im Canvas kein
  gültiger Font und riskiert Tofu-Kästchen bei den Team-Glyphen `▲ ◆ ● ■`.
  Ersetzen durch einen real geladenen Font oder die Glyphen durch gezeichnete
  Formen.

## 6. Glyph-Dekor

`hydrateGlyphDecorSprite` (`pyramidLayers.ts:352-368`) mountet das **komplette
Sheet** `quetzalcoatl-symbol-01.png` als ein Sprite — das PNG ist zu 83,8 %
reines Weiß und vollständig opak, skaliert auf 96×96 im Himmel. Das ist das
weiße Kästchen, das der Owner sieht.

Bei aktivem Backdrop entfällt der Layer ohnehin (§3). Sollte der Fries später
zurückkehren, dann nur mit `clipSpriteFrame` auf einen der acht in
`vendor/frame-map.md:52-61` definierten Einzelframes und auf
Backdrop-Koordinaten.

## 7. Was aus den drei Vorlagen übernommen wird — und was nicht

**Übernommen:**
- Kletterer als erkennbare Figur mit Sockel und Schatten statt Farbklotz (alle drei).
- Kletterer-Zielgröße im Band 40–50 px (alle drei), festgelegt auf 68 (Owner-Update 2026-08-13).
- Team-Kennzeichnung muss ohne Farbvergleich funktionieren (agy: Silhouetten-Merkmal).
- Zwei klar unterscheidbare Zustände statt Starre (minimax: Bob-Animation).

**Verworfen, mit Begründung:**
- Sämtliche Vegetations-Budgets, Zonen und Größenbänder — der Layer verschwindet (§3).
- Lianenvorhang-Repositionierung (alle drei, ausführlich) — der Layer verschwindet.
- Alle Hex-Farbwerte (alle drei) — Token-Regel (§2).
- Pyramidenhöhe 50 % → 33 % (grok) — die Pyramide kommt aus dem Bild und hat feste Proportionen.
- Kontrastrechnungen gegen `#C67C4E` (grok) — falsche Steinfarbe (§1).
- Orange/Navy als Teamfarben (minimax) — das Projekt kennt nur rot/blau/grün/gelb.
- HSL-Zonen-Shifts für Vegetation (grok) — keine Vegetation mehr zu shiften.

---

## 8. Abnahme

- `pnpm tokens:validate` und `pnpm tokens:hex-lint` ohne Befund.
- Beweisbild der Szene mit Nach-Crop auf die Pyramidenmitte: kein weißes
  Kästchen, keine senkrechten Kanten bei 11 % / 89 %, Kletterer als Figuren mit
  Sockel erkennbar, keine zweite Wiese über der gebackenen.
- `pnpm verify` grün.
