# Claude-Code-Pyramid-Polish-Fortsetzung — Handoff 2026-08-08

**Worktree:** `/nvmetank1/projects/Razzoozle/source/.claude/worktrees/claude-session-handoff-20260808`
**Branch:** `docs/claude-session-handoff-20260808` (abgeleitet von `origin/main` @ `25c4f9967`)
**Empfänger:** Folge-Session Claude Code (Orchestrator, kein Schreiber)
**Owner:** Raz (Haupttree live, dirty Dateien siehe §3)
**Schreiber:** Codex-Vorgänger-Session (MiniMax-M3 + AGY + Cursor + DashScope Kimi + freie Lanes)
**Stand:** 2026-08-08

Dieses Dokument ist die alleinige Fortsetzungs-Quelle für die nächste Claude-Code-Session. Es ist **selbstständig lauffähig** — die Bootstrap-Sequenz am Ende (§10) deckt alle Schritte ab, die der Owner sonst mündlich geben würde.

> Hinweis Owner: Ignorierte AI/Orchestration-Files (CLAUDE.md, AGENTS.md, GEMINI.md) sind am Repo-Root gegited. In frischen Worktrees fehlen sie, deshalb unten Worktree-First-Symlink-Hinweis.

---

## 1. Quellen-der-Wahrheit — Commits und Baseline

### 1.1 Repo-Zustand zum Handoff-Zeitpunkt

| Gegenstand | Wert |
|---|---|
| `main` HEAD (lokal + origin) | `25c4f99678cf1af5fe52f367fb6224cd1253cbb8` |
| `origin/main` HEAD | `25c4f99678cf1af5fe52f367fb6224cd1253cbb8` |
| Session-Beginn (Baseline) | `30815a918b4f8258a5079a40925d42e29d1223a1` |
| Handoff-Worktree-Branch | `docs/claude-session-handoff-20260808` |
| P1-7-Design-Branch | `docs/p17-climber-glow-design` |
| P1-7-Design-Worktree | `/nvmetank1/projects/Razzoozle/source/.claude/worktrees/p17-climber-glow-design` |
| P1-7-Design-Commit | `940357c681cd9457d117231551d9fbdbaa2765be` |

### 1.2 Commit-Sequenz `main` zwischen Baseline und HEAD (vollständig, vom Owner geliefert)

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

Die Liste in 1.2 ist **Source-of-Truth**, vom Owner verifiziert. Andere Behauptungen in §2/§4/§5 tragen eine Markierung:

- **[F]** Session-Fakt, im Handoff-Worktree reproduzierbar (`git show`, `git log`).
- **[S]** Snapshot zum Zeitpunkt der Session — vor Verwendung frisch prüfen (`mmx quota show`, `claude-quota-healthmap`, `git status`).

---

## 2. Erledigte Session-Arbeit (Pyramid-Polish-Welle 1)

### 2.1 Methodik [F]

- Unterbrochene Vor-Claude-Code-Arbeit **rekonstruiert**, nicht auf stale „Done-Boards" vertraut.
- Gitea-Workpackages #1338 und #1339 angelegt, gemeldet, zurückgelesen, geschlossen.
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

Nach dem Fix messen Tests **Bounds, Cycles, Alpha-Envelopes, obere Motion-Limits**.
Visueller Beleg: `17781 / 18096` Pixel pro 500 ms ändern sich auf dem Ground-Crop, das sind `6.74 % / 6.85 %` (Vorher: `17 / 20` — fast tot).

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

### 2.4 Endgültige Evidenz [F]

| Metrik | Wert |
|---|---|
| Fokussierte P2-6-Tests | 77 / 77 grün |
| Test-Dateien gesamt | 221 grün, 2 skipped |
| Tests gesamt | 2546 grün, 5 skipped |
| Prettier + Oxlint (12 geänderte Dateien) | alle grün |
| Token-Gates | 7 / 7 grün |
| Performance (8 aktive Climber, 1600 × 900 DPR 1) | **33.55 FPS** |
| R20 DPR2 Crop-Diff | `46206` Pixel, `3.82 %` |
| Gitleaks (9 Commits) | keine Secrets |

**Globales Web-`tsc`:** nur **vorher existierende**, nicht zusammenhängende Diagnostics in **DeepSea, Items, Wire** bleiben rot. **Keine** berührte Ground- oder P2-6-Datei erscheint in der Diagnose-Liste. Das ist **Baseline**, nicht „global green" — bitte nicht als „alles grün" verkaufen.

