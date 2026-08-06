# Clouds Vendor Assets — Frame Map

Bounding-Box-Koordinaten für nutzbare Motive im Vecteezy PNG-Sheet.
Format: `x, y, width, height` (Pixel, 0-indexed, gemessen am PNG).
Sheet ist alpha-transparent (blauer Sky-Hintergrund per Chroma-Key entfernt).

---

## clouds-01.png (2375×1008)
4×3-Raster, 12 flache Cartoon-Wolken (weiß/hellblau, kein Outline — passend zum
bestehenden `kenney-cloud-01..04`-Stil aus der flower-battle-Experience).

| Region | x | y | w | h |
|--------|---|---|---|---|
| r0c0–r0c3 | 0/594/1188/1782 | 0 | ~594 | ~336 |
| r1c0–r1c3 | 0/594/1188/1782 | 336 | ~594 | ~336 |
| r2c0–r2c3 | 0/594/1188/1782 | 672 | ~594 | ~336 |

**Variability note:** r0c3 und r2c3 sind kleinere/aufgelöste Wolkenformationen
(dünner bzw. mehrteilig); Rest sind kompakte Einzelwolken. ±15px Toleranz.

**Best for:** Himmels-Deko über der Pyramide, Parallax-Hintergrundschicht,
Übergangs-Wolken bei Wetter-Ritual-Sequenzen (analog `rain-dancer-01`).

---

**Generated:** 2026-08-06 (WP vp-assets-py)
**Tolerance:** ±15px acceptable für Sprite-Sheet-Extraktion.
