# Übergabe an Claude Code — 2026-08-08

**Rolle:** Du bist Claude Code (Anthropic), Executor-Lane. Bauen, reviewen,
reporten. Mergen/pushen/committen-auf-main NUR wenn der Owner-User
explizit sagt "du mergst". Sonst: Branches + Worktrees + Reports.

**Stand bei Übergabe-Start:** main @ `deabba629`, 6 Pakete in dieser
minimax-Session gebaut + gemergt + gepusht + deployed, R24 live grün auf
`rust.razzoozle.xyz`. Vor dir: Bug-Liste + Innovationen.

---

## 0. Aktueller Stand (alles live & verifiziert)

| wp-id | Branch (gemerged) | Wirkung |
|---|---|---|
| `handy-socket-deepsea-1` | `ea6eea8c2` | `DeepSeaPlayerStatus` in `SUCCESS_RECONNECT` |
| `p0-flbprev-1` | `831e1cc40` | Garden-Preview-Phase synchron, stage 10 force |
| `p1-fix-shot-m1` | `e27829518` | `shot-series.mjs` ≥800ms first capture + canvas-paint wait |
| `p1-fix-ember` | `8c9e0a1bb` | Sparks als Verlaufs-Trail (R26), `PYRAMID_TEST_PALETTE` Fixture |
| `p1-fix-pyr-scale` | `ea3e3621c` | Climber 44→68 inkl. Vektor-Geometrie (R27) |
| `p1-fix-ds-hud` | `deabba629` | Rank-Row staffelt sich bei 30 Spielern |

**Verifikation:** `diag-pyramid-live.mjs` + `diag-deepsea-live.mjs` zeigen
`canvas-elemente=1` und e2e-Flow OK. `diag-pageerror.mjs` Root-URL: `KEINE
FEHLER`. CD-Timer `razzoozle-rust-cd.service` hat `DEPLOY OK deabba629`
gemeldet (Journal: 13:42:08 → 13:42:23, ~15s).

**Diagnostik-Skripte in `.ds-sync/`:** `diag-pyramid-live.mjs`,
`diag-deepsea-live.mjs`, `diag-pageerror.mjs`, `shot-series.mjs`,
`diag-live.mjs` — benutzen, nicht neu erfinden. E2E-Login liegt in
`/root/.razzoozle-e2e-env`.

---

## 0.5 Dateien-Index (absolute Pfade, Repo = /nvmetank1/projects/Razzoozle/source)

**P0-1 · Kein Sound (Audio + Mute)**

- `packages/web/src/features/experience-kit/feedback/experienceFeedbackService.ts:89-152` — `fireFeedback` + `playAudio` (Hauptpfad, AudioContext-Ersatz, Fehler-Catch)
- `packages/web/src/features/game/hooks/useSceneAmbient.ts:99` — Ambient-Loop (eigener `new Audio(src)`, gleicher Autoplay-Verdacht)
- `packages/web/src/features/game/utils/firstCorrectSound.ts:14` — Pfad `/media/audio/firstcorrect.mp3` (existiert nicht, 404)
- `packages/web/src/features/manager/components/configurations/SoundControls.tsx:137` — Admin-Preview
- `packages/web/src/features/game/stores/sound.ts` — `useSoundStore` (Mute-Toggle)
- `packages/common/src/constants.ts:635-700` — `SOUND_SLOTS` + `SOUND_DEFAULTS`
- `packages/web/public/sounds/` — 23 MP3-Assets (answersMusic, first, second, three, …)

**P0-2 · Maya-Masken-Default**

- `packages/web/src/experiences/pyramid/rendering/ClimberView.ts:281` — `this.figureMode = options.figureMode ?? "sprite"`
- `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts:192` — `const figureMode: ClimberFigureMode = options.figureMode ?? "sprite"`
- `packages/web/src/experiences/pyramid/attachPyramidPixiApplication.ts:193` — Default am Production-Attach
- `packages/web/src/experiences/pyramid/rendering/climberSlots.ts:50,83` — Slot-Pipeline-Default
- `packages/web/src/experiences/pyramid/rendering/__tests__/ClimberView.test.ts` — Tests (figureMode-Defaults)
- `packages/web/src/experiences/pyramid/assets/climber-figure-aliases.ts` — `maya_mask_{red,blue,green,yellow}.png` Asset-Aliase
- `packages/web/src/dev/pyramid-preview-main.ts:58-64` — Preview-Default

**P0-3 · Proportionale Stufen**

- `packages/web/src/experiences/pyramid/rendering/stepMath.ts:26-90` — `terraceYForStep` + Step-Interpolation
- `packages/web/src/experiences/pyramid/PyramidScene.ts` — wo `step` zur Anzeige kommt
- `packages/web/src/experiences/pyramid/PyramidDisplay.tsx:78,146,154` — `stepCount` Payload-Lifecycle
- `packages/web/src/experiences/pyramid/PyramidPresenterHud.tsx:147-164,238` — Step-Anzeige
- `packages/web/src/features/game/stores/player.ts:527,536` — `pyramidStepCount` Store
- `packages/common/src/types/game/experience.ts` — `PyramidTeamState` (step, answeredCount, memberCount)
- `rust/server/src/socket/game.rs` — wo der Step-Inkrement berechnet wird
- `rust/engine/` — pure Game-State-Logik (Proportion-Berechnung)
- `rust/protocol/bindings/` — ts-rs-generierte Wire-Types (R23)

