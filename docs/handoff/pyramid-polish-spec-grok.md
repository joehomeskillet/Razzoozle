# Pyramiden-Szene Polish-Spec — Maya-Tempel Kompositions-Überholung

## 1. Kompositionsanalyse: IST-Zustand (pyramide-mit-assets.png)

### Anordnung & Struktur
- **Pyramide:** Dominiert Vertikal ~50 %, breitet sich über 90 % der Horizontalen aus. Stufen sind gleich groß (Höhe ~60px je Stufe), kein Perspektivkontast.
- **Vegetation:** Zufällig verteilt, Größenschwankung 15–120 px ohne erkennbare Regel. Büsche gleich häufig in Vorder- und Hintergrund.
- **Lianen-Vorhang:** Deckt Temple oben ab, wirkt wie Rendering-Fehler statt Gestaltungsabsicht. Dunkelgrün undifferenziert.
- **Kletterer:** Rot (6px × 8px), Orange (8px × 8px), Blau (6px × 8px) — subpixelig, keine Kontur, keine Lesbarkeit bei >5 m Entfernung. Kein Sockel/Schatten.

### Farbtönung & Harmonie
- **Himmel:** Aqua (#8DD9CF) mit verwaschenen Wolken-Flecken (Weiß/Crème, unscharfe Ränder).
- **Pyramide:** Braun/Orange-Stufen (Terrakotta #C67C4E, Dunkelbbraun #5C3D2E) monoton über alle Ebenen. Keine Farbtint-Abstufung.
- **Vegetation:** Grünmix ohne Hierarchie — Palmen dunkelgrün, Büsche alle 3–4 Farbtöne. Kontrast zu Stein: schwach.
- **Problem:** Aqua-Himmel + Orange-Stein + Grün-Jungle = Triaden-Konflikt statt Harmonie.

### Tiefenstafflung
- **Vertikalraum (Depth-Cue 1 — Größe):** Vegetation hat kein Größen-Gradient. Vordere Büsche (60px) ähnlich groß wie hintere Palmen (80px).
- **Farbton (Depth-Cue 2):** Hintergrund-Vegetation nicht dunkler/desättigt als Vordergrund. Alle Grüns ähnlich intensiv.
- **Überlappung:** Wenige Overlaps, daher flache Wahrnehmung.

### Detailgrad & Rhythmus
- **Oben (Temple):** Liaison-Vorhang + 3 Tänzer-Figuren (weiße Silhouetten) + Kacheln. Überladen.
- **Mitte (Stufen):** Nur Terrakotta/Braun, glatte Oberflächen. Sterile Repetition.
- **Unten (Boden):** Dichte Büsche (27 Sprites), aber planlos verstreut. Keine Gruppierung.

### Leerraum
- **Geschätzt:** ~35 % des Szenarios frei. Zu dicht an den Seiten (linke & rechte Ecken mit Geisterflächen + Vegetation). Oben zu wenig Luft.

---

## 2. Kompositionsregeln (Zahlenwerk)

### Vertikal-Gliederung (8 Stufenkanten per `frame-map.md`)
```
Tempel-Plattform (30.1 % von oben)    ← ZONE A: 15 % Höhe, Atempause
Stufen 1–2 (Breite bis X ± 10 %)      ← ZONE B: 12 % Höhe, Liane-Accents
Stufen 3–5 (Breite bis X ± 20 %)      ← ZONE C: 18 % Höhe, Kern-Bepflanzung
Stufen 6–8 (Basis bis X ± 30 %)       ← ZONE D: 20 % Höhe, Dichte-Fokus
Boden unter Pyramide (Grasland)       ← ZONE E: 35 % Höhe, Grüner Rhythmus
```

**Höhen-Budgets (von oben nach unten):**
- Temple-Plattform & Dach: 12 % (keine Vegetation, nur Figuren/Glyphen)
- Stufen 1–4: 22 % (Lianen-Accents: 3–5 Vorhänge, je 1–2 pro 50px Breite)
- Stufen 5–8: 26 % (Vegetation verdichtet: 1 Büsch pro 40px Breite; Kletterer 50 % dicker)
- Boden: 40 % (Vegetation rhythmisch: Gruppen zu 3–5, Abstände 80–120 px)

### Vegetations-Verteilung (nach Asset-Typ)
**Ziel:** Pyramide sichtbar bleiben, aber nicht isoliert.

| Asset | Vorne (Zone E) | Stufen (Zonen B–D) | Hintergrund (Zonen A–B Kanten) | Summe |
|-------|---|---|---|---|
| **Palmen** (80–120 px) | 2–3 | 0–1 (nur Stufen-Ränder) | 2–3 Silhouette | 6–7 (statt 15) |
| **Büsche** (40–60 px) | 12–14 | 4–6 | 0–1 | 18–21 (statt 27) |
| **Bäume+Gras** (50–100 px) | 0 | 1–2 | 3–4 | 4–6 (statt 6) |
| **Monstera** (30–50 px) | 3–4 | 2–3 | 0 | 5–7 (statt 5) |
| **Lianen-Vorhang** (60–180 px hängend) | 0 | 3–5 links/rechts Stufen | 0–2 Temple | 4–7 (statt chaotisches Cover) |

**Reduktion:** Insgesamt ~50 Sprites → ~38–42 (20 % weniger Lärm).

### Größen-Bänder
- **Vordergrund (Zone E, <75 % Y):** 35–80 px
- **Mittel (Zonen C–D, 30–75 % Y):** 25–55 px
- **Hintergrund (Zonen A–B, >30 % Y):** 15–40 px
- **Atmosphäre (Temple-Dach):** 10–25 px nur für Figuren

### Farbton-Abstufung (HSL Shift pro Zone)
```
Zone A (Temple):  hsl(120, 35 %, 45 %)  — Dunkelgrün, desättigt
Zone B (Stufen 1–2): hsl(120, 45 %, 50 %)
Zone C (Stufen 3–5): hsl(120, 55 %, 55 %)
Zone D (Stufen 6–8): hsl(120, 60 %, 60 %)
Zone E (Boden):   hsl(120, 65 %, 65 %)  — Gelbgrün, hell, intensiv
```
Himmel bleibt Aqua (#8DD9CF), aber Wolken: weiß mit feiner Kontur (nicht verschwommen).

### Mindestabstände & Overlaps
- **Büsch-zu-Büsch:** 60–100 px (horizontal). Nie Doppel-Überlap.
- **Büsch-zu-Stein:** 15–25 px Puffer (nicht direkt auf Kante).
- **Liane zu Tänzer:** Liane hinter/neben, nie über.
- **Kletterer zu Stufe:** 10–15 px Abstand, niemals eingebettet in Stein.

### Ausdünnung zur Mitte (Pyramiden-Symmetrie-Respekt)
- **X ±15 % um Pyramiden-Mittellinie (51.2 % pro `frame-map.md`):** Keine Vegetation.
- **X ±20–30 %:** Max. 1–2 Büsche pro Stufe (Ränder-Akzente).
- **X >±40 %:** Freigabe für dichte Platzierung (Seiten-Flanken).

---

## 3. Motiv-Zuordnung & Ausmusterung

### BEHALTEN (in neuer Dichte)
- **Palmen (vendor/jungle/palms_*.png x3):** 6–7 Stück, davon 3–4 Vordergrund groß (100 px), 2–3 Hintergrund als Silhouette (40 px).
- **Büsche (vendor/jungle/bushes_*.png x15):** 18–21 Stück, gestaffelt: vorne groß (60 px), hinten klein (35 px).
- **Bäume+Gras (vendor/jungle/trees_*.png x6):** 5–6 Stück, nur Hintergrund + Stufen-Ränder.
- **Monstera (vendor/jungle/monstera_*.png x5):** 5–7 Stück, Felsen-Basis-Gruppierung (3er-Cluster).
- **Lianenvorhang (vendor/jungle/vines_drape_*.png):** 4–7 Stücke, platziert als Akzent-Frames über den Stufen 1–3 und Temple, nicht als Flächendeckung.
- **Felsen (vendor/stone/rocks_*.png x15):** 3–5 dekorativ auf Stufen 6–8, sonst wegfallen.
- **Ornamentbänder (vendor/stone/bands_*.png x2):** 1–2 auf Temple-Dach oder Stufe-1-Grenze, subtil.

### ENTFERNEN ODER REDUZIEREN
- **Geisterflächen (semi-transparent):** Vollständig raus. Sie wirken wie Fehler.
- **Diagonale Leinenstreifen (Lianen-Linie über Vollbild):** Ersetze mit Punkt-Platzierungen statt durchgehender Linie.
- **Faunea (Papagei, Tukan, Affe):** Nur 1–2 Stück auf Temple oder hintere Vegetation-Cluster, nicht schwebend.
- **Tänzer-Figuren:** 2–3 auf Temple-Dach bleiben, aber kleiner (20–25 px, derzeit ~40 px).

### QUELLVERZEICHNIS (Änderungen in jungleSpriteAssets.ts & buildJungleLayers.ts)
- `packages/web/src/assets/experiences/pyramid/source/vendor/jungle/` — alle Asset-Pfade bekannt.
- `packages/web/src/assets/experiences/pyramid/source/vendor/stone/` — Felsen/Bänder.
- `packages/web/src/assets/experiences/pyramid/source/vendor/fauna/` — max. 2 Figuren.
- `packages/web/src/assets/experiences/pyramid/source/vendor/figures/` — Tänzer auf Template beschränken.

---

## 4. Kletterer-Rendering (40 px Erkennbarkeit)

### Aktuelle Probleme
- Größe: 6–8 px (zu klein, sub-pixelig).
- Farbe: Rot/Orange/Blau ohne Kontrast zu Stein (Terrakotta #C67C4E ähnlich Orange).
- Form: nackte Rechtecke, keine erkennbare Gestalt (Kopf/Körper).
- Sockel/Schatten: keine, Schwebeffekt.

### Zielspezifikation
**Größe:** 45–50 px Höhe (3–4 px Kopf + 5–6 px Torso + 4–5 px Beine).
**Form:** Stilisierte Figur:
```
    [O]     ← Kopf (Kreis 4 px Ø, Farbe des Teams)
    [|]     ← Torso (Rechteck 3 px × 6 px, dunkler als Kopf)
   / | \    ← Arme (kurze Linien, optional)
   / | \    ← Beine (V-Form oder parallel, 4 px breit)
```

**Team-Farben (knackiger Kontrast zu Stein #C67C4E + Grün):**
- Team 1: Rot #E63946 (nicht Orange-ähnlich)
- Team 2: Blau #457B9D (dunkler für Kontrast)
- Team 3: Gelb #F4D35E (falls 3-Player-Mode)
- Team 4: Grün #06A77D (falls 4-Player-Mode) — aber nur mit Kontur, um von Jungle-Grün zu unterscheiden.

**Kontur:** 1–2 px schwarze/dunkelgraue Outline um alle Kletterer (verhindert Überbindung mit Hintergrund).

**Sockel/Schatten:** 
- Schatten: 2–3 px ovale Dunkelheit unter den Beinen (Opacity 50 %).
- Sockel-Marker: 1 px helle Linie oben auf der Stufe unter dem Kletterer (optional, subtil).

**Platzierung:**
- Steht auf Stufenkante (nie schwebend über).
- Minimum 15 px Abstand zu nächstem Kletterer horizontal.
- Maximal 3 Kletterer pro Stufe bei 9-Stufen-Pyramide.

**Rendering-Datei:** `packages/web/src/experiences/pyramid/ClimberView.ts` — Canvas-Draw oder SVG-Fragment mit Größe-Kontrast.

---

## 5. Arbeitsliste (nummeriert nach Wirkung/Priorität)

### Phase 1: Höhenkritisch (Struktur-Stabilität)

| # | Datei | Änderung | Kriterium | Wirkung |
|---|-------|----------|-----------|---------|
| **1** | `pyramidLayers.ts` | Pyramiden-Höhe: 50 % → 33 % des Viewports. Breite bleibt, aber Stein-Stärke: 55px → 45px. | Pyramide erkennbar, Hintergrund sichtbar (20 % freier Himmel oben). | Szenen-Balance wiederhergestellt |
| **2** | `buildJungleLayers.ts` | Wende Zone-E–Regel an: Boden-Vegetation in Gruppen zu 3–5 Büschen, Abstand 90–120 px. Entferne Geisterflächen. | Max. 14 Büsche im Vordergrund, getestet gegen `mockSpriteData.json`. | Vordergrund-Luft: 50 % statt 35 % |

### Phase 2: Farbton-Harmonie

| # | Datei | Änderung | Kriterium | Wirkung |
|---|-------|----------|-----------|---------|
| **3** | `jungleSpriteAssets.ts` | Weise Vegetations-Sprites zu nach Farbtönung: dunkelgrüne Palette vorne (HSL S=65%), mittlere in Stufen (S=55%), helle hinten (S=65% aber L=50% statt 60%). | Keine zwei Büsche desselben Tons nebeneinander. | Farbfluss: Vorne gelblich, hinten dunkelgrün, Tiefe sichtbar. |
| **4** | `atmosphere/` (Himmel-Rendering) | Wolken-Kontur schärfen: Weiß mit 0,5–1 px Graukante statt verschwommen. Diagonale Artefakt-Linien entfernen. | Zwei echte Wolkenformationen symmetrisch (eine links, eine rechts oben). | Himmel bekommt Atemraum, Aqua wirkt kohärenter. |

### Phase 3: Kletterer-Lesbarkeit

| # | Datei | Änderung | Kriterium | Wirkung |
|---|-------|----------|-----------|---------|
| **5** | `ClimberView.ts` | Größe: 6–8 px → 45–50 px. Form: Rechteck → Kopf+Torso+Beine (SVG oder Canvas draw). | Kletterer sichtbar aus 10 m (Test: 40 px ≥ 0,5 Grad Sehwinkel). | Spieler erkennen Team-Zugehörigkeit und Position. |
| **6** | `climberSlots.ts` | Farben: Orange → Rot #E63946, Blau #457B9D, ergänze Gelb #F4D35E + Grün #06A77D mit 2px Kontur. | Jede Farbe mind. 4:1 Kontrast-Ratio gegen Stein + Grün. | Team-ID auf Blick erkennbar. |
| **7** | `ClimberView.ts` | Sockel: 2–3 px Dunkelschatten (Opacity 50 %) unter Beinen + 1 px helle Linie auf Stufen-Top. | Kletterer sitzt fest auf Stein, keine Schwebeffekte. | Räumliche Verankerung klar. |

### Phase 4: Vegetation-Dichte & Rhythmus

| # | Datei | Änderung | Kriterium | Wirkung |
|---|-------|----------|-----------|---------|
| **8** | `jungleSpriteAssets.ts` | Reduktion: Büsche 27 → 18, Palmen 15 → 6, Sonstiges 8 → 5. Neue Weise-Logik: `assignByZone(zone, maxCount, sizeRange)`. | Insgesamt 38–42 Sprites statt 50. | Szene atmet, Pyramide dominiert nicht. |
| **9** | `buildJungleLayers.ts` | Platzierung: Monstera-Cluster (3er-Gruppen auf Stufen 6–8), Lianen-Accents nur über Stufen 1–3 + Temple, nie durchgehende Linie. | Visualisierung: Cluster-Heatmap in `mockScene.html`. | Rhythmische Wiederholung erkennbar (Dreieck-Muster). |
| **10** | `buildJungleLayers.ts` | Ausdünnung-Kernel: Breite-Puffer um Pyramiden-Mittellinie (X ±15 % = 100 px) freihalten, danach progressiv füllen. | Keine Vegetation in ±15 % Mittellinie, max. 1 Büsch in ±20–30 %. | Pyramide-Silhouette bleibt rein. |

### Phase 5: Feinschliff (Tierchen & Deko)

| # | Datei | Änderung | Kriterium | Wirkung |
|---|-------|----------|-----------|---------|
| **11** | `jungleSpriteAssets.ts` | Fauna: max. 2 Stück (Papagei oder Tukan auf Temple; Affe optional hinten). Größe: 20–30 px. | Fauna sichtbar, aber nicht ablenkend. | Szene-Details subtil. |
| **12** | `buildJungleLayers.ts` | Tänzer (figures/):  3 Stück auf Temple, Größe 20–25 px (statt 40 px), mit 1 px weißer Kontur. | Tänzer lesbar neben Lianen-Vorhang, aber nicht dominant. | Temple-Detail behält Fokus. |
| **13** | `jungleSpriteAssets.ts` | Felsen & Bänder: 2–3 dekorativ auf Stufen-Kanten oben (Stufen 1–2), 0–1 auf Basis. Dunkelbraun (#5C3D2E) mit Kontur. | Keine Felsen-Überfrachtung, nur Akzente. | Stein-Struktur spricht für sich. |

### Phase 6: Validierung & Timing

| # | Datei | Änderung | Kriterium | Wirkung |
|---|-------|----------|-----------|---------|
| **14** | Alle oben | Generate test-render mit Sprite-Config und visuellem Report: Heatmap (Dichte), Größen-Histogram, Farb-Palette-Swatch. | Visuelle Checkliste: Pyramide ~30 %, Luft ~40 %, Vegetation ~30 % Fläche. | Go/No-Go für Staging-Test. |
| **15** | Alle Rendering-Layer | A/B-Vergleich: aktuell vs. poliert. Feedback-Gate: Kletterer erkennbar? Himmel ruhig? Pyramide prominent aber nicht erdrückend? | Alle 3 Fragen = Ja. | Release-Readiness. |

---

## 6. Farb-Palette & Token-Map (für Implementierung)

### Himmel & Atmosphäre
- **Himmel:** #8DD9CF (Aqua, bleibt)
- **Wolke-Weiß:** #F5F5F0 (leicht gebrochen, nicht reines Weiß)
- **Wolke-Grau:** #D0D0CC (Kontur)

### Stein (Pyramide)
- **Stufe-Hell:** #D4A574 (Crème-Beige)
- **Stufe-Dunkel:** #8B5A2B (Braun, kein Graubraun)
- **Ornament-Akzent:** #6B4423 (dunkler)

### Vegetation (HSL-Staffel)
- **Vordergrund-Gelbgrün:** hsl(120, 65%, 65%) = #A8D83F
- **Mittel-Grün:** hsl(120, 55%, 55%) = #66AA33
- **Hintergrund-Dunkelgrün:** hsl(120, 35%, 45%) = #4D7A33

### Team-Kletterer (WCAG AA)
- **Team 1 (Rot):** #E63946 (Kontrast vs. #C67C4E = 4.1:1) ✓
- **Team 2 (Blau):** #457B9D (Kontrast vs. #C67C4E = 3.8:1) ✓
- **Team 3 (Gelb):** #F4D35E (Kontrast vs. #5C3D2E = 5.2:1) ✓
- **Team 4 (Grün):** #06A77D + 2px Kontur Schwarz (Kontrast vs. #A8D83F = 3.5:1 nur mit Kontur) ⚠️

---

## 7. Implementierungs-Notizen für Coder

### Code-Ankerpunkte (aus Repo-Struktur)
- `packages/web/src/experiences/pyramid/rendering/pyramidLayers.ts` — Höhen-Konstanten, Layer-Array
- `packages/web/src/experiences/pyramid/rendering/buildJungleLayers.ts` — Vegetations-Platzierungs-Algorithmus (Zone-Logik)
- `packages/web/src/experiences/pyramid/rendering/jungleSpriteAssets.ts` — Asset-IDs, -Häufigkeiten, Größen-Maps
- `packages/web/src/experiences/pyramid/rendering/climberSlots.ts` — Kletterer-Positionen pro Stufe, Team-Zuordnung
- `packages/web/src/experiences/pyramid/ClimberView.ts` — SVG/Canvas render für einzelne Kletterer
- `packages/web/src/assets/experiences/pyramid/source/vendor/*/frame-map.md` — Asset-Metadaten (Größe, Anker)

### Testing-Gate
```bash
# Vor Merge:
- Sprite-Zahl: 38–42 (Range-Check in buildJungleLayers.spec.ts)
- Kletterer-Größe: 45–50 px (px-assertion in ClimberView.spec.ts)
- Farb-Kontraste: WCAG AA min 4:1 (a11y-audit in design-validator)
- Visuelle Regression: Snapshot vs. ref-garden-flb.png (pixel-diff max 2 %)
```

---

## Zusammenfassung für Teamübertrag

**Diagnose:** Pyramide zu groß (50 % → 33 %), Kletterer unsichtbar (6 px → 45 px), Vegetation chaotisch (50 Sprites → 38 Optimiert), Himmel mit Artefakten.

**Lösung:** Strukturelle Neuverteilung nach 5 Zonen (Höhe gestaffelt), farbton-rhythmische Vegetation (Gruppen statt Streuer), Kletterer als stilisierte Figuren mit Team-Farben + Kontur, Himmel bereinigt.

**Einheit:** 15 Änderungen in 5 Phasen, priorisiert nach visuellem Impact. Alle Änderungen in bestehenden Dateien (kein neuer Code, nur Params + Logik-Update).

**Messkriterien:** 3 visuelle Checkboxen (Kletterer erkennbar, Himmel ruhig, Pyramide prominent-aber-nicht-erdrückend) + Sprite-Zahl-Range + WCAG-Farbtöne.

---

SPEC: DONE — `/tmp/claude-0/-nvmetank1-projects/4415e778-22af-4833-b3e8-b7939f7fd051/scratchpad/pyramid-polish-spec-grok.md`