### 2.5 Scope-Tabelle: 12 exakte Pfade [F]

Diff `30815a918..25c4f9967 --name-only`:

| # | Pfad |
|---|---|
| 1 | `packages/web/src/experiences/pyramid/rendering/ClimberView.ts` |
| 2 | `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts` |
| 3 | `packages/web/src/experiences/pyramid/rendering/__tests__/ClimberView.test.ts` |
| 4 | `packages/web/src/experiences/pyramid/rendering/__tests__/PyramidScene.test.ts` |
| 5 | `packages/web/src/experiences/pyramid/rendering/atmosphere/PyramidAtmosphereController.ts` |
| 6 | `packages/web/src/experiences/pyramid/rendering/atmosphere/__tests__/pyramid-inhabitants.test.ts` |
| 7 | `packages/web/src/experiences/pyramid/rendering/atmosphere/pyramid-atmosphere.constants.ts` |
| 8 | `packages/web/src/experiences/pyramid/rendering/atmosphere/pyramid-ground.controller.ts` |
| 9 | `packages/web/src/experiences/pyramid/rendering/climberReaction.ts` |
| 10 | `packages/web/src/experiences/pyramid/rendering/climberSlots.ts` |
| 11 | `packages/web/src/features/motion/TweenController.test.ts` |
| 12 | `packages/web/src/features/motion/TweenController.ts` |

---

## 3. Dirty Files — Owner-Schutzliste (NICHT ANFASSEN)

Aktueller `git status --short --branch` des **Haupt-Trees** (Owner-Pflicht, diese Session darf dort nicht arbeiten):

```
 M .claude/state/HANDOFF.md
 M AGENTS.md
 M CLAUDE.md
?? docs/handoff/GROK-DONE-BOARD.md
```

Plus vier temporäre Root-PNGs (`p17-mask-{1600x900,375x667,390x844,440x956}.png`) aus dieser Codex-Session — der **Orchestrator entfernt sie vor finaler Übergabe**, nicht diese Session.

### 3.1 Erwartete finale Dirty-Liste

Nach Owner-Bereinigung (Root-PNGs weg) **muss** der Haupt-Tree exakt diese vier Einträge zeigen:

```
 M .claude/state/HANDOFF.md
 M AGENTS.md
 M CLAUDE.md
?? docs/handoff/GROK-DONE-BOARD.md
```

**Achtung — keine Annahmen:** die nächste Session muss `git status` neu ausführen, statt dieser Liste zu vertrauen. Wenn der Owner etwas geändert hat, ist das sein Recht.

### 3.2 Handoff-Worktree (dieser Branch)

```
## docs/claude-session-handoff-20260808...origin/main
nothing to commit, working tree clean
```

**Verboten** in diesem Worktree:

- `M .claude/state/HANDOFF.md`, `M AGENTS.md`, `M CLAUDE.md` berühren — das sind Owner-Dateien, sie liegen im Haupt-Tree, nicht hier.
- `git remote -v` (siehe §6.2).
- Codex-Rollout/Session-Metadaten lesen (siehe §6.3).
- `docs/handoff/GROK-DONE-BOARD.md` und `docs/handoff/CLAUDE-CODE-NEXT.md` **als Arbeitsgrundlage** verwenden — beide sind stale, sie dürfen nur als historische Referenz zitiert werden, niemals Work-Quelle.

---

## 4. Aktuell offene visuelle Arbeit — P1-7 Glow

### 4.1 Root Cause [F]

`ClimberView.redrawAura()` nutzt `teamTint`. Das rote Team zeigt einen **roten harten Ring**. Es ist **kein Debug-HitArea**. Vor jeder Code-Änderung am Konstruktor, `updateTweens`/`updateAura`, `updateCheer`, `resetTransientFx`: **frischen `gitnexus_impact`-Lauf** machen.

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