**Innovation-4 · Gleichmäßige Punkte**

- `rust/engine/` — Scoring-Logik
- `rust/server/src/socket/game.rs` — wo `delta`/`score` aggregiert wird
- `packages/common/src/types/game/experience.ts` — `PyramidTeamState.score`, `.delta`, `.answeredCount`
- `rust/protocol/bindings/` — Wire-Schema (R23: neues Feld dazu, altes lassen)

**P1-5 · Items (Skip + Push-Down)**

- `packages/web/src/experiences/shared/items/` — NEUER Ordner (ItemRegistry, Buttons)
- `packages/web/src/features/game/items/` — NEU (Mount, Hook)
- `packages/web/src/experiences/pyramid/PyramidPlayerStatus.tsx` — wo Item-Buttons integriert werden
- `rust/server/src/socket/items.rs` — NEU (Engine-Handler-Stub)
- `rust/server/src/socket/player.rs` — `player:item:apply` Handler (oder neuer `items.rs`)
- `packages/common/src/types/game/socket.ts` — Wire-Event-Typen (R23: aus bindings/)
- Asset-Specs: `packages/web/src/experiences/shared/items/ASSETS.md` (NEU)

**P2-6 · Animationen perfektionieren**

- `packages/web/src/experiences/pyramid/rendering/ClimberView.ts:181-188` — `POSE_CONFIG` (statisch)
- `packages/web/src/experiences/pyramid/rendering/ClimberView.ts:447-499` — `redrawFigure` / `setPose`
- `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts` — wo `setPose` aufgerufen wird
- `packages/web/src/experiences/deep-sea/rendering/TrenchScene.ts` — analoges Problem vermutlich
- `packages/web/src/experiences/pyramid/rendering/PyramidAtmosphereController.ts` — Tween-Loop-Vorbild
- `packages/web/src/features/motion/` — falls bereits Tween-Utilities existieren

**P1-7 · Rote Linie eliminieren**

- `packages/web/src/experiences/pyramid/rendering/ClimberView.ts` — gesamte Datei (HitArea, Aura, Stroke)
- `packages/web/src/experiences/pyramid/rendering/climberSlots.ts` — Slot-Wrapper
- `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts` — Aura-Berechnung (pyrmech-1 lastRatio)
- Suche via: `grep -rn '0xff0000\|0xFF0000\|0xdc2626.*stroke\|stroke.*red\|fill.*red' packages/web/src/experiences/pyramid/`

**Querschnitt:**

- `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts` — wird in P0-2 (figureMode), P0-3 (displayStep), P2-6 (setPose) angefasst. **Sequenz:** P0-2 zuerst, P0-3 (TS-Display-Teil) danach, P2-6 zuletzt.
- `packages/web/src/experiences/pyramid/rendering/ClimberView.ts` — wird in P0-2 (figureMode default), P2-6 (POSE_CONFIG) angefasst. **Sequenz:** P0-2 zuerst, P2-6 danach.
- `rust/engine/` + `rust/server/src/socket/game.rs` — wird in P0-3 (Step-Proportion) und Innovation-4 (Score-Proportion) angefasst. **Sequenz:** P0-3 zuerst, Innovation-4 nach Owner-Approval.

---

## 1. LESSONS R1–R27 — bindend (Pflichtlektüre)

Datei: `docs/handoff/LESSONS-lanes.md`. Die wichtigsten Regeln als Kurzform:

- **R1** Vor jedem Write `pwd`, vor jedem Commit `git branch --show-current`.
  Steht dort `main`: STOPP, BLOCKED melden, NICHTS "schnell reparieren".
- **R2** Früh committen nach jedem in sich stehenden Schritt.
- **R3** `ls packages/web/node_modules` prüfen vor Gate. Bei kaputtem
  `.bin`-Shim: NIE `pnpm install` im Worktree (mutiert geteilte
  `node_modules`!). Stattdessen Binary über Realpath aufrufen und Defekt im
  Report nennen.
- **R4** Payload→State→Render-Kette einmal GANZ durchgehen. Wert, der
  ankommt und nicht gezeichnet wird, ist kein Feature.
- **R5** Demo-Daten sind Prüfwerkzeug, nicht Ergebnis. Render-Änderung
  muss im Diff sein.
- **R6** Beweisbilder aus der laufenden App, nicht nachgebaut.
- **R7** Preview selbst öffnen (Playwright in `.ds-sync/`). "Nicht
  durchführbar" gibt es nicht.
- **R8** Nach Konstanten-Umzügen Import-Block gegen Export-Liste diffen,
  tsc auf committetem Stand.
- **R11** Sprite + Vektor nie gleichzeitig rendern — eines ist Fallback
  und läuft dann nicht mit.
- **R18** Jeder step-Anker (Datei, Zeile, Kommando, Fehlermeldung) im Repo
  nachschlagen — ein nicht verifizierter Anker macht das ganze WP UNCLEAR.
- **R20** Motivzoom = Crop + Nearest-Neighbour vergrössert; skalierter
  Screenshot ist KEIN Crop. Kein Element einer Figur trägt die Farbe eines
  ANDEREN Teams.
- **R22** Vor JEDEM Orchestrator-Merge `git status --porcelain` prüfen.
  Haupt-Tree dirty (ausser AGENTS/CLAUDE/HANDOFF) → STOPP, Leak sichern.
- **R23** Wire-Wert-Vergleiche importieren den Wert aus den generierten
  Bindings/Types statt String-Literale. Tests, die Literale des Prüflings
  duplizieren, beweisen nichts.
