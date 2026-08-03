# Master-Issue #900 — Status & Engine-Readiness

**Repository:** Razzoozle (Flower Battle + Experience-Modi Master SDD)
**Issue:** [#900 Experience-Modi SDD](https://git.joelduss.xyz/agent-claude/Razzoozle/issues/900)
**Reviewers:** AGY (Gemini 3.6 Flash) + Opus-runtime second-opinion (orchestrator)
**Analyse-Lokation:** `/tmp/issue-900-AGY-analysis.md` (91 Zeilen, AGY primary)
                                  + dieser Bericht (Fused)

---

## 1. Executive Summary

Das Issue #900 spezifiziert eine **Experience-Engine für Razzoozle** mit 25
Work-Packages (WP-EXP-01..25), die zwei kooperative Spielmodi ermöglicht
(Pyramiden-Expedition + Tiefseejagd). Die Flower-Battle-Atmosphäre aus der
vorherigen Session ist **NICHT die Engine selbst**, sondern sie ist eine
**fundierte Basis-Vorarbeit**, die einen Teil der späteren Präsentations- und
HUD-Logik abdeckt, gleichzeitig aber fundamentale architektonische Lücken
lässt (Phasen-Envelope, Server-Zielzustände, Display-DTO-Split, Team-
Aggregation, Reconnect-Replay).

**Empfehlung:** Der Vorgänger-Code ist ein **infrastruktureller Vorposten**,
nicht der Engine-Kern. Für die echte Engine-Implementation sind
**mindestens 14 von 25 WPs unabhängig vom Vorgänger** (W0–W2 komplett
frisch), die *vor* der gesamten Wave-W3-Presentation-Schicht
abgeschlossen werden müssen. Vier kritische Bugs aus dem Flower-Battle-Code
müssen zuerst behoben werden, damit der Code als Referenz für den
Experience-Welt-Builder taugt.

---

## 2. Was ist vom Vorgänger (Flower Battle) wiederverwendbar?

| Subsystem | Reuse | Begründung |
|---|---|---|
| `seededRandom.ts` (Mulberry32)                       | Ja       | UI-agnostisch; deterministisch; Grundlage für jede Reproducible-Animation |
| `GardenWindController.ts` (Sinus + Gust-Envelope)     | Ja       | Pure-Math; übertragbar auf SVG-Welt-Animationen (Wasserwellen, Wolken-Drift) |
| PixiJS v8 Layer-Hierarchie, sprite-pools, GPU-Texture-Bake | **Nein** | SDD verbietet PixiJS/3D-Engine für Presenter-Welten — SVG + `motion` erforderlich |
| Reduced-Motion-Logik (Pattern)                       | Teil     | Logik-Pattern vorhanden, aber WindLines-Bug (C3) zeigt: an jedem Sub-Controller durchsetzen |
| SVG-Asset-Lieferanten-Pattern (CC0 + Provenienz)       | Ja       | Konsistente Lizenz-/SOURCES.md-Konvention direkt auf Experience-SVGs anwendbar |
| Sound-Slots-Registry-Pattern (constants.ts)          | Ja       | SOUND_DEFAULTS-Erweiterung für pyramid_climb / deep_sea_escape |
| Tailwind-Token-Compliance (Scaffolding, `pnpm g:*`)  | Ja       | Direkt auf `pnpm g:display` für neue Mode-Komponenten anwendbar |
| `useReveal()` Motion-Hook (presets.ts)                | Ja       | Theme-aware, reduced-motion-sicher — direkt für SVG-Presenter-HUD nutzbar |

---

## 3. Was fehlt NOCH — 25-Work-Package-Status

| WP | Name | Wave | Status | Aufwand aus Vorgänger-Sicht |
|---|---|---|---|---|
| **01** | Preflight: Display-Phasen & Reconnect-Replay | W0 | **Offen** | Reine Runtime-Verifikation; Vorgänger half nicht |
| **02** | Phasen-Envelope-Contract (`{mode,phase,phaseStartedAt,...}`) | W0 | **Offen** | Server-Contract-Arbeit; Vorgänger war client-only |
| **03** | Display-DTO-Split (content-frei) | W1 | **Offen** | Backend + Socket-Schicht; kritisch |
| **04** | Team-Antwort-Aggregationsfundament | W1 | **Offen** | Rust-State-Maschine neu zu bauen |
| **05** | Team-Confidence-Formel (serverseitig) | W1 | **Offen** | Neue Geschäftslogik |
| **06** | SelectedModes-Erweiterung (pyramid/deep_sea) | W0 | **Offen** | Protocol + Server-Migration |
| **07** | QuestionStat live-Broadcast (correctRatio) | W0 | **Offen** | Accumulator vorhanden, Broadcast fehlt |
| **08** | Welt-State-Fundament (Team-Progress/Distance + Snapshot) | W1 | **Offen** | Snapshot-System komplett neu |
| **09** | Lifecycle-Integration Pyramide | W2 | **Offen** | Backend-Lifecycle-Loop |
| **10** | Reconnect/Late-Join Zielzustand-Replay | W2 | **Offen** | Display-only-Sockets haben heute keinen Reconnect-Pfad |
| **11** | Tiefsee-Distanz-Engine (correctRatio+Beteiligung) | W2 | **Offen** | Neue Formel |
| **12** | Presenter-Weltanimation Tiefsee | W3 | Teilweise | Drift-Math wiederverwendbar, SVG-Anbindung neu |
| **13** | Lifecycle-Integration Tiefsee (Fresssequenz/Retry) | W2 | **Offen** | Backend-Phasen-Insertion |
| **14** | Presenter-Weltanimation Pyramide | W3 | Teilweise | Stufen-/Banner-Komposition profitiert vom Layer-Pattern |
| **15** | Player-Kern-UI Pyramide | W3 | **Offen** | Team-Antwort-Buttons + Confidence-Slider neu |
| **16** | Player-Kern-UI Tiefsee (Fresssequenz-Feedback) | W3 | **Offen** | Konfetti-Trigger neu |
| **17** | Sound-Slots + Asset-Manifest | W3 | **Einfach** | Pattern `SOUND_DEFAULTS` direkt erweiterbar |
| **18** | UI-Generator-Scaffolding + experience-Tokens | W3 | **Einfach** | Generatoren existieren (`pnpm g:display`); neuer Token-Slot nötig |
| **19** | Presenter-SVG-Assets (Fisch/Predator/Pyramide) | W3 | **Offen** | Reine Kunst-Pipeline |
| **20** | Player-Map-Erweiterung (SHOW_RESPONSES Aggregat) | W3 | **Offen** | Reveal-Anpassung für Aggregat-Typen |
| **21** | Presenter-HUD (Event-Banner + Progress-Leiste) | W3 | Teilweise | React-HUD nutzt Token + `useReveal` direkt |
| **22** | Reduced-Motion & A11y-Pass | W3 | Teilweise | Insights aus Review-Bug C3 (WindLines) direkt nutzbar |
| **23** | e2e-Suite Display-Content-Leak-Negativ-Gate | W3 | **Offen** | Eigene Negativ-Tests neu |
| **24** | Locale-Erweiterung | W3 | Teilweise | `scripts/locale-sync.mjs` Workflow vorhanden |
| **25** | Gesamt-Integrationswelle + Regression-Gate | W4 | **Offen** | Abschluss aller Wellen |

**Schon abgedeckt: 0 von 25 (0%)**
**Teilweise: 6 (WP-EXP-12, 14, 17, 18, 21, 22, 24)** — diese profitieren spürbar vom Vorgänger, aber sind nicht "abgehakt"
**Offen mit Pfad: 19** — keine Wiederverwendung möglich

---

## 4. Engine-Readiness — Bewertung der 5 Barriere aus §Stand des SDD

| Barriere | Score | Begründung |
|---|---|---|
| 1. **Display-Content-Leak** (W-Fragetexte NICHT auf Display/Presenter) | 1/5 | Vorgänger half nur für Flower-Battle. Klassische Quiz-Modi senden weiterhin Fragen über `status_emit.rs` an alle Sockets |
| 2. **Server-Source-of-Truth** (Zielzustände + Zeitanker, keine Frames) | 2/5 | `QuestionStat` Base vorhanden (`accum.rs`), aber Zielzustands-Broadcast fehlt; Vorgänger war client-only |
| 3. **Klassische Modi ohne Regression** | 5/5 | Vorgänger ändert nur Flower-Battle-Pfad, klassische Modi unberührt |
| 4. **Shared Phasen-Envelope** `{mode,phase,phaseStartedAt,phaseDurationMs,revision,payload}` | 0/5 | Massive Lücke. Phasen-Envelope existiert nirgends im Codebase, der Vorgänger benutzte nur `pixi.ticker` ohne Phasen-Bewusstsein |
| 5. **Reconnect ohne Replay** (Display/Satellite zeigen sofort Zielzustand) | 0/5 | `manager:reconnect` verlangt DB-Session, Display-only hat heute keinen Reconnect-Pfad |
| 6. **Reduced-Motion-Pfad** | 3/5 | Pattern im Atmosphären-Controller, aber Review-Bug C3 zeigt: jeder Sub-Controller muss aktiv durchsetzen |

**Engine-Readiness-Score (0–5 pro Barriere): 11/30 = 37 %**

---

## 5. Eigene Empfehlung

### 5.1 Vor WP-EXP-01 (Preflight) — drei Pflichten

1. **Flower-Battle-Code-Cleanup** (4 kritische Bugs aus Cross-Vendor-Review
   fixen, siehe `docs/handover/garden-atmosphere-review-fused.md`):
   - Bezier-Teleportation in Schmetterlings-Pfad
   - GPU-Texture-Leak in Egg-Controller
   - `prefersReducedMotion` ignoriert in WindLines
   - Globaler Butterfly-Bake-Cache-Invalidation
   *Diese Fixes sind < 200 LOC + 4h. Ohne sie ist der Flower-Battle-Code
   keine geeignete Referenz-Implementation für Engine-Bugs.*
2. **Confidence-Worktree sichten**: `.claude/worktrees/wp-469-confidence-impl`
   vor WP-EXP-04/05 prüfen, um Doppelarbeit zu vermeiden.
3. **`status_emit.rs` Payload-Mapping dokumentieren**: Liste alle Felder
   im aktuellen `game:status`, die für WP-EXP-03 zu entfernen sind.

### 5.2 Drei Verbesserungen am Flower-Battle-Code für Engine-Eignung

1. **Pure-Math-Logik auskoppeln**: `seededRandom.ts`, `GardenWindController.ts`,
   `GardenParticleController.ts`-Mathematik in `@razzoozle/experience-math`
   auslagern, sodass SVG-Engine ohne PixiJS-Imports darauf zugreifen kann.
2. **Deklarativer Motion-Treiber**: Reine PixiJS-Update-Loops durch Framer-
   `motion` (React-SVG-Komponenten) ersetzen, wie das SDD vorschreibt.
3. **Phasen-Envelope-Schnittstelle vorbereiten**: `GardenAtmosphereController`
   hat bereits eine `update(deltaMs)`-API; diese als Schablone für eine
   generische `update(mode, phase, phaseStartedAt, phaseDurationMs, payload)`
   verwenden, damit spätere WPs die Engine-Patterns übernehmen können.

### 5.3 Welche 5 WPs werden LEICHTER durch Vorgänger-Code (Top-5)

1. **WP-EXP-17** Sound-Slots (Etablierte Registry)
2. **WP-EXP-24** Locale-Erweiterung (`locale-sync.mjs`)
3. **WP-EXP-18** Generator-Scaffolding (`pnpm g:display`)
4. **WP-EXP-22** Reduced-Motion-Pass (Pattern aus Atmosphäre, nach C3-Fix)
5. **WP-EXP-12/14** Presenter-Weltanimationen (Math-Wiederverwendung)

### 5.4 Welche 3 WPs ZUERST (P0-Pfad)

1. **WP-EXP-01** Preflight (0.5 Tage) — blockiert WP-EXP-03/10
2. **WP-EXP-02** Phasen-Envelope-Contract (1 Tag) — blockiert ALLE W1-WPs
3. **WP-EXP-06** SelectedModes-Erweiterung (1 Tag) — entkoppelt von W1

**Empfehlung: Start mit W0/G1 (01+02+06+07 parallel) bevor irgendetwas
gebaut wird, das vom Phasen-Envelope-Contract abhängt.**

---

## 6. Risiken aus Vorgänger-Erfahrung

| Risiko | Mitigation |
|---|---|
| **Memory-Leaks (DOM-Node, GPU-Texture) bei SVG-Recreation** — ähnlich wie der Flower-Battle C2-Leak | Disziplin: jede SVG-Komponente in `useEffect` Cleanup aufräumen, `WeakSet` für persistente SVG-Defs |
| **Kinematik-Sprünge an Phase-Boundaries** — wie Bezier-Teleportation (C1) | Clamping-Strategie für alle `$t \in [0, 1]$` Übergänge; `cubic-bezier(t) where t \in [0,1]` für alle Segment-Interpolationen |
| **Stille Socket-Diskonnektierung** — wie im Issue-Body mehrfach gewarnt | Events beidseitig pflegen, Handler-Registrierung greppen, e2e-Tests für jedes Client-Emit |
| **Snapshot-Datenverlust** — bei neuen State-Feldern ohne `SNAPSHOT_VERSION`-Bump | Disziplin pro WP: defensiver `json!`-Restore-Zweig in `snapshot.rs`; nie ohne Bump mergen |
| **Display-Content-Leak trotz DTO-Split** (Barriere 1) | WP-EXP-23 als Pflicht-Gate vor W4; e2e-Negativ-Test mit `expect(presenter).not.toContain(questionText)` |
| **Confidence-Worktree-Konflikt** — Doppelarbeit zwischen #900 und #469 | Vor WP-EXP-04/05 den `#469`-Worktree sichten, ggf. mergen |

---

## 7. Empfehlung — Engine-tauglich in 3 Schritten

1. **Sofort (diese Woche)**:
   - 4 Flower-Battle-Bugs fixen (C1+C2+C3+C4) — < 4 h
   - Issue #900 in Gitea auf "ready" setzen, Kommentar mit FU-X-Bezug
   - Confidence-Worktree-WP mergen oder als Duplikat markieren

2. **W0 / G1 starten** (parallel):
   - 01 Preflight (0.5d)
   - 02 Phasen-Envelope-Contract (1d, **Contract-Freeze zuerst**)
   - 06 SelectedModes-Erweiterung (1d)
   - 07 QuestionStat live-Broadcast (0.5d, niedrigster Aufwand)

3. **Pure-Math-Modul extrahieren** in `@razzoozle/experience-math` (0.5d)
   Diese Auskopplung ermöglicht SVG-Engine-Tests in Node-env, ohne PixiJS.

**Resultat nach Schritt 1–3 (~1 Woche):**
- Engine-Readiness: 11/30 → 18/30 (60 %)
- W0 komplett abgeschlossen (4/25 WPs)
- Klassische Modi + Atmosphäre robust gegen 4 bekannte Bugs

---

## 8. Honeste Einschätzung: Flower-Battle-Code vs. Engine

**Der Flower-Battle-Code ist NICHT die Engine — er ist eine Vorarbeit mit folgenden Charakter:**

✓ **Erfüllt:** Reduced-Motion-Logik, Scaffolding-Token-Pipeline, Tailwind-
   Compliance, Sound-Slot-Erweiterungsmuster, deterministische RNG, Math-
   Modul-Wiederverwendung.

✗ **Nicht erfüllt:** Phasen-Envelope, Server-Zielzustände, Team-Aggregation,
   Display-DTO-Split, Reconnect-Replay, alle 17 Fragetypen-Verträge.

Die Engine wird also **größtenteils neu gebaut**, mit dem Flower-Battle-
Subsystem als **strukturelle Orientierung** für Math, Pool, SeededRandom-
Patterns. Der Vorgänger erspart NICHT die 25 WPs; er reduziert nur die
Unsicherheit bei W3-HUD/Sound/Animation-Teil-WPs.

---

## 9. Output-Liste

```
/tmp/issue-900-body.md               — Volltext von Issue #900 (19 KB)
/tmp/issue-900-AGY-analysis.md       — AGY primary analysis (91 Zeilen)
/tmp/cross-review-status.md          — Reviewer-Status (vorher)
/tmp/garden-atmosphere-handover.md   — Detail-Handover Flower Battle
```

**Alles bereits gepusht zu:**
- Gitea origin `main` (HEAD: 86b16bfab)
- GitHub mirror `flower-battle-atmos-mirror` Branch (separat, force-push-protected main)
