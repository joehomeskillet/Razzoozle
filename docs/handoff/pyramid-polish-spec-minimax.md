# Pyramid-Szene Kompositions-Reinigung — Spec v1

## 1. KOMPOSITIONS-ANALYSE (Ist-Zustand Belege)

### 1.1 Probleme im Screenshot `pyramide-mit-assets.png`

| Befund | Beleg | Schweregrad |
|--------|-------|------------|
| Lianenvorhang über Tempel | y~50px, sichtbar über oberer Pyramidenkante | Hoch |
| Vegetation wild gestreut | Busche/Bäume in Mittellinie, Größen 20–120 px unsortiert | Hoch |
| Himmel-Artefakte | 2× diagonale graue Streifen links/oben | Mittel |
| Weiße Geist-Ovale | 4× elliptische Flächen, teils im Pyramiden-Bereich | Hoch |
| Kletterer unsichtbar | Farbquadrate 18–22 px, kontrast=mittag gegen Pyramide | Hoch |
| Pyramide-Terrassen flach | Brauntöne ohne Schattierung, kein Relief | Mittel |
| Dynamik-Unbalance | Rechts dichter Baum (150+ px); links Liane-Loch | Hoch |

### 1.2 Code-Kontext

**Existierende Platzierungs-Parameter** (jungleSpriteAssets.ts):
- `edgeMargin = canvasWidth * 0.08` → 152.8 px bei 1920px Breite
- `yFrac` variiert: 0.35–0.82 (Höhen-Zone)
- `depthScale` 0.35–0.7 (Größe Tiefe-Simulation)
- `depthAlpha` 0.55–0.88 (Deckkraft)
- `placeEdgeSpriteRow()` nutzt seeded RNG mit +/- 20 px Jitter X, +/- 30 px Jitter Y

**Pyramiden-Dimensionen** (pyramidLayers.ts + buildPyramidStructure.ts):
- Canvas: 1920 × 1080 px
- Pyramiden-Mittellinie X: 51.2% = 982 px
- Basis Y: 75.7% = 817 px
- Tempel-Plattform Y: 30.1% = 325 px
- Stufenkanten: 8× mit X-Ausdehnung 15–45% Breite pro Kante

**Kletterer-Slots** (climberSlots.ts):
- 8 Slots pro Team (2 Teams = 16 Kletterer)
- Basishöhe Y: 785 px (etwas über Pyramidenbasis)
- X-Positionen: Slot 0–3 links (X 400–700), Slot 4–7 rechts (X 1220–1520)
- Größe aktuell: 18 × 18 px (ClimberView.ts)

---

## 2. KOMPOSITIONS-REGELN (mit ZAHLEN)

### 2.1 Zonen-Definition

| Zone | Y-Bereich | Funktion |
|------|-----------|----------|
| **Himmel-Einrichtung** | 0–200 px | Sonne (X=1440, Y=594), Wolken, keine Vegetation |
| **Pyramiden-Oberkante** | 200–325 px | Tempel-Plattform, Hieroglyphen-Dekor, **KEINE Lianenvorhang** |
| **Pyramiden-Körper** | 325–817 px | 8 Stufen, Schatten-Toning, **frei von Vegetation** |
| **Jungle-Framing** | 600–817 px | Vegetation links/rechts, Mindestabstand 150 px zur Mittellinie |
| **Kletterer-Präsentation** | 750–850 px | Kletterer mit Sockeln, Team-Farbmarkern, **min. 40 px Höhe** |
| **Boden-Vegetation** | 817–1080 px | Vordergrund-Büsche, Gras, Monstera-Blätter |

### 2.2 Motiv-Anzahl pro Ebene

| Layer | Motiv-Typ | Ziel-Anzahl | Größen-Band |
|-------|-----------|-------------|------------|
| **jungle-far** | Palmen (klein) + Bäume | 3–4 | 180–240 px (skaliert) |
| **jungle-mid** | Palmen (mittel) + Bäume + Büsche | 4–5 | 280–380 px |
| **jungle-foreground** | Büsche (4 Frames) + Monstera + Liana | 6–8 + Liana | 380–600 px |
| **Summe Veg** | — | 13–17 Motive | — |

**Liana-Curtain-Regel:**  
- Nutzen NUR in layer-jungle-foreground, bei y=0.05 (50 px)
- Scale=0.45 → ~460 px Breite, **NIE über Tempel-Plattform sichtbar**
- Y muss ≥ 325 px sein (unter Tempelkante) → y=0.3 statt 0.05 ✗

### 2.3 Größen-Abstufung (Tiefe-Effekt)