- **R24** Nach jedem Auto-Merge in Render-Dateien: `diag-pageerror.mjs` UND
  Nicht-Leer-Pixel-Check. tsc-Ausgaben nur aus DIREKTEM Aufruf trauen, nie
  aus rtk-cache.
- **R25** Preview-Phase-Snapshots synchron im selben Tick wie der
  Render-Commit. Kein `setTimeout` nach `ready=true`. `stageOverride` immer
  vom Phase-Edge überschreiben.
- **R26** Sparks/Embers brauchen ein Bewegungs-Trail (kurzer Strich, alpha-
  abgestuft). Ein einzelnes rundes Partikel ist nie "Funke".
- **R27** Wenn eine Skalier-Konstante verändert wird, müssen ALLE
  abgeleiteten lokalen Geometrie-Konstanten mitwachsen, sonst lügt die
  Konstante über die tatsächliche Figur-Größe. Bounds-/Baseline-Test
  verifiziert die Geometrie, nicht nur die Sprite-Höhe.

---

## 2. Hard Rules (aus dem bisherigen Lane-Vertrag)

- **Niemals auf main committen / niemals pushen / niemals mergen** ausser
  der Owner-User sagt explizit "du mergst" oder "du eployst" in der
  aktuellen Session.
- **Niemals `pkill`.**
- **GitNexus gesperrt.** Index ist da, aber MCP-Tools nicht benutzen —
  zuviel Vergiftungsgefahr.
- **Design-Tokens & Komponenten-Generatoren** (`pnpm g:console`,
  `pnpm g:menu`, `pnpm g:question`, `pnpm g:display`, `pnpm g:player`).
  KEINE Hand-geschriebenen UI-Komponenten von null. KEINE harten Hex-Farben
  (`#7c3aed`, `#22c55e`, …) oder unmapped `[var(--…)]`. IMMER mapped
  Tailwind-v4-Utilities (`bg-answer-1`, `text-ink`, `bg-surface-2`,
  `bg-status-online-bg`).
- **JS/Canvas/Confetti dynamische Farben** → `getThemeTokenCssVar()` aus
  `@razzoozle/common/theme-tokens` (`CssTokenName`).
- **`PYRAMID_LAYER_LABELS` (10) und `TRENCH_LAYER_LABELS` (9) unantastbar.**
- **Wire-Werte snake_case** (TS, generiert von `ts-rs` aus Rust).
- **Keinen Scope erweitern.** Was nicht in der Aufgabe steht, kommt nicht
  mit.
- **Direkte Gates** (`./node_modules/.bin/tsc`, `./node_modules/.bin/vitest`),
  nicht rtk-gecacht.
- **Reports** via `claude-wp-report record --stdin`, letzte Zeile
  `WP-REPORT: DONE | BLOCKED - <eine Zeile>`.
- **Verboten**: harte Hex, Layer-Labels anfassen, Wire-Literale tippen statt
  zu importieren, Branches die nicht im Brief stehen anfassen.

---

## 3. Bug- & Innovations-Liste (in Reihenfolge der Priorität)

Jeder Punkt enthält: Symptom, Datei:Zeile, was zu untersuchen ist,
Akzeptanzkriterium, Anti-Patterns.

---

### P0-1 · Kein Sound

**Symptom:** Audio stumm auf dem Live-Twin (`rust.razzoozle.xyz`). Tasten-
Clicks, korrekte/falsche Antworten, Phase-Edges (Countdown, Reveal,
Podium) — kein einziger Sound kommt durch.

**Hauptverdacht:**

- `packages/web/src/features/experience-kit/feedback/experienceFeedbackService.ts:116-152`
  ist die zentrale `playAudio()`-Funktion. Sie benutzt `new Audio(url)`,
  cached, ruft `.play().catch(() => {})`. Catch schluckt ALLE Fehler
  (Autoplay-Policy, 404, `NotAllowedError`, `NotSupportedError`).
- `packages/common/src/constants.ts:658+` definiert `SOUND_DEFAULTS` mit
  URLs `/sounds/*.mp3`. Die MP3s liegen unter `packages/web/public/sounds/`
  (23 Files: ambient/{garden,deepsea,pyramid}-ambient.mp3,
  answersMusic.mp3, answersSound.mp3, three.mp3, second.mp3, first.mp3,
  …). URLs sehen korrekt aus.
- Mute-Toggle: `packages/web/src/features/game/stores/sound.ts`
  (`useSoundStore.getState().muted`). Wenn der User im Player den Sound
  ausgeschaltet hat, bleibt das über die Session aktiv. Admin- und
  Player-UI haben separate Mute-Toggles.

**Wahrscheinlichste Ursache (in Reihenfolge):**

1. **Autoplay-Policy:** Browser blockt das erste `audio.play()` ohne
   vorherige User-Geste. `playAudio` cached die `HTMLAudioElement` beim
   ersten `new Audio(url)`-Call, ruft aber kein `.play()`. Erst der
   erste echte Cue-Trigger (`fireFeedback`) ruft `.play()`. Wenn die
   User-Geste erst NACH dem ersten Cue kommt, ist der geblockt.
2. **Mute-Store persistiert** zwischen Sessions/Spieler-Anmeldungen und
   ist true.
3. **Asset-Pfad bricht** in Production-Build (Caddy/K8s-Routing) — URLs
   sind relativ `/sounds/...`, müssen vom Web-Server ausgeliefert
   werden.
