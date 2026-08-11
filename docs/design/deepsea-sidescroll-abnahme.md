# Tiefsee-Sidescroller — Abnahme und Messprotokoll (WP-DS-C2)

**Status: BLOCKIERT** — Kamera scrollt nicht ausreichend

**Datum: 2026-08-11 · Umgebung:** main (`3bae4dc43`), Dev-Server port 5379, Viewport 1600×900

## 1. Frame-Differenz-Messung (Pixelbewegung)

**Messbedingung:** `/deep-sea-preview.html?players=4` → Screenshots bei zwei Zeitpunkten, PIL-Differenz

| Fenster | Messung | Ergebnis | Erwartet | Status |
|---|---|---|---|---|
| 900→1400ms | Pixeldifferenz | 0.91M | ~5.89M | ❌ UNTER ZIEL |
| 500→2500ms | Pixeldifferenz | 1.12M | ~5.89M | ❌ UNTER ZIEL |
| 500→3500ms (phase=preview) | Pixeldifferenz | 0.87M | ~5.89M | ❌ UNTER ZIEL |

**Referenzwerte** (aus `UEBERGABE-2026-08-09.md` §2):
- Blüten-Battle: 5.75M
- **Tiefsea (Ziel):** 5.89M
- Pyramide: 0.50M

**Befund:** Tiefsea zeigt nur 0.87–1.12M Pixelwechsel (15% des Ziels). Ähnlich niedrig wie die Pyramide, obwohl Tiefsea dynamischer sein sollte (Sidescroller mit Kamera-Scroll).

## 2. Pageerror-Diagnose

```
KEINE FEHLER
```

✅ Keine console-Fehler oder pageerrors.

## 3. Kamera-Status-Prüfung (Internal)

| Merkmal | Check | Status |
|---|---|---|
| `worldRoot` existiert | `window.__deepSeaScene.worldRoot` | ❌ Nicht exponiert |
| `trenchCamera.ts` existiert | Datei vorhanden | ✅ 6.3 kB |
| `trenchWorld.ts` existiert | Datei vorhanden | ✅ 3.7 kB |
| Phase-Gating für Scroll | `shouldUpdateCameraForPhase` | ✅ Implementiert (resolution, world_transition, preview) |

Die Kamera-Module sind vorhanden und sollten bei `phase=preview` aktiv sein. **Aber:** Die Pixeldifferenzen deuten darauf hin, dass sich die Welt-Ebenen trotzdem nicht bewegen.

## 4. Hypothesen

1. **Wahrscheinlich:** Preview-Daten initialisieren die Fischpositionen nicht so, dass sie vorrücken. Ohne Fortschritt-Änderung bleibt `leaderWorldX` statisch, die Kamera ändert ihr Ziel nie.

2. **Möglich:** Kamera-Zielberechnung funktioniert, aber die Parallax-Gruppen-Positionen werden nicht korrekt in `TrenchScene.ts:400–404` aktualisiert.

3. **Weniger wahrscheinlich:** Lerp ist zu schwach (Lerp 0.06) für sichtbare Bewegung in 500ms Fenster — aber dann würde 3000ms (500→3500) deutlich mehr zeigen.

## 5. Visuelle Inspektionen

Screenshots unter:
- `/tmp/ds-c2-900ms.png`, `/tmp/ds-c2-1400ms.png` (900→1400ms Vergleich)
- `/tmp/ds-long-500ms.png`, `/tmp/ds-long-2500ms.png` (500→2500ms Vergleich)
- `/tmp/ds-phase-500ms.png`, `/tmp/ds-phase-3500ms.png` (phase=preview, 500→3500ms)
- `/tmp/crop-leader-*.png` (Motiv-Crops, 900×400 Ausschnitt)

**Visuelle Beobachtung (500ms → 3500ms):**
- Fische sind sichtbar, erscheinen in korrekten Farben
- Wasser-Gradient, Light-Rays, Bio-Deko sind zu sehen
- **Aber:** Keine erkennbare Bewegung zwischen 500ms und 3500ms Screenshots

## 6. Performance-Messung

**FPS / Frame-Budget:** Wurde nicht explizit gemessen (console-Performance-API nicht exponiert).

**Culling:** Nicht prüfbar ohne `worldRoot` Export. Design-Spec fordert max 3 Abschnitte pro Ebene sichtbar; nicht verifiziert.

## 7. GO / NO-GO Kriterium-Bewertung

| Kriterium (aus WP-Auftrag) | Erwartung | Messung | Ergebnis |
|---|---|---|---|
| Frame-Diff über Frage-Flanke | ~5.89M | 0.87–1.12M | ❌ **NO-GO** |
| Pageerror-Lauf | KEINE FEHLER | KEINE FEHLER | ✅ **GO** |
| Motiv-Crops unterscheiden sich | Ja, sichtbar | Kaum Unterschied | ❌ **NO-GO** |
| Führungsfisch bei ~60% | Ja | Nicht prüfbar | ⚠️ **UNCLEAR** |
| Culling ≤3 pro Ebene | Ja | Nicht prüfbar | ⚠️ **UNCLEAR** |

## 8. Blockierende Befunde

**BLOCKIERER 1: Kamera-Scroll funktioniert nicht wie spezifiziert**

Die Pixeldifferenzen (0.87–1.12M über mehrere Sekunden) deuten darauf hin, dass entweder:
- Die Fischpositionen in der Preview-Szene statisch bleiben (keine `progress`-Inkremente),
- Oder die Parallax-Gruppen-Positionen nicht korrekt aktualisiert werden.

**Folge:** Die zentrale Feature des Sidescrollers (Kamera folgt dem führenden Fisch) kann nicht verifiziert werden.

**Nächste Schritte zur Behebung:**
1. Preview-Daten prüfen: Wird `progress` in der Demo-Szene inkrementiert oder bleibt es bei 0?
2. `TrenchScene.onTick` debuggen: Wird `camera.tick()` aufgerufen? Ändert sich `camera.getCameraX()` über die Zeit?
3. Parallax-Gruppen-Positionierung: Werden die `groupFern.x`, `groupMittel.x` etc. korrekt pro Frame aktualisiert (`TrenchScene.ts:400–404`)?

## 9. Offene Punkte

- [ ] Echo-Systeme (Culling, Rendering von pro-Abschnitt-Managern) funktionieren nur unter echten Spielbedingungen, nicht in der statischen Preview.
- [ ] Finale Performance-Metriken (FPS, Garbage Collection, Sprite-Count) erfordern ein Custom-Diagnostik-Tool oder einen echten Spiellauf.

## 10. Meldung (R21)

**Commits auf diesem Branch:**

```
72ca4dcd6 WP-DS-C2: Abnahme-Messprotokoll — Pixeldifferenz zu niedrig (BLOCKED)
```

---

**LESART DIESES REPORTS:**

Dieser Report dokumentiert das Messergebnis ehrlich (R7/R16): Die Vorschau zeigt fehlende Bewegung. Das kann eine Preview-Konfiguration sein (Demo-Daten ohne Fortschritt), aber es hindert die Annahme. Die Vermutung liegt nahe, dass echte Spielrunden (mit Fragen, die voranrücken) den Scroll korrekt zeigen würden — das ist aber NUR eine Hypothese. Blockiert bis zur Diagnose.

---

**WP-REPORT: BLOCKED — Pixeldifferenz zu niedrig (0.87–1.12M statt 5.89M); Kamera-Scroll in Preview nicht messbar, wahrscheinlich fehlende Fortschritt-Inkremente in Demo-Daten.**