| Punkt | Ergänzung in Spec |
|---|---|
| Per-Frame-Update | `updateAura(nowMs)` wird **explizit von `updateTweens` aufgerufen** (sonst steht die Aura). |
| Normaler Glow (`lastRatio` gesetzt, kein Cheer) | Alpha atmet mit `0.5 Hz`, **Rotation = 0**, **Scale = 1**, **Glint statisch oben**. |
| Cheer-Zustand | zusätzlich Rotation und Scale-Pulse, Glint wandert mit. |
| Reduced Motion | `alpha = 1`, `rotation = 0`, `scale = 1`, Glint auf Winkel 0. |
| `redrawAura` | baut **nur** Geometrie, zeichnet **nicht** jeden Frame neu. |
| Cheer → Idle mit `lastRatio` persistent | Aura atmet weiter, Glint/Rotation/Scale werden auf neutral zurückgesetzt. |

**Owner-Review** der korrigierten Spec **vor** jeder Code-Zeile. **Kein** P1-7-Produktion-Code existiert aktuell.

---

## 5. Verifizierter Backlog (in Owner-Priorität)

| # | Backlog-Eintrag | Status / Hinweis |
|---|---|---|
| 1 | **P1-7 Glow (leuchtender Climber-Ring)** | Owner-Wahl als Nächstes. Spec-Korrektur (siehe §4.5) zuerst, dann Owner-Approval, dann MiniMax-Implementation im frischen Worktree + Spark-Test-Review. |
| 2 | **Proportionales Klettern — Korrektheit offen** | `calculate_proportional_step` leitet Progress aus `score / MAX_POINTS` ab, aber Scoring hat Speed-/Streak-/Bonus-Multiplikatoren. `PyramidScene.position` nutzt `proportionalStep`, einige Transitions/Persistenz-Pfade nutzen noch `team.step`. Stale Branch/Commit `c59670e7d` ist **nicht** auf main; adaptieren, nicht wholesale cherry-picken. |
| 3 | **Deep-Sea-Finale — Streak/Spark-Geometrie** | Winziger Polish-Fix. Stale Commit `27d138c70` existiert off main, adaptieren selektiv. |
| 4 | **P1-5 Items (Gameplay-Epic)** | **Kein** Polish-Microfix. Client konsumiert/emittiert lokal ohne Target; Rust-Items-Handler ist no-op Stub; Pickup-Texture/Grant-Pfad unvollständig. Entweder end-to-end liefern oder Fake-Controls separat-freigegeben verstecken. |

### 5.1 Stale-Handling-Regel [F]

Stale-Branches/-Commits (`3069f5251`, `c59670e7d`, `27d138c70`) **niemals wholesale cherry-picken**. Immer:

1. Diff gegen main inspizieren.
2. Design-Absicht identifizieren.
3. Selektiv in den aktuellen Stand reapplizieren — pro Datei **eine** Basis-Fassung wählen (LESSONS R28).
4. Vor jedem Push `vitest` der betroffenen Suite.

---

## 6. Sicherheits- und Quota-Snapshots

### 6.1 MiniMax-M3-Quota [S, frisch prüfen]

Stand Session-Ende: **99 %** aktuelles Intervall, **78 %** wöchentlich.

Re-Check vor jedem Dispatch:

```bash
mmx quota show
```

### 6.2 Eingebettete Remote-Credentials — harte Verbote [F]

- **Niemals** `git remote -v` ausführen. Das Output enthält eine **eingebettete Remote-Credential** (siehe AGENTS.md §Gotchas und LESSONS-lanes §6 zur Mirror-Trennung).
- **Niemals** Codex-Rollout/Session-Metadaten lesen — enthalten dieselbe Credential.
- **Niemals** eine Credential ausgeben — auch nicht redigiert.
- **Warnung an Owner:** die Credential wurde in einer früheren Sitzung versehentlich exponiert. **Owner muss sie rotieren**, bevor weitere Sessions laufen.

### 6.3 Healthmap-Snapshots [S, frisch prüfen]

| Lane | Letzter Stand | Hinweis |
|---|---|---|
| `claude-quota-healthmap` | `codex/Plus = false`, `AGY = false`, `Cursor = false` | **Schnell prüfen** vor jedem Fanout — Werte ändern sich täglich. |
| Spark (`gpt-5.3-codex-spark`) | **separater Subscription-Bucket** | **Niemals** aus generischer Codex-Health ableiten. Vor Nutzung **eigene Mini-Probe** (siehe §7.2). |
| MiniMax-M3 | siehe §6.1 | via `mmx quota show`. |

### 6.4 Empfohlene Free-Lane-Rollen [S, vor Dispatch re-prüfen]

Aktuell gesunde Free-Lanes (jede eigene Mini-Probe, sofort Cross-Provider-Fallback):