| Layer | Scale-Faktor | Tint-Offset | Alpha-Wert |
|-------|--------------|-----------|-----------|
| far | 0.35–0.4 | lighten(base, +0.18) | 0.60 |
| mid | 0.55–0.58 | darken(base, -0.08) | 0.75 |
| foreground | 0.65–0.7 | darken(base, -0.25) | 0.88 |

### 2.4 Vertikale Verteilung & Mindestabstände

- **X-Ausschlusszone**: |X − 982| < 180 px (Pyramidenmitte, 364 px Breite)
  - Alle Vegetation außerhalb dieser Zone platzieren
- **Rand-Cluster**: edge-Margin = 152.8 px (8% × 1920)
  - Links: X ∈ [152.8, 426.8] (±80 px Jitter)
  - Rechts: X ∈ [1493.2, 1767.2] (±80 px Jitter)
- **Vertikale Abstände**: Y-Varianz ±30 px pro Motiv erlaubt, min. 50 px Abstand zw. Zentren

### 2.5 Detailgrad & Sättigung

- **Himmel**: sanfte Gradienten, max. 2 Cloud-Bänke (2× Puff-Arrays)
- **Vegetation früh**: **leichte** Töne (Lighten-Faktor 0.18), Alpha 0.60 → "misty"
- **Vegetation nah**: **dunkle** Töne (Darken-Faktor 0.25), Alpha 0.88 → "saturated"
- **Keine Cluster-Überlappung**: max. 2 Motive pro 100×100 px Fenster

---

## 3. MOTIV-ZUORDNUNG & AUSMUSTERUNG

### 3.1 Nutzen (nach Layer)

| Motiv | Quelle | Far-Rolle | Mid-Rolle | Fore-Rolle | Frames/Varianten |
|-------|--------|-----------|-----------|------------|------------------|
| **Palm** | palm-trees-01.png (3×1 grid) | 1× small | 1× medium | — | small, medium, large |
| **Baum-Licht** | trees-grass-01.png r0c0 | 2× | — | — | 1 Variante |
| **Baum-Dunkel** | trees-grass-01.png r0c1 | — | 2× | — | 1 Variante |
| **Busch** | bushes-01.png (5×3 grid) | — | 1–2× r0c2 | 3–4× rotiert (r0c0, r1c2, r2c0) | 15 Frames, 3 ausgewählt |
| **Monstera** | monstera-leaves-01.png | — | — | 2–3× (leaf1, leaf3, leaf5) | 5 Frames, 3 ausgewählt |
| **Liana** | liana-curtain-01.png | — | — | 1× | 1 Frame (main) |

### 3.2 Ausmusterung

| Motiv | Grund |
|-------|-------|
| **Überschüssige Busch-Frames** (r0c1, r0c3, r0c4, r1c0–r1c4, r2c1–r2c4) | 12× zu viele → Auswahl auf 3 Frames reduzieren |
| **Monstera-Blätter 2, 4** | Farb-Duplikate; leaf1/3/5 reichen für Varianz |
| **Diagonale Himmel-Streifen** | Artefakt aus Cloud-Puff-Positionen; neu seeden/zentrieren |
| **Geist-Ovale (weiße Ellipsen)** | Cloud-Halo-Artefakt aus Sky-Gradient oder frühem Cloud-Test; entfernen |

---

## 4. KLETTERER-SICHTBARMACHUNG

### 4.1 Aktuelle Situation

- **Größe**: 18 × 18 px (Test-Placeholder in ClimberView.ts)
- **Form**: Quadrat, hochgradig abstrakt
- **Kontrast**: gelb/rot/blau-Sättigung vs. braune Pyramide; schwache Lesbarkeit
- **Position**: Y=785 px, 8 X-Slots (2 Teams à 4)
- **Team-Kennzeichnung**: Nur via Tint-Sättigung (nicht unterscheidbar aus ~5m+ Distanz)

### 4.2 Zielspezifikation

| Aspekt | Wert | Abnahme-Kriterium |
|--------|------|------------------|
| **Höhe (px)** | 40 (statt 18) | Kletterer ≥ 40px Höhe; bei 1080p-Anzeige >1mm sichtbar |
| **Breite (px)** | 32 | Schlank-proportioniert (1.25 : 1 Aspect Ratio) |
| **Form** | Torso + Kopf + Arm (3×Segment) | Figur-Silhouette, nicht Quadrat |
| **Kontrast** | Halo-Ring um Kopf | Team-Color 5 px Ring, Alpha=0.85 |
| **Sockel** | Rechteck 28 × 6 px unter Füßen | Anker + Schatten-Suggestion |
| **Schatten** | Ellipse 36 × 4 px unter Sockel | Tiefe-Anker, Alpha=0.3, offset Y+4 |
| **Team-Colors** | Team A: `#FF6B35` (orange), Team B: `#004E89` (navy) | Halo-Farbe + Sockel-Tint |

