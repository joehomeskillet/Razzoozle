# Deep Sea: Third-Party License Sources

Dieses Dokument katalogisiert alle Drittquellen-Assets für die Deep-Sea-Fischrennen-Erweiterung. Es ist eine **Ergänzung** zu `../../../../../../THIRD_PARTY_LICENSES.md` und enthält nur Deep-Sea-spezifische Einträge.

**Format-Referenz:** Siehe `packages/web/THIRD_PARTY_LICENSES.md` (Haupt-Projekt-Lizenz-Datei); dieses Dokument folgt der gleichen Struktur.

---

## Vecteezy Cartoon-Fische (2026-08-06)

### Cartoon-Fisch-Set (vecteezy-224207)

**Quelle:** https://www.vecteezy.com/vector-art/224207-cartoon-fish  
**Vecteezy Resource ID:** 224207  
**Lizenz:** Vecteezy License (Kostenlose Download-Version)  
**Abrufdatum:** 2026-08-06  
**Account:** Vecteezy Account 171370  
**Status:** Imported  
**Verwendung:** Cartoon-Fische für Deep-Sea-Rennstrecke; mehrere bunte Fisch-Designs  
**Runtime:** `vendor/fish/fish-01.svg` (149 KB, Adobe Illustrator SVG export)

#### Erforderliche Änderungen
- Metadaten-Cleanup (Adobe XMP, nicht-standardisierte Namespaces können entfernt werden)
- Optional: einzelne Fische aus der Multi-Fisch-Komposition extrahieren für granulare Kontrolle (zukünftige Task)

#### Notizen
- Asset enthält ein komplexes Multi-Fisch-Artwork mit verschiedenen Cartoon-Stilen
- Lizenz-PDF archiviert unter `source/vecteezy-224207-LICENSE.pdf`
- Farb-Token-Audit ausstehend (Koordination mit Design-System erforderlich)

---

## Vecteezy Hai-Sets (2026-08-06, PNG-Route)

### Shark in Different Positions (vecteezy-446104) — PNG-Rendering

**Quelle:** https://www.vecteezy.com/vector-art/446104-shark-in-different-positions  
**Vecteezy Resource ID:** 446104  
**Lizenz:** Vecteezy License (Kostenlose Download-Version)  
**Abrufdatum:** 2026-08-06  
**Account:** Vecteezy Account 171370  
**Status:** Imported, rendered to PNG (2026-08-06, Kenney-Präzedenz)  
**Verwendung:** 8 Pose-Varianten für Deep-Sea-Rennstrecken-Animation (freigestellt PNGs)  
**Runtime:** `vendor/shark/shark-pose-01.png` … `shark-pose-08.png` (56–128 KB pro Pose)
**Manifest:** `source/deep-sea-vendor-sha256.txt` (SHA256-Integritätsprüfung)

#### Konvertierung
- Ursprung: EPS via Adobe Illustrator → SVG (pdftocairo)
- Rendering: librsvg/rsvg-convert → PNG @ ~512px height, transparent
- Trimming: ImageMagick `-trim` (Whitespace entfernt)
- Silhouette-Kriterium: Klare Kontur, keine Abschnitte (Flat-Cartoon-Lesbarkeit)

#### Erforderliche Änderungen
- Keine (PNG-Form ist Production-Ready)

#### Notizen
- Posen geeignet für Reaktions-Staging (Schwimmen, Attacke, Ruhe, etc.)
- Asset enthält Commercial-Lizenz (Vecteezy)
- PNG-Form eliminiert Struktur-Komplexität der PDF-konvertierten SVGs
- SHA256-Prüfsummen in `deep-sea-vendor-sha256.txt` dokumentiert

### Shark Series (vecteezy-417458) — PNG-Rendering

**Quelle:** https://www.vecteezy.com/vector-art/417458-shark-series  
**Vecteezy Resource ID:** 417458  
**Lizenz:** Vecteezy License (Kostenlose Download-Version)  
**Abrufdatum:** 2026-08-06  
**Account:** Vecteezy Account 171370  
**Status:** Imported, rendered to PNG (2026-08-06, Kenney-Präzedenz)  
**Verwendung:** 4 Varianten-Designs für visuelle Diversität (freigestellt PNGs)  
**Runtime:** `vendor/shark/shark-variant-01.png` … `shark-variant-04.png` (83–202 KB pro Variante)
**Manifest:** `source/deep-sea-vendor-sha256.txt` (SHA256-Integritätsprüfung)

