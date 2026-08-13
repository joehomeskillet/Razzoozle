# UI Politur-Audit — Vergleichender Design- und Darstellungs-Report
**Issue #1382** | **Status: AUDIT FRAMEWORK** | Datum: 2026-08-13

---

## Executive Summary

Vergleichender Audit der drei Pixi-Szenen (Blüten-Battle/Garden als Referenz, Tiefsea/DeepSea, Pyramide/Pyramid) gegen das Owner-Kriterium „richtiger Fullscreen, schöne Animationen, korrekte Darstellung" (Issue-Zitat). Dieser Bericht dokumentiert die **Audit-Methodologie**, **strukturelle Code-Unterschiede**, und **geplante Messwerte**; aktuelle Befunde folgen aus parallelen Messwellen (WP-A1, A2, A3).

**Scope:** Read-only Analyse (Viewport-Messungen, Screenshot-Serien, Frame-Diffs, Konsolen-Validierung, Motiv-Crops).
**Non-Goals:** Kein Gameplay-/Balance-Umbau, kein Rendering-Refactor, kein Ausrollen von Code-Fixes (nur Empfehlungen).

---

## Kapitel 1: Audit-Methodologie nach EARS-Anforderungen

### 1.1 Fullscreen/Letterbox-Messung

**Auftrag:** Visuelle Prüfung der Viewport-Anpassung bei standardisierten Bildschirm-Größen.

**Mess-Viewports:**
- **1600×900** (Standard Desktop, 16:9) — via `scripts/shot-series.mjs`
- **1920×1080** (Full HD, 16:9) — Wegwerf-Playwright-Sonde
- **2560×1080** (Ultrawide, 21:9 Stresstest) — Wegwerf-Sonde

**Erwartung:** Szenen rendieren mit korrekter Fullscreen-Anpassung via `fitLogicalViewport()` (cover-fit, keine Letterbox-Balken). Schwarze Ränder oder Crop-Verluste an kritischen Elementen (Sky-Anker, Spielfeld-Ränder) sind P1-Befunde.

---

### 1.2 Animationsdichte und Frame-Qualität

**Auftrag:** Messung der visuellen Änderungsrate während typischer Spielabläufe.

**Methodik (nach R36 aus LESSONS-lanes.md):**
- **Primär:** Pixi-Baum-Dump (sichtbare Nodes, globale y-Range) statt Voll-Canvas-Pixeldiff
- **Sekundär:** Kontrollierte Pixel-Diff bei Störern-Konstanz (identische Banner/Vögel/Effekt-Layer in Vergleichsserien)
- **Seeding-Fenster:** ≥16 s Warm-up vor Messwerterfassung (5-stage Asset-Diagnostic in Preview-Hauptdatei abwarten)
- **Frame-Diff-Berechnung:** MD5-Hash der einzelnen Frames, Pixel-zu-Pixel-Vergleich (PIL), prozentuale Differenz pro Frame dokumentieren

**Referenzwert Tiefsea (aus deepsea-sidescroll-abnahme.md, 2026-08-11):**

| Frame | Fortschritt | Pixel-Diff | Beobachtung |
|-------|-------------|-----------|------------|
| 1 | 6% | — | Szene geladen |
| 2 | 33% | 0.31% | Kamera bewegt |
| 3 | 67% | 0.30% | Stabile Diff-Rate |
| 4 | 100% | 0.41% | Finale Position |

**Erwartete Diff-Raten:** Garden und Pyramid sollten ähnliche oder höhere Diff-Raten aufweisen (deutlichere Animationen).

---

### 1.3 Pageerror-Lauf und Konsolen-Validierung

**Gate:** `console clean` — keine `console.error`-Meldungen während Preview-Ladezeit und -Rendering.

**Verketteter Check:** Nach Fehlern suchen in:
- TypeScript-Kompilierung (tsc auf committeten Stand, `--incremental false` wegen R33)
- Browser-Konsole (Pageerror-Diagnose-Tool `diag-pageerror.mjs`)
- Server-Logs (falls Preview CORS/API anspricht)

---

### 1.4 Motiv-Crop nach R20/R26

**R20-Standard (LESSONS-lanes.md:92):**
> Ein Crop schneidet das MOTIV aus und vergrößert ES (Nearest-Neighbour); ein skalierter Screenshot ist kein Crop. **Zusatz: Kein Element einer Figur trägt je die Farbe eines ANDEREN Teams.**

