# Pyramid Scene – Design-Politur-Spezifikation

**Designdirektor:** Design-Analyst (Fable)  
**Datum:** 2026-08-06  
**Problem:** „Sieht alles sehr schrecklich aus mit der pyramide und pflanzen wild angeordnet"  
**Zielqualität:** Referenz-Garden-Szene (ref-garden-flb.png)

---

## 1. Kompositions-Analyse

### Ist-Zustand (pyramide-mit-assets.png)

| Aspekt | Befund | Impact |
|--------|--------|--------|
| **Lianenvorhang** | Zentral über Tempel-Spitze (Y 20–45 %), undurchsichtig, ~35 % der Höhe | Pyramide unsichtbar, Fokus zerstört |
| **Linke Zone (X 0–35 %)** | Monstera + halbtransparente Büsche (Opacity ~60 %) | Wirkt unfertig/billig, bricht Stil |
| **Rechte Zone (X 65–100 %)** | Palmen + Büsche, Größensprünge 30–180 px | Keine Tiefenstaffelung erkennbar |
| **Vegetations-Dichte** | ~35 Motive (Palmen, Büsche, Gras, Stauden) | Überladen, unrhythmisch |
| **Kletterer** | Rot/Blau Farbklötze (~40 px), keine Silhouette/Glieder | Unkenntlich bei Gameplay-Zoom |
| **Himmel-Diagonalen** | Streifige Effekte (diagonal clouds-layer) | Wirken wie Bug, verstärken Unruhe |
| **Pyramiden-Basis** | Brettartig flach, nur Farbabstufung | 3D-Tiefe minimal |

### Zielzustand (ref-garden-flb.png)

| Aspekt | Gebot | Grund |
|--------|-------|-------|
| **Räumliche Schichtung** | Vordergrund (scharf, sättigung 100 %) → Mittelbahn (Entsättigung +15 %) → Hintergrund (Entsättigung +30 %, Blaushift +10 %) | Klare Luftperspektive, keine Verwirrung |
| **Rhythmus** | Symmetrische Anordnung: Leer–Voll–Leer–Voll (Zonen-Prinzip) | Ruhe, Fokus-Lenkung zur Mitte |
| **Detailgrad** | Vorne Struktur sichtbar, hinten Silhouetten | Größenabstufung + Entsättigung |
| **Motiv-Budget** | 20–25 Motive (nicht >30) | Komposition lesbar, nicht chaotisch |
| **Größen-Konsistenz** | Tiefenebene bestimmt Größenband | Keine Sprünge: 50/100/145 px statt 30/200 px |

### Neuer Hintergrund (bg-preview.png)

**Status:** Fotorealistische Chichén-Itzá-Grafik, erledigt.

**Implikation:** Die aktuelle Überlagert-Szene konkurriert mit dieser Basis. Sie muss sich UNTERORDNEN: Seitlich randvoll (Rahmen), oben ausdünnen, Farben nicht lebhafter als Hintergrund.

---

## 2. Kompositions-Regeln mit Zahlen

### 2.1 Räumliche Zonen (Horizontal)

```
┌────────────────────────────────────────────┐
│ Linke Flanke    │  Zentral (Pyramide)  │  Rechte Flanke │
│ X 0–35 %        │  X 40–60 %           │  X 65–100 %    │
│ Dichte 5–7      │  MAX 3 Motive        │  Dichte 5–7    │
│ Größe 40–120 px │  Größe ≤80 px        │  Größe 40–120 px
│ 100 % Opacity   │  Min. 50 px Abstand  │  100 % Opacity │
└────────────────────────────────────────────┘
```

**Zentrale Zone Regel:** Nur 3 Vegetations-Motive, alle ≤80 px, mindestens 50 px Abstand zur Pyramiden-Achse (X=51.2 % lt. frame-map.md).

**Ausdünnung-Regel (Y-abhängig):** 
- Y 0–30 %: Keine Vegetation außer rechts (1× schlanke Palme 40–60 px, optional)
- Y 30–60 %: Seitenzonen nur, zentral frei
- Y 60–85 %: Volle Dichte erlaubt
- Y 85–100 %: Vordergrund-Dichte max. (10 Motive erlaubt)

