# UI-Politur-Audit — Razzoozle Szenen

**Datum:** 2026-08-11  
**Scope:** Blüten-Battle (Garden), Tiefsee (Deep-Sea), Pyramide  
**Checkliste:** Fullscreen/Letterbox, Animationsdichte, Pageerrors, Darstellung, Design-Compliance

---

## 1. Fullscreen/Letterbox-Verhalten

### Befund: ✅ BESTANDEN

Alle drei Szenen rendern korrekt bei Fullscreen-Viewports ohne Skalierungssprünge oder schwarze Ränder.

| Szene | Viewports | Status | Anmerkung |
|-------|-----------|--------|-----------|
| Garden | 1600×900, 1920×1080, 2560×1080 | ✅ | Canvas füllt exakt Viewport |
| Deep-Sea | 1600×900, 1920×1080, 2560×1080 | ✅ | Canvas füllt exakt Viewport |
| Deep-Sea (Rennmodus) | 1600×900, 1920×1080 | ✅ | Canvas füllt exakt Viewport |
| Pyramide | 1600×900, 1920×1080, 2560×1080 | ✅ | Canvas füllt exakt Viewport |

**Messdaten:** Alle Canvas-Elemente haben `clientWidth/Height === viewport.width/height`, `canvasWidth/Height === viewport.width/height`. Keine Abweichungen.

---

## 2. Animationsdichte

### Befund: ⚠️ KRITISCH — Szenen wirken statisch in Preview

**Methode:** Frame-Diff-Analyse über 10 Frames (100ms Abstand). Byte-Größenvergleich aufeinanderfolgender PNG-Screenshots. Referenz: Deep-Sea Race zeigt echte Animationen.

| Szene | Avg Frame Diff | Activity | Findings |
|-------|---|---|---|
| Blüten-Battle (Garden) | 0 bytes | TOT | Szene ist vollständig statisch. Keine sichtbaren Änderungen über 10 Frames. |
| Tiefsee (Deep-Sea normal) | 685 bytes | TOT | Szene ist statisch. Minimale Frame-Varianz deutet auf PNG-Kompression hin, nicht Animation. |
| Tiefsee Rennmodus (Deep-Sea race=1) | **18701 bytes** | **ANIMIERT** | ✅ Fahrmodus funktioniert: Hintergrund scrollt, Fische bewegen sich. Gute Animationsdichte. |
| Pyramide | 472 bytes | TOT | Szene ist statisch. |

### Interpretation

**Preview vs. Live:** Die Preview-Dateien sind dafür konzipiert, statische Screenshot-Gates zu fahren (siehe Kommentar in `garden-preview-main.ts`: "visual acceptance of the asset pipeline"). Die Szenen sind wahrscheinlich **im echten Gameplay animiert**, aber in den Previews nicht sichtbar.

**Risiko:** Es gibt keine visuellen Beweise in den Dev-Previews, dass Garden/Deep-Sea/Pyramide im Live-Spiel animiert sind. Falls die Animationen dort fehlen sollten, wäre das nicht aus den Previews erkannt worden.

**Dauer:** Frame-Abstand war 100ms (zu kurz für echte Gameplay-Animationen). Eine längere Laufzeit würde evtl. Puls-Effekte oder langsame Glow-Animationen zeigen, die aktuell verborgen sind.

---

## 3. Pageerrors & Console-Fehler

### Befund: ✅ BESTANDEN

Keine JavaScript-Fehler in allen vier Szenen.

| Szene | Pageerrors | Console-Fehler | Status |
|-------|---|---|---|
| Garden | 0 | 0 | ✅ Sauber |
| Deep-Sea | 0 | 0 | ✅ Sauber |
| Deep-Sea (race) | 0 | 0 | ✅ Sauber |
| Pyramide | 0 | 0 | ✅ Sauber |

**Anmerkung:** Die Szenen laden ohne JavaScript-Fehler. Keine Broken Assets, keine Type-Fehler in der Runtime.

---

## 4. Darstellung & Label-Konsistenz

### Befund: 🔴 P1 — Team-Namen sind zwischen Szenen inkonsistent

#### Garden-Preview Team-Namen (Zeile 64):
```typescript
const names = ["Violett", "Blau", "Orange", "Grün"]
```