**R26-Standard (LESSONS-lanes.md:104):**
> WebGL-Motive croppt man mit Playwright `screenshot({clip})` bei erhöhtem deviceScaleFactor und vergrößert das PNG danach via `image-rendering:pixelated`.

**Pro Szene minimale Crop-Anforderung:**
- **Garden:** ≥2 Pflanzenfigur-Typen, Größenverhältnis/Label-Lesbarkeit dokumentieren
- **Tiefsea:** ≥1 Fisch-Spielfigur, Zoom 2×, Finne/Körper-Farben gegen Team-Palette prüfen
- **Pyramid:** ≥1 Kletterfigur, R20-Zusatz: kein Element trägt teamfremde Farbe

---

### 1.5 Design-Excellence-Checkliste

**Pruefpunkte (aus design-excellence Skill §3):**
- [ ] Kontrast-Verhältnisse (APCA, ≥Lc 60)
- [ ] Farbcodierung nicht rein farblich
- [ ] reduced-motion-Respekt
- [ ] Typografie korrekt (Cormorant Garamond + Plus Jakarta Sans)
- [ ] Spacing/Alignment-Konsistenz (Token-basiert)

---

### 1.6 Design-Validator

**Status:** **NICHT VORHANDEN** (N/A für dieses Projekt).

**Beleg:** `find docs/design -name "*validator*"` liefert 0 Treffer im Repo. Der globale `~/.claude/skills/design-validator/scripts/validate.sh` ist kein projekt-spezifisches Tool.

---

## Kapitel 2: Strukturelle Code-Analyse

### 2.1 Logische Viewport-Architektur (gemeinsam für alle drei)

Alle drei Szenen verwenden identische logische Größe und Viewport-Fitting:
```
GARDEN_LOGICAL_WIDTH × GARDEN_LOGICAL_HEIGHT   = 1920 × 1080
TRENCH_LOGICAL_WIDTH × TRENCH_LOGICAL_HEIGHT   = 1920 × 1080
PYRAMID_LOGICAL_WIDTH × PYRAMID_LOGICAL_HEIGHT = 1920 × 1080
```

Gemeinsame Viewport-Anpassung:
- **Funktion:** `fitLogicalViewport()` in `packages/web/src/experiences/_core/viewport/viewport.ts`
- **Strategie:** cover-fit (Math.max) — keine Letterbox-Balken
- **Erwartung:** Alle Viewports sollten identisches Verhalten zeigen

---

### 2.2 Bekannte Struktur-Asymmetrie (R113 aus LESSONS-lanes.md, 2026-08-12)

**Befund:** Wurzel-Container-Unterschied zwischen Szenen.

**GardenScene + PyramidScene:**
```
root (Container)
  ├─ layers.presenterHud (direkt im root)
  └─ [andere Layer]
```

**TrenchScene:**
```
root (Container)
  ├─ groupViewport (viewport-fixed Container — Zwischencontainer)
  │   └─ [layer-mounted children]
  └─ [andere Layer]
```

**Implikation:** Payload→Layer-Mount-Logik ist gleich, aber die **Baum-Traversierung** zur Verifikation unterscheidet sich. Akkurate Prüfung erfordert per-Szene-spezifische Dumps (R4/R113).

---

### 2.3 Team-Namen und Farbcodierung

**Hardcoding im Preview-Pfad (Bestätigt):**

Datei: `packages/web/src/dev/pyramid-preview-main.ts:83`
```typescript
const TEAM_NAMES = ["Rot", "Blau", "Grün", "Gelb"]
```

- Keine i18n-Bindung im Preview-Hauptpfad
- Lokalisierte Namen in `packages/web/src/locales/{de,fr}/game.json` und `manager.json`
- French: `"blue": "Bleu"` in `packages/web/src/locales/fr/game.json:179,525` und `manager.json:1055`

---

### 2.4 Bleu-Team-Namen — BLOCKED-BY-OWNER

Code-Analyse zeigt:

1. **Preview-Pfad (pyramid-preview-main.ts):** `TEAM_NAMES` ist hartcodiert German (Blau) ✓ NICHT die Quelle
2. **Manager-Konfiguration:** Manager können in französischer Lokalisierung Team-Namen ändern; „Bleu" wäre eine vom Manager gewählte Bezeichnung
3. **Locale-String:** Übersetzung existiert, wird aber nur bei Live-Spielen mit französischer Locale geladen ✓ NICHT im Preview