4. **HTMLAudioElement wird recycled** — `.currentTime = 0` + `.play()`
   kann fehlschlagen, wenn der vorige `.play()` noch nicht aufgelöst ist.

**Investigation in dieser Reihenfolge:**

1. Live-Twin öffnen, Konsole offen, eine Runde Pyramide spielen. Auf
   `[Audio] play() rejected: NotAllowedError` oder `404` achten.
2. `useSoundStore.getState().muted` per DevTools in der Konsole checken.
3. Network-Tab: einen `fireFeedback("game-win")` triggern, schauen ob
   `/sounds/first.mp3` einen 200 liefert und ob die Response den
   korrekten Content-Type hat.
4. Bei NotAllowedError: Lösung ist eine **Audio-Unlock-Component**, die
   beim ersten User-Click alle 16 SOUND_SLOTS preloadet und einmal leer
   abspielt. Standard-Pattern.

**Akzeptanzkriterien:**

- Beim ersten Klick im Player-UI: alle Antwort-Optionen geben Sound beim
  Hover/Tap (sofern `soundOnHover` in der Konfig aktiv).
- Korrekte Antwort: `fireFeedback("progress-small")` spielt
  `answersSound.mp3` mit wahrnehmbarem Pegel.
- Falsche Antwort: `fireFeedback("negative-small")` spielt `boump.mp3`.
- Phase-Edge Countdown: `fireFeedback("phase-complete")` spielt
  `results.mp3`.
- Spielende Sieg: `fireFeedback("game-win")` spielt `first.mp3` (oder
  Theme-Override).
- Mute-Toggle im Player-HUD schaltet sofort stumm.
- `MUTE`-Zustand überlebt Page-Reload nicht (oder überlebt, je nach UX-
  Wunsch — aktuell soll er überleben, das ist OK).

**Anti-Patterns:**

- `audio.autoplay = true` — veraltet und von Browsern ignoriert.
- `audio.muted = true` als "Schutz" — versteckt das echte Problem.
- Sounds in einem `useEffect` ohne Cleanup registrieren — Memory-Leak
  bei Page-Wechsel.
- Eigene `AudioContext`-Klasse bauen, wenn die existierende
  `playAudio` + `useSoundStore`-Infrastruktur nur ent-blockt werden muss.

**Verwandte Dateien:**

- `packages/web/src/features/manager/components/configurations/SoundControls.tsx:137`
  — Admin-Sound-Preview
- `packages/web/src/features/game/hooks/useSceneAmbient.ts:99`
  — Ambient-Loop (eigene `new Audio(src)`, vermutlich gleiches
  Autoplay-Problem)
- `packages/web/src/features/game/utils/firstCorrectSound.ts:14`
  — anderer Pfad: `/media/audio/firstcorrect.mp3` (404? — verifizieren
  ob dieses File überhaupt existiert)

---

### P0-2 · Maya-Figuren tragen keine Maske

**Symptom:** Auf der Live-Pyramide zeigen die Kletterer Gesichter, keine
Maya-Masken. Die vier Modes existieren (`?figure=vector|sprite|mask|masked`)
aber der **Default ist `sprite`** (= Gesicht) statt `mask` (= Maya-Maske).
Owner-Erwartung: Maske an.

**Dateien:**

- `packages/web/src/experiences/pyramid/rendering/ClimberView.ts:281` —
  `this.figureMode = options.figureMode ?? "sprite"`
- `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts:192` —
  `const figureMode: ClimberFigureMode = options.figureMode ?? "sprite"`
- `packages/web/src/experiences/pyramid/attachPyramidPixiApplication.ts:193` —
  Default für die Production-Attach-Stelle
- `packages/web/src/dev/pyramid-preview-main.ts:58-59` — Preview-Default

**Was zu tun ist:**

1. Default-`figureMode` in `PyramidScene` und `ClimberView` von `"sprite"`
   auf `"mask"` ändern. (`mask` ist pose-unabhängig, sieht sauber aus
   bei allen Climber-Posen und ist im Owner-Geschmack.)
2. Optional: `masked` (pose-abhängig mit Maske) anbieten, wenn die
   `maya-climber-masked-{pose}-{team}.png` Assets vollständig sind.
3. Tests anpassen: `__tests__/ClimberView.test.ts` prüft
   `figureMode: "sprite"` als Default — der Test muss entweder den
   neuen Default explizit testen oder die expliziten `figureMode`-Werte
   behalten.
4. Live verifizieren: Preview `?figure=mask` rendert sauber, der
   Default-Render zeigt Masken, kein Gesicht.

**Akzeptanzkriterien:**

- Production-Pfad (ohne `?figure=…`-Param) zeigt Masken, nicht Gesichter.
- Preview-Param `?figure=vector|sprite|mask|masked` funktioniert weiter
  (alle 4 Wege).
- `ClimberView.test.ts` + `climberSlots.test.ts` + `PyramidScene.test.ts`
  grün.
- `diag-pyramid-live.mjs` zeigt Masken in der R20-Crop-Aufnahme (nicht
  mehr "8 mechanical copies" — die Per-Slot-Variation aus R26 muss
  weiter sichtbar sein).

**Anti-Patterns:**

- `mask` als Default + `masked` Asset-Lücken → Figur fällt zurück auf
  Vektor-Fallback, sieht kaputt aus. Lösung: vor dem Switch prüfen,
  dass `maya_mask_{red,blue,green,yellow}.png` in den Assets geladen
  sind.