- **Read-Only Code-Review / Acceptance Review:** Groq, Cerebras, NVIDIA, Qwen
- **Gebundene Write-WPs (über `agent-dispatch` + isolierte Worktrees):** Mistral, Nebius, Zhipu, OpenRouter oder lokales OpenVINO
- **Niemals** erschöpften Provider erneut nutzen.
- **Niemals** proprietären Code an untrusted-markierte Lanes senden.

---

## 7. Agent-Strategie und Lane-Disziplin

### 7.1 Kernrollen [F]

- **MiniMax-M3:** Core-Implementation-Lane (Schreiben, TDD, Code-Edits in eigener Worktree-Branche).
- **ChatGPT Spark (`gpt-5.3-codex-spark`):** Test-/Fix-/Review-Lane. **Separate Subscription**, nicht Plus.
- **Claude Code:** **nur Orchestrator**, kein Self-Writing. Decompose über `claude-workpackage`, Quota-Check vor Dispatch, Worktree pro Writer, **nur Orchestrator merged**, unabhängige Regates, Review-Fixes durch **anderen** Agent als Autor.

### 7.2 Exakte sichere Spark-Invocation [F]

Aus `/root/.claude/agents/codex-gpt5-spark.md`:

```bash
claude-sandbox --profile agent-handler -- \
  codex exec -m gpt-5.3-codex-spark \
    --dangerously-bypass-approvals-and-sandbox \
    --cd <worktree> "<prompt>"
```

**Harte Verbote:**

- **Niemals** zusätzliche `--sandbox workspace-write` / `--sandbox read-only`-Flags unter `claude-sandbox` einfügen → inner bwrap scheitert an `apparmor_restrict_unprivileged_userns=1`.
- **Niemals** `--ask-for-approval` (existiert nur im interaktiven Modus).
- `--dangerously-bypass-approvals-and-sandbox` **muss** gesetzt sein — das ist genau der extern-sandboxed Fall.

### 7.3 Mini-Probe-Pattern [F]

Vor jedem Cross-Provider-Fanout:

1. Eine einzige Mini-Frage an den Provider (1 Token Output, 5 Sek Budget).
2. Bei Non-OK (Timeout / 4xx / 5xx / Quota-429) sofort nächster Provider aus der Liste, **niemals** denselben erneut probieren.
3. Ergebnis im WP-Bericht festhalten (welche Provider liefen, welche nicht).

### 7.4 Write-Lane-Disziplin [F]

- Pro Writer **eigener Worktree**, Branch nach Schema `feat/p<n>-<slug>` oder `fix/<slug>`.
- **Keine zwei Writer teilen eine Datei gleichzeitig** — sonst Concurrency-Konflikte und verlorene Edits.
- **Nur der Orchestrator merged** — kein Auto-Merge in Render-/Tween-Dateien (LESSONS R24).
- Vor jedem Merge `git status --porcelain` (LESSONS R22).
- Konflikte per Datei (eine Basis + Feature-Diff reapplizieren), nie Zeilen-Union (LESSONS R28).
- Gate-Exits als `cmd > out 2>&1; echo $?` messen (LESSONS R28).

---

## 8. Stale-Branches & Worktrees (Sicherheitsinventar)

| Branch / Pfad | Status | Aktion |
|---|---|---|
| `docs/claude-session-handoff-20260808` (dieser Worktree) | clean, ahead 1 (mein neuer Commit) | Owner reviewt + merged nach Sichtung. |
| `docs/p17-climber-glow-design` @ `940357c68` | clean, ahead 1, nicht gemergt | Spec-Korrektur (§4.5) zuerst, dann Owner-Approval, dann Implementation. |
| `feat/p26-tween` | gemergt in `25c4f9967` | historisch, nicht mehr aktiv. |
| `feat/items-render`, `feat/items-ui`, `feat/items-assets` | gemergt | historisch, Backlog #4 betrifft noch offene Items-Logik. |
| Stale `3069f5251`, `c59670e7d`, `27d138c70` | off main | **Niemals** wholesale cherry-picken (§5.1). |

---

## 9. Stop-Bedingungen, Non-Goals, Handoff-Pfad

### 9.1 Stop-Bedingungen für die nächste Session