### 2.2 Tiefenstaffelung (3 Layer)

| Layer | Y-Position | Größen-Band | Motiv-Count | Opacity | Tint-Shift | Beispiel-Assets |
|-------|-----------|-----------|----------|---------|-----------|-----------------|
| **Vordergrund** (Boden-rechts) | Y 85–100 % | 100–160 px | 8–10 | 100 % | 0 % (Baseline grün) | Palmen große, Büsche 3/7/11, Gras untenleft |
| **Mittelbahn** (Pyramiden-Flanke) | Y 60–85 % | 60–100 px | 6–8 | 100 % | −15 % Sat (grüner → moosgrün) | Büsche 1/4/5, Monstera links, Stauden |
| **Hintergrund** (obere Flanke, Himmel-Edge) | Y 0–60 % | 30–60 px | 3–4 | 100 % | −30 % Sat + 10 % Blaushift (bläulich-grün) | Palme rechts oben, Lianenvorhang-Fragment |

**Farbton-Umsetzung:** Via `tintColor` im Asset-Renderer:
```
Vordergrund: rgb(76, 175, 80)     [baseline grün]
Mittelbahn:  rgb(70, 165, 70)     [−15 % Sättigung]
Hintergrund: rgb(80, 155, 140)    [−30 % Sat + 10 % Blau]
```

### 2.3 Lianenvorhang-Platzierung (KRITISCH)

**Aktuell:** Y 20–45 % zentral über Tempel (100 % Opacity) → Pyramide verdeckt.

**Ziel:** Zwei Optionen:

**Option A (Beibehaltung mit Repositionierung):**
- Y 15–35 % **rechts oben** (X 65–75 %)
- Opacity 70 % (sichtbar, aber transparent)
- Größe: normal
- Effekt: Rahmen rechts, Pyramide sichtbar

**Option B (Alternative, minimal):**
- Lianenvorhang komplett entfernen
- Stattdessen 2× Liane (rechts oben + linken oberen Ecke), jeweils ~15 % der aktuellen Größe, Y 0–20 %
- Effekt: Rand-Akzent, pyramidenfrei

**Empfehlung:** Option A (behält Asset, bessere Balance).

### 2.4 Motiv-Anzahl (Gesamtbudget)

| Kategorie | Sollanzahl | Aktuell | Δ | Code-Ort |
|-----------|----------|--------|---|----------|
| Palmen | 3–4 | 5 | −1 bis −2 | jungleSpriteAssets.ts |
| Große Büsche (Typ 3, 7, 11) | 4–5 | 7 | −2 bis −3 | jungleSpriteAssets.ts |
| Kleine Büsche (Typ 1, 2, 4) | 4–6 | 8 | −2 bis −4 | jungleSpriteAssets.ts |
| Lianenvorhang | 1 (repositioniert) | 1 (zentral) | Verschieben | buildJungleLayers.ts:~180 |
| Gras/Stauden | 4–6 | ~8 | −2 bis −4 | jungleSpriteAssets.ts |
| Monstera | 0–1 | 1 | Keep oder entfernen | jungleSpriteAssets.ts |
| **Gesamt** | **20–25** | **~35** | **−10 bis −15** | |

### 2.5 Größen-Konsistenz (Pro Tiefe-Layer)

**Regel:** Kein Motiv außerhalb seines Größen-Bandes. Clamp-Funktion einführen.

```typescript
// jungleSpriteAssets.ts
const sizeConstraints = {
  foreground: { min: 100, max: 160 },  // Große sichtbar
  midground:  { min: 60,  max: 100 },  // Mittel
  background: { min: 30,  max: 60 }    // Klein/verschwommen
};
```

**Konkrete Zahlenvorgaben:**

- **Palmen:** 3 Stück, Größen **60 / 100 / 145 px** (nicht random 50–200 px)
  - Palm-01 (vendor/jungle): 60 px (hinten klein)
  - Palm-02 (vendor/jungle): 100 px (mittel)
  - Palm-03 (vendor/jungle): 145 px (vorne groß)

