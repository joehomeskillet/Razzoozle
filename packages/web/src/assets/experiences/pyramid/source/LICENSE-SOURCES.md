# License Sources – Pyramid Experience Assets

## Overview

This directory contains vector assets (SVG) for the Pyramid experience, sourced from Vecteezy and licensed under Vecteezy Premium. All assets are downloaded, converted, and curated under the Vecteezy Standard License.

## Asset Registry

### Primary Asset Sets (Originally Requested – Unavailable)

The following sets were originally requested but are no longer available via Vecteezy API:

| Set ID | Title | Status | Note |
|--------|-------|--------|------|
| 4902462 | Maya Civilization Set | ❌ Unavailable | Intended for structure/backdrop |
| 3296014 | Maya Civilization Cartoon Set | ❌ Unavailable | Intended for figures/characters |
| 3024882 | Maya Culture Icon Set | ❌ Unavailable | Intended for icons/glyphs |

**Resolution**: Owner approval pending for alternative set selection. Viable alternatives identified and downloaded per Precedent 51287681.

---

## Alternative Assets (Downloaded & Converted)

All assets converted from EPS → PDF (Ghostscript) → SVG (pdftocairo) to remove proprietary dependencies.

### 1. **10964136_pyramid-icon.svg**
   - **Vecteezy ID**: 10964136
   - **Title**: Ancient Maya Pyramid Icon
   - **Type**: Vector Icon
   - **Size**: ~5.3 KB
   - **License**: Vecteezy Standard License
   - **Purpose**: Maya temple/pyramid icon element
   - **Source Format**: EPS → SVG conversion
   - **Attribution**: Vecteezy (vecteezy.com)
   - **Usage**: Public, internal experiences

### 2. **13834267_aztec-pyramids.svg**
   - **Vecteezy ID**: 13834267
   - **Title**: Aztec Pyramids and Statues, Mayan City Monuments
   - **Type**: Complex vector composition
   - **Size**: ~358 KB
   - **License**: Vecteezy Standard License
   - **Purpose**: Detailed pyramid structures and monument illustration
   - **Source Format**: EPS → SVG conversion
   - **Attribution**: Vecteezy (vecteezy.com)
   - **Usage**: Public, internal experiences
   - **Notes**: High-detail composition; may require optimization for performance

### 3. **211685_maya-pyramids.svg**
   - **Vecteezy ID**: 211685
   - **Title**: Maya Pyramids
   - **Type**: Native vector (SVG)
   - **Size**: ~413 KB
   - **License**: Vecteezy Standard License
   - **Purpose**: Maya pyramid illustration and structure reference
   - **Source Format**: Native SVG
   - **Attribution**: Vecteezy (vecteezy.com)
   - **Usage**: Public, internal experiences
   - **Notes**: High-quality native SVG; extensive detail and layering

### 4. **702595_mayanmask.svg**
   - **Vecteezy ID**: 702595
   - **Title**: Set of Eight Ornate Detailed Mayan Masks
   - **Type**: Decorative vector elements
   - **Size**: ~18 KB
   - **License**: Vecteezy Standard License
   - **Purpose**: Mayan cultural decorative elements, masks
   - **Source Format**: EPS → SVG conversion
   - **Attribution**: Vecteezy (vecteezy.com)
   - **Usage**: Public, internal experiences
   - **Notes**: Multiple mask designs; can be used individually or as set

---

## License Details

### Vecteezy Standard License

All assets are provided under **Vecteezy Standard License**. Key terms:

- **Commercial Use**: Permitted
- **Attribution**: Required in documentation (this file)
- **Modification**: Permitted (for fit and optimization)
- **Redistribution**: Permitted as part of derivative works
- **Perpetual License**: Lifetime access to downloaded content

### Full License Text

For complete Vecteezy Standard License terms, see:
- https://www.vecteezy.com/terms
- Vecteezy License Information PDF (included in original downloads, archived in scratchpad)

---

## Conversion Process

### Tools Used

- **Ghostscript (gs)**: EPS → PDF conversion
- **pdftocairo**: PDF → SVG vector conversion
- **File Inspection**: SVG validation and cleanup

### Conversion Quality Notes

- **10964136**: Compact icon; clean conversion
- **13834267**: Large composition; full detail preserved
- **211685**: Native SVG (direct copy); highest quality
- **702595**: Mid-size decorative set; well-structured paths

### Path Cleanup & Optimization