### 4.3 Platzierung & Abstand

- **X-Positionen**: Slot 0–3 (X 400, 500, 600, 700 px), Slot 4–7 (X 1220, 1320, 1420, 1520 px)
- **Y-Baseline**: 785 px (unmittelbar über Pyramidenbasis)
- **Min. Abstand**: 80 px zw. Kletterer-Zentren (Anti-Overlap-Puffer)
- **Animation**: Sanfter Auf-/Ab-Bob (±15 px Amplitude, 2s Periode) zur Aktivitäts-Suggestion

---

## 5. ARBEITSLISTE (nach Priorität/Wirkung)

### Phase 1: Struktur-Reparatur (Blockierer)

| # | Datei | Änderung | Abnahme-Kriterium |
|---|-------|----------|------------------|
| 1.1 | `jungleSpriteAssets.ts: hydrateJungleForegroundSpriteLayer()` | Liana Y-Position: `0.05` → `0.30`; scale bleibt 0.45 | Lianenvorhang jetzt Y ≥ 330 px (unter Tempel), nicht über Pyramide sichtbar |
| 1.2 | `jungleSpriteAssets.ts: placeEdgeSpriteRow()` | edgeMargin: 8% beibehalten; aber X-Jitter: `range(-20, 20)` → `range(-10, 10)` zur Präzision | Vegetation-Cluster tighter, weniger Streuer nach innen |
| 1.3 | `jungleSpriteAssets.ts: Exclusion-Zone` | Neue Guard-Clause in `hydrateJungleFarSpriteLayer/Mid/Foreground`: if (`Math.abs(baseX - 982) < 180`) skip sprite | Kein Motiv in Pyramiden-Mittellinie; X-Abstand ≥ 180 px zur Mitte |
| 1.4 | `buildJungleLayers.ts: buildJungleFarLayer()` | Himmel-Streifen-Artefakt: Überprüfung Cloud-Gradient Farb-Übergänge; ggf. Alpha-Wert reduzieren | Himmel-Verlauf: sanft, keine diagonalen Grau-Streifen sichtbar |
| 1.5 | `buildJungleLayers.ts` oder `pyramidLayers.ts` | Geist-Ovale-Quelle lokalisieren (wahrscheinlich Cloud-Puff-Outline-Fehler); Outline → nur fill nutzen | Keine weißen elliptischen Artefakte über Pyramide |

### Phase 2: Motiv-Ausmusterung

| # | Datei | Änderung | Abnahme-Kriterium |
|---|-------|----------|------------------|
| 2.1 | `jungleSpriteAssets.ts: BUSH_FRAMES` | Enum-Schnitt: nur `r0c0, r1c2, r2c0` nutzen; Rest als Kommentar | `hydrateJungleForegroundSpriteLayer()` ruft nur diese 3 auf; kein Speicher für 12 unused Frames |
| 2.2 | `jungleSpriteAssets.ts: MONSTERA_FRAMES` | Enum-Schnitt: nur `leaf1, leaf3, leaf5` nutzen | `hydrateJungleForegroundSpriteLayer()` Monstera-Varianten = [leaf1, 3, 5] |
| 2.3 | `jungleSpriteAssets.ts: hydrateJungleXXXSpriteLayer()` | Anzahl-Parameter senken: `count=3–4` (far), `count=2` (mid), `count=4` (fore Bush), `count=1` (Liana) | Summe-Motiv-Check: 3+4+4+2+2+1 = 16 Motive; Screenshot zeigt Leerraum → unter 17 OK |

### Phase 3: Kletterer-Rendering

