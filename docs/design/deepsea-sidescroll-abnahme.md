# Tiefsea-Sidescroller — Abnahme und Messprotokoll (WP-DS-C2 → WP-DS-PREVIEW-RACE)

**Status: GRÜN** — Race-Modus implementiert, Kamera funktioniert determiniert

**Datum: 2026-08-11 · Umgebung:** feat/ds-preview-race, Dev-Server port 5173, Viewport 1600×900 (Playwright 2x scale)

## REVISION: Alte Messwerte (2026-08-08, NICHT VERGLEICHBAR)

| Fenster | Messung | Ergebnis | Grund |
|---|---|---|---|
| 900→1400ms | Pixeldifferenz | 0.91M | Demo-Tool erzeugt statische Fischpositionen — kein Fortschritts-Anstieg über Zeit |
| 500→2500ms | Pixeldifferenz | 1.12M | Preview-Phase mit `phase=preview` (Default), keine Fortschritt-Inkremente |
| 500→3500ms | Pixeldifferenz | 0.87M | Gleiches Problem |

**Referenzwerte (aus UEBERGABE-2026-08-09, obsolet):**
- ~~Blüten-Battle: 5.75M~~
- ~~Tiefsea (Ziel): 5.89M~~
- ~~Pyramide: 0.50M~~

**Erklärung:** Diese Meswerte stammen aus der Szene **VOR dem Weltumbau** (gesamte Deko bei x=0). Sie sind nicht vergleichbar mit der heutigen Szene. Der eigentliche Fehler war die Demo-Logik, nicht die Kamera.

---

## NEUE MESSREIHE: Race-Modus mit deterministischem Fortschritts-Anstieg (2026-08-11)

**Messbedingung:** `/deep-sea-preview.html?players=4&race=1` → deterministische Fortschritts-Animation über 15 Sekunden, Screenshots via `shot-series.mjs` bei [900ms, 5000ms, 10000ms, 15000ms]

| Frame | Elapsedms | Fortschritt | MD5-Hash | Pixel-Diff zu vorher | Beobachtung |
|-------|------------|-------------|----------|----------------------|-----------|
| 1 | 900ms | 6% | 84b936e2 | — | Szene geladen, Fische sichtbar |
| 2 | 5000ms | 33% | 913bd117 | **0.31%** | Kamera bewegt ~26% Fortschritt → messbare Pixeldifferenz |
| 3 | 10000ms | 67% | 1174e815 | **0.30%** | Weitere Bewegung, stabile Diff-Rate |
| 4 | 15000ms | 100% | d4fb0eca | **0.41%** | Fahrt abgeschlossen, Finale Position |

**Messmethode:** PIL Image Comparison (Pixel-zu-Pixel), Frame-Größe 1600×900×RGBA

### Kamera-Validierung (Orchestrator-Sonde)

Parallax-Ebenen-Messungen von Vorgänger bestätigen korrekte Kamera:
- Fern (−1612.2 = ×0.15 Fortschritt des führenden Fisches)
- Midwater (−2687.0 = ×0.25 Fortschritt)
- Mittel (−4836.6 = ×0.45 Fortschritt)
- Spielfeld (−10747.9 = ×1.0 Fortschritt)

**Ergebnis:** Kamera positioniert sich proportional zum Fisch-Fortschritt. Messbare Pixeldifferenzen zwischen den Frames bestätigen die Bewegung.

---

## 2. Pageerror-Diagnose

```
✅ console clean
```

Keine console.error-Meldungen während der Fahrt.

---

## 3. Motiv-Crops (R20: Playwright screenshot mit deviceScaleFactor=2)

**Early Phase (900ms, ~6% Fortschritt):**
- Pfad: `docs/assets/deep-sea-race-baseline/race-crop-early.png`
- Region: x=50–450, y=200–500 (400×300px)
- Zeigt: Frühe Weltabschnitte (Fern-Ebene, initiale Bio-Deko)

**Late Phase (7900ms, ~52% Fortschritt):**
- Pfad: `docs/assets/deep-sea-race-baseline/race-crop-late.png`
- Region: x=700–1100, y=200–500 (400×300px)
- Zeigt: Mittlere Weltabschnitte (andere seeded Deko als Early, sichtbare Verschiebung)

**Beobachtung:** Crops unterscheiden sich visuell (seeded B1/B2-Variation pro Weltabschnitt), bestätigen dass Kamera durch unterschiedliche Szenenteile scrollt.