- Hardcoded `?figure=mask` in URL-Tests — Tests müssen die Production-
  Attach-Stelle direkt aufrufen, nicht über den URL-Param gehen.

---

### P0-3 · Stufen proportional zur Fragenanzahl

**Symptom:** Die Pyramide hat 10 Stufen (`PYRAMID_LAYER_LABELS`),
unantastbar per Lane-Vertrag. Aktuell zählt jede richtige Antwort +1
Stufe. Bei 7-Fragen-Quiz ist die Spitze nach Frage 7 erreicht, die
letzten 3 Stufen sind unerreichbar. Die Kletterer sitzen am Ende alle
oben, unabhängig von der Quiz-Länge.

**Dateien:**

- `packages/web/src/experiences/pyramid/rendering/stepMath.ts` —
  `terraceYForStep(step, stepCount)` interpoliert linear
  (`clampedStep / stepCount`).
- `packages/web/src/experiences/pyramid/PyramidScene.ts` — wo `step`
  berechnet wird, vermutlich `correctAnswers` direkt → `step`.
- `packages/web/src/experiences/pyramid/PyramidDisplay.tsx:78` — wo
  `stepCount` aus dem Snapshot gelesen wird.
- `packages/web/src/experiences/pyramid/PyramidPresenterHud.tsx:147-164`
  — Step-Anzeige.
- `packages/common/src/types/game/experience.ts` — `PyramidTeamState`
  mit `step`, `answeredCount`, `memberCount`.
- `rust/server/src/socket/game.rs` und/oder `rust/engine/` — wo der
  Step-Inkrement berechnet wird. **Wire-Format beibehalten** (R23).

**Was zu tun ist:**

1. Proportionale Stufenberechnung: `displayStep = round(correctAnswers /
   totalQuestions * stepCount)`. Climber-Höhe spiegelt den Prozentsatz
   richtiger Antworten wieder, nicht die Absolutzahl.
2. Wo rechnen? Zwei Optionen:
   - **Engine (Rust):** der Server kennt `totalQuestions` und kann
     `displayStep` direkt auf dem Wire mitschicken (zusätzliches
     Feld, z.B. `PyramidTeamState.proportionalStep`). Vorteil: TS ist
     dumm, R23-konform.
   - **TS (`PyramidScene.ts`):** beim Empfang der `teamSteps`-
     Payload wird `displayStep = round(step / stepCount * maxStep)`
     berechnet, gerendert. Vorteil: weniger Server-Änderung, schneller.
   - **Empfehlung: Engine** (R23: Wire-Wert-Logik gehört dorthin, wo
     die Domain lebt). Aber: wenn der Server bereits `step` als
     `correctAnswers` schickt, ist der TS-Pfad ehrlich und schneller.
3. **0/0-Edge-Case:** `totalQuestions === 0` → `displayStep = 0`.
4. **Backwards-compat:** alte Clients müssen weiterhin funktionieren
   (R23: wire-stabil). Wenn Engine geändert wird, dann neues Feld
   *zusätzlich* einführen, altes `step` lassen.
5. **Proportional-Aura:** die `lastRatio`-Aura (pyrmech-1) ist schon
   verhältnis-basiert. Stufen-Höhe sollte analog sein.

**Akzeptanzkriterien:**

- 10-Fragen-Quiz: Climber steht nach 5 richtigen Antworten exakt auf
  Stufe 5 (50% der Pyramide).
- 7-Fragen-Quiz: Climber steht nach 7 richtigen Antworten exakt auf
  Stufe 10 (100%). Nach 4 richtigen = Stufe 6 (`round(4/7*10) = 5.71
  → 6`).
- 15-Fragen-Quiz: Climber steht nach 15 richtigen auf Stufe 10
  (Cap), nach 8 = Stufe 5.
- Bei Team mit 0 richtigen: Stufe 0, nicht -1.
- `stepMath.test.ts` grün mit proportionalen Cases.
- Live: `diag-pyramid-live.mjs` mit Demo-Teams unterschiedlicher
  Genauigkeit zeigt sichtbar unterschiedliche Höhen (R20-Crop des
  einen Team reicht).

**Anti-Patterns:**

- `step` im Wire-Format stillschweigend umdeuten — das ist die
  Bindings-Bruch-Falle (R23). Wenn Engine: NEUES Feld, altes
  unverändert.
- `Math.floor(correctAnswers * stepCount / totalQuestions)` —
  Reihenfolge der Division beachten (Integer-Arithmetik in Rust: erst
  multiplizieren, dann dividieren, sonst Verlust).
- Snap auf nächste 5er-Stufe ("schöner") — versteckt die
  Proportionalität, schafft 3-Cluster.

---

### Innovation-4 · Gleichmäßige Punkteverteilung (Brainstorming-Quelle)

**Owner-Beobachtung:** "Aktuell haben glaube ich auch nicht alle
Figuren gleich viele Punkte." Tatsächlich: jeder Climber akkumuliert
Punkte unabhängig (1 Punkt pro richtige Antwort, oder ähnlich). Ein
Team, das mehr antwortet, hat fast immer mehr Punkte.

**Innovationsidee (zur Diskussion mit dem Owner):**