#### Konvertierung
- Ursprung: EPS via Adobe Illustrator → SVG (pdftocairo)
- Rendering: librsvg/rsvg-convert → PNG @ ~512px height, transparent
- Trimming: ImageMagick `-trim`
- Silhouette-Kriterium: Klare Kontur, keine Abschnitte

#### Erforderliche Änderungen
- Keine (PNG-Form ist Production-Ready)

#### Notizen
- Varianten zeigen unterschiedliche Hai-Arten und Färbung
- Asset enthält Commercial-Lizenz (Vecteezy)
- PNG-Form optimiert für game-engine integration
- SHA256-Prüfsummen dokumentiert

---

## Vecteezy Vendor-Erweiterung (2026-08-06, WP vp-assets-ds)

Fisch-Varianten, Kelp/Seegras, Korallen, Fels/Meeresboden und Klein-Deko
(Muscheln/Seesterne/Blasen), damit die Deep-Sea-Szene nicht mehr rein
prozedural wirkt. Alle 5 Ressourcen wurden als ZIP heruntergeladen, das
enthaltene EPS via Ghostscript (`gs -sDEVICE=pngalpha`) gerendert, der
opake weiße EPS-Hintergrund per ImageMagick-Farb-Keying (`-fuzz 3%
-transparent white`) entfernt und jedes Einzelmotiv per Alpha-Bounding-Box
freigestellt (Python/Pillow + scipy Connected-Components zur
Motiv-Erkennung). Rohmaterial (ZIP/EPS) wurde NICHT committed.

### Flat Colorful Cartoon Sea Fish Illustration (vecteezy-78576420)

**Quelle:** https://www.vecteezy.com/vector-art/78576420-flat-colorful-cartoon-sea-fish-illustration
**Lizenz:** Vecteezy License (Kostenlose Download-Version)
**Abrufdatum:** 2026-08-06 | **Account:** Vecteezy Account 171370
**Verwendung:** 8 Fisch-Designs (Hai, Walhai, Blauwal, Buckelwal, gefleckte
Fische), 2×4-Sheet
**Runtime:** `vendor/fish/fish-flat-01.png` … `fish-flat-08.png` +
`vendor/fish/fish-flat-sheet.png` (Referenz-Sheet, 1600px)

### Ocean Life Clip Art Collection with Starfish, Shells, Coral, and Fish (vecteezy-82170674)

**Quelle:** https://www.vecteezy.com/vector-art/82170674-ocean-life-clip-art-collection-with-starfish-shells-coral-and-fish-colorful-tropical
**Lizenz:** Vecteezy License (Kostenlose Download-Version)
**Abrufdatum:** 2026-08-06 | **Account:** Vecteezy Account 171370
**Verwendung:** Multi-Motiv-Sheet (6×4, 24 Motive): 6 weitere
Fisch-Varianten, 9 Korallen-Varianten, 2 Kelp-Farne, 6 Muscheln/Seestern,
2 Blasen-Cluster
**Runtime:** verteilt auf `fish/fish-flat-09..14.png`,
`coral/coral-*.png` (9 Dateien), `kelp/kelp-fern-*.png`,
`decor/shell-*.png`, `decor/starfish-orange.png`,
`decor/bubble-cluster-*.png` + `decor/ocean-life-sheet.png` (Referenz)
**Frame-Map:** siehe `vendor/fish/frame-map.md`, `vendor/coral/frame-map.md`,
`vendor/kelp/frame-map.md`, `vendor/decor/frame-map.md`

### Coral and Seaweed — Underwater Flora Icon Set (vecteezy-75051588)

**Quelle:** https://www.vecteezy.com/vector-art/75051588-coral-and-seaweed-underwater-flora-sea-water-seaweeds-aquarium-game-kelp-and-corals-ocean-plants-icon-set
**Lizenz:** Vecteezy License (Kostenlose Download-Version)
**Abrufdatum:** 2026-08-06 | **Account:** Vecteezy Account 171370
**Verwendung:** 2 Seeanemonen, 1 Karmin-Astkoralle, 3 Kelp-Klingen, 1
Grasbüschel-Fels-Kombination
**Runtime:** `coral/anemone-purple.png`, `coral/anemone-yellow.png`,
`coral/coral-branch-crimson.png`, `kelp/kelp-blade-01..03.png`,
`kelp/kelp-tuft-rock.png` + `coral/reef-flora-sheet.png` (Referenz)
**Frame-Map:** siehe `vendor/coral/frame-map.md`, `vendor/kelp/frame-map.md`