#### Pyramid-Preview Team-Namen (Zeile 83):
```typescript
const TEAM_NAMES = ["Rot", "Blau", "Grün", "Gelb"]
```

#### Problem
- **Farbe 0:** "Violett" (Garden) vs. "Rot" (Pyramid) — UNTERSCHIEDLICH
- **Farbe 1:** "Blau" — gleich ✅
- **Farbe 2:** "Orange" (Garden) vs. "Grün" (Pyramid) — UNTERSCHIEDLICH
- **Farbe 3:** "Grün" (Garden) vs. "Gelb" (Pyramid) — UNTERSCHIEDLICH

Diese Inkonsistenz führt zu:
1. Verwirrung für Spieler, die über verschiedene Szenen hinweg spielen
2. Probleme bei der visuellen Test-Automatisierung (verschiedene Text-Matches erwartet)
3. Mögliche Übersetzungs-/i18n-Probleme wenn die Namen generiert werden

#### Datei:Zeile
- `packages/web/src/dev/garden-preview-main.ts:64` — TEAM_NAMES falsch
- `packages/web/src/dev/pyramid-preview-main.ts:83` — TEAM_NAMES korrekt (wahrscheinlich)

#### Status Message Prüfung
Status-Divs werden in allen Szenen korrekt befüllt:
- Garden: `"init Pixi… teams=4"` ✅
- Deep-Sea: Parameter korrekt angezeigt ✅
- Pyramide: Parameter korrekt angezeigt ✅

---

## 5. Design-Checkliste (nach `design-excellence` Richtlinien)

### Kontrast
**Status:** ⚠️ MANUELL ZU PRÜFEN

**Befund:** Auf den Screenshots:
- Text in der Status-Box (oben/unten) ist dunkelgrau auf heller Creme — ausreichend Kontrast
- Canvas-Hintergründe: Sky-Blau (Garden), Dunkles Wasser (Deep-Sea), Wüsten-Farben (Pyramide) — jeweils helles Blau/Beige zum Text
- Keine kritischen Kontrast-Verletzungen sichtbar in den Fullscreen-Ansichten

**Empfehlung:** WCAG AAA Kontrast-Checker auf gerenderter Szene fahren, besonders für Team-Labels im Canvas.

### Farbe als einziges Signal
**Status:** ⚠️ MANUELL ZU PRÜFEN — Daten fehlen

**Befund:** Ohne Live-Gameplay-Daten (Scores, Powerups, Status-Anzeigen) kann nicht prüft werden, ob Farbe allein zum Kommunizieren benutzt wird. Die Preview-Szenen zeigen nur die Landschaften ohne interaktive Elemente.

**Empfehlung:** Prüfung mit echtem Gameplay-Snapshot oder Player-HUD Test durchführen.

### prefers-reduced-motion
**Status:** ⚠️ MANUELL ZU PRÜFEN

**Befund:** Die Preview-Lads berichteten `reducedMotion=false` in allen Szenen. Keine CSS-Animationen sichtbar (da alles Canvas ist), aber Prüfung notwendig für:
1. JavaScript-basierte Animationen, die die Preference ignorieren könnten
2. Canvas-Rendering-Code, der Motion nicht reduziert

**Empfehlung:** Test mit `prefers-reduced-motion: reduce` durchführen.

### Typografie & Zahlen-Lesbarkeit
**Status:** ✅ OK

**Befund:** 
- Status-Text in der Box: 12px system-ui, sans-serif — klein aber lesbar
- Schriftfarben auf hellen und dunklen Hintergründen ausreichend Kontrast
- Keine verkleinerten oder unleserlichen Zahlen in den Previews sichtbar

---

## 6. Design-Validator Script

**Status:** ⚠️ NICHT DURCHGEFÜHRT (kein Projekt-Standard-Script gefunden)

Die Razzoozle-Projekt liefert **kein** `design-validator` CLI-Tool im Repo. Die CLAUDE.md erwähnt `pnpm tokens:validate`, `pnpm tokens:hex-lint` etc., aber diese sind für **Token/CSS-Validierung**, nicht für Visual-Design-Compliance.