- **Pro-Portion-Scoring:** `score = round(1000 * correctAnswers /
  totalQuestions)` — jede richtige Antwort gibt 1000/N Punkte. Mehr
  Fragen = kleinere Punkte pro Antwort. Sorgt dafür, dass ein Team
  mit 8/10 = 800 Pkt, ein Team mit 4/4 = 1000 Pkt — wer alle richtig
  hat, gewinnt, unabhängig von Quiz-Länge.
- **Ranking-Lock:** nach dem letzten Frame ist `rank` fix, keine
  Tausche mehr möglich (Anti-Late-Cheat).
- **Streak-Bonus beibehalten:** `Player.streak >= 3` → 1.5x, `>= 5` →
  2x. Bleibt im Wire-Format.
- **Show-Phase-Tiebreaker:** bei Score-Gleichstand entscheidet die
  Zeit der letzten richtigen Antwort.

**Was zu untersuchen ist:**

- Aktuelle Scoring-Logik in `rust/engine/`. Wie wird `delta`
  berechnet? Wie `score`?
- Wire-Format `PyramidTeamState`: `score: number, delta: number,
  answeredCount: number, memberCount: number`. Letzteres ist Team-
  Größe, nicht Fragen-Anzahl.
- **Konflikt mit P0-3:** Pro-Portion-Stufen und Pro-Portion-Score
  sind verwandt — wenn beide Engine-seitig berechnet werden, sollten
  sie im selben PR landen oder explizit aufeinander verweisen.
- **WICHTIG: nicht ohne Owner-Bestätigung** — das ist eine Design-
  Änderung, die das Spielgefühl verändert. Im WP-Report das
  Innovations-Format wählen (Frage an Owner, nicht "Done"-Hammer).

**Akzeptanzkriterien (wenn Owner zustimmt):**

- Zwei Teams, 10-Fragen-Quiz, Team A 10/10 → 1000 Pkt, Team B 7/10
  → 700 Pkt. Team A gewinnt.
- Zwei Teams, 4-Fragen-Quiz, Team A 4/4 → 1000 Pkt, Team B 3/4 →
  750 Pkt. Team A gewinnt, nicht Team B mit "mehr absoluten Punkten".
- Streak-Bonus überlagert Pro-Portion: 7/10 + Streak 3 = 1050 Pkt
  (700 * 1.5).
- Live verifiziert.

**Anti-Patterns:**

- Score-Reset bei Round-Start: zerstört Konsistenz.
- "Total = 1000"-Anzeige im HUD: irreführend wenn Score > 1000 durch
  Streak.

---

### P1-5 · Items (Skip + Push-Down)

**Owner-Wunsch:** Power-Ups im Spiel.

- **Skip** — der aktuelle Spieler überspringt seine nächste Frage
  (oder die aktuelle).
- **Push-Down** — der aktuelle Spieler wählt ein anderes Team, das
  rutscht eine Stufe ab. Asset-Vorschlag: Pfeil + Bogen ODER
  Steinschleuder. Owner überlässt die Wahl dem Executor.

**Wire-Layer:**

- `packages/common/src/types/game/experience.ts` — `PyramidTeamState`
  erweitern? Neues Event `player:item:use` mit Payload `{itemId,
  targetTeamId?, playerId}`. Oder generischer:
  `GameEvent.itemApplied {item, actor, target}`.
- `rust/protocol/bindings/…` — neue Event-Generates.
- `rust/server/src/socket/player.rs` — Handler für `item:apply` (oder
  ähnlich). **R23:** Wire-Event-Namen aus den Bindings importieren,
  nicht tippen.
- `rust/server/src/socket/game.rs` — Engine-State: `skipTurn` Flag
  pro Spieler, `pushDown` Reduktion auf Team-`step`.
- R22-Check: `step` ist Engine-Wire — Push-Down modifiziert `step`
  um -1 (clamped auf 0), und `P0-3` rechnet das proportional neu.
  Also Konsistenz: wenn `displayStep = round(correctAnswers /
  totalQuestions * stepCount)`, dann ist `step` auf dem Wire
  vielleicht bald `correctAnswers` und nicht mehr `displayStep`. Erst
  P0-3 lösen, dann P1-5 — oder gemeinsam.

**Asset-Generierung (Owner-Direktive):** Claude Code MUSS die Assets
selbst generieren, perfekt passend. Stilrichtung: Maya-Zivilisation,
flach-cartoon, dunkle Kontur (Design §1, R20). Format PNG mit
Transparent, 256×256 für UI-Icon, 512×512 für In-Game-Sprite. Die
Assets gehören nach `packages/web/src/experiences/pyramid/assets/items/`
(oder `experiences/shared/items/`, wenn Items auch für Deep-Sea
verfügbar sein sollen).

**Pfeil+Bogen:**

- `arrow-bow-idle.png` (256×256, Bogen gespannt, Pfeil aufliegend)
- `arrow-bow-fire.png` (256×256, Bogen entlassen, Sehnen-Schwing)
- `arrow-flight.png` (Sprite-Sheet 4 Frames, 128×128 pro Frame,
  Pfeil fliegt von oben-rechts nach unten-links)

**Steinschleuder (Alternative, falls Owner Bogen nicht mag):**

- `sling-idle.png`
- `sling-release.png`
- `stone-flight.png` (Sprite-Sheet 4 Frames)

**Skip-Asset (eigenes Item):**

- `skip-token.png` (256×256, Sanduhr- oder Schild-Symbol)

**Animations-Logik (Pyramid):**

- Skip: HUD-Button, beim Tap → Sanduhr fliegt über den Climber des
  aktuellen Spielers, "skipped"-Marker pulst 1.5s, HUD zeigt "Skip
  verbraucht" als Toast.