### Green Aquatic Seaweed Plant Growing Behind Smooth Grey Stones (vecteezy-82087620)

**Quelle:** https://www.vecteezy.com/vector-art/82087620-green-aquatic-seaweed-plant-growing-behind-smooth-grey-stones
**Lizenz:** Vecteezy License (Kostenlose Download-Version)
**Abrufdatum:** 2026-08-06 | **Account:** Vecteezy Account 171370
**Verwendung:** Einzelmotiv (2 Kelp-Klingen + Fels-Basis, bereits als
Verbund-Kompositum)
**Runtime:** `vendor/kelp/kelp-anchor-rock.png`

### Small Pile of Smooth Grey Stones with Green Grass Blades (vecteezy-82087614)

**Quelle:** https://www.vecteezy.com/vector-art/82087614-small-pile-of-smooth-grey-stones-with-green-grass-blades
**Lizenz:** Vecteezy License (Kostenlose Download-Version)
**Abrufdatum:** 2026-08-06 | **Account:** Vecteezy Account 171370
**Verwendung:** Einzelmotiv, Meeresboden-Fels-Cluster
**Runtime:** `vendor/rock/rock-cluster.png`

#### Notizen (alle 5 Ressourcen)

- Alle PNGs geprüft: Alpha-Transparenz vorhanden (kein weißer Kasten,
  `magick identify -format "%[channels]"` → `srgba`), Kantenlänge
  159–900px je Einzelmotiv (thematisch dünne Kelp-Klingen liegen bei der
  Breite niedriger, füllen aber die Höhe komplett), Motiv füllt den Frame.
- SHA256-Prüfsummen in `deep-sea-vendor-sha256.txt` dokumentiert
  (Abschnitt "WP vp-assets-ds").
- Rohmaterial (ZIP/EPS, ~7MB je Ressource) verblieb im Scratchpad, wurde
  NICHT committed.
- Farb-Token-Audit: entfällt (reine Vendor-PNGs, kein CSS/Tailwind-Code
  berührt — UI-Governance-Kette (`pnpm tokens:*`) nicht anwendbar).

---

## Design-System-Alignment

**Flat-Cartoon-Kriterium:** Haie sind Mittelgrund-Elemente; PNG-Silhouetten müssen klar lesbar sein (keine abgeschnittenen Details, Cartoon-Proportionen erhalten).

**Farb-Token-Audit:** Nach Integration durchführen (`pnpm tokens:neural`, `pnpm tokens:ai-audit`).

---

## Ablage-Struktur

```
packages/web/src/assets/experiences/deep-sea/
├── source/
│   ├── LICENSE-SOURCES.md (dieses Dokument)
│   ├── deep-sea-vendor-sha256.txt (SHA256-Manifest für PNGs)
│   ├── vecteezy-224207.zip (Rohdownload, archiviert)
│   ├── vecteezy-224207-extracted/ (Extrahierte Dateien zur Referenz)
│   ├── vecteezy-224207-LICENSE.pdf (Vecteezy-Lizenz-PDF)
│   └── [SVGs in Scratchpad archiviert, nicht gepusht]
└── vendor/
    ├── fish/
    │   └── fish-01.svg (importiertes Cartoon-Fisch-Set)
    └── shark/
        ├── shark-pose-01.png … shark-pose-08.png (Posen, Vecteezy 446104, PNG 2026-08-06)
        ├── shark-pose-sheet.png (Composite)
        ├── shark-variant-01.png … shark-variant-04.png (Varianten, Vecteezy 417458, PNG 2026-08-06)
        └── shark-variant-sheet.png (Composite)
```

---

## Nächste Schritte

1. **Integration Test:** Haie in Deep-Sea-Szene rendern, visuell reviewen (Animation, Hintergrund-Harmonie)
2. **Farb-Token-Audit:** Design-System-Compliance-Prüfung durchführen
3. **Animation-Integration:** Posen in Swim/Attack/Rest-Szenen einweben (zukünftige Task)
4. **Merge:** Nach Freigabe Branch `feat/ds-shark` nach main mergen

---

**Zuletzt aktualisiert:** 2026-08-06  
**Verwalter:** Razzoozle Asset-Beschaffung (WP ds-shark-1)
