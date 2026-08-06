# Pyramid: Third-Party License Sources

Dieses Dokument katalogisiert alle Drittquellen-Assets (externe Downloads, Vecteezy-Lizenzen) für die Azteken-Pyramide-Erweiterung. Es ist eine **Ergänzung** zu `../../../../../../THIRD_PARTY_LICENSES.md` und enthält nur Pyramid-spezifische Einträge.

**Format-Referenz:** Siehe `packages/web/THIRD_PARTY_LICENSES.md` (Haupt-Projekt-Lizenz-Datei); dieses Dokument folgt der gleichen Struktur.

---

## Vecteezy Figuren & Glyphen Assets (WP pyr-p5-import, 2026-08-06)

Lizenzierte Vecteezy-Vektor-Assets, konvertiert von EPS über pdftocairo zu SVG, dann zu PNG bei Zielauflösung (768px Figuren / 384px Glyphen) mit transparentem Hintergrund. Liegen unter
`packages/web/src/assets/experiences/pyramid/source/vendor/{figures,glyphs}/`.

SHA-256-Manifest: `pyramid-vendor-sha256.txt`

### Traditional Tribal Dancers (`figur-climber-pose`, Asset 81990413)

**Quelle:** https://www.vecteezy.com/vector-art/81990413-traditional-tribal-dancers-wearing-ornate-costumes-and-feathered-headdresses-performing-in-a-festive-celebration  
**Vecteezy-ID:** 81990413  
**Lizenz:** Vecteezy Pro-Lizenz (licensed via Vecteezy API, Account 171370)  
**Abrufdatum:** 2026-08-06  
**Datei:** `vendor/figures/climber-pose-01.png` (416 KB, 768×768 PNG)  
**Verwendung:** Figuren-Pose-Referenz für Kletteranimationen in der Pyramide  
**Status:** Imported  

#### Erforderliche Änderungen
- EPS → SVG (pdftocairo) → PNG (ImageMagick convert, -resize x768 -background none)
- Motiv freigestellt auf transparentem Hintergrund
- viewBox + Proportionen bewahrt

### Two Aztec Rain Dancers (`figur-rain-dancer`, Asset 81990400)

**Quelle:** https://www.vecteezy.com/vector-art/81990400-two-aztec-rain-dancers-perform-in-stormy-weather-with-clouds-and-lightning-bolts  
**Vecteezy-ID:** 81990400  
**Lizenz:** Vecteezy Pro-Lizenz (licensed via Vecteezy API, Account 171370)  
**Abrufdatum:** 2026-08-06  
**Datei:** `vendor/figures/rain-dancer-01.png` (371 KB, 768×768 PNG)  
**Verwendung:** Tanz-Posen für Ritualszenen im Pyramidenutz  
**Status:** Imported  

#### Erforderliche Änderungen
- EPS → SVG → PNG (gleiche Pipeline)
- Motiv isoliert auf transparentem Hintergrund

### Dancing Chief (`figur-chief-dancer`, Asset 81990292)

**Quelle:** https://www.vecteezy.com/vector-art/81990292-a-dancing-native-american-chief-wearing-a-feathered-headdress-with-dynamic-arm-gestures  
**Vecteezy-ID:** 81990292  
**Lizenz:** Vecteezy Pro-Lizenz (licensed via Vecteezy API, Account 171370)  
**Abrufdatum:** 2026-08-06  
**Datei:** `vendor/figures/chief-dancer-01.png` (511 KB, 768×768 PNG)  
**Verwendung:** Führerfigur für Ritual-/Storytelling-Sequenzen  
**Status:** Imported  

#### Erforderliche Änderungen
- EPS → SVG → PNG (gleiche Pipeline)

### Quetzalcoatl Symbol (`glyph-quetzalcoatl-symbol`, Asset 114523)

**Quelle:** https://www.vecteezy.com/vector-art/114523-quetzalcoatl-symbol-vector  
**Vecteezy-ID:** 114523  
**Lizenz:** Vecteezy Pro-Lizenz (licensed via Vecteezy API, Account 171370)  
**Abrufdatum:** 2026-08-06  
**Datei:** `vendor/glyphs/quetzalcoatl-symbol-01.png` (216 KB, 384×384 PNG)  
**Verwendung:** Kulturelle Glyphe / Hieroglyphe für UI-Dekoration  
**Status:** Imported  

#### Erforderliche Änderungen
- EPS → SVG → PNG (resize x384)
- Symbol auf transparentem Hintergrund

### Set of Quetzalcoatl Symbols (`glyph-quetzalcoatl-symbols`, Asset 119152)

**Quelle:** https://www.vecteezy.com/vector-art/119152-set-of-quetzalcoatl-symbol-vector  
**Vecteezy-ID:** 119152  
**Lizenz:** Vecteezy Pro-Lizenz (licensed via Vecteezy API, Account 171370)  
**Abrufdatum:** 2026-08-06  
**Datei:** `vendor/glyphs/quetzalcoatl-symbols-01.png` (170 KB, 384×384 PNG)  
**Verwendung:** Multiple Glyphen-Varianten für UI-Muster und Dekoration  
**Status:** Imported  

#### Erforderliche Änderungen
- EPS → SVG → PNG (resize x384)
- Symbol-Set auf transparentem Hintergrund

### Triangle Aztec Patterns (`glyph-triangle-pattern`, Asset 93602)

**Quelle:** https://www.vecteezy.com/vector-art/93602-triangle-aztec-patterns  
**Vecteezy-ID:** 93602  
**Lizenz:** Vecteezy Pro-Lizenz (licensed via Vecteezy API, Account 171370)  
**Abrufdatum:** 2026-08-06  
**Datei:** N/A (nicht importiert)  
**Verwendung:** Geometrische Muster-Glyphen (Referenz nur)  
**Status:** **Licensed, Not Imported — Procedural instead**  

#### Bemerkung
- Das Asset wurde lizenziert, aber nicht ins Repo importiert
- Dreiecks-Muster werden stattdessen prozedural in Pixi erzeugt (bessere Performance + Flexibilität)
- Lizenz bleibt dokumentiert für Attribution-Compliance

---

## Ergänzungs-Leitfaden

**Bei jedem neuen Asset-Import:**

1. Neuen Eintrag in dieses Dokument kopieren
2. PNG-Datei und Größe dokumentieren
3. SHA-256 ins Manifest eintragen
4. Diesen Datei-Eintrag in `packages/web/THIRD_PARTY_LICENSES.md` auch eintragen

---

## Verwandte Dokumente

- **SHA-256 Manifest:** `pyramid-vendor-sha256.txt` (PNG Checksummen)
- **Projekt-Haupt-Lizenz-Datei:** `packages/web/THIRD_PARTY_LICENSES.md`
- **Design-Tokens Referenz:** `design.md` (Projekt-Root)

---

**Dokumentversion:** WP pyr-p5-import (PNG Route)  
**Zuletzt aktualisiert:** 2026-08-06 (Vecteezy Figuren + Glyphen als PNGs importiert)  
**SHA-256 Verifikation:** Siehe `pyramid-vendor-sha256.txt`