- **Große Büsche (Typ 3, 7, 11):** 4 Stück, Größen **75 / 90 / 110 / 125 px**

- **Kleine Büsche (Typ 1, 2, 4):** 4–6 Stück, Größen **40–70 px**

- **Gras:** 4 Stück, Größen **30–50 px**

- **Stauden:** 5 Stück, Größen **25–40 px**

### 2.6 Mindestabstände

- **Zwischen Vegetations-Rändern:** 60 px (verhindert Überklumpung)
- **Zur Pyramiden-Achse (X=51.2 %):** 50 px (zentrale Freizone)
- **Zu Kletterer-Positionen (climberSlots.ts):** 40 px (nicht überlagern)

---

## 3. Motiv-Zuordnung (Konkrete Lieferliste)

### 3.1 ZU VERWENDEN

```
vendor/jungle/
  palm-01:   3× (Größen 60, 100, 145 px) ✓
  bush-03:   4× (Größen 75–125 px) ✓
  bush-07:   2× (Größen 80–110 px) ✓
  bush-11:   2× (Größen 70–100 px) ✓
  monstera:  1× links (Y 60–75 %, Größe 85 px) ✓ OPTIONAL
  grass-01:  4× (Größen 30–50 px) ✓
  steppe-01/02/04: 5× (Größen 25–40 px) ✓
  liane-vorhang: 1× (repositioniert auf Option A oder entfernt Option B) ✓

vendor/stone/
  [nicht verwenden — konkurriert mit Pyramiden-Struktur]

vendor/clouds/
  [Himmel-Standard, keine Diagonalen]
```

### 3.2 NICHT verwenden

- **Alle Büsche mit `opacity: <95 %`** (z.B. bush-*-ghost)  
  Grund: Halbtransparente Assets wirken billig/unfertig

- **Diagonale Streifen im Himmel**  
  Datei: `atmosphere/diagonal-stripes.css` oder equivalent  
  Grund: Wirken wie grafisches Artefakt, verstärken Unruhe

- **Ornamentbänder** (vendor/stone/ornament-band-01/02)  
  Grund: Konkurrieren mit Pyramiden-Struktur, unnötige Komplexität

- **Fauna** (vendor/fauna/parrot, toucan, monkey)  
  Grund: <40 px bei Gameplay-Zoom unkenntlich, wirken wie "Fehler"

- **Glyphen** (vendor/glyphs/glyph-01/02)  
  Grund: Ästhetisch unstimmig mit Cartoon-Spielstil

---

## 4. Kletterer – Erkennbarkeit @ ~40 px

### 4.1 Aktuelle Probleme

| Problem | Folge |
|---------|-------|
| Einfache Farbklötzchen (rect 40×40 px) | Keine Unterscheidung zu anderen Assets |
| Rot/Blau nur, keine Silhouette | Team-Zugehörigkeit unklar bei Zoom-Out |
| Kein Schatten/Verankertung | "Schwebt" unrealistisch auf Stein |
| Zu dunkelrot (gegen braunen Stein) | Rot-Kletterer kaum sichtbar |

### 4.2 Zielspezifikation

**Größe:** 38–42 px (konsistent, kein Jitter)

**Form (Silhouette):**
```
        ●      ← Kopf (circle Ø 8 px)
       ╱│╲     ← Oberkörper (rect 6 px breit)
      ╱ │ ╲    ← Arme (2× 4 px)
        │
       ╱ ╲     ← Beine (2× 5 px)
```

**Team-Kennzeichnung:**
- **Rot-Kletterer:** Feine weiße Linie/Nase nach links (~3 px, inline in Kopf oder Oberkörper)
- **Blau-Kletterer:** Feine weiße Linie nach rechts (~3 px)

**Farbe:**
- **Rot:** #FF6B6B (aktuell zu dunkel → +30 % Luminanz von #E74C3C)
- **Blau:** #4A90E2 (OK, schon hoher Kontrast gegen Stein)

**Halo-Ring (Erkennbarkeits-Hilfe):**
- Ring um Kopf: 1 px Breite, selbe Farbe wie Körper, Opacity 60 %
- Effekt: Erkennbar auch bei Zoom-Out/schnellen Spielzügen

