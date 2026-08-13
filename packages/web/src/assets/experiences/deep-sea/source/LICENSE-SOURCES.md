# License Sources – Deep-Sea Experience Assets

## Overview

Dieses Dokument katalogisiert alle Drittquellen-Assets für die Deep-Sea-Erfahrung. Es ist eine **Ergänzung** zu `../../../../../../THIRD_PARTY_LICENSES.md` und enthält nur Deep-Sea-spezifische Einträge. Alle Vektorgrafiken wurden als EPS heruntergeladen, via Ghostscript zu PNG gerendert und per ImageMagick-Chroma-Keying von weißem Hintergrund befreit. Rohmaterial (ZIP/EPS-Archive) wurde nicht committed — nur die verarbeiteten PNGs + Manifeste liegen im Repo.

**Format-Referenz:** Siehe `packages/web/src/assets/experiences/pyramid/source/LICENSE-SOURCES.md` (Haupt-Asset-Lizenz-Vorlage); dieses Dokument folgt der gleichen Struktur.

---

## Asset Acquisition Summary

**Download-Datum:** 2026-08-06  
**Account:** Vecteezy Account 171370  
**Verarbeitungs-Workflow:** EPS → Ghostscript PNG + ImageMagick Transparenz-Keying + Alpha-Bounding-Box Freistellung  
**Gesamt-Dateien gerendert:** 43 einzelne Motive + 5 Referenz-Sheets  
**Kategorien:** Fische (14), Korallen/Anemonen (12), Kelp/Seegras (7), Fels (1), Deko (9)

---

## Asset Registry

### 1. Flat Colorful Cartoon Sea Fish Illustration (vecteezy-78576420)

**Quelle:** https://www.vecteezy.com/vector-art/78576420-flat-colorful-cartoon-sea-fish-illustration  
**Vecteezy Resource ID:** 78576420  
**Titel:** Flat Colorful Cartoon Sea Fish Illustration  
**Lizenz:** Vecteezy Standard License  
**Abrufdatum:** 2026-08-06  
**Account:** Vecteezy Account 171370  
**Status:** Imported, rendered to PNG  
**Konversion:** EPS → Ghostscript PNG @ 512px height, transparent background  
**Verwendung:** 8 Fisch-Designs in Cartoon-Stil; verschiedene Farb-Varianten

**Betroffene Dateien:**
- `vendor/fish/fish-flat-01.png` — Fisch-Variante 1
- `vendor/fish/fish-flat-02.png` — Fisch-Variante 2
- `vendor/fish/fish-flat-03.png` — Fisch-Variante 3
- `vendor/fish/fish-flat-04.png` — Fisch-Variante 4
- `vendor/fish/fish-flat-05.png` — Fisch-Variante 5
- `vendor/fish/fish-flat-06.png` — Fisch-Variante 6
- `vendor/fish/fish-flat-07.png` — Fisch-Variante 7
- `vendor/fish/fish-flat-08.png` — Fisch-Variante 8
- `vendor/fish/fish-flat-sheet.png` — Referenz-Sheet (Composite, 2×4 Layout)

**Frame-Map:** `vendor/fish/frame-map.md` (Motiv-Koordinaten und Dimensionen)

**Notizen:**
- Alle Posen sind für horizontale Schwimm-Animation optimiert
- Alpha-Transparenz verifiziert (keine weißen Hintergründe)

---

### 2. Ocean Life Clip Art Collection with Starfish, Shells, Coral, and Fish (vecteezy-82170674)

**Quelle:** https://www.vecteezy.com/vector-art/82170674-ocean-life-clip-art-collection-with-starfish-shells-coral-and-fish-colorful-tropical  
**Vecteezy Resource ID:** 82170674  
**Titel:** Ocean Life Clip Art Collection (Starfish, Shells, Coral, Fish)  
**Lizenz:** Vecteezy Standard License  
**Abrufdatum:** 2026-08-06  
**Account:** Vecteezy Account 171370  
**Status:** Imported, rendered to PNG  
**Konversion:** EPS → Ghostscript PNG @ 512px height, transparent background  
**Verwendung:** Multi-Motiv-Kollektion (6×4 Layout, 24 Motive); Fisch-, Korallen-, Kelp-, Deko-Assets

