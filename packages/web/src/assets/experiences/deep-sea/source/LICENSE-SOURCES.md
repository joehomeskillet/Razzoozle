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