**Schatten (Verankertung):**
- **Position:** Direkt unter Füßen, Y-Offset +5 px
- **Form:** Horizontales Oval oder Halbschatten (Länge = 70 % der Körperbreite)
- **Farbe:** rgba(0, 0, 0, 0.5)
- **Blur:** 2 px
- **Opacity:** 50 %

**Position im Code:**
- Nicht neu positionieren — `climberSlots.ts` bestimmt XY
- Nur Render-Logik in `ClimberView.ts` verbessern

---

## 5. Nummerierte Arbeitsliste (Nach Wirkung sortiert)

| # | Zieldatei | Zeile(n) | Änderung | Abnahme-Kriterium |
|---|-----------|---------|---------|------------------|
| **1** | `buildJungleLayers.ts` | ~180 | **Lianenvorhang:** `Y` von 20–45 % auf 15–35 %; `X` auf 65–75 %; `Opacity` 0.7 (Option A), ODER komplett auskommentieren (Option B) | Pyramiden-Tempel nicht verdeckt; wenn vorhanden, rechts oben |
| **2** | `jungleSpriteAssets.ts` | Zeilen mit Opacity <95 % | **Halbtransparente entfernen:** Alle Motive mit `opacity: 0.6 / 0.7 / 0.8` aus Lade-Array streichen | Keine Geister-Büsche mehr sichtbar |
| **3** | `buildJungleLayers.ts` | Layer-Loop ~220–250 | **Größen-Clamp:** `size = clamp(size, 40, 160)` für Palmen; `clamp(30, 120)` für Büsche | Keine Größen außerhalb Bandes (Outlier-Check: max Palme 160 px, min 40 px) |
| **4** | `buildJungleLayers.ts` | Top ~50 | **Motiv-Budget als Constant:** `const vegetationBudget = { palms: 3, largeBushes: 4, smallBushes: 5, lianes: 1, grass: 4, monstera: 1, staudes: 5 };` statt Rnd-Spawn | Motivanzahl stabil ≤25 total |
| **5** | `buildJungleLayers.ts` | Layer-Loop ~220–250 | **Zone-Check (X-abhängig):** `if (x < 0.35) zone="left"; else if (x > 0.65) zone="right"; else zone="center"` + `centerZoneDensity *= 0.3` | Zentrale Zone (X 40–60 %) nur max. 3 Motive |
| **6** | `jungleSpriteAssets.ts` | Palmen-Initialisierung | **Größen definieren:** `palms = [60, 100, 145]` (Array statt randomSize) | 3 Palmen in exakt diese Größen, erkenntlich unterschiedlich |
| **7** | `atmosphere/` (Himmel-Layer) | CSS oder Layer-Config | **Diagonale Streifen:** `opacity: 0` oder Klasse `display: none` | Himmel ruhig, keine Streif-Artefakte |
| **8** | `ClimberView.ts` | Render-Loop ~80–120 | **Kletterer-Silhouette:** Ersetze `fillRect(x, y, 40, 40)` durch `drawClimber(x, y, color, team)` Funktion (s. Spec 4.2) | Kopf + Oberkörper + Arme + Beine sichtbar; Team-Linie erkennbar |
| **9** | `ClimberView.ts` | drawClimber() Funktion | **Rot-Kontrast:** Rot-Team Farbe zu `#FF6B6B` ändern; Halo 1 px Opacity 0.6 hinzufügen | Rot-Kletterer auf braunem Stein deutlich erkennbar |
| **10** | `ClimberView.ts` | drawClimber() Funktion | **Schatten:** Canvas-Shadow Setup: `shadowColor = 'rgba(0, 0, 0, 0.5)'; shadowBlur = 2; shadowOffsetY = 5` | Schatten-Ellipse unter je Kletterer sichtbar |
| **11** | `buildPyramidStructure.ts` | stepColor[] Array ~90–110 | **Farbabstufung prüfen:** Oben (Y 0 %) heller (#CDA876), unten (Y 100 %) dunkler (#8B6914); −15 % Sättigung oben → `desaturate(#CDA876, 15%)` | 3D-Tiefe durch Stein-Farbverlauf erkennbar |
| **12** | `stepMath.ts` | render-loop mit Z-Index | **Zeichnen-Reihenfolge:** Y-Positionen sortieren (höher Y = weiter hinten, zuerst zeichnen) | Korrekte Tiefenverdeckung (Vegetation hinten unter Pyramide) |
| **13** | `buildJungleLayers.ts` | Mindestabstand-Check ~180–200 | **Abstände:** Prüf-Loop vor Platzierung: Abstand zu anderen Motiven ≥60 px; Abstand zu Pyramiden-Achse (X=51.2 %) ≥50 px | Keine Überklumpung; Pyramide freigestellt |

---

## 6. Abnahmekriterien (Checkliste)

- [ ] Lianenvorhang nicht zentral über Tempel-Spitze sichtbar
- [ ] Falls Lianenvorhang: Y 15–35 %, X 65–75 %, Opacity ≤0.7
- [ ] Keine Vegetation mit Opacity <95 % außer optional Lianenvorhang
- [ ] Alle Palmen-Größen im Band 40–160 px (konkrete: 60 / 100 / 145 px)
- [ ] Alle Busch-Größen im Band 30–120 px
- [ ] Zentrale Zone (X 40–60 %): max. 3 Motive, min. 50 px Abstand zur Achse (X=51.2 %)
- [ ] Kletterer-Silhouette erkennbar: Kopf ● + Körper/Arme/Beine sichtbar
- [ ] Kletterer-Team-Markierung deutlich: weiße Linie (Nase) + Halo-Ring
- [ ] Rot-Kletterer Farbe #FF6B6B (hell genug gegen braunen Stein)
- [ ] Schatten unter Kletterer: 5 px Offset, 2 px Blur, Opacity 50 %
- [ ] Himmel-Diagonalstreifen entfernt oder Opacity 0
- [ ] Motivanzahl gesamt: ≤25 (aktuell ~35, Reduction ca. 28 %)
- [ ] Farbton-Abstufung erkennbar: Vordergrund lebhaft grün → Hintergrund moosgrün/bläulich
- [ ] Pyramiden-Basis 3D-Tiefe erkennbar (Stein-Farbverlauf oben heller)

---

## 7. Datei-Übersicht (Kontext)

```
packages/web/src/experiences/pyramid/rendering/
├── pyramidLayers.ts           (10 eingefrorene Layer-Labels)
├── buildJungleLayers.ts       (Hauptlogik: Vegetation spawnen, Größe, Opacity, XY)
├── jungleSpriteAssets.ts      (Asset-Registry: Palmen, Büsche, Gras, Lianenvorhang)
├── buildPyramidStructure.ts   (Stufenfarben, Höhenkalkulation)
├── climberSlots.ts            (Kletterer XY-Positionen je Stufe)
├── ClimberView.ts             (Kletterer-Render-Logik: Form, Farbe, Schatten)
├── stepMath.ts                (Koordinaten, Z-Index-Sortierung)
└── atmosphere/                (Himmel, Wolken, Diagonalstreifen)
```

---

## 8. Vergleichs-Highlights

### Vorher → Nachher

| Aspekt | IST | ZIEL |
|--------|-----|------|
| Lianenvorhang | Zentral, undurchsichtig, verdeckt Pyramide | Rechts oben oder absent, transparent |
| Vegetation-Dichte | ~35 Motive chaotisch | ≤25 rhythmisch angeordnet |
| Größenvariation | 30–200 px (wild) | 40–160 px (konsistent je Tiefe) |
| Kletterer | Farbklötze unkenntlich | Silhouette mit Gliedern erkennbar |
| Sichtbarkeit Rot-Team | Dunkel, kaum sichtbar | #FF6B6B, Halo-Ring, deutlich |
| Himmel | Diagonale Streifen-Artefakte | Ruhig, smooth Gradient |
| Fokus | Verwirrt (viele gleichberechtigte Elemente) | Pyramide + Kletterer zentral rahmen |

---

SPEC: DONE — `/tmp/claude-0/-nvmetank1-projects/4415e778-22af-4833-b3e8-b7939f7fd051/scratchpad/pyramid-polish-spec-agy.md`
