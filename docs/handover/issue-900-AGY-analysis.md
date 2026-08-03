Analyse der Experience-Modi (Master-Issue #900) basierend auf dem Vorgänger-Subsystem (Flower Battle) ist abgeschlossen und unter [`/tmp/issue-900-AGY-analysis.md`](file:///tmp/issue-900-AGY-analysis.md) gespeichert.

### Haupterkenntnisse:
1. **Wiederverwendbarkeit:** Die Flower-Battle-Infrastruktur bietet saubere mathematische Hilfsmodule (`seededRandom.ts`, `GardenWindController.ts`), Preset-Animations-Systeme (`presets.ts`) und Tooling-Compliance. Die PixiJS-Canvas-Rendering-Ebene muss jedoch gemäß SDD durch **SVG-only Kompositionen + `motion`** ersetzt werden.
2. **WP-Status:** Sämtliche Server-, State- und Contract-WPs (W0–W2) sind unberührt. Das Vorgänger-Subsystem unterstützt primär spätere Präsentations- und HUD-Work-Packages in Wave W3 (WP-EXP-12, 14, 17, 18, 21, 22).
3. **Engine-Readiness:** Hohe Barrieren bestehen beim DTO-Split (Display leakt Fragetexte) und beim Shared Phasen-Envelope / Reconnect-Replay (beide derzeit Score 0/5).
4. **Priorisierte Empfehlungen:** Pure-Math-Logik in `@razzoozle/experience-math` entkoppeln, Flower-Battle-Criticals (Bezier-Teleport & Texture-Leaks) vor Wiederverwendung beheben, sowie Preflight (WP-EXP-01) durch Prüfung an `status_emit.rs` und Sichtung des `.claude/worktrees/wp-469-confidence-impl` absichern.
Die Analyse für Master-Issue #900 liegt vollständig vor in [`/tmp/issue-900-AGY-analysis.md`](file:///tmp/issue-900-AGY-analysis.md).
ter (Update-Loop, Target-Pools) wiederverwendbar; PixiJS-Objekte (`Container`, `Sprite`) nach SDD verboten. |
| Pixi.Layer-Hierarchie | `rendering/gardenLayers.ts`, `GardenScene.ts` | **Nein** | Verstoß gegen SDD-Leitplanke "SVG + motion, KEIN PixiJS/Canvas-Engine" für Presenter-Welten. |
| Reveal & Motion Presets | `features/game/animation/presets.ts` | **Ja** | Framer-motion `useReveal()` ist theme-aware, reduced-motion-sicher und sofort in SVG Presenter-HUD nutzbar. |
| Sound Slots Infrastructure | `packages/common/src/constants.ts` | **Ja** | `SOUND_SLOTS`/`SOUND_DEFAULTS` Muster erlaubt nahtlose Erweiterung um Experience-Audio (WP-EXP-17). |
| Token & Scaffolding Pipeline | `AGENTS.md`, `index.css` | **Ja** | 100% Token-Compliance & Component Generators (`pnpm g:display`) sichern sauberen Codebase-Standard. |
| Reduced Motion Logic | `GardenAtmosphereController.ts:278` | **Teilweise** | Logic-Pattern vorhanden; muss in SVG-Komponenten konsequent angewendet werden (Behebung Bug C3 aus Review). |

## 3. B: 25 Work-Packages – Status aus Vorgänger-Perspektive

| WP | Name | Modus | Wave | Status Vorgänger | Begründung |
|---|---|---|---|---|---|
| **WP-EXP-01** | Preflight: Display-Phasen & Reconnect | gemeinsam | W0 | Offen | Vorgänger war rein monolithisch, Socket-Orchestrierung unberührt. |
| **WP-EXP-02** | Phasen-Envelope-Contract | gemeinsam | W0 | Offen | Event-Envelopes existierten im Vorgänger nicht. |
| **WP-EXP-03** | Display-DTO-Split | gemeinsam | W0/W1 | Offen | Presenter erhielt vollen `game:status` Payload. |
| **WP-EXP-04** | Team-Antwort-Aggregationsfundament | pyramid | W1 | Offen | Team-Standings fehlen im Backend vollständig. |
| **WP-EXP-05** | Team-Confidence-Fortschrittsformel | pyramid | W1 | Offen | Confidence-Fortschritt im Vorgänger nicht vorhanden. |
| **WP-EXP-06** | SelectedModes-Erweiterung | gemeinsam | W0 | Offen | Reine Rust-Protocol & Socket-Erweiterung. |
| **WP-EXP-07** | QuestionStat live-Broadcast | gemeinsam | W0 | Offen | Base `QuestionStat` in `accum.rs` da, aber Broadcast fehlt. |
| **WP-EXP-08** | Welt-State-Fundament | gemeinsam | W1 | Offen | Backend-Snapshotting & Game-State unbehandelt. |
| **WP-EXP-09** | Lifecycle-Integration Pyramide | pyramid | W2 | Offen | Rust `run_lifecycle_from` Erweiterung notwendig. |
| **WP-EXP-10** | Reconnect/Late-Join Experience-Modi | gemeinsam | W2 | Offen | Kein Late-Join Target-State-Replay im Vorgänger. |
| **WP-EXP-11** | Tiefsee-Distanz-Engine | deep-sea | W2 | Offen | Formel & Gruppen-Aggregation neu zu bauen. |
| **WP-EXP-12** | Presenter-Weltanimation Tiefsee | deep-sea | W3 | Teilweise | Partikel-/Drift-Mathematik wiederverwendbar, SVG neu. |
| **WP-EXP-13** | Lifecycle-Integration Tiefsee | deep-sea | W2 | Offen | Fresssequenz/Retry-Phaseneinschub in Rust. |
| **WP-EXP-14** | Presenter-Weltanimation Pyramide | pyramid | W3 | Teilweise | Stufen-/Banner-Komposition profitiert von Layer-Pattern. |
| **WP-EXP-15** | Player-Kern-UI Pyramide | pyramid | W3 | Offen | Team-Antwort & Confidence Buttons neu. |
| **WP-EXP-16** | Player-Kern-UI Tiefsee | deep-sea | W3 | Offen | Fresssequenz/Konfetti Trigger neu. |
| **WP-EXP-17** | Sound-Slots & Asset-Manifest | gemeinsam | W3 | Teilweise | Etabliertes Pattern in `constants.ts` beschleunigt Setup. |
| **WP-EXP-18** | UI-Generator & Token-Erweiterung | gemeinsam | W3 | Teilweise | Generator-Infrastruktur (`pnpm g:*`) bereits vorhanden. |
| **WP-EXP-19** | Presenter-SVG-Assets | gemeinsam | W3 | Offen | Grafiken (Fisch, Pyramide) müssen als SVGs gebaut werden. |
| **WP-EXP-20** | Player-Map-Erweiterung | gemeinsam | W3 | Offen | Player-Reveal Anpassung für Aggregat-Typen. |
| **WP-EXP-21** | Presenter-HUD-Komponente | gemeinsam | W3 | Teilweise | React-HUD Überlagerung nutzt UI-Token & Preset-System. |
| **WP-EXP-22** | Reduced-Motion & A11y Pass | gemeinsam | W3 | Teilweise | Insights aus Review-Bug C3 (WindLines) direkt nutzbar. |
| **WP-EXP-23** | e2e-Suite Display-Content-Leak | gemeinsam | W3 | Offen | Negativ-Gate-Tests neu zu erstellen. |
| **WP-EXP-24** | Locale-Erweiterung | gemeinsam | W3 | Teilweise | Workflow `scripts/locale-sync.mjs` etabliert. |
| **WP-EXP-25** | Gesamt-Integrationswelle | gemeinsam | W4 | Offen | Abschließendes Regression-Gate. |

## 4. C: Engine-Readiness-Bewertung (Harte Zutrittsbarrieren)

1. **Display-Content-Leak (Score: 1/5)**
   * *Status:* Garden-Atmosphäre zeigte keine Fragen, aber klassische Presenter-Route sendet nach wie vor Fragetext & Antworten über `status_emit.rs` an alle Sockets.
2. **Server-Source-of-Truth für Zustände (Score: 2/5)**
   * *Status:* `QuestionStat` existiert in `rust/engine/src/state/accum.rs`, aber Zielzustands-Broadcasts & Zeitanker-Envelopes fehlen komplett.
3. **Klassische Spielmodi ohne Regression (Score: 5/5)**
   * *Status:* Vorgänger hat bestehende Modi nicht beeinflusst. Regression-Safety auf UI-Ebene gegeben.
4. **Shared Phasen-Envelope (Score: 0/5)**
   * *Status:* Im Flower-Battle-Code nicht vorhanden; ausschließlich lokaler Client-Tick. Massive Lücke.
5. **Reconnect ohne Replay (Score: 0/5)**
   * *Status:* Keinerlei Reconnect-Zustandsverwaltung im Vorgänger umgesetzt.
6. **Reduced-Motion-Pfad (Score: 3/5)**
   * *Status:* Grundsätzlicher `reducedMotion`-Check im Presenter etabliert, jedoch in Sub-Controllern (siehe Bug C3 WindLines) unvollständig. Für SVG-Presenter zwingend auditieren.

## 5. D: Empfehlungen

### D1. 3 Architektonische Verbesserungen am Flower-Battle-Code
1. **Entkopplung der Rechnungs-Mathematik von PixiJS:** Pure-Math-Logik (`seededRandom.ts`, `GardenWindController.ts`) in ein UI-agnostisches Helper-Modul `@razzoozle/experience-math` auslagern.
2. **Behebung der 4 Critical Bugs aus dem Flower-Battle Review:**
   - Bezier Teleportation (`GardenButterflyController.ts:603-613` -> $t$-Scaling korrigieren).
   - GPU Canvas Texture Leak (`GardenEggController.ts:188` -> explicit `texture.destroy()`).
   - ReducedMotion Violation in WindLines (`GardenWindLineController.ts:58` -> Prop-Gating).
   - Butterfly Cache Side-Effect (`ButterflyTypeBake.ts:542` -> Static Cache Isolation).
3. **Deklaratives SVG + Framer-Motion Driver Paradigm:** Ersetzen der Pixi Canvas Update-Loop durch deklarative React-SVG-Komponenten getrieben von `motion` Presets (`packages/web/src/features/game/animation/presets.ts`).

### D2. 3 Prioritäre Schritte vor Abschluss von WP-EXP-01 (Preflight)
1. **Verifikation des `manager:reconnect`-Verhaltens:** Prüfen, wie anonyme Sockets (Display/Satellite) ohne DB-Session (`ctx.require_user()`) in `rust/server/src/socket/lifecycle/mod.rs` bedient werden.
2. **Sichtung des Confidence-Worktrees:** Zweig `.claude/worktrees/wp-469-confidence-impl` analysieren, um Schema-Konflikte bei `ConfidenceSelector.tsx` und backend `eval.rs` mit WP-EXP-04/05 zu verhindern.
3. **Payload-Messung an `status_emit.rs`:** Genaue DTO-Feld-Analyse für `game:status` durchführen, um exaktes Interface-Deltas für WP-EXP-03 (Display-DTO-Split) zu definieren.

### D3. Aufwand-vs-Nutzen-Ratio der 25 WPs
- **Deutlich leichter durch Vorgänger:**
  - `WP-EXP-17` (Sound-Slots) & `WP-EXP-24` (Locales): Etablierte Registry-Muster und `locale-sync.mjs`.
  - `WP-EXP-18` (Scaffolding/Tokens) & `WP-EXP-22` (Reduced-Motion): Generatoren & Token-Linter existieren; A11y-Fallen sind bekannt.
- **Moderat beeinflusst:**
  - `WP-EXP-12` & `WP-EXP-14` (Presenter-Weltanimationen): Wind- & Partikel-Modelle erleichtern mathematische Fisch-/Stufen-Drift-Implementierung.
- **Unbeeinflusst (volle Backend-/Contract-Arbeit):**
  - `WP-EXP-01` bis `WP-EXP-11` (Contract, DTO-Split, Team-Aggregation, State & Snapshots) sowie `WP-EXP-23` (e2e Negativ-Gate).

## 6. Risiken (aus Vorgänger-Erfahrungen)

1. **Memory & Node-Leaks bei SVG-Recreation:** Ähnlich wie die Canvas-Texture-Leaks (C2) können unkontrolliert neu gerenderte SVG-Elemente bei langen Sessions den Browser-DOM überfluten.
2. **Kinematik-Sprünge bei Phasewechseln:** Wie beim Bezier-Teleportation-Bug (C1) führen nicht-geclampte Phase-Progress-Werte $t \ge 1$ bei Netzwerk-Delays zu visuellen Telements/Jitters.
3. **Stille Socket-Diskonnektierung bei fehlenden Rust-Handlern:** Client-Emits ohne registrierte Rust-Handler führen zu endlosen Spinnern ohne Fehlermeldung.
4. **Data-Loss durch fehlenden Snapshot-Bump:** Neue State-Felder (`TeamProgress`, `Distance`) ohne defensive `json!`-Restore-Zweige in `rust/server/src/state/snapshot.rs` verursachen Datenverlust bei Rust-Server-Restarts.