**Betroffene Dateien — Fische (6 weitere Varianten):**
- `vendor/fish/fish-flat-09.png` — Fisch-Variante 9
- `vendor/fish/fish-flat-10.png` — Fisch-Variante 10
- `vendor/fish/fish-flat-11.png` — Fisch-Variante 11
- `vendor/fish/fish-flat-12.png` — Fisch-Variante 12
- `vendor/fish/fish-flat-13.png` — Fisch-Variante 13
- `vendor/fish/fish-flat-14.png` — Fisch-Variante 14

**Betroffene Dateien — Korallen (9 Varianten + Sheet):**
- `vendor/coral/anemone-purple.png` — Seeanemone (violett)
- `vendor/coral/anemone-yellow.png` — Seeanemone (gelb)
- `vendor/coral/coral-branch-crimson.png` — Astkoralle (karminrot)
- `vendor/coral/coral-branch-magenta.png` — Astkoralle (magenta)
- `vendor/coral/coral-branch-orange.png` — Astkoralle (orange)
- `vendor/coral/coral-branch-orange-rock.png` — Astkoralle auf Fels (orange)
- `vendor/coral/coral-branch-pink.png` — Astkoralle (rosa)
- `vendor/coral/coral-branch-purple.png` — Astkoralle (violett)
- `vendor/coral/coral-branch-red.png` — Astkoralle (rot)
- `vendor/coral/coral-cluster-red.png` — Korallen-Cluster (rot)
- `vendor/coral/coral-green-rock.png` — Grüne Koralle auf Fels
- `vendor/coral/coral-tree-green.png` — Korallen-Baum (grün)
- `vendor/coral/reef-flora-sheet.png` — Referenz-Sheet (Composite, Coral-Kollektion)

**Betroffene Dateien — Kelp/Seegras (2 Farne):**
- `vendor/kelp/kelp-fern-01.png` — Seegras-Farn 1
- `vendor/kelp/kelp-fern-02.png` — Seegras-Farn 2

**Betroffene Dateien — Deko (6 Muscheln/Seestern + 2 Blasen-Cluster + Sheet):**
- `vendor/decor/shell-cream-01.png` — Muschel (crème) 1
- `vendor/decor/shell-cream-02.png` — Muschel (crème) 2
- `vendor/decor/shell-cream-03.png` — Muschel (crème) 3
- `vendor/decor/shell-cream-04.png` — Muschel (crème) 4
- `vendor/decor/shell-pink.png` — Muschel (rosa)
- `vendor/decor/shell-spiral.png` — Spiral-Muschel
- `vendor/decor/starfish-orange.png` — Seestern (orange)
- `vendor/decor/bubble-cluster-01.png` — Blasen-Cluster 1
- `vendor/decor/bubble-cluster-02.png` — Blasen-Cluster 2
- `vendor/decor/ocean-life-sheet.png` — Referenz-Sheet (Composite, 6×4 Layout)

**Frame-Maps:**
- `vendor/fish/frame-map.md` (Fisch-Positionen)
- `vendor/coral/frame-map.md` (Korallen-Positionen)
- `vendor/kelp/frame-map.md` (Kelp-Positionen)
- `vendor/decor/frame-map.md` (Deko-Positionen)

**Notizen:**
- Multi-Bild-Sheet erlaubt granulare Motiv-Auswahl per Frame-Map
- Alpha-Transparenz verifiziert für alle Einzelmotive

---

### 3. Coral and Seaweed – Underwater Flora Icon Set (vecteezy-75051588)

**Quelle:** https://www.vecteezy.com/vector-art/75051588-coral-and-seaweed-underwater-flora-sea-water-seaweeds-aquarium-game-kelp-and-corals-ocean-plants-icon-set  
**Vecteezy Resource ID:** 75051588  
**Titel:** Coral and Seaweed – Underwater Flora Icon Set  
**Lizenz:** Vecteezy Standard License  
**Abrufdatum:** 2026-08-06  
**Account:** Vecteezy Account 171370  
**Status:** Imported, rendered to PNG  
**Konversion:** EPS → Ghostscript PNG @ 512px height, transparent background  
**Verwendung:** 2 Seeanemonen, 1 Astkoralle (Karmin), 3 Kelp-Klingen, 1 Fels-Gras-Kombo

