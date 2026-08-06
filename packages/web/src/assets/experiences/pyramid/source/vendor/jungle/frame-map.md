# Jungle Vendor Assets — Frame Map

Bounding-Box-Koordinaten für nutzbare Motive in den Vecteezy PNG-Sheets.
Format: `x, y, width, height` (Pixel, 0-indexed, gemessen am jeweiligen PNG).
Alle Sheets sind alpha-transparent (weißer Hintergrund per Chroma-Key entfernt).

---

## palm-trees-01.png (2375×952)
3 Palmen in einer Reihe, aufsteigende Größe.

| Motif | x | y | w | h | Notes |
|-------|---|---|---|---|-------|
| Palm klein | 0 | 0 | 792 | 952 | kleinste Palme, links |
| Palm mittel | 792 | 0 | 792 | 952 | mittlere Palme |
| Palm groß | 1584 | 0 | 791 | 952 | größte Palme, rechts |

**Best for:** Hintergrund-Dschungel-Silhouetten, Vordergrund-Palmen an Pyramidenrand.

---

## bushes-01.png (2276×1215)
5×3-Raster, 15 Büsche/Farn-Varianten (rund, konisch, mit Grasbüscheln).

| Region | x | y | w | h |
|--------|---|---|---|---|
| r0c0–r0c4 | 0/455/910/1365/1821 | 0 | ~455 | ~405 |
| r1c0–r1c4 | 0/455/910/1365/1821 | 405 | ~455 | ~405 |
| r2c0–r2c4 | 0/455/910/1365/1821 | 810 | ~455 | ~405 |

**Variability note:** Raster nicht perfekt gleichmäßig; ±15px Toleranz.
**Best for:** Unterholz-Deko, Bodenbüsche, Grasbüschel-Varianten (r0c3, r2c0, r2c4 haben Grashalme).

---

## trees-grass-01.png (2176×1152)
3×2-Raster: 2 runde Baumkronen + 1 Busch (oben), 2 Grasbüschel + 1 Busch (unten).

| Region | x | y | w | h | Motiv |
|--------|---|---|---|---|-------|
| r0c0 | 0 | 0 | 725 | 576 | Baumkrone rund, hell |
| r0c1 | 725 | 0 | 725 | 576 | Baumkrone rund, dunkler |
| r0c2 | 1450 | 0 | 725 | 576 | Wolkenbusch (kompakt) |
| r1c0 | 0 | 576 | 725 | 576 | Grasbüschel hoch |
| r1c1 | 725 | 576 | 725 | 576 | Grasbüschel breit |
| r1c2 | 1450 | 576 | 725 | 576 | Busch klein |

**Best for:** Mittelgrund-Bäume, Bodengras zwischen Pyramidenstufen.

---

## monstera-leaves-01.png (2431×406)
5 Monstera-Blätter in Grüntönen, einzeln nebeneinander (nur die grüne Zeile aus dem
Original-Icon-Set wurde übernommen; Schwarz-/Bunt-Varianten verworfen).

| Motif | x | y | w | h | Farbton |
|-------|---|---|---|---|---------|
| Leaf 1 | 0 | 0 | 486 | 406 | Hellgrün |
| Leaf 2 | 486 | 0 | 486 | 406 | Grasgrün |
| Leaf 3 | 972 | 0 | 486 | 406 | Waldgrün |
| Leaf 4 | 1458 | 0 | 486 | 406 | Tannengrün (dunkel) |
| Leaf 5 | 1944 | 0 | 487 | 406 | Türkisgrün |

**Best for:** Canopy-Overlay, große Blattdeko im Vordergrund.

---

## liana-curtain-01.png (1024×547)
Einzelmotiv: hängender Efeu/Liana-Vorhang, volle Bildbreite nutzen (kein Grid).
Für Kanten-Überlappung an Pyramiden-Rahmen oder als oberer Vignetten-Rand gedacht.

**Best for:** Rahmen-Deko oben/seitlich, Liana-Overlay über Pyramideneingang.

---

**Generated:** 2026-08-06 (WP vp-assets-py)
**Tolerance:** ±10-15px acceptable für Sprite-Sheet-Extraktion (organische Motive, kein starres Raster).
