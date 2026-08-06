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

## Design Mapping (Pending Owner Review)

**Design §4** specifies intended usage by asset type:

| Category | Candidate Sets | Status |
|----------|-----------------|--------|
| Figuren/Characters | 10964136_pyramid-icon, 702595_mayanmask | ⏳ Awaiting owner mapping |
| Struktur/Kulisse | 13834267_aztec-pyramids, 211685_maya-pyramids | ⏳ Awaiting owner mapping |
| Icons/Glyphen | 10964136_pyramid-icon | ⏳ Awaiting owner mapping |

**Owner Review Required**: Confirm final mapping and consolidate or remove duplicate/unused assets.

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
| 2026-08-06 | Initial asset download and conversion; alternative sets identified due to original unavailability | grok-build (WP pyr-p5-a) |


> **13834267 (Aztec pyramids and statues): VERWORFEN** — pdftocairo-Bitmap-Wrapper, kein echtes Vektor (Owner-delegierter Entscheid 2026-08-06); Lizenz bleibt dokumentiert, Asset nicht importiert.