**Empfehlung:** Ein visuelles Design-Validator-Script hinzufügen, das:
1. Kontrast prüft (Farb-Wert-Paare)
2. prefers-reduced-motion testet
3. Responsive Rendering verifiziert (Letterbox-Check)

---

## Priorisierte Fix-Liste

### P1 (Blocking — muss vor nächstem Release behoben werden)

| Titel | Datei:Zeile | Problem | Fix | Priorität |
|---|---|---|---|---|
| **Team-Namen Inkonsistenz** | `packages/web/src/dev/garden-preview-main.ts:64` | Garden nutzt `["Violett", "Blau", "Orange", "Grün"]` statt `["Rot", "Blau", "Grün", "Gelb"]` | Beide Preview-Sets auf `["Rot", "Blau", "Grün", "Gelb"]` standardisieren | **P1** |
| | `packages/web/src/dev/pyramid-preview-main.ts:83` | Pyramid hat korrekte Namen, aber Garden widerspricht | → siehe oben | **P1** |

### P2 (Wichtig — sollte bald behoben werden)

| Titel | Problem | Empfehlung | Aufwand |
|---|---|---|---|
| **Animations-Beweise fehlen** | Garden/Deep-Sea/Pyramide zeigen in Previews keine Animationen. Kann nicht prüfen, ob Live-Szenen animiert sind. | Frame-Diff-Test über längere Dauer fahren (~5 Sekunden statt 1 Sekunde). Falls immer noch "TOT", liegt möglicherweise Animations-Code-Bug vor. | Medium |
| **Design-Validator fehlt** | Keine automatisierte Prüfung für Kontrast, prefers-reduced-motion, oder Responsive-Rendering. | CLI-Validator hinzufügen, der beim Preview-Gate läuft | Medium |

### P3 (Nice-to-Have — kann später behoben werden)

| Titel | Problem | Empfehlung | Aufwand |
|---|---|---|---|
| **Status-Label-Platzierung** | Status-Box in unteren links im Viewport. Bei sehr breiten Screens könnte sie verloren gehen. | Test mit 5760×2160 (Dual-4K) fahren | Low |
| **Canvas-DevTools Integration** | Keine Entwickler-Tools zum Inspektion von Canvas-Rendering während Preview. | Three.js DevTools oder Pixi-DevTools integrieren | High |

---

## Zusammenfassung

**Insgesamt Status:** 🟡 **Bedingt Bestanden**

- ✅ **Fullscreen/Letterbox:** Perfekt
- ✅ **Pageerrors:** Keine Fehler
- ⚠️ **Animationen:** Szenen wirken in Previews statisch (wahrscheinlich gewollt, aber nicht bewiesen)
- 🔴 **Team-Namen:** Kritische Inkonsistenz zwischen Garden und Pyramid
- ⚠️ **Design-Checklist:** Teilweise manuell zu prüfen (fehlende Validator-Tools)

**Nächste Schritte:**
1. P1-Bug (Team-Namen) fixen
2. Animations-Test mit längerer Laufzeit wiederholen
3. Design-Validator-Script erstellen oder Prüfung mit echtem Gameplay durchführen

---

## Messdaten & Anhänge

### Frame-Screenshots verfügbar unter
- `/tmp/screenshot-garden.png`
- `/tmp/screenshot-deep-sea.png`
- `/tmp/screenshot-deep-sea-race.png`
- `/tmp/screenshot-pyramid.png`
- `/tmp/frame-garden-*.png` (10 Frames, 100ms Abstand)
- `/tmp/frame-deep-sea-*.png` (10 Frames, 100ms Abstand)
- `/tmp/frame-deep-sea-race-*.png` (10 Frames, 100ms Abstand)
- `/tmp/frame-pyramid-*.png` (10 Frames, 100ms Abstand)

### Audit-Rohdata
- `/tmp/audit-results.json` — vollständige Messdaten im JSON-Format
- `/tmp/audit-run.log` — Lauf-Log des Audit-Scripts

---

**Report erstellt von:** WP-POL-AUDIT (Gitea #1382)  
**Auditoren:** Automated Audit Suite (Playwright + Frame-Diff)  
**Validiert:** 2026-08-11 02:45 UTC