Basic path cleanup performed on converted SVGs:
- SVG namespace preservation
- Viewbox validation
- Embedded metadata retention
- No geometric modification to preserve design intent

---

## Design Mapping (Owner Decision 2026-08-13)

**Design §4** specifies intended usage by asset type. Final mappings confirmed by Owner:

| Category | Asset | Status |
|----------|-------|--------|
| Figuren/Deko-Akzent | 702595_mayanmask | ✅ Design §4 Figuren (Owner 2026-08-13) |
| Struktur/Kulisse | 211685_maya-pyramids | ✅ Design §4 Struktur (Owner 2026-08-13) |
| UI-Icons/Glyphen | 10964136_pyramid-icon | ✅ Design §4 Icons (Owner 2026-08-13) |

**Mapping Confirmed**: All three assets assigned to their primary design roles per Owner directive. Asset 13834267_aztec-pyramids remains available but is marked VERWORFEN (not imported into experience).

---

## File Preservation & Provenance

### Raw Materials (Archived, Not Committed)

Original ZIPs and extracted files archived in scratchpad per WP guidelines:
```
/tmp/claude-0/-nvmetank1-projects/4415e778-22af-4833-b3e8-b7939f7fd051/scratchpad/pyr-p5-a-assets/
  ├── 10964136.zip
  ├── 13834267.zip
  ├── 211685.zip
  ├── 702595.zip
  ├── extract_*/
  └── converted_svg/
```

Raw materials **not committed to repository** per WP contract (only cleaned SVGs + LICENSE-SOURCES.md).

### Vecteezy API Download Metadata

- **Account ID**: 171370
- **Download Date**: 2026-08-06
- **API Version**: v2
- **Resources Requested**: 4902462, 3296014, 3024882 (unavailable)
- **Alternatives Downloaded**: 211685, 702595, 10964136, 13834267

---

## Usage in Pyramid Experience

These assets support the Maya-themed Pyramid experience in Razzoozle:
- Visual themes and cultural references
- Pyramid/temple structure illustrations
- Decorative cultural elements (masks, glyphs)
- Background scenery and monuments

Integration into experience components pending design finalization and owner mapping approval.

---

## Contact & Attribution

**Licensor**: Vecteezy
- **Website**: https://www.vecteezy.com
- **Terms**: https://www.vecteezy.com/terms
- **Support**: https://www.vecteezy.com/support

**Downloaded & Converted For**: Razzoozle Pyramid Experience (agent-claude/Razzoozle)
**Preparation Date**: 2026-08-06

---

## Revision Log

| Date | Change | Reviewer |
|------|--------|----------|
| 2026-08-13 | Design mapping finalized: 211685 → Struktur/Kulisse, 10964136 → UI-Icons, 702595 → Figuren/Deko-Akzent (Owner decision) | agent-claude |
| 2026-08-06 | Initial asset download and conversion; alternative sets identified due to original unavailability | grok-build (WP pyr-p5-a) |


> **13834267 (Aztec pyramids and statues): VERWORFEN** — pdftocairo-Bitmap-Wrapper, kein echtes Vektor (Owner-delegierter Entscheid 2026-08-06); Lizenz bleibt dokumentiert, Asset nicht importiert.

---

## Vendor PNG Assets — Jungle/Stone/Clouds/Fauna (WP vp-assets-py, 2026-08-06)

Zusätzlich zu den Figuren/Glyphen (`vendor/figures/`, `vendor/glyphs/`) wurden
folgende Vecteezy-Sets für die fehlenden Dschungel-/Ruinen-/Wetter-Motive der
Pyramid-Szene beschafft. Alle Assets: EPS/SVG → Ghostscript+pdftocairo/rsvg-convert
→ PNG, weißer/blauer Canvas-Hintergrund per Chroma-Key transparent gemacht
(Ausnahme: die beiden Ornament-Bänder — die sind als gefüllte Streifen gedacht
und bleiben absichtlich opak). Lizenz jeweils Vecteezy Standard/Pro License.