- Push-Down: HUD-Button "Push" → Tap auf einen anderen Climber →
  Pfeil fliegt vom Angreifer-Climber zum Ziel-Climber (Trajectory
  parabelförmig, 800ms), Treffer: Ziel-Climber rutscht 1 Stufe ab
  (eigene `pushDown`-Pose für 400ms, dann zurück zu `idle`).

**Akzeptanzkriterien:**

- Asset-Set vollständig (idle/fire/flight für Push-Down, token für
  Skip), PNGs transparent, in der richtigen Auflösung.
- Skip: Spieler drückt Skip-Button, nächste Antwort-Phase wird mit
  `__skipped: true` markiert, der Server droppt die Stimme des
  Spielers für die Frage.
- Push-Down: Spieler drückt Push-Button, wählt ein anderes Team, der
  Climber rutscht um 1 Stufe ab (oder `correctAnswers -= 1` nach P0-3-
  Semantik). Audio-Feedback.
- Wire-Events: `player:item:skip` und `player:item:push-down` (oder
  generischer `player:item:apply`) mit typed Payloads.
- Items-Store pro Spieler: 1 Skip + 1 Push-Down pro Spiel (Owner
  bestätigen). Oder: 1 Item pro korrekter Antwort (Kahoot-ähnlich).
- R20-Crop zeigt die fliegende Waffe deutlich, kein "8 mechanical
  copies" wie bei den Embers.

**Anti-Patterns:**

- Item-Buttons direkt im Pyramid-`PyramidPresenterHud` — gehört
  in ein geteiltes `items`-Kit (mehrere Experiences könnten Items
  nutzen).
- Animations-Linear-Easing — Bogenflug braucht `cubic-bezier(.5,0,.5,1)`
  für Parabel, nicht `linear`.
- Pre-loaded Audio bei Item-Use, ohne `fireFeedback`-Pattern — R4
  (Render-Kette), R7 (Beweis im Bild), R24 (Live-Check).

---

### P2-6 · Animationen perfektionieren

**Symptom:** Die bestehenden Climber-Posen (`idle`, `ready`, `climb`,
`rest`, `cheer`, `final`) sind einfache Transform-Apply ohne
Easing. Pose-Wechsel sind instantan — kein Cross-Fade, kein Lerp der
Position.

**Dateien:**

- `packages/web/src/experiences/pyramid/rendering/ClimberView.ts:181-188`
  — `POSE_CONFIG` (statische rotation/scale/offsetY, keine
  Easing-Kurve).
- `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts` —
  wo `setPose(...)` aufgerufen wird, vermutlich direkt, nicht über
  einen Tween.
- `packages/web/src/experiences/deep-sea/rendering/TrenchScene.ts` —
  analoges Problem vermutlich.

**Was zu tun ist:**

1. Pose-Transition Tween einbauen: 300-500ms cubic-bezier easing,
   `poseFrom → poseTo` interpoliert. Tween respektiert
   `prefers-reduced-motion`.
2. **Climb-Animation** beim Stufen-Aufstieg: Climber "springt" zur
   nächsten Stufe, mit Antizipation (scale 1.0 → 1.1 → 1.0 in 200ms
   → Translate in 400ms).
3. **Cheer-Animation** beim Sieg: Pulsierender Schatten + langsam
   rotierender Heiligenschein.
4. **Rest-Pose** (Idle-Warten) als subtile Atmen-Animation (scale
   1.0 ↔ 1.02, 1.6s Loop, ease-in-out).
5. **Reduced-Motion:** alle Tweens werden zu instant-Transitions, die
   Atmen-Animation pausiert.
6. Ticker-Loop nutzt Pixi's Ticker für Frame-basiertes Tweening
   (nicht setTimeout).

**Akzeptanzkriterien:**

- Pose-Wechsel: sichtbare Bewegung von 300-500ms, nicht instant.
- Stufen-Aufstieg: springende Bewegung, Climber landet auf der
  Terrasse mit kleinem Aufsetz-Bounce.
- `prefers-reduced-motion: reduce` aktiv → alle Tweens werden zu
  instanten Crossfades (kein spring, kein pulsieren).
- FPS stabil ≥ 30 bei 8 Teams (Performance-Check in `diag-pyramid-
  live.mjs`).
- R20-Crop einer Pose-Transition zeigt Zwischen-Frames (nicht nur
  Start- und End-Frame).

**Anti-Patterns:**

- Easing per Hand geschrieben (`if t < 0.5: ...else: ...`) statt
  `pixi.js` Ticker-Lerp — fehleranfällig.
- Pose-Tween mit `setTimeout` (R25-Klasse) — RACE mit dem Render-
  Commit, identische Symptome wie bei p0-flbprev-1.
- Tween stoppt bei `view.destroy()` nicht → Memory-Leak. Immer
  `ticker.remove(...)` in destroy.

---

### P1-7 · Rote Linie um die Figur eliminieren

**Symptom:** Eine rote Linie/Kontur umgibt die Climber-Figur auf der
Pyramide. Sieht aus wie ein Debug-Bounding-Box oder ein Selection-
Indicator.

**Mögliche Quellen (in Reihenfolge der Wahrscheinlichkeit):**

1. **Debug-Selection-Box** in `ClimberView` oder `climberSlots.ts`:
   ein `Graphics.rect(...)` mit `stroke: 0xff0000` für den
   DevTools-Modus, der nicht aus ist. Suche nach `0xff0000` oder
   `0xFF0000` oder `red` in den Climber-Files.