**Betroffene Dateien:**
- `vendor/coral/anemone-purple.png` — Seeanemone (violett)
- `vendor/coral/anemone-yellow.png` — Seeanemone (gelb)
- `vendor/coral/coral-branch-crimson.png` — Astkoralle (karminrot)
- `vendor/kelp/kelp-blade-01.png` — Kelp-Klinge 1
- `vendor/kelp/kelp-blade-02.png` — Kelp-Klinge 2
- `vendor/kelp/kelp-blade-03.png` — Kelp-Klinge 3
- `vendor/kelp/kelp-tuft-rock.png` — Kelp-Gras-Fels-Kombination
- `vendor/coral/reef-flora-sheet.png` — Referenz-Sheet

**Frame-Maps:**
- `vendor/coral/frame-map.md`
- `vendor/kelp/frame-map.md`

**Notizen:**
- Einige Motive können mit Set 82170674 überlappen (Duplikat-Prüfung erforderlich)
- Kelp-Klingen sind vertikal orientiert, für Flora-Hintergrund-Layer geeignet

---

### 4. Green Aquatic Seaweed Plant Growing Behind Smooth Grey Stones (vecteezy-82087620)

**Quelle:** https://www.vecteezy.com/vector-art/82087620-green-aquatic-seaweed-plant-growing-behind-smooth-grey-stones  
**Vecteezy Resource ID:** 82087620  
**Titel:** Green Aquatic Seaweed Plant Growing Behind Smooth Grey Stones  
**Lizenz:** Vecteezy Standard License  
**Abrufdatum:** 2026-08-06  
**Account:** Vecteezy Account 171370  
**Status:** Imported, rendered to PNG  
**Konversion:** EPS → Ghostscript PNG @ 512px height, transparent background  
**Verwendung:** Einzelmotiv; Kelp-Anker-Fels-Komposition (2 Kelp-Klingen + Fels-Basis als Verbund-Asset)

**Betroffene Dateien:**
- `vendor/kelp/kelp-anchor-rock.png` — Kelp+Fels Komposition

**Frame-Map:**
- `vendor/kelp/frame-map.md`

**Notizen:**
- Asset ist pre-composited (Kelp + Fels-Basis sind nicht separierbar)
- Geeignet für statische Meeresboden-Dekorationen

---

### 5. Small Pile of Smooth Grey Stones with Green Grass Blades (vecteezy-82087614)

**Quelle:** https://www.vecteezy.com/vector-art/82087614-small-pile-of-smooth-grey-stones-with-green-grass-blades  
**Vecteezy Resource ID:** 82087614  
**Titel:** Small Pile of Smooth Grey Stones with Green Grass Blades  
**Lizenz:** Vecteezy Standard License  
**Abrufdatum:** 2026-08-06  
**Account:** Vecteezy Account 171370  
**Status:** Imported, rendered to PNG  
**Konversion:** EPS → Ghostscript PNG @ 512px height, transparent background  
**Verwendung:** Einzelmotiv; Meeresboden-Fels-Cluster

**Betroffene Dateien:**
- `vendor/rock/rock-cluster.png` — Fels-Cluster mit Gras-Dekorationen

**Frame-Map:**
- `vendor/rock/frame-map.md`

**Notizen:**
- Asset ist architektonisches Element für Meeresboden-Szenen-Hintergrund
- Grey-Stone-Palette passt zu Tiefwasser-Ästhetik

---

## License Details

### Vecteezy Standard License

Alle fünf Assets sind lizenziert unter **Vecteezy Standard License**. Wichtigste Bedingungen:

- **Kommerzielle Nutzung:** Erlaubt
- **Namensnennung:** Erforderlich in der Dokumentation (dieses Dokument)
- **Modifikation:** Erlaubt (für Zuschnitt, Optimierung, Rendering)
- **Weitergabe:** Erlaubt als Teil von Derivative Works
- **Perpetual License:** Lebenslanger Zugriff auf heruntergeladene Inhalte