- Owner hat P1-7-Spec-Korrektur noch nicht abgesegnet → **kein** Produktion-Code.
- MiniMax-Quota < 5 % aktuelles Intervall **und** < 30 % weekly → **STOPP** (siehe §10 Schritt 3).
- Spark-Probe fehlschlägt zweimal hintereinander → **STOPP** mit ESCALATE-Report (siehe Spark-Vertrag).
- Zweiter `gitnexus_impact`-Lauf auf demselben Symbol zeigt **HIGH** oder **CRITICAL** → **STOPP**, Owner fragen.
- Globaler Web-`tsc` bleibt nur auf den drei Baseline-Dateien (DeepSea, Items, Wire) rot → akzeptabel; **alles andere** neue Rot → STOPP.

### 9.2 Non-Goals

- Diese Session hat **keinen** Code in `ClimberView.ts` geschrieben → nächste Session ändert das auch nur, wenn §4.5 vollständig und Owner-Approval vorliegt.
- Keine neuen Wire-Events / Protokoll-Änderungen.
- Kein `BlurFilter`, kein Shader, kein neuer Layer-Label.
- Kein wholesale Cherry-Pick der drei stale Commits.
- Kein Push, kein Merge vom Worker aus — **nur der Orchestrator**.

### 9.3 Handoff-Pfad

**Datei dieses Dokuments:**

```
/nvmetank1/projects/Razzoozle/source/.claude/worktrees/claude-session-handoff-20260808/docs/handoff/CLAUDE-CODE-PYRAMID-POLISH-HANDOFF-2026-08-08.md
```

Diese Datei wird committet (nicht gepusht, nicht gemergt — Owner-Entscheidung). Der nächste Orchestrator liest sie aus dem Worktree-Branch.

---

## 10. Startup-Prompt (copy-paste, fenced)

Der folgende Block ist **die alleinige Eingabe** in die nächste Claude-Code-Session. Er ist in sich geschlossen und löst alle in §1–§9 dokumentierten Pflichten aus.

