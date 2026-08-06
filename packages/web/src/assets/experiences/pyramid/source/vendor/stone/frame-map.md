# Stone Vendor Assets — Frame Map

Bounding-Box-Koordinaten für nutzbare Motive in den Vecteezy PNG-Sheets.
Format: `x, y, width, height` (Pixel, 0-indexed, gemessen am jeweiligen PNG).
Alle Sheets sind alpha-transparent (weißer Hintergrund per Chroma-Key entfernt),
außer den Ornament-Bändern (siehe unten — die sind absichtlich opak, da sie als
gefüllte Streifen/Fries gedacht sind).

---

## boulders-01.png (1807×930)
5×3-Raster, 15 Felsbrocken/Steine in Grau-Braun-Palette (Boulder, Geröll, Ruinen-Deko).

| Region | x | y | w | h |
|--------|---|---|---|---|
| r0c0–r0c4 | 0/361/722/1083/1444 | 0 | ~361 | ~310 |
| r1c0–r1c4 | 0/361/722/1083/1444 | 310 | ~361 | ~310 |
| r2c0–r2c4 | 0/361/722/1083/1444 | 620 | ~361 | ~310 |

**Variability note:** Raster nicht perfekt gleichmäßig; ±15px Toleranz.
**Best for:** Ruinen-Rubble am Pyramidenfuß, verstreute Steine im Dschungelboden.

---

## stones-grey-01.png (1806×1806)
3×3-Raster, 9 monochrome Grausteine (kantiger, "cartoon boulder"-Stil).

| Region | x | y | w | h |
|--------|---|---|---|---|
| r0c0–r0c2 | 0/602/1204 | 0 | ~602 | ~602 |
| r1c0–r1c2 | 0/602/1204 | 602 | ~602 | ~602 |
| r2c0–r2c2 | 0/602/1204 | 1204 | ~602 | ~602 |

**Best for:** Treppenstufen-Kanten, größere Ruinen-Blöcke, Podest-Deko.

---

## ornament-band-frieze-01.png (1024×512)
Einzelmotiv: nahtloses geometrisches Fries-Band (Terrakotta/Gold/Grün-Rauten-Muster,
mesoamerikanisch inspiriert). **Absichtlich opak** — als horizontaler Streifen gedacht,
der an Pyramidenstufen/-kanten gekachelt oder gestreckt wird (kein Ausschnitt nötig).

**Best for:** Dekorband an Stufenkanten, Rahmen um Eingangsportal.

---

## ornament-band-step-01.png (1024×717)
Einzelmotiv: klassisches Maya-Treppenmuster in Rot/Gold-Verlauf (Step-Fret-Motiv).
**Absichtlich opak** — alternative Farbgebung zum Fries-Band, ebenfalls als
kachelbarer Streifen gedacht.

**Best for:** Alternatives Dekorband (wärmere Farbpalette), Fries an Tempeltüren.

---

**Generated:** 2026-08-06 (WP vp-assets-py)
**Tolerance:** ±10-15px acceptable für Sprite-Sheet-Extraktion (organische Motive, kein starres Raster).