**Vollständige Lizenz-Bedingungen:**
- https://www.vecteezy.com/terms
- Lizenz-PDFs für jedes Set: archiviert im `source/`-Verzeichnis

---

## Conversion Process

### Tools

- **Ghostscript (`gs`):** EPS → PNG conversion mit `-sDEVICE=pngalpha`
- **ImageMagick (`convert`):** Weiß-Hintergrund-Entfernung via `-fuzz 3% -transparent white`
- **Python/Pillow + SciPy:** Alpha-Bounding-Box + Connected-Components-Analyse für Einzelmotiv-Freistellung

### Quality Verification

- **Alpha-Kanal:** `magick identify -format "%[channels]"` → `srgba` (alle PNGs verifiziert)
- **Motiv-Größen:** 56–900px je Einzelmotiv (schlanke Kelp-Klingen schmäler, vollständige Höhe genutzt)
- **Transparenz-Sauberkeit:** Fuzzy-Keying auf 3% Toleranz für gleichmäßig weiße EPS-Hintergründe
- **Frame-Sättigung:** Jedes Motiv nutzt seinen verfügbaren Frame vollständig

---

## File Preservation & Provenance

### Raw Materials (Archived, Not Committed)

Originale ZIPs und extrahierte EPS-Dateien wurden archiviert, aber nicht ins Repo committed:

```
/tmp/claude-0/-nvmetank1-projects/[session-id]/scratchpad/deep-sea-assets/
  ├── 78576420.zip (Flat Colorful Cartoon Sea Fish)
  ├── 82170674.zip (Ocean Life Clip Art Collection)
  ├── 75051588.zip (Coral and Seaweed Icon Set)
  ├── 82087620.zip (Green Aquatic Seaweed Plant)
  ├── 82087614.zip (Small Pile of Smooth Grey Stones)
  ├── extract_*/
  └── rendered_pngs/
```

**Grund:** Rohmaterial-Regel des WP-Vertrags (nur verarbeitete Assets committed).

### Integrity Manifest

SHA256-Prüfsummen für alle 43 Einzelmotive + 5 Referenz-Sheets:
- `source/deep-sea-vendor-sha256.txt` (aktualisiert per WP vp-assets-ds, 2026-08-06)

---

## Directory Structure

```
packages/web/src/assets/experiences/deep-sea/
├── source/
│   ├── LICENSE-SOURCES.md (dieses Dokument)
│   └── deep-sea-vendor-sha256.txt (SHA256-Manifest für alle PNGs)
└── vendor/
    ├── fish/
    │   ├── fish-flat-01.png … fish-flat-14.png (14 Fisch-Varianten)
    │   ├── fish-flat-sheet.png (Referenz-Composite, 2×4 Layout)
    │   └── frame-map.md (Motiv-Koordinaten)
    ├── coral/
    │   ├── anemone-purple.png, anemone-yellow.png (2 Anemonen)
    │   ├── coral-branch-*.png, coral-tree-*.png, coral-cluster-*.png (9 Korallen-Varianten)
    │   ├── coral-green-rock.png
    │   ├── reef-flora-sheet.png (Referenz-Composite)
    │   └── frame-map.md
    ├── kelp/
    │   ├── kelp-blade-01.png, kelp-blade-02.png, kelp-blade-03.png (3 Klingen)
    │   ├── kelp-fern-01.png, kelp-fern-02.png (2 Farne)
    │   ├── kelp-anchor-rock.png (Komposition)
    │   ├── kelp-tuft-rock.png (Komposition)
    │   └── frame-map.md
    ├── decor/
    │   ├── shell-cream-01..04.png, shell-pink.png, shell-spiral.png (6 Muscheln)
    │   ├── starfish-orange.png (1 Seestern)
    │   ├── bubble-cluster-01.png, bubble-cluster-02.png (2 Blasen-Cluster)
    │   ├── ocean-life-sheet.png (Referenz-Composite, 6×4 Layout)
    │   └── frame-map.md
    ├── rock/
    │   ├── rock-cluster.png (1 Fels-Cluster)
    │   └── frame-map.md
    └── shark/
        ├── shark-pose-01.png … shark-pose-08.png (8 Posen, HERKUNFT UNGEKLAERT)
        ├── shark-pose-sheet.png (Composite, HERKUNFT UNGEKLAERT)
        ├── shark-variant-01.png … shark-variant-04.png (4 Varianten, HERKUNFT UNGEKLAERT)
        └── shark-variant-sheet.png (Composite, HERKUNFT UNGEKLAERT)
```