```text
Projekt: /nvmetank1/projects/Razzoozle/source
Rolle: Orchestrator (kein Self-Writing). MiniMax-M3 schreibt, Spark testet/fixiert/reviewd, freie Lanes lesen/reviewen.

VOR DEM ERSTEN EDIT (zwingend, in dieser Reihenfolge):

1) Arbeitsverzeichnis und Kontext aufbauen
   cd /nvmetank1/projects/Razzoozle/source
   pwd                                  # bestaetigen, dass du im Repo-Root bist
   git status --short --branch          # KEIN 'git remote -v' (enthaelt Credential)
   git rev-parse HEAD                    # erwartet 25c4f99678cf1af5fe52f367fb6224cd1253cbb8
   # Ignorierte AI-Files existieren im Haupt-Tree (CLAUDE.md, AGENTS.md, GEMINI.md);
   # in frischen Worktrees fehlen sie. Diese Session nutzt sie aus /nvmetank1/projects/Razzoozle/source/AGENTS.md
   # (siehe Pflichtlektuere unten).

   # Pflichtlektuere (alle lesen, sonst keine Edits):
   cat /nvmetank1/projects/Razzoozle/source/AGENTS.md
   cat /nvmetank1/projects/Razzoozle/source/.claude/worktrees/claude-session-handoff-20260808/docs/handoff/CLAUDE-CODE-PYRAMID-POLISH-HANDOFF-2026-08-08.md
   cat /nvmetank1/projects/Razzoozle/source/.claude/worktrees/claude-session-handoff-20260808/docs/design/visual-polish-wps.md
   cat /nvmetank1/projects/Razzoozle/source/.claude/worktrees/p17-climber-glow-design/docs/design/pyramid-climber-glow-ring.md
   # Optional, falls vorhanden:
   cat /nvmetank1/projects/Razzoozle/source/docs/design/pyramid-wps/LESSONS-lanes.md

2) Schutzregeln (harte Verbote)
   - KEINE Edits an .claude/state/HANDOFF.md, AGENTS.md, CLAUDE.md (Owner-Dateien, siehe Handoff §3).
   - KEIN 'git remote -v' (Credential-Exposition).
   - KEIN Lesen von Codex-Rollout/Session-Metadaten (enthalten Credential).
   - KEINE Ausgabe einer Credential in welcher Form auch immer.
   - WARNUNG AN OWNER: Die eingebettete Remote-Credential wurde in einer frueheren Sitzung exponiert
     und sollte vor produktiven Push-Sequenzen rotiert werden. Dies nur melden, nicht selbst handeln.
   - GROK-DONE-BOARD.md und CLAUDE-CODE-NEXT.md sind stale - niemals als Work-Quelle nutzen.
   - Stale Commits 3069f5251, c59670e7d, 27d138c70 NIEMALS wholesale cherry-picken (Handoff §5.1).

3) Quota und Health frisch pruefen (Snapshots sind veraltet)
   mmx quota show                          # MiniMax-M3: aktuelles Intervall + weekly
   claude-quota-healthmap                  # codex/Plus, AGY, Cursor - Status uebernehmen
   # Mini-Probe Spark (separater Subscription-Bucket, nie aus generischer Codex-Health ableiten):
   claude-sandbox --profile agent-handler -- \
     codex exec -m gpt-5.3-codex-spark --dangerously-bypass-approvals-and-sandbox \
       --cd /nvmetank1/projects/Razzoozle/source \
       "Reply with only the single token: PONG"
   # Bei Timeout/4xx/5xx/429: andere freie Lane aus Handoff §6.4, NIEMALS Spark erneut probieren.
   # Wenn AGY/Cursor false: ueberspringen, nicht erzwingen.

4) Deterministic WPs und Mini-DAG
   Nutze `claude-workpackage` (Handoff §7.4). Disjoint Micro-WPs, file-disjunkt.
   Erste WP-Welle (P1-7 Spec-Korrektur):
     WP-A: ein anderer Agent als MiniMax-Autor liest docs/design/pyramid-climber-glow-ring.md,
           applied die in Handoff §4.5 gelisteten Korrekturen, committet NUR auf docs/p17-climber-glow-design,
           schreibt Korrektur-Diff in den Bericht. READ-ONLY fuer Produktion-Code.
     WP-B: unabhaengiger Read-Only-Review der korrigierten Spec gegen Handoff §4.3/§4.5.
           Acceptance: alle Punkte aus §4.5 explizit benannt, alle Verbote aus §4.3 eingehalten.
   Vor Implementation: PR/Result an Owner, EXPLICIT APPROVAL abwarten. Kein Produktion-Code ohne Approval.

5) Nach Owner-Approval: Implementation in frischem Worktree
   git fetch -q origin main
   git worktree add .claude/worktrees/p17-climber-glow main -b feat/p17-climber-glow
   # MiniMax-M3 schreibt (TDD, eine Datei pro WP). Spark testet/fixiert in separater, nicht-kollidierender Welle.
   # Viele freie Lanes (Handoff §6.4) fuer unabhaengige Impact-/Visual-/Test-/Diff-Reviews.
   # NIEMALS zwei Writer auf derselben Datei.

6) GitNexus-Disziplin
   Vor JEDEM bearbeiteten Symbol: gitnexus_impact mit direction=upstream.
   Risiko HIGH/CRITICAL: STOPP, Owner fragen.
   Vor JEDEM Commit: gitnexus_detect_changes.

7) Completion Gates (alle Pflicht, Ausgaben verbatim in den Bericht)
   - Fokussierte + Full Vitest auf Pyramid-Suite
   - Prettier + Oxlint auf geaenderten Dateien
   - tsc touched-file diagnostics (Baseline-Vergleich: nur DeepSea/Items/Wire duerfen rot bleiben)
   - 7 Token-Gates (pnpm tokens:validate, hex-lint, wasm, morph, neural, ai-audit, daemon)
   - R20 Visual Crops bei 1600x900 (DPR1 + DPR2) sowie 375x667, 390x844, 440x956 - mask + vector
   - States lastRatio undefined/0/0.5/1 + Cheer
   - pageerror-Lauf (diag-pageerror.mjs, kein neuer Eintrag ausser favicon-Warnung)
   - Performance >= 30 FPS mit 8 aktiven Climbern
   - Secret-Scan (gitleaks auf neuen Commits)
   - git diff check (kein ungewollter Scope-Drift)

8) Merge und Bericht
   Merge NUR nach unabhaengigem PASS, ohne User-File-Aenderungen (Handoff §3).
   Orchestrator merged (KEIN Worker-Push/Worker-Merge).
   Bericht: exakte Gate-Outputs, R20-Crop-Beweise, FPS-Zahl, Commit-SHA(s).
   Bei echtem DONE: `echo_speak` mit dem Verdict.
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
