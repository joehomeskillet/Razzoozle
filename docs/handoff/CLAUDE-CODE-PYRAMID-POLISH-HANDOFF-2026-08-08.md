# Claude-Code-Pyramid-Polish-Fortsetzung — Handoff 2026-08-08

**Worktree:** `/nvmetank1/projects/Razzoozle/source/.claude/worktrees/claude-session-handoff-20260808`
**Branch:** `docs/claude-session-handoff-20260808` (abgeleitet von `origin/main` @ `25c4f9967`)
**Empfänger:** Folge-Session Claude Code (Orchestrator, kein Schreiber)
**Owner:** Raz (Haupttree mit owner-geschützten Dirty-Dateien, siehe §3)
**Schreiber:** Codex-Vorgänger-Session (MiniMax-M3 + AGY + Cursor + DashScope Kimi + freie Lanes)
**Stand:** 2026-08-08

Dieses Dokument ist das kanonische Fortsetzungs-Runbook **nur zusammen mit** der
host-lokalen `AGENTS.md`, der Owner-freigegebenen P1-7-Spec und
`docs/handoff/LESSONS-lanes.md`. Es ist keine alleinige Source-of-Truth. Die
Bootstrap-Sequenz in §10 verbindet diese Pflichtquellen und benennt ihre
Priorität.

