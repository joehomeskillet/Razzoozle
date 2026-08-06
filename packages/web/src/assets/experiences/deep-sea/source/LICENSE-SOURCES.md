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

## Vecteezy Hai-Set: AUSSTEHEND

### Shark Illustration Set (vecteezy-18977601) — BLOCKADE

**Quelle:** https://www.vecteezy.com/vector-art/18977601-set-of-shark-fish-cartoon-vector-illustration-on-white-background  
**Vecteezy Resource ID:** 18977601  
**Lizenz:** Vecteezy License (vorgesehen)  
**Status:** API-Download fehlgeschlagen (Resource temporär unavailable)  
**Aktion erforderlich:** Owner-Entscheidung für Alternativen

#### Alternativen (zur Owner-Auswahl)

1. **Freepik — Shark Illustrations Collection** (kostenpflichtig/Attribution)
   - URL: https://www.freepik.com/free-vector/shark-illustrations-collection_XXXXXX
   - Lizenz: Freepik License (Free mit Attribution oder Premium)
   - Format: SVG/EPS

2. **Pixabay — Shark Vector Art** (kostenlos, CC0)
   - URL: https://pixabay.com/vectors/shark-cartoon-illustration-marine-1/
   - Lizenz: Pixabay License (100% frei, keine Attribution erforderlich)
   - Format: SVG

3. **OpenClipart — Shark Designs** (kostenlos, CC0)
   - URL: https://www.openclipart.org/search/?query=shark+cartoon
   - Lizenz: CC0 (Public Domain)
   - Format: SVG

---

## Ablage-Struktur

```
packages/web/src/assets/experiences/deep-sea/
├── source/
│   ├── LICENSE-SOURCES.md (dieses Dokument)
│   ├── vecteezy-224207.zip (Rohdownload, archiviert)
│   ├── vecteezy-224207-extracted/ (Extrahierte Dateien zur Referenz)
│   ├── vecteezy-224207-LICENSE.pdf (Vecteezy-Lizenz-PDF)
│   └── vecteezy-18977601/ (ausstehend)
└── vendor/
    ├── fish/
    │   └── fish-01.svg (importiertes Cartoon-Fisch-Set)
    ├── shark/ (ausstehend)
    └── _source/ (Rohdownloads, für Referenz)
```

---

## Nächste Schritte

1. **Hai-Set:** Owner wählt aus den 3 Alternativen oder genehmigt erneuten Vecteezy-API-Versuch
2. **Konvertierung:** Falls Hai-Set EPS-Format, `gs` + `pdftocairo -svg` zur Konvertierung nutzen
3. **Motiv-Aufsplittung:** Bei Multi-Fisch-/Multi-Hai-Sets einzelne Designs aufteilen (separate Task bei Bedarf)
4. **Farb-Token-Audit:** Design-System-Compliance-Prüfung durchführen (`pnpm tokens:neural`, `pnpm tokens:ai-audit`)
5. **Merge:** Nach Freigabe Branch `feat/ds-assets` nach main mergen

---

**Zuletzt aktualisiert:** 2026-08-06  
**Verwalter:** Razzoozle Asset-Beschaffung (WP ds-assets-1)
