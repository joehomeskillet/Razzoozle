# Pyramid Vendor Assets — Frame Map

Bounding-Box-Koordinaten für nutzbare Motive in den Vecteezy PNG-Sheets.
Format: `x, y, width, height` (Pixel, 0-indexed, gemessen an 768px und 384px Zielauflösungen).

---

## Figuren (768×768 PNGs)

### climber-pose-01.png
Zwei Tribal-Dancer-Silhouetten nebeneinander.

| Region | Motiv | x | y | w | h | Notes |
|--------|-------|---|---|---|---|-------|
| Left | Tribal Dancer 01 | 0 | 0 | 384 | 768 | Standing pose, feathered headdress |
| Right | Tribal Dancer 02 | 384 | 0 | 384 | 768 | Dynamic dancing pose, mace/staff |
| Full | Both Dancers | 0 | 0 | 768 | 768 | Composition (use if both figures desired) |

**Best for:** climber animations (use individual dancers or both)

---

### chief-dancer-01.png
Dual-layout PNG (light version + dark negated version). Use ONLY light version.

| Region | Motiv | x | y | w | h | Notes |
|--------|-------|---|---|---|---|-------|
| Light | Dancing Chief | 0 | 0 | 385 | 768 | White figure on white bg; feathered crown; use this only |
| Dark | (SKIP) | 385 | 0 | 385 | 768 | Negated/inverted version; ignore for pyramid |

**Best for:** Leadership/ritual sequences (single figure)

---

### rain-dancer-01.png
Dual-layout PNG (scene + single figure). Extract single figure.

| Region | Motiv | x | y | w | h | Notes |
|--------|-------|---|---|---|---|-------|
| Left | Scene (SKIP) | 0 | 0 | 182 | 768 | Rain dancers with weather; ignore |
| Right | Main Dancer | 182 | 0 | 363 | 768 | Single rain-dancer silhouette; clean; use this |

**Best for:** Weather/ritual sequences (single figure + optional weather overlay from left if needed)

---

## Glyphs (384×384 PNGs)

### quetzalcoatl-symbol-01.png
2×4 glyph grid (8 different symbols). Approximate per-symbol bounding boxes.

| Region | Motiv | x | y | w | h | Symbol Name |
|--------|-------|---|---|---|---|-------------|
| 0,0 | Symbol 1 | 0 | 0 | 106 | 96 | Serpent-Head |
| 1,0 | Symbol 2 | 106 | 0 | 106 | 96 | Skull-Variant |
| 2,0 | Symbol 3 | 212 | 0 | 172 | 96 | Eagle-Glyph |
| 3,0 | Symbol 4 | 0 | 96 | 96 | 96 | Mask-Circle |
| 0,1 | Symbol 5 | 106 | 96 | 106 | 96 | Animal-Head |
| 1,1 | Symbol 6 | 212 | 96 | 172 | 96 | Feather-Variant |
| 2,1 | Symbol 7 | 0 | 192 | 192 | 96 | Geometric-Pattern |
| 3,1 | Symbol 8 | 192 | 192 | 192 | 96 | Complex-Spiral |

**Variability note:** Grid is not perfectly uniform; measurements ±5px tolerance acceptable.

**Best for:** UI icons, decorative glyphs (pick individual symbols per design need)

---

### quetzalcoatl-symbols-01.png
3×4 glyph grid (12 different Quetzalcoatl-inspired symbols). Approximate per-symbol bounding boxes.

| Region | Motiv | x | y | w | h | Symbol Name |
|--------|-------|---|---|---|---|-------------|
| 0,0 | Symbol 1 | 0 | 0 | 96 | 110 | Serpent-Profile |
| 1,0 | Symbol 2 | 96 | 0 | 96 | 110 | Glyph-Face |
| 2,0 | Symbol 3 | 192 | 0 | 96 | 110 | Wing-Pattern |
| 3,0 | Symbol 4 | 288 | 0 | 96 | 110 | Coil-Motif |
| 0,1 | Symbol 5 | 0 | 110 | 96 | 110 | Bird-Head |
| 1,1 | Symbol 6 | 96 | 110 | 96 | 110 | Abstract-Eye |
| 2,1 | Symbol 7 | 192 | 110 | 96 | 110 | Feather-Comb |
| 3,1 | Symbol 8 | 288 | 110 | 96 | 110 | Geometric-Sun |
| 0,2 | Symbol 9 | 0 | 220 | 96 | 110 | Serpent-Jaw |
| 1,2 | Symbol 10 | 96 | 220 | 96 | 110 | Profile-Variant |
| 2,2 | Symbol 11 | 192 | 220 | 96 | 110 | Shield-Pattern |
| 3,2 | Symbol 12 | 288 | 220 | 96 | 110 | Crown-Glyph |

**Variability note:** Grid spacing varies; ±5px tolerance for sprite-sheet extraction.

**Best for:** UI symbol rotation, pattern fills, decorative accents

---

## Usage Notes for PyramidAtmosphereController (p5-d)

- **Figuren:** Use `climber-pose-01` for both climber poses (select left/right region per animation frame).
- **Chief:** Use `chief-dancer-01` light region only (ignore dark negation).
- **Rain:** Use `rain-dancer-01` right region (main figure) for weather rituals.
- **Glyphs:** Use frame-map to extract individual symbols from sheets; e.g., `quetzalcoatl-symbol-01` row 0-7 for UI icons.

---

**Generated:** 2026-08-06 (WP pyr-p5-import)  
**Last Updated:** 2026-08-06  
**Tolerance:** ±5px acceptable for sprite-sheet baking