> Hinweis: AI-/Orchestration-Dateien (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`) sind
> am Repo-Root git-ignoriert. Die verbindliche host-lokale Datei
> `/nvmetank1/projects/Razzoozle/source/AGENTS.md` kann deshalb von einer Kopie in
> einem frischen Worktree abweichen. Immer die host-lokale Fassung lesen; keine
> Worktree-Kopie als Ersatz autorisieren.

---

## 1. Quellen-der-Wahrheit — Commits und Baseline

### 1.1 Repo-Zustand zum Handoff-Zeitpunkt

| Gegenstand                            | Wert                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------- |
| `main` HEAD (lokal, im Audit geprüft) | `25c4f99678cf1af5fe52f367fb6224cd1253cbb8`                                            |
| lokaler Tracking-Stand `origin/main`  | `25c4f99678cf1af5fe52f367fb6224cd1253cbb8` (kein Fetch/Remote-Check im Handoff-Audit) |
| Session-Beginn (Baseline)             | `30815a918b4f8258a5079a40925d42e29d1223a1`                                            |
| Handoff-Worktree-Branch               | `docs/claude-session-handoff-20260808`                                                |
| P1-7-Design-Branch                    | `docs/p17-climber-glow-design`                                                        |
| P1-7-Design-Worktree                  | `/nvmetank1/projects/Razzoozle/source/.claude/worktrees/p17-climber-glow-design`      |
| P1-7-Design-Commit                    | `940357c681cd9457d117231551d9fbdbaa2765be`                                            |

### 1.2 Commit-Sequenz `main` zwischen Baseline und HEAD (vom Orchestrator live gegen Git geprüft)

```
c4fa52e177ef23130699d3e8b420fe02532bb053 feat: P2-6 Climber pose tweens with animation support
87bdcebb0a4054490b99e5118ee03f9a49b3c5c8 fix(p26): correct import path for TweenController
edba5187d10d8d2fa469398e3189129531b0411f feat(pyramid): P2-6 climber tween animations
855695b2a0652520221aa838bc2587da23e3dbf8 fix(pyramid): make ground life visible and accessible
61fbca6f0406d2d19d03815612e6b59d472598d3 test(pyramid): cover ground animation envelopes
ca470e0efff97ab179fd65b675cc3dd3bbfae8ae merge: fix pyramid ground-life review findings
5e87623226cc6b2120cd58e16492f27d178fa940 fix(pyramid): synchronize and cancel climber tweens
e1e19307accdf5acbeb1657c35fd31dba25c6f3b fix(pyramid): reuse motion cubic bezier
ff71a178151f512b6af56762b2ad09d68740b3dc merge: sync main into feat/p26-tween
0143ab4966215b6c532c1801a3c24a24769514e4 merge: feat/p26-tween
89646eb8ac3ec3d359d4483f3835d4231fad58e7 fix: satisfy pyramid atmosphere lint gates
25c4f99678cf1af5fe52f367fb6224cd1253cbb8 merge: fix ground atmosphere lint gates   ← HEAD
```

### 1.3 Tatsachen-Klassifikation

Die Liste in §1.2 ist ein aktueller struktureller Git-Fakt. Andere Aussagen
tragen eine Markierung:

- **[F]** Aktueller struktureller Fakt, vom Orchestrator live gegen Git geprüft.
- **[H]** Historische Session-Evidenz aus Abschlussberichten/Gitea; im
  Handoff-Audit nicht frisch erneut ausgeführt oder remote geprüft.
- **[S]** Snapshot zum Zeitpunkt der Session — vor Verwendung frisch prüfen
  (`rtk proxy mmx quota show --non-interactive --quiet --output json`,
  `rtk proxy claude-quota-healthmap`, `rtk proxy git status --short --branch`).

Aktuelle strukturelle Fakten für `30815a918..25c4f9967`:

- **12 Commits**, **12 geänderte Dateien**, **1893 Insertionen**, **404 Deletionen**.
- `rtk proxy git diff --check 30815a918..25c4f9967` → Exit `0`.
- Die Session-Berichte nennen `25c4f9967` als gemergt und gepusht. Diese
  Push-Aussage bleibt **[H]**; der Audit hat weder gefetcht noch den Remote-/Live-
  Zustand geprüft.

---

## 2. Erledigte Session-Arbeit (Pyramid-Polish-Welle 1)

### 2.1 Historische Methodik [H]

- Unterbrochene Vor-Claude-Code-Arbeit **rekonstruiert**, nicht auf stale „Done-Boards" vertraut.
- Gitea-Workpackages #1338 und #1339 wurden laut Session-Berichten angelegt,
  gemeldet, zurückgelesen und geschlossen. Das wurde im Handoff-Audit nicht
  frisch über Gitea geprüft.
- **Lane-Reihenfolge vom Owner:** MiniMax → AGY → Cursor → dann Fallbacks (DashScope Kimi, freie Provider). Erste Läufe von MiniMax/AGY/Cursor blieben ohne verifizierbares Ergebnis; das ist **kein Code-Fehler**, sondern transienter/Quota-Ausfall — die späteren Fallback-Lanes lieferten die Beweise.
- Konsequenz: **niemals** „Provider hat nicht geliefert" als Grund für fehlende Commits werten; jeder Lauf hat seinen eigenen Beweis-Pfad (Commit-SHA + Gate-Output).

### 2.2 Ground-Life (P0-Pyramid-Lebenszeichen) [F]

Behobene Defekte:

- Falsches vertikales Band (Boden-Position falsch gewichtet).
- Kaum sichtbare Bewegung (zu kleine Alpha-Hübe).
- `reducedMotion`-Staub versteckt.
- Doppelte Schatten-Alpha.
- Zu schneller Pulse (Periode zu kurz).
- Falsche Z-Order (Staub unter/über falschem Layer).
- Falsch-positive Tests (Assertion gegen toten State).

Die Session ergänzte Tests für **Bounds, Cycles, Alpha-Envelopes und obere
Motion-Limits**. Historischer visueller Beleg **[H]**: `17781 / 18096` Pixel pro
500 ms änderten sich auf dem Ground-Crop, `6.74 % / 6.85 %` (vorher:
`17 / 20` — fast tot). Dieser Browser-Beleg wurde im Audit nicht neu erzeugt.

### 2.3 P2-6 Climber-Pose-Tweens [F]

Implementiert:

- Synchronisierte 400 ms Root + Pose-Clocks.
- Terminal-Frame-Hold (Pose bleibt nach Tween-Ende sichtbar).
- Tween-Abbruch/Ersetzung bei erneutem `setStep`.
- Final-Pose-Persistenz (`final` Pose hält).
- Bestehende Motion-Cubic-Bezier wiederverwendet (kein neuer Tween-Helper).
- Exakter 1 → 1.1 → 1 Spring (`spring(0, 1, 1.1, 1)`-Idiom).
- Lokales Cosine-Breathing pro Pose.
- MediaQuery-Listener mit **benannter** Cleanup-Funktion.
- Reduced-Motion-Snap dynamisch (kein Toggle-Rest).
- Cheer-FX-Reset (Cheer → Idle: Rotation/Scale/Alpha auf neutral).

Merge-Konflikte **proportional erhalten** (Position-Math, Pickup-Lifecycle, `reducedMotion`-Propagation, Ticker-Order).

### 2.4 Historische Session-Evidenz [H] — nicht im Handoff-Audit neu gelaufen

| Metrik                                           | Wert                    |
| ------------------------------------------------ | ----------------------- |
| Fokussierte P2-6-Tests                           | 77 / 77 grün            |
| Test-Dateien gesamt                              | 221 grün, 2 skipped     |
| Tests gesamt                                     | 2546 grün, 5 skipped    |
| Prettier + Oxlint (12 geänderte Dateien)         | alle grün               |
| Token-Gates                                      | 7 / 7 grün              |
| Performance (8 aktive Climber, 1600 × 900 DPR 1) | **33.55 FPS**           |
| R20 DPR2 Crop-Diff                               | `46206` Pixel, `3.82 %` |
| Gitleaks (9 Commits)                             | keine Secrets           |

Diese Totals, Token-/Test-/FPS-/Gitleaks-Verdicts und die Gitea-Zustände stammen
aus den Session-Abschlussberichten. Sie sind nützliche historische Baseline,
aber kein frischer Gate-Nachweis für die nächste Änderung. Die Folge-Session
muss ihre eigenen Kommandos, Roh-Ausgaben und Exit-Codes berichten.

**Globales Web-`tsc`:** nur **vorher existierende**, nicht zusammenhängende Diagnostics in **DeepSea, Items, Wire** bleiben rot. **Keine** berührte Ground- oder P2-6-Datei erscheint in der Diagnose-Liste. Das ist **Baseline**, nicht „global green" — bitte nicht als „alles grün" verkaufen.

### 2.5 Scope-Tabelle: 12 exakte Pfade [F]

Diff `30815a918..25c4f9967 --name-only` (Gesamtstatistik: 12 Commits,
12 Dateien, `+1893/-404`; `git diff --check` Exit `0`):

| #   | Pfad                                                                                              |
| --- | ------------------------------------------------------------------------------------------------- |
| 1   | `packages/web/src/experiences/pyramid/rendering/ClimberView.ts`                                   |
| 2   | `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts`                                  |
| 3   | `packages/web/src/experiences/pyramid/rendering/__tests__/ClimberView.test.ts`                    |
| 4   | `packages/web/src/experiences/pyramid/rendering/__tests__/PyramidScene.test.ts`                   |
| 5   | `packages/web/src/experiences/pyramid/rendering/atmosphere/PyramidAtmosphereController.ts`        |
| 6   | `packages/web/src/experiences/pyramid/rendering/atmosphere/__tests__/pyramid-inhabitants.test.ts` |
| 7   | `packages/web/src/experiences/pyramid/rendering/atmosphere/pyramid-atmosphere.constants.ts`       |
| 8   | `packages/web/src/experiences/pyramid/rendering/atmosphere/pyramid-ground.controller.ts`          |
| 9   | `packages/web/src/experiences/pyramid/rendering/climberReaction.ts`                               |
| 10  | `packages/web/src/experiences/pyramid/rendering/climberSlots.ts`                                  |
| 11  | `packages/web/src/features/motion/TweenController.test.ts`                                        |
| 12  | `packages/web/src/features/motion/TweenController.ts`                                             |

---

## 3. Dirty Files — Owner-Schutzliste (NICHT ANFASSEN)

Aktueller `git status --short --branch` des **Haupt-Trees** (Owner-Pflicht, diese Session darf dort nicht arbeiten):

```
 M .claude/state/HANDOFF.md
 M AGENTS.md
 M CLAUDE.md
?? docs/handoff/GROK-DONE-BOARD.md
```

Der Orchestrator hat die vier Codex-eigenen `p17-mask-*.png` exakt in den
Papierkorb verschoben; die Bereinigung ist recoverable abgeschlossen. Die
Folge-Session führt nur `git status --short --branch` frisch aus. Owner-
geschützt und zu erhalten sind `.claude/state/HANDOFF.md`, `AGENTS.md`,
`CLAUDE.md` und `docs/handoff/GROK-DONE-BOARD.md`.

### 3.1 Owner-geschützte Dirty-Liste nach der Orchestrator-Bereinigung

Zum Audit-Abschluss zeigte der Haupt-Tree diese vier Einträge:

```
 M .claude/state/HANDOFF.md
 M AGENTS.md
 M CLAUDE.md
?? docs/handoff/GROK-DONE-BOARD.md
```

**Achtung — keine Annahmen:** die nächste Session muss `git status` neu ausführen, statt dieser Liste zu vertrauen. Wenn der Owner etwas geändert hat, ist das sein Recht.

### 3.2 Handoff-Worktree (Review-Branch)

`docs/claude-session-handoff-20260808` ist ein Review-Branch. Sein Ahead-/Dirty-
Stand wird vor Review und Merge frisch geprüft; die veröffentlichte, lesbare
Fassung liegt erst nach dem Orchestrator-Merge unter dem Main-Pfad aus §9.3.

**Verboten** in diesem Worktree:

- `M .claude/state/HANDOFF.md`, `M AGENTS.md`, `M CLAUDE.md` berühren — das sind Owner-Dateien, sie liegen im Haupt-Tree, nicht hier.
- `git remote -v` (siehe §6.2).
- Codex-Rollout/Session-Metadaten lesen (siehe §6.3).
- `docs/handoff/GROK-DONE-BOARD.md` und `docs/handoff/CLAUDE-CODE-NEXT.md` **als Arbeitsgrundlage** verwenden — beide sind stale, sie dürfen nur als historische Referenz zitiert werden, niemals Work-Quelle.

---

## 4. Aktuell offene visuelle Arbeit — Masked-Production zuerst, dann P1-7

### 4.0 Top-Priorität: voller Maya-Climber mit Maske [Owner-Direktive]

Die Produktion zeigt aktuell nur die freistehenden Masken
(`figureMode = "mask"`). Der Owner verlangt stattdessen vollständige Maya-
Climber, die die Team-Maske tragen (`figureMode = "masked"`). Dieser Bug steht
**vor P1-7**.

Die Folge-Session muss:

1. die Asset-Hydration aller **12 masked textures** live gegen Loader, Alias-
   Übersetzung und Renderpfad prüfen;
2. den Produktions-/Defaultpfad selektiv auf `masked` umstellen;
3. die Preview-Modi `vector`, `sprite` und `mask` unverändert auswählbar und
   funktionsfähig erhalten;
4. vor jedem betroffenen Symbol frische GitNexus-Impacts ausführen und nach dem
   Diff `gitnexus_detect_changes` prüfen;
5. fokussierte Tests plus Mask/Masked/Vector/Sprite-Visual-Gates in allen
   Pflicht-Viewports liefern.

Datei-Ownership wird erst nach Impact-/Kontextanalyse festgelegt. Keine
gleichzeitigen Writer in gemeinsam berührten Render-/Loader-Dateien.

### 4.1 Root Cause [F]

`ClimberView.redrawAura()` nutzt `teamTint`. Das rote Team zeigt bestätigt einen
**roten harten Ring**. Es ist **kein Debug-HitArea**. Vor jeder Code-Änderung am
Konstruktor, `updateTweens`/`updateAura`, `updateCheer`, `resetTransientFx`:
**frischen `gitnexus_impact`-Lauf** machen.

GitNexus-Stand der Spec-Phase (vor Produktion-Code veraltet, neu messen):

- `redrawAura`: Risiko **MEDIUM**, 5 direkte Caller, 1 Rendering-Flow.

### 4.2 Stale-Commit-Warnung [F]

Commit `3069f5251` (`fix(p0-pyr-mask-redline): default figureMode='mask', aura→palette.gold'`) ist **stale** und darf **nicht wholesale cherry-picked** werden. Drei seiner Tests sind mittlerweile durch `mayamask-1/2` und `mayafig-3`-Tests überholt.

### 4.3 Owner-freigegebene visuelle Richtung [F]

Drei Alpha-Falloff-Strokes (Graphics), Terrassen-Marker-Idiom:

- **Outer Halo:** Breite `9.5`, Farbe `palette.torch`, Vollkraft-Alpha `0.08`
- **Middle Ring:** Breite `5.5`, Farbe `palette.gold`, Vollkraft-Alpha `0.12`
- **Core Ring:** Breite `2.6`, Farbe `palette.sun`, Vollkraft-Alpha `0.24`
- **Glint:** kleiner Sun-Disc, Radius `2.4`, auf Umfang

Intensitäts-Summe ≈ `0.44` zielt auf `~0.38` nach Compositing (`AURA_INTENSITY_TARGET = 0.38`).

**Intensitäts-Faktor** `f = 0.45 + 0.55 * clamp(lastRatio ?? 0, 0, 1)`. `cheerMode === true` erzwingt `f = 1`.

**Verbote:** kein `BlurFilter`, keine neue Dependency, kein Shader, keine harte Hex-Farbe, keine neue Komponente.

### 4.4 Design-Branch [F]

- Branch: `docs/p17-climber-glow-design`
- Worktree: `/nvmetank1/projects/Razzoozle/source/.claude/worktrees/p17-climber-glow-design`
- Commit: `940357c681cd9457d117231551d9fbdbaa2765be`
- Spec-Datei: `docs/design/pyramid-climber-glow-ring.md`
- Status: **clean, +1 ahead, nicht gemergt**

### 4.5 Unabhängiger Spec-Befund — Pflicht-Korrektur vor Produktion-Code [F]

Eine andere Lane (nicht MiniMax-Autor) hat die Spec gelesen und **interne Motion-Inkonsistenz** gefunden. Vor dem ersten P1-7-Produktion-Code muss diese Korrektur eingearbeitet werden:

| Punkt                                               | Ergänzung in Spec                                                                                                                                                                                                                 |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Per-Frame-Update                                    | `updateAura(nowMs)` wird **explizit von `updateTweens` aufgerufen** (sonst steht die Aura).                                                                                                                                       |
| `redrawAura()`                                      | Baut die drei Strokes und den Glint **einmal**. Der Glint wird in lokalen Koordinaten fest oben auf dem Umfang gezeichnet. Geometrie wird nie pro Frame neu aufgebaut.                                                            |
| Normaler Glow (`lastRatio` gesetzt, kein Cheer)     | Container-Alpha atmet mit `0.5 Hz`; **Rotation = 0**, **Scale = 1**, Glint bleibt statisch oben.                                                                                                                                  |
| Cheer-Zustand                                       | `updateAura()` rotiert ausschließlich hier den Aura-Parent und pulsiert dessen Scale. Weil der Glint lokal fest oben liegt, wandert er durch die Parent-Rotation genau einmal — keine doppelte Winkelanwendung in `redrawAura()`. |
| Reduced Motion / dynamischer Toggle mitten im Cheer | Sofortiger Snap auf Alpha-Multiplikator `1`, `rotation = 0`, `scale = 1`; keine Restphase und kein veralteter Cheer-Frame. Die Stroke-Basisalphas erhalten weiterhin das Compositing-Ziel von ungefähr `0.38`.                    |
| Cheer → Idle mit persistentem `lastRatio`           | Rotation/Scale sofort neutralisieren; normaler `0.5 Hz`-Alpha-Breath läuft weiter. Ohne `lastRatio` wird die Aura verborgen.                                                                                                      |

Der Intensitätsfaktor `f` wird beim Geometrie-/State-Redraw in die Stroke-
Basisalphas eingerechnet. Das per Frame animierte Parent-Alpha ist nur der
Breath-/Cheer-Multiplikator. So bleibt das Vollkraft-Compositing-Ziel von
ungefähr `0.38` erhalten und Pixi-Graphics wird nicht pro Frame retesselliert.

**Owner-Review** der korrigierten Spec **vor** jeder Code-Zeile. **Kein** P1-7-Produktion-Code existiert aktuell.

---

## 5. Verifizierter Backlog (in Owner-Priorität)

| #   | Backlog-Eintrag                                 | Status / Hinweis                                                                                                                                                                                                                                                                                                                                    |
| --- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Masked-Production-Bug**                       | Produktion zeigt `mask`; Owner verlangt vollständige `masked`-Climber. Alle 12 Texturen hydratisieren/verifizieren und Default selektiv umstellen, ohne `vector`/`sprite`/`mask`-Previews zu brechen (§4.0).                                                                                                                                        |
| 2   | **P1-7 Glow (leuchtender Climber-Ring)**        | Spec-Korrektur (§4.5) → Owner-Approval → Spark/fähige Ersatzlane schreibt fokussierte RED-Tests → Orchestrator verifiziert und integriert Test-Commit → MiniMax ändert nur `ClimberView.ts` → unabhängiger Free-Reviewer → Findings durch einen weiteren Agenten.                                                                                   |
| 3   | **Proportionales Klettern — Korrektheit offen** | `calculate_proportional_step` leitet Progress aus `score / MAX_POINTS` ab, aber Scoring hat Speed-/Streak-/Bonus-Multiplikatoren. `PyramidScene.position` nutzt `proportionalStep`, einige Transitions/Persistenz-Pfade nutzen noch `team.step`. Stale Branch/Commit `c59670e7d` ist **nicht** auf main; adaptieren, nicht wholesale cherry-picken. |
| 4   | **Deep-Sea-Finale — Streak/Spark-Geometrie**    | Winziger Polish-Fix. Stale Commit `27d138c70` existiert off main, adaptieren selektiv.                                                                                                                                                                                                                                                              |
| 5   | **P1-5 Items (Gameplay-Epic)**                  | **Kein** Polish-Microfix. Client konsumiert/emittiert lokal ohne Target; Rust-Items-Handler ist no-op Stub; Pickup-Texture/Grant-Pfad unvollständig. Entweder end-to-end liefern oder Fake-Controls separat-freigegeben verstecken.                                                                                                                 |

### 5.1 Stale-Handling-Regel [F]

Stale-Branches/-Commits (`3069f5251`, `c59670e7d`, `27d138c70`) **niemals wholesale cherry-picken**. Immer:

1. Diff gegen main inspizieren.
2. Design-Absicht identifizieren.
3. Selektiv in den aktuellen Stand reapplizieren — pro Datei **eine** Basis-Fassung wählen (LESSONS R28).
4. Vor jedem Push die betroffene Vitest-Suite über `rtk proxy` ausführen und
   Roh-Ausgabe plus Exit-Code sichern.

---

## 6. Sicherheits- und Quota-Snapshots

### 6.1 MiniMax-M3-Quota [S, frisch prüfen]

Stand Session-Ende: **99 %** aktuelles Intervall, **78 %** wöchentlich.

Re-Check vor jedem Dispatch:

```bash
rtk proxy mmx quota show --non-interactive --quiet --output json
```

### 6.2 Eingebettete Remote-Credentials — harte Verbote [F]

- **Niemals** `git remote -v` ausführen. Das Output enthält eine **eingebettete Remote-Credential** (siehe AGENTS.md §Gotchas und LESSONS-lanes §6 zur Mirror-Trennung).
- **Niemals** Codex-Rollout/Session-Metadaten lesen — enthalten dieselbe Credential.
- **Niemals** eine Credential ausgeben — auch nicht redigiert.
- **Warnung an Owner:** die Credential wurde in einer früheren Sitzung
  versehentlich exponiert. **Owner muss sie vor der nächsten privilegierten
  Remote-Nutzung bzw. vor dem nächsten Push rotieren.**

### 6.3 Healthmap-Snapshots [S, frisch prüfen]

| Lane                          | Letzter Stand                                         | Hinweis                                                                                            |
| ----------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `claude-quota-healthmap`      | `codex/Plus = false`, `AGY = false`, `Cursor = false` | **Frisch prüfen** vor jedem Fanout — AGY/Cursor nur bei aktuellem `true`.                          |
| Spark (`gpt-5.3-codex-spark`) | **separater Subscription-Bucket**                     | **Niemals** aus generischer Codex-Health ableiten. Vor Nutzung **eigene Mini-Probe** (siehe §7.2). |
| MiniMax-M3                    | siehe §6.1                                            | via `rtk proxy mmx quota show --non-interactive --quiet --output json`.                            |

### 6.4 Free-Lane-Snapshot und Rollen [S, vor Dispatch frisch proben]

Zum Session-Ende waren folgende **Provider-Familien** gesund: Alibaba intl,
Cerebras, DashScope, DeepSeek, Fireworks, Groq, HuggingFace, InternLM,
Kilo-Free, Mistral, Nebius, NVIDIA, OpenRouter, OpenTyphoon, OVH anon,
PublicAI, SiliconFlow, Zhipu sowie lokale/`none`-Lanes. Das ist nur ein Snapshot,
kein Dispatch-Versprechen.

- Vor Nutzung jede Provider-Familie mit ihrer aktuellen Vertrags-/Health-Probe
  prüfen. AGY und Cursor nur einplanen, wenn die frische Healthmap `true` meldet.
- Wenn nützlich, **6–10 disjunkte Micro-WPs/Reviews aus unterschiedlichen
  Provider-Familien** parallelisieren. Rollen aufteilen: strukturelle Prüfung,
  Fakten-/Source-Check, CLI-Vertrag, Security, State-Machine, Visual/a11y,
  Performance, Tests und finaler Diff-Review.
- Keine zwei Lanes bearbeiten oder prüfen dasselbe Paket ohne unterschiedlichen,
  ausdrücklich benannten Review-Lens. Keine doppelte Arbeit und keine
  gleichzeitigen Shared-File-Writer.
- Eine Provider-Störung stoppt nie die Mission. Andere Lanes folgen ihrem
  eigenen dokumentierten Retry-Vertrag; erschöpfte Provider nicht hämmern.
- Proprietären Code niemals an `untrusted`-markierte Lanes senden. Für solche
  Lanes nur öffentliche oder vollständig abstrahierte Fragestellungen verwenden.

---

## 7. Agent-Strategie und Lane-Disziplin

### 7.1 Kernrollen [F]

- **MiniMax-M3:** eine klar begrenzte Implementation-Lane in eigenem Worktree.
- **AGY Gemini 3.6 Flash:** zweite Programmier-Lane für ein dateidisjunktes
  Implementierungs-WP oder einen späteren Review-Fix, nur bei frischem Health-
  PASS. Nie parallel auf einer MiniMax-/Spark-Datei.
- **ChatGPT Spark (`gpt-5.3-codex-spark`):** fokussierte RED-Test-Lane;
  **separate Subscription**, nicht Plus.
- **Claude Code:** **nur Orchestrator**, kein Self-Writing. Decompose über
  `rtk proxy claude-workpackage`, Quota-Check vor Dispatch, Worktree pro Writer,
  **nur Orchestrator merged**, unabhängige Regates, Review-Fixes durch
  **anderen** Agent als Autor.

### 7.2 Exakte sichere Spark-Invocation [F]

Aus `/root/.claude/agents/codex-gpt5-spark.md`:

```bash
rtk proxy claude-sandbox --profile agent-handler -- \
  codex exec -m gpt-5.3-codex-spark \
    --dangerously-bypass-approvals-and-sandbox \
    --cd <worktree> "<prompt>"
```

**Harte Verbote:**

- **Niemals** zusätzliche `--sandbox workspace-write` / `--sandbox read-only`-Flags unter `claude-sandbox` einfügen → inner bwrap scheitert an `apparmor_restrict_unprivileged_userns=1`.
- **Niemals** `--ask-for-approval` (existiert nur im interaktiven Modus).
- `--dangerously-bypass-approvals-and-sandbox` **muss** gesetzt sein — das ist genau der extern-sandboxed Fall.

Exakte AGY-Invocation bei frischem Health-PASS:

```bash
rtk proxy agy-run -p "<prompt>" --model gemini-3.6-flash-<low|medium|high>
```

Für AGY niemals `--effort` verwenden und den Prompt niemals über stdin/pipes
zuführen. Der Effort ist ausschließlich der Model-Suffix `low`, `medium` oder
`high`.

### 7.3 Mini-Probe-Pattern [F]

Vor jedem Cross-Provider-Fanout:

1. Provider mit der Probe aus seinem eigenen Lane-Vertrag prüfen und das
   Ergebnis im WP-Bericht festhalten.
2. **Spark-Sondervertrag:** Nach dem ersten Non-OK dieselbe Invocation exakt
   einmal wiederholen. Nach dem zweiten Fehlschlag Spark als down markieren und
   einen anderen frisch gesunden Provider verwenden.
3. Für alle anderen Lanes gilt deren eigener bounded Retry-/Quota-Vertrag.
   Erschöpfte Provider nicht weiter anfragen.
4. Ein einzelner Provider-Fehler ist niemals eine Mission-Stop-Bedingung;
   unabhängige Pakete und Cross-Provider-Fallbacks laufen weiter.

### 7.4 Write-Lane-Disziplin [F]

- Pro Writer **eigener Worktree**, Branch nach Schema `feat/p<n>-<slug>` oder `fix/<slug>`.
- **Keine zwei Writer teilen eine Datei gleichzeitig** — sonst Concurrency-Konflikte und verlorene Edits.
- **Nur der Orchestrator merged** — kein Auto-Merge in Render-/Tween-Dateien (LESSONS R24).
- Vor jedem Merge `rtk proxy git status --porcelain` (LESSONS R22).
- Konflikte per Datei (eine Basis + Feature-Diff reapplizieren), nie Zeilen-Union (LESSONS R28).
- Gate-Exits über `rtk proxy <vollständiges-kommando>` erfassen; Roh-Ausgabe und
  Exit-Code gehören in den Bericht (LESSONS R28).

### 7.5 P1-7 TDD- und Review-Sequenz [F]

Nach der korrigierten Spec und expliziter Owner-Freigabe gilt diese serielle
Ownership-Kette:

1. Spark besitzt einen isolierten Test-Branch/-Worktree und ändert zuerst nur
   `ClimberView.test.ts`. Bei Spark-down übernimmt nach §7.3 eine andere fähige,
   frisch gesunde Test-Lane. Sie committet fokussierte Tests im **RED**-Zustand.
2. Der Orchestrator führt den fokussierten Test selbst aus, bestätigt den
   erwarteten RED-Grund und integriert den Test-Commit in die Implementierungs-
   basis. Ein Test, der bereits grün ist oder aus dem falschen Grund scheitert,
   wird nicht weitergereicht.
3. MiniMax arbeitet in einem separaten Implementierungs-Worktree, der die
   bestätigten RED-Tests enthält, und ändert **nur `ClimberView.ts`** bis GREEN.
4. AGY erhält bei frischem Health-PASS ein **dateidisjunktes** Implementierungs-
   WP, etwa den nach Impact-Analyse abgegrenzten Masked-Asset-/Defaultpfad, oder
   später einen serialisierten Review-Fix. AGY arbeitet nie gleichzeitig auf
   `ClimberView.ts` oder der Spark-Testdatei. Ist kein echtes disjunktes Paket
   vorhanden, wartet AGY bis zur Review-Fix-Welle.
5. Ein Free-Reviewer eines anderen Providers prüft Implementation, State-Machine,
   Scope und Gates read-only. Findings behebt ein weiterer Agent, nicht der
   MiniMax-Autor und nicht der Reviewer.
6. Keine zwei Writer arbeiten gleichzeitig an derselben Datei; Test-Integration,
   Implementation, Review-Fix und Merge sind strikt seriell.

---

## 8. Stale-Branches & Worktrees (Sicherheitsinventar)

| Branch / Pfad                                             | Status                                        | Aktion                                                                  |
| --------------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------- |
| `docs/claude-session-handoff-20260808` (dieser Worktree)  | Review-Branch; Status vor Merge frisch prüfen | Orchestrator reviewt und merged; danach Main-Pfad aus §9.3 verwenden.   |
| `docs/p17-climber-glow-design` @ `940357c68`              | clean, ahead 1, nicht gemergt                 | Spec-Korrektur (§4.5) zuerst, dann Owner-Approval, dann Implementation. |
| `feat/p26-tween`                                          | gemergt in `25c4f9967`                        | historisch, nicht mehr aktiv.                                           |
| `feat/items-render`, `feat/items-ui`, `feat/items-assets` | gemergt                                       | historisch, Backlog #5 betrifft noch offene Items-Logik.                |
| Stale `3069f5251`, `c59670e7d`, `27d138c70`               | off main                                      | **Niemals** wholesale cherry-picken (§5.1).                             |

---

## 9. Stop-Bedingungen, Non-Goals, Handoff-Pfad

### 9.1 Stop-Bedingungen für die nächste Session

- Die erforderliche Owner-Freigabe der korrigierten P1-7-Spec fehlt → kein
  P1-7-Produktion-Code.
- Aktueller Dirty-State überlappt einen geplanten Writer-Pfad oder ein User-File
  würde überschrieben → STOPP und Owner fragen.
- Diff enthält unerwartete Pfade/Symbole oder überschreitet das genehmigte WP →
  STOPP, nicht eigenmächtig erweitern.
- Aura-Clock, Glint-Rotation, Cheer-Cleanup oder dynamischer Reduced-Motion-
  Toggle sind noch semantisch ungeklärt → STOPP vor RED-Test/Implementation.
- Touched-file-Diagnostics enthalten neue Fehler gegenüber der **frisch
  erfassten aktuellen Baseline** → STOPP. Keine feste Liste von exakt drei
  Dateien/Subsystemen als Freifahrtschein verwenden.
- Frischer GitNexus-Impact ist **HIGH** oder **CRITICAL** → pausieren, Owner mit
  Blast-Radius warnen und erst nach Approval fortsetzen.
- Nach bounded, vertragsgemäßen Cross-Provider-Fallbacks bleibt keine fähige
  Lane für das konkrete WP → BLOCKED/ESCALATE. Der Ausfall eines einzelnen
  Providers, einschließlich Spark, MiniMax, AGY oder Cursor, stoppt die Mission
  nicht.

### 9.2 Non-Goals

- Diese Session hat **keinen** Code in `ClimberView.ts` geschrieben → nächste Session ändert das auch nur, wenn §4.5 vollständig und Owner-Approval vorliegt.
- Keine neuen Wire-Events / Protokoll-Änderungen.
- Kein `BlurFilter`, kein Shader, kein neuer Layer-Label.
- Kein wholesale Cherry-Pick der drei stale Commits.
- Kein Push, kein Merge vom Worker aus — **nur der Orchestrator**.

### 9.3 Handoff-Pfad

**Finaler lesbarer Pfad nach dem Orchestrator-Merge:**

```
/nvmetank1/projects/Razzoozle/source/docs/handoff/CLAUDE-CODE-PYRAMID-POLISH-HANDOFF-2026-08-08.md
```

Der Branch `docs/claude-session-handoff-20260808` ist nur der Review-/Merge-
Transport. Solange der Commit noch nicht auf main gemergt ist, darf der nächste
Orchestrator ersatzweise die gleichnamige Datei aus dem Handoff-Worktree lesen.
Nach dem Merge gilt ausschließlich der Main-Pfad oben als Publikationspfad.

---

## 10. Startup-Prompt (copy-paste, fenced)

Der folgende Block ist ein Startup-Runbook, nicht die alleinige Source-of-Truth.
Er ist zusammen mit der host-lokalen `AGENTS.md`, der Owner-freigegebenen Spec
und `LESSONS-lanes.md` auszuführen.

```text
Projekt: /nvmetank1/projects/Razzoozle/source
Rolle: Claude Code orchestriert und schreibt keinen Produktcode. Spark schreibt
zuerst RED-Tests; MiniMax-M3 und AGY Gemini 3.6 Flash erhalten getrennte,
dateidisjunkte Programmier-WPs; Free-Lanes prüfen mit getrennten Review-Lenses.

VOR DEM ERSTEN EDIT (zwingend, in dieser Reihenfolge):

1) Arbeitsverzeichnis und kanonische Quellen
   Setze das cwd über das Tool/die Session auf
   /nvmetank1/projects/Razzoozle/source. Kein Shell-cd verwenden.

   rtk proxy pwd
   rtk proxy git status --short --branch
   rtk proxy git rev-parse HEAD

   # Pflichtlektuere. Die host-lokale AGENTS.md ist autoritativ und kann von
   # einer Worktree-Kopie abweichen.
   rtk proxy cat /nvmetank1/projects/Razzoozle/source/AGENTS.md
   rtk proxy cat /nvmetank1/projects/Razzoozle/source/docs/handoff/LESSONS-lanes.md

   # Finaler Handoff-Pfad nach Merge:
   rtk proxy test -f /nvmetank1/projects/Razzoozle/source/docs/handoff/CLAUDE-CODE-PYRAMID-POLISH-HANDOFF-2026-08-08.md
   rtk proxy cat /nvmetank1/projects/Razzoozle/source/docs/handoff/CLAUDE-CODE-PYRAMID-POLISH-HANDOFF-2026-08-08.md
   # Nur wenn der Test zeigt, dass der Main-Pfad noch nicht existiert, diesen
   # Review-Worktree-Fallback lesen:
   rtk proxy cat /nvmetank1/projects/Razzoozle/source/.claude/worktrees/claude-session-handoff-20260808/docs/handoff/CLAUDE-CODE-PYRAMID-POLISH-HANDOFF-2026-08-08.md

   rtk proxy cat /nvmetank1/projects/Razzoozle/source/docs/design/visual-polish-wps.md
   rtk proxy cat /nvmetank1/projects/Razzoozle/source/.claude/worktrees/p17-climber-glow-design/docs/design/pyramid-climber-glow-ring.md

2) Schutzregeln (harte Verbote)
   - KEINE Edits an .claude/state/HANDOFF.md, AGENTS.md, CLAUDE.md oder
     docs/handoff/GROK-DONE-BOARD.md (Owner-Dateien, siehe Handoff §3).
   - Die vier p17-mask-*.png wurden vom Orchestrator recoverable in den
     Papierkorb verschoben. Keine weitere Cleanup-Aktion; nur Status frisch
     neu ausführen.
   - KEIN 'git remote -v' (Credential-Exposition).
   - KEIN Lesen von Codex-Rollout/Session-Metadaten (enthalten Credential).
   - KEINE Ausgabe einer Credential in welcher Form auch immer.
   - WARNUNG AN OWNER: Die eingebettete Remote-Credential wurde in einer
     frueheren Sitzung exponiert und muss vor der naechsten privilegierten
     Remote-Nutzung bzw. vor dem naechsten Push rotiert werden. Dies nur melden,
     nicht selbst handeln.
   - GROK-DONE-BOARD.md und CLAUDE-CODE-NEXT.md sind stale - niemals als Work-Quelle nutzen.
   - Stale Commits 3069f5251, c59670e7d, 27d138c70 NIEMALS wholesale cherry-picken (Handoff §5.1).

3) Quota und Health frisch pruefen (Snapshots sind veraltet)
   rtk proxy mmx quota show --non-interactive --quiet --output json
   rtk proxy claude-quota-healthmap

   # Mini-Probe Spark (separater Subscription-Bucket, nie aus generischer Codex-Health ableiten):
   rtk proxy claude-sandbox --profile agent-handler -- \
     codex exec -m gpt-5.3-codex-spark --dangerously-bypass-approvals-and-sandbox \
       --cd /nvmetank1/projects/Razzoozle/source \
       "Reply with only the single token: PONG"

   # Spark-Retry-Vertrag: bei erstem Fehlschlag exakt dieselbe Invocation genau
   # einmal wiederholen. Nach dem zweiten Fehlschlag Spark als down markieren
   # und einen anderen frisch gesunden Provider nutzen. Kein einzelner
   # Provider-Ausfall stoppt die Mission.

   # AGY nur bei frischem Healthmap-PASS. Exakte Form; nie --effort, nie stdin:
   rtk proxy agy-run -p "<prompt>" --model gemini-3.6-flash-<low|medium|high>

   # Andere Lanes folgen ihrem eigenen bounded Retry-Vertrag. Erschoepfte
   # Provider nicht haemmern. AGY/Cursor nur bei frischem true.

4) Provider-diverser Mini-DAG
   rtk proxy claude-workpackage "<kleines dateigebundenes WP>"
   Nutze bei echtem Nutzen 6-10 disjunkte Micro-WPs/Reviews aus verschiedenen
   gesunden Provider-Familien: Alibaba intl, Cerebras, DashScope, DeepSeek,
   Fireworks, Groq, HuggingFace, InternLM, Kilo-Free, Mistral, Nebius, NVIDIA,
   OpenRouter, OpenTyphoon, OVH anon, PublicAI, SiliconFlow, Zhipu, local/none.
   Trenne Rollen in Structural, Factual, CLI, Security, State-Machine,
   Visual/a11y, Performance, Tests und Diff. Keine Duplikate. Proprietaeren Code
   nie an untrusted Lanes senden. Keine parallelen Shared-File-Writer.

5) Top-Prioritaet vor P1-7: Masked-Production-Bug
   Produktion zeigt aktuell standalone `figureMode=mask`; Owner verlangt volle
   Maya-Climber mit `figureMode=masked`.
   - Alle 12 masked Texturen in Asset-Hydration, Alias-Uebersetzung und Renderpfad
     verifizieren.
   - Produktions-/Defaultpfad selektiv umstellen.
   - Preview-Modi vector/sprite/mask unveraendert erhalten.
   - Spark/fähige Ersatzlane schreibt fokussierte RED-Tests im isolierten
     Test-Worktree. Orchestrator verifiziert RED und integriert den Test-Commit.
   - MiniMax erhaelt genau ein begrenztes Implementierungs-WP.
   - AGY erhaelt bei Health-PASS ein anderes dateidisjunktes Implementierungs-
     oder spaeteres Review-Fix-WP. Wenn keine echte Dateidisjunktheit moeglich
     ist, seriell arbeiten; niemals zwei Writer auf derselben Datei.
   - Ein anderer Free-Provider reviewt; Findings fixt ein weiterer Agent.

6) Danach P1-7 Spec korrigieren und freigeben lassen
   WP-A: ein anderer Agent als der MiniMax-Autor korrigiert nur
   docs/design/pyramid-climber-glow-ring.md auf docs/p17-climber-glow-design:
   statischer Top-Glint, Parent-Rotation nur bei Cheer, normaler 0.5-Hz-Alpha-
   Breath, dynamischer Reduced-Motion-Snap, Cheer-Cleanup, kein Per-Frame-
   Geometry-Redraw. WP-B reviewt diese Spec read-only.
   Owner muss das Resultat explizit freigeben. Ohne Approval kein P1-7-Code.

7) P1-7 TDD und Implementation nach Owner-Approval
   rtk proxy git fetch -q origin main
   rtk proxy git worktree add .claude/worktrees/p17-climber-glow-tests origin/main -b test/p17-climber-glow
   Spark schreibt dort zuerst nur fokussierte RED-Tests. Orchestrator fuehrt sie
   selbst aus, bestaetigt den richtigen RED-Grund und integriert den Test-Commit.

   rtk proxy git worktree add .claude/worktrees/p17-climber-glow origin/main -b feat/p17-climber-glow
   Der Implementierungs-Worktree muss den bestaetigten RED-Test-Commit enthalten.
   MiniMax aendert nur ClimberView.ts. AGY arbeitet nur an einem disjunkten WP
   oder spaeter serialisiert als Review-Fixer. Ein anderer Free-Provider reviewt.

8) GitNexus-Disziplin
   Vor JEDEM bearbeiteten Symbol: gitnexus_impact mit direction=upstream.
   Risiko HIGH/CRITICAL: pausieren, Owner mit Blast-Radius warnen, Approval abwarten.
   Vor JEDEM Commit: gitnexus_detect_changes.

9) Completion Gates (frisch; Roh-Ausgabe + Exit-Code in den Bericht)
   rtk proxy pnpm --dir packages/web exec vitest run <fokussierte-testpfade>
   rtk proxy pnpm --dir packages/web exec vitest run src/experiences/pyramid
   rtk proxy pnpm --dir packages/web exec prettier --check <geaenderte-pfade>
   rtk proxy pnpm --dir packages/web exec oxlint <geaenderte-pfade>

   # Touched diagnostics vor und nach dem Diff mit demselben aktuellen Kommando
   # vergleichen; keine feste DeepSea/Items/Wire-Dateiliste voraussetzen.
   rtk proxy pnpm --dir packages/web run types

   rtk proxy pnpm tokens:validate
   rtk proxy pnpm tokens:hex-lint
   rtk proxy pnpm tokens:wasm
   rtk proxy pnpm tokens:morph
   rtk proxy pnpm tokens:neural
   rtk proxy pnpm tokens:ai-audit
   rtk proxy pnpm tokens:daemon
   rtk proxy git diff --check origin/main...HEAD
   rtk proxy git status --short --branch

   Visual/Browser-Gates:
   - Masked-Bug: masked + mask + vector + sprite im selben Harness.
   - P1-7: lastRatio undefined/0/0.5/1 + Cheer.
   - 1600x900 und Mobile 375x667 DPR2, 390x844 DPR3, 440x956 DPR3.
   - prefers-reduced-motion waehrend laufendem Cheer dynamisch an/aus schalten;
     sofortigen Snap und sauberen Resume/Cleanup belegen.
   - Multi-Frame-Phase-Captures fuer normalen 0.5-Hz-Breath und Cheer-Rotation/
     Scale; R20-Crops muessen die Aura fuellen.
   - Generischen Browser-pageerror-Listener am Harness registrieren und alle
     Events berichten; keinen unbestaetigten Scriptnamen voraussetzen.
   - 8 Climber im identischen Harness mehrfach messen: Median >=30 FPS UND nicht
     mehr als 2 FPS unter der historischen 33.55-FPS-Baseline (also >=31.55).
   - Repo-vertraglichen Secret-Scan auf neuen Commits durch rtk proxy ausfuehren.

10) Stop-Bedingungen
   Stoppe bei fehlender Owner-Spec-Freigabe, Dirty-Overlap, unerwartetem Scope,
   ungeloester Aura-State-Machine, neuen touched-file Diagnostics, HIGH/CRITICAL
   Impact bis zur Owner-Warnung/Approval oder wenn nach bounded Cross-Provider-
   Fallbacks keine faehige Lane verbleibt. Ein einzelner Provider-Ausfall ist
   kein Stop-Grund.

11) Merge und Bericht
   Merge NUR nach unabhaengigem PASS, ohne User-File-Aenderungen (Handoff §3).
   Orchestrator merged (KEIN Worker-Push/Worker-Merge).
   Bericht: exakte Gate-Kommandos, Roh-Ausgaben, Exit-Codes, RED/GREEN-Beweis,
   R20-Crops, Browser-Events, Median-FPS und Commit-SHAs.
   Bei echtem DONE:
   rtk echo_speak "Pyramid polish handoff mission completed with verified gates"
```

---

## 11. Anhang — Verweise und Constraints

- **Source-of-Truth Commits:** §1.2.
- **Scope-Tabelle 12 Pfade:** §2.5.
- **Stale-Branch-Liste:** §5.1, §8.
- **LESSONS-Lanes (Pflichtlektüre):** `docs/handoff/LESSONS-lanes.md` (R1–R28).
- **AGENTS.md (verbindlich):** `/nvmetank1/projects/Razzoozle/source/AGENTS.md` (Haupt-Tree, nicht im Handoff-Worktree).
- **P1-7-Design-Spec:** `docs/design/pyramid-climber-glow-ring.md` im Branch `docs/p17-climber-glow-design`.
- **Visual-Polish-WPs (geltende Verbote):** `docs/design/visual-polish-wps.md`.
- **Spark-Agent-Vertrag:** `/root/.claude/agents/codex-gpt5-spark.md`.
- **Owner-Hinweis (Credential-Rotation):** siehe §6.2.