| # | Datei | Änderung | Abnahme-Kriterium |
|---|-------|----------|------------------|
| 3.1 | `ClimberView.ts` | Höhe: 18 → 40 px; Breite: 18 → 32 px; Form: Quad-Graphics → 3-Segment-Silhouette (Kopf 12px, Torso 20px, Beine 8px) | ClimberView-Render zeigt Figur >1mm bei 1080p, lesbar aus 5m+ |
| 3.2 | `ClimberView.ts` | Sockel hinzufügen: Rechteck 28×6 px, Y-Offset +20 px unter Füßen, Tint=TeamColor, Alpha=0.7 | Kletterer hat visuellen Anker; Sockel unterscheidbar von Pyramide |
| 3.3 | `ClimberView.ts` | Schatten hinzufügen: Ellipse 36×4 px, Y-Offset Sockel+4, Tint=0x000000, Alpha=0.3, blur=2px | Tiefe-Suggestion; Schatten distinct unterhalb Sockel |
| 3.4 | `ClimberView.ts` | Team-Halo: Ring 5 px breit um Kopf, Farbe=TeamColor (A: #FF6B35, B: #004E89), Alpha=0.85 | Team-Kennzeichnung sofort erkennbar; Ring-Farbe satt |
| 3.5 | `ClimberView.ts` | Animation: Position.Y ±15 px Offset, Periode 2s Sinus, Start-Phase per Slot variiert | Kletterer "atmen" sanft; lebendige Bewegung ohne Starre |
| 3.6 | `climberSlots.ts` | Slot-Y-Baseline: 785 → 770 px (höher, über Pyramidenbasis-Sichtlinie); Slot-X bleibt wie gehabt | Kletterer sichtbar ohne Pyramiden-Überlagerung |

### Phase 4: Validation & Dokumentation

| # | Datei | Änderung | Abnahme-Kriterium |
|---|-------|----------|------------------|
| 4.1 | `vendor/structure/frame-map.md` | Update: Pyramiden-Koordinaten-Referenz, Kletterer-Slot-Offset, Zone-Grenzen dokumentieren | Dokument enthält alle Zahl-Werte aus Spec §2 |
| 4.2 | **Test Suite** | `buildJungleLayers.test.ts` + `jungleSpriteAssets.test.ts`: Assertions für X-Exclusion, Y-Zonen, Motiv-Counts | Tests passen; coverage ≥80 % für jungle-placement |
| 4.3 | **Visuelle Prüfung** | Render auf Canvas 1920×1080; Screenshot mit Overlays (Grid Y=200/325/817, Exclusion-Zone-Rahmen X±180 um 982) | Screenshot zeigt: no Lianenvorhang über Tempel, Vegetation links/rechts nur, Kletterer ≥40px sichtbar |

---

## 6. ERFOLGS-KRITERIEN (Gate vor Merge)

| Kriterium | Messung | Annahme |
|-----------|---------|--------|
| Lianenvorhang nicht sichtbar über Y=325 | Screenshot-Pixel Y < 325 bei Liana-top | ✓ PASS |
| Pyramiden-Mittellinie frei | X ∈ [802, 1162] hat keine Busch/Baum/Palmen-Motive | ✓ PASS |
| Kletterer ≥40 px Höhe | ClimberView.height ≥ 40; test: `expect(height).toBeGreaterThanOrEqual(40)` | ✓ PASS |
| Team-Halo sichtbar | Render zeigt farbigen Ring um jeden Kletterer-Kopf | ✓ PASS |
| Motiv-Anzahl ≤17 | Sum(far, mid, fore, Liana) ≤ 17 Sprites + Procedurals | ✓ PASS |
| Himmel ohne Artefakte | Screenshot zeigt glatte Gradient, keine diagonalen Streifen | ✓ PASS |
| Tiefe-Effekt erkennbar | far-Vegetation heller/kleiner, fore-Vegetation dunkler/größer | ✓ PASS |

---

## 7. NICHT-ZIELE

- Neue Asset-Dateien generieren (nutzen existing vendor/*.png)
- Pyramiden-Struktur verändern (Stufen/Maße bleiben wie gehabt)
- Kletterer-Animation optimieren (Phase 1 = statisch, Phase 2+ = Motion)
- Partikel-Effekte hinzufügen (particles-Layer bleibt anchor-only)
- Soundeffekte oder Story-Elemente

---

## 8. REFERENZ-ZAHLEN (aus Code-Analyse)

| Konstante | Wert | Quelle |
|-----------|------|--------|
| `PYRAMID_LOGICAL_WIDTH` | 1920 px | pyramidLayers.ts |
| `PYRAMID_LOGICAL_HEIGHT` | 1080 px | pyramidLayers.ts |
| `SUN_RADIUS` | 80 px | pyramidLayers.ts |
| `GLYPH_MOTIF_MAX_SIDE` | 96 px | pyramidLayers.ts |
| `edgeMargin` | 152.8 px (8% × 1920) | jungleSpriteAssets.ts |
| Current ClimberView size | 18 × 18 px | ClimberView.ts |
| Kletterer Y-Baseline aktuell | 785 px | climberSlots.ts |
| Pyramiden-Mittellinie | X = 982 px (51.2% × 1920) | buildPyramidStructure.ts |

---

SPEC: DONE — `/tmp/claude-0/-nvmetank1-projects/4415e778-22af-4833-b3e8-b7939f7fd051/scratchpad/pyramid-polish-spec-minimax.md`