2. **Aura-Ring** (pyrmech-1): die `lastRatio`-Aura ist ein Ring
   um den Climber, in Team-Tint. Wenn der Tint auf `red` mapped
   (Team 0) UND der Climber Team 0 ist UND `lastRatio = 1` ist, kann
   die Aura als rote Linie lesbar sein. Aber: Aura ist nur sichtbar
   `if lastRatio !== undefined`, also nur post-reveal.
3. **HitArea / Interactive-Box** für Touch-Events: ein unsichtbares
   Rechteck um den Climber für Tap-Targets, das im Dev-Modus sichtbar
   wird.
4. **BoundingBox-Debug-Overlay** in einem Ticker-Loop.

**Investigation:**

1. `grep -rn "0xff0000\|0xFF0000\|stroke.*red\|fill.*red" packages/web/src/experiences/pyramid/`
2. Live-Preview mit `?figure=mask` öffnen, DevTools, einen Climber
   markieren, im Scene-Graph die `climber-{teamId}`-Container
   inspizieren. Welche Children haben eine rote Stroke?
3. Wenn gefunden: ist es ein Debug-Helfer? Dann `if (import.meta.env.
   DEV) { ... }` wrappen oder ganz entfernen.
4. Wenn es ein Feature ist (z.B. "mein Team"-Indikator): dann
   umfärben auf `text-ink` oder `--color-team-self-outline` Token
   (R23-Klasse: Wire-Enum).

**Akzeptanzkriterien:**

- Auf der Live-Pyramide ist KEINE rote Linie um die Climber sichtbar
  (weder idle, climb, rest, cheer, final).
- Wenn die rote Linie ein Feature war: korrekt als Token eingebunden,
  z.B. `outline-team-self` (CSS), und visuell verträglich mit dem
  Dark-Cartoon-Stil (Design §1).
- Tests grün, R20-Crop zeigt sauberen Climber ohne rote Linie.

**Anti-Patterns:**

- Rote Linie stillschweigend wegtween — versteckt den Bug.
- `#ff0000` durch `getThemeTokenCssVar("--color-error")` ersetzen —
  semantisch falsch (es ist kein Fehler, sondern eine Kontur).
- Linie per `display: none` verstecken — bricht Touch-Targets.

---

## 4. Workflow für dich (Claude Code)

1. **Pro Bug ein eigenes Worktree** (`git worktree add .claude/worktrees/<wp-id> main -b <branch>`).
2. **Lies `docs/handoff/LESSONS-lanes.md` R1-R27 vor dem ersten Edit.**
3. **Baue, früh committen, niemals pushen ohne Owner-Says-So.**
4. **Tests schreiben** die das Verhalten verifizieren, nicht die
   Implementierung duplizieren (R23, R11).
5. **Report** via `claude-wp-report record --stdin` mit `git log
   --oneline main..HEAD` (R21) und der finalen Zeile
   `WP-REPORT: DONE | BLOCKED - <eine Zeile>`.
6. **Bei M2 CLI-Timeouts** hintereinander: BLOCKED mit Branches +
   Commits + was offen (R17).
7. **Owner-User fragen** bevor du mergst/pusht/deployst, ausser er
   hat es in der aktuellen Session explizit gesagt.
8. **Append LESSONS** (max 3 Zeilen pro WP, faktisch, keine "lief
   gut"-Einträge).

---

## 5. Was du NICHT tun solltest

- Keine `pkill`.
- Kein GitNexus (MCP-Tools gesperrt, siehe Hard Rules).
- Keine harten Hex-Farben in UI-Komponenten.
- Keine Wire-Literale tippen — Importe aus `bindings/` (R23).
- Keine `PYRAMID_LAYER_LABELS` (10) oder `TRENCH_LAYER_LABELS` (9)
  antasten.
- Keine ungetesteten `?figure=...`-Pfade als Default.
- Keine Animationen mit `setTimeout` (R25).
- Keine Auto-Commits auf main.

---

## 6. Ready-to-go Sub-Skills

- `stack-plan` — Plan-First für nicht-triviale Tasks.
- `code-graph` — Blast-Radius vor Refactor.
- `receiving-code-review` — bei Reviewer-Findings nicht sofort
  zustimmen, erst technisch prüfen.
- `test-driven-development` — TDD für Logik-Fixes, nicht für CSS.
- `verification-before-completion` — tsc/vitest DIREKT laufen lassen,
  nie rtk-gecacht.
- `systematic-debugging` — bei "kein Sound" / "rote Linie" zuerst
  reproduzieren, dann hypothesentesten.

---

## 7. Wenn du hängst

- WP zweimal gescheitert → BLOCKED mit Zustand melden, nächstes
  Paket.
- agy/Codex antwortet nicht → einmal neu starten, sonst BLOCKED und
  an Owner eskalieren.
- Owner-User nicht erreichbar (asynchron) → Report schreiben,
  weitermachen mit nächstem Bug, nicht auf Antwort warten.

---

**Los geht's.** P0-1 (Sound) und P0-2 (Maske) sind die schnellsten
Wins. P0-3 (Proportionale Stufen) hat den größten Spieler-Impact und
sollte vor P1-5 (Items) kommen, weil Items die `step`-Semantik
berühren. P1-7 (Rote Linie) ist ein Quick-Win, sobald die Quelle
gefunden ist.