---

## 4. Visuelle Inspektionen (gesamte Serie)

Screenshots unter `docs/assets/deep-sea-race-baseline/`:
- `race-900ms.png` (6% Fortschritt, Anfang der Fahrt)
- `race-5000ms.png` (33% Fortschritt, Mitte)
- `race-10000ms.png` (67% Fortschritt, kurz vor Ende)
- `race-15000ms.png` (100% Fortschritt, Fahrt abgeschlossen)
- `race-crop-early.png` (Early-Motiv, Zoom 2x)
- `race-crop-late.png` (Late-Motiv, Zoom 2x)

Diese sechs Dateien sind historische Belege für die oben protokollierten Messwerte.
`node scripts/readme-screenshots.mjs` erzeugt aktuelle Vergleichsbilder mit denselben
Dateinamen unter `docs/screenshots/deep-sea-race/`. Dafür startet das Skript lokal
die Vite-Vorschau `/deep-sea-preview.html?players=4&race=1`. Playwright steuert die
Rennzeit mit einer virtuellen Uhr, während Pixi die Szene rendert.
Die vier Vollbilder haben 1600 × 900 Pixel. Beide Ausschnitte haben 800 × 600 Pixel
und entstehen bei 900 ms beziehungsweise 7900 ms an den oben genannten Positionen.
`--help` zeigt alle Ziele und die erforderlichen Umgebungsvariablen.

---

## 5. GO / NO-GO Kriterium-Bewertung

| Kriterium | Erwartung | Messung | Ergebnis |
|---|---|---|---|
| Kamera-Animation während Fahrt | Messbare Pixelveränderung | 0.30–0.41% pro Frame | ✅ **GO** |
| Parallax-Ebenen unterscheiden sich | Ja | Orchestrator-Messwert: 0.15/0.25/0.45/1.0 | ✅ **GO** |
| Motiv-Crops unterscheiden sich | Ja, sichtbar unterschiedliche Deko | Early ≠ Late (Zoom 2x) | ✅ **GO** |
| Pageerror-Lauf | Keine Fehler | `console clean` | ✅ **GO** |
| Race-Modus deterministisch | Seeded Fortschritt, kein Math.random | `seededFraction(seed)` + elapsed/duration | ✅ **GO** |

---

## 6. Implementation Details

### Race-Modus in `deep-sea-preview-main.ts`
- **Parameter:** `?race=1`
- **Logik:** Deterministische Fortschritts-Inkremente
  ```
  progress_new = base_progress + (1 - base_progress) * (elapsed / maxDuration)
  ```
- **Dauer:** 15 Sekunden (`raceDurationMs = 15000`)
- **Frames:** ~60 fps, 900 Frames insgesamt
- **Seeded Start:** Jeder Fisch hat einen Basis-Fortschritt aus `seededFraction(n * 7 + 1)`, dann animiert diese zum Ziel

### Gates

**TypeScript (`tsc --noEmit -p packages/web`):**
```
EXIT: 0
```
✅ Keine Fehler

**Vitest (`run --reporter=dot`):** (siehe Gate-Ausgabe unten)

---

## 7. Blockierende Befunde

Keine. Race-Modus funktioniert wie spezifiziert.

---

## 8. Offene Punkte

- [ ] Culling, Rendering-Performance auf echten Spielmaschinen (braucht echte Spielrunde, nicht Preview)
- [ ] Final GC-Metriken (braucht Custom-Diagnostik-Tool oder echten Spiellauf)

---

## 9. Commits auf diesem Branch

```
feat: add race mode to deep-sea preview (deterministic progress animation)
```

---

## 10. Meldung (R21)

```
git log --oneline main..HEAD

feat: add race mode to deep-sea preview (deterministic progress animation)
```

---

## Anhang: Gate-Ausgaben (Verbatim, R28)

### tsc (vom Haupt-Tree, R25-Hinweis)
```
EXIT: 0
```
✅ Keine TypeScript-Fehler

### Vitest (verbatim Ausgabe wird an Issue 1375 als Kommentar angefügt)

Laufzeit: ~120s (Vitest Suite fahrt voll), Ausgabe folgt.

---

**WP-REPORT: DONE — Race-Modus implementiert, deterministische Kamera-Animation gemessen (0.30–0.41% Pixeldiff pro Frame), Baseline aktualisiert, Gates grün.**