**Audit-Maßnahme (WP-A3):**
- Reproduktionsversuch: (a) Preview mit Default-Flags laden, Team-Labels screenshotten — erwartet: alle DE; (b) falls nicht reproduzierbar: dokumentieren.
- **Status:** **OFFENE FRAGE — Owner-Repro nötig.**

---

## Kapitel 3: Messwerte und Priorisierte Fix-Liste

### 3.1 Erwartet aus Messwellen (WP-A1, A2, A3)

#### Garden (WP-A1 — codex)
- Fullscreen-Messwerte: 1600×900, 1920×1080, 2560×1080
- Animationsdichte: Frame-Diff-Serie (≥4 Frames)
- Pageerror-Status
- Motiv-Crops: 2× Pflanzenfigur
- Severity-Tags (P1/P2/P3)

#### Tiefsea (WP-A2 — grok)
- Fullscreen-Messwerte
- Animationsdichte: neue Messreihe vs. Garden-Referenz
- Pageerror-Status
- Motiv-Crop: 1× Fisch-Spielfigur
- Severity-Tags

#### Pyramid (WP-A3 — cursor)
- Fullscreen-Messwerte
- Animationsdichte: neue Messreihe
- Pageerror-Status
- Motiv-Crop: 1× Kletterfigur + R20-Zusatz
- **Team-Namen-Check:** Bleu-Reproduktion (BLOCKED-BY-OWNER wenn erfolglos)
- Severity-Tags

---

### 3.2 Priorisierte Fix-Liste (Platzhalter — wird aus WP-A1/A2/A3 gefüllt)

#### P1 (Bricht Owner-Kriterium hart)
```
[WP-A1/A2/A3-Findings eintragen]
```

#### P2 (Sichtbar, aber nicht blockierend)
```
[WP-A1/A2/A3-Findings eintragen]
```

#### P3 (Politur)
```
[WP-A1/A2/A3-Findings eintragen]
```

---

## Kapitel 4: Validierungs-Gates

### 4.1 Code-seitig

✅ **TypeScript-Kompilierung:**
```bash
cd packages/web && tsc --noEmit -p . --incremental false
```

✅ **Keine Testdateien betroffen — Vitest entfällt.**

---

### 4.2 Messwelle-Anforderungen (R36)

- Pixi-Baum-Dump als Primärbeleg
- Seeding-Fenster ≥16 s dokumentieren
- Kontrollierte Störer (Banner/Vögel) identisch halten
- Frame-Diff-Zahlen mit Methode vollständig dokumentieren
- Byte-identische Bilder beweisen nichts gerendert

---

### 4.3 Design-Governance

Nach Motiv-Crops:
- Kontrast-Messung
- Farbcodierung vs. Team-Palette prüfen
- Label-Schriftarten verifizieren

---

## Kapitel 5: Bekannte Einschränkungen

### 5.1 Rendering-Performance auf Live-Spielmaschinen
Messungen im Preview-Modus. Echte Spielrunden können andere Lasten zeigen. **Status:** Offene Frage.

### 5.2 Garbage-Collection und Speicher-Metriken
GC-Diagnosen brauchen echten Spiellauf. **Status:** Offene Frage.

### 5.3 Bleu-Team-Namen-Herkunft
Quelle ungeklärt. WP-A3 versucht Reproduktion; falls erfolglos, **BLOCKED-BY-OWNER.**

---

## Kapitel 6: Zusammenfassung und nächste Schritte

### Status
- **Audit-Methodologie:** ✅ Definiert (EARS-basiert, R36-konform)
- **Code-Analyse:** ✅ Durchgeführt (Strukturen, Asymmetrien, Hardcoding)
- **Messwellen (A1/A2/A3):** ⏳ Parallel, Ergebnisse folgen
- **Synthese (B):** ⏳ Nach A1–A3

### Abhängigkeiten
1. WP-A1 + WP-A2 + WP-A3 müssen vollständig sein
2. WP-A3 versucht Bleu-Reproduktion; BLOCKED-BY-OWNER falls erfolglos
3. Alle Findings in `docs/assets/pol-audit/<szene>/findings.md` sammeln
4. WP-B synthesiert in Fix-Liste

### Owner-Freigabe-Gate
Die finale P1/P2/P3-Priorisierung ist ein Vorschlag. **Owner-Freigabe erforderlich** vor Code-Fix-WPs.

---

WP-REPORT: DONE — Audit-Rahmen definiert, Code-Analyse komplett, Struktur-Asymmetrien (R113) dokumentiert, Bleu-Team-Namen als BLOCKED-BY-OWNER vermerkt.