| Vecteezy-ID | Titel | Datei(en) | URL |
|---|---|---|---|
| 39864205 | Set of palm trees in flat style. Tropical plant. | `vendor/jungle/palm-trees-01.png` | https://www.vecteezy.com/vector-art/39864205 |
| 69962548 | Set of various green bushes and shrubs in flat style | `vendor/jungle/bushes-01.png` | https://www.vecteezy.com/vector-art/69962548 |
| 69962550 | Flat style illustration of trees, bushes, and grass elements | `vendor/jungle/trees-grass-01.png` | https://www.vecteezy.com/vector-art/69962550 |
| 73901099 | Colorful tropical monstera leaf icons set on clean background | `vendor/jungle/monstera-leaves-01.png` | https://www.vecteezy.com/vector-art/73901099 |
| 60605998 | Green hanging ivy vines cartoon illustration | `vendor/jungle/liana-curtain-01.png` | https://www.vecteezy.com/vector-art/60605998 |
| 77201049 | Stone and rock illustrations of pebbles, boulders, architectural landscape and game assets set element | `vendor/stone/boulders-01.png` | https://www.vecteezy.com/vector-art/77201049 |
| 69259002 | Various stone shapes in cartoon style | `vendor/stone/stones-grey-01.png` | https://www.vecteezy.com/vector-art/69259002 |
| 60808092 | Seamless native-inspired geometric border pattern in terracotta with diamond motifs | `vendor/stone/ornament-band-frieze-01.png` | https://www.vecteezy.com/vector-art/60808092 |
| 94046 | Red And Orange Aztec Pattern | `vendor/stone/ornament-band-step-01.png` | https://www.vecteezy.com/vector-art/94046 |
| 80926826 | cloudy cloud cartoon bundle set | `vendor/clouds/clouds-01.png` | https://www.vecteezy.com/vector-art/80926826 |
| 78988564 | A green parrot with red beak and red tail | `vendor/fauna/parrot-perched-01.png` | https://www.vecteezy.com/vector-art/78988564 |
| 58316480 | bird flat illustration for logo | `vendor/fauna/toucan-flat-01.png` | https://www.vecteezy.com/vector-art/58316480 |
| 82187661 | A minimalist black silhouette of a monkey jumping through the air | `vendor/fauna/monkey-leap-01.png` | https://www.vecteezy.com/vector-art/82187661 |

Rohmaterial (EPS/ZIP/SVG-Originale) liegt NICHT im Repo (siehe Rohmaterial-Regel
oben) — nur die gerenderten, transparenten PNGs sind committed. Frame-Maps mit
Motiv-Koordinaten je Sheet: `vendor/jungle/frame-map.md`, `vendor/stone/frame-map.md`,
`vendor/clouds/frame-map.md`, `vendor/fauna/frame-map.md`.

---

## Pyramid-Scene-Background — 16:9 Ableitung aus 211685 (WP pyasset-2, 2026-08-06; neu erzeugt in WP pyrbg-1, 2026-08-07)

`vendor/structure/pyramid-scene-bg.png` (1920×1080) ist eine direkte
**Ableitung von `211685_maya-pyramids.svg`** (siehe Eintrag oben, Vecteezy ID
211685, Vecteezy Standard License — Modification is permitted). Die komplette
Szene (Himmel, Wolken, Dschungel-Silhouette, Chichén-Itzá-Pyramide, Wiese)
bleibt erhalten, unverändert/unskaliert, ohne Freistellung.

Erzeugung deterministisch über `scripts/build-pyramid-backdrop.sh`:

1. `rsvg-convert -w 1920 -h 1920 211685_maya-pyramids.svg` (natives 1:1
   Rendering direkt auf die finale 16:9-Zielbreite, keine nachträgliche
   Canvas-Verbreiterung).
2. Crop auf `(0, 700, 1920, 1780)` → 1920×1080.

**Vorversion verworfen (Owner-Entscheid 2026-08-07):** Die ursprüngliche
Erzeugung (1500×1500-Rendering, vertikaler Crop, anschließende Verbreiterung
des Canvas auf 1920px durch Ansetzen gespiegelter Rand-Ausschnitte) erzeugte
sichtbare Nahtkanten bei x=210/1710 und ausgewaschene Randbänder — „die
erweiterung sieht nicht sauber aus". Das direkte 1920px-Rendering vermeidet
das Problem strukturell: kein Rand-Ansetzen mehr nötig, da der native Render
bereits auf voller Zielbreite erfolgt. Nahttest (Luminanz-Sprung pro Spalte)
bestätigt: an x=210/1710 kein Sprung mehr messbar; die größten Sprünge im
gesamten Bild liegen jetzt an tatsächlichen Bildkanten (Stufenkanten,
Dachlinie) statt an der ehemaligen Naht.

Lizenz identisch zur Quelle: Vecteezy Standard License (Modification for fit
and optimization permitted). Koordinaten-Referenz für Folge-WPs:
`vendor/structure/frame-map.md`.