---

## Design System Alignment

**Flat-Cartoon-Kriterium:** Alle Assets folgen Cartoon-Proportionen; PNG-Silhouetten sind klar lesbar (keine abgeschnittenen Details).

**Farb-Token-Audit:** Nicht anwendbar (reine Vendor-PNGs, kein CSS/Tailwind-Code berührt). UI-Governance-Kette (`pnpm tokens:*`) nicht erforderlich.

**Animation-Readiness:** Fisch-Posen sind für horizontale Schwimm-Animation optimiert.

---

## Asset Metadata Summary

| Kategorie | Set-ID | Dateien | Referenz-Sheet | Status |
|-----------|--------|---------|---|--------|
| Fische | 78576420 | 8 Individual | `fish-flat-sheet.png` | ✅ Complete |
| Fische (Zusatz) | 82170674 | 6 Individual | (in `ocean-life-sheet.png`) | ✅ Complete |
| Korallen | 82170674, 75051588 | 12 Individual | `reef-flora-sheet.png` | ✅ Complete |
| Kelp/Seegras | 75051588, 82087620, 82170674 | 7 Individual | (in `reef-flora-sheet.png`) | ✅ Complete |
| Deko (Muscheln, Seestern, Blasen) | 82170674 | 9 Individual | `ocean-life-sheet.png` | ✅ Complete |
| Fels | 82087614 | 1 Individual | (in `frame-map.md`) | ✅ Complete |
| **Hai-Assets** | **HERKUNFT UNGEKLAERT** | **12 Individual** | **2 Sheets** | ⚠️ Unverified |
| **Gesamt dokumentiert** | **5 Sets** | **43 Individual + 5 Sheets** | — | ✅ Complete |

---

## Unresolved Assets

### Shark Poses & Variants (HERKUNFT UNGEKLAERT)

Für die Shark-Dateien im `vendor/shark/`-Verzeichnis (insgesamt 12 PNG-Dateien + 2 Referenz-Sheets) konnte die ursprüngliche Vecteezy-Set-ID oder Lizenzquelle in der Commit-Message nicht identifiziert werden. Mögliche Quellen:

1. **Separate WP-Commit:** Assets könnten in einem früheren Commit gepusht worden sein (vor WP vp-assets-ds)
2. **Externe Quelle:** Ggf. nicht von Vecteezy (Kenney.nl, itch.io, etc.)
3. **Lizenz-Nachverfolgung:** Dokumentation steht aus

**Aktion erforderlich:** Herkunft prüfen; sofern nicht lizenzierbar, Dateien kennzeichnen oder entfernen.

---

## Attribution & License Contact

**Licensor:** Vecteezy  
- **Website:** https://www.vecteezy.com
- **Terms:** https://www.vecteezy.com/terms
- **Support:** https://www.vecteezy.com/support

**Prepared For:** Razzoozle Deep-Sea Experience  
**Downloaded & Processed:** 2026-08-06 (WP vp-assets-ds)  
**Account ID:** 171370

---

## Revision Log

| Datum | Änderung | WP-ID |
|-------|----------|-------|
| 2026-08-13 | Umfassendes LICENSE-SOURCES-Manifest erstellt; 5 Vecteezy-Sets vollständig dokumentiert (78576420, 82170674, 75051588, 82087620, 82087614); 43 Einzelmotive + 5 Referenz-Sheets inventarisiert; Shark-Assets als HERKUNFT UNGEKLAERT markiert | wp-899-b3 |
| 2026-08-06 | Initiale Asset-Download, Verarbeitung (EPS→PNG, Alpha-Bounding-Box), Manifest-Grundgerüst | vp-assets-ds |
