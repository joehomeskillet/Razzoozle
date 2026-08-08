# W1b + Endgame + Assets — geplante Pakete (Teil 2)

**Stand:** 2026-08-08 nach Mitternacht. Drei Planungsläufe, teils am
Session-Limit abgeschnitten — die fertigen Pakete unten sind reviewt bzw. als
Rohplan markiert; die abgeschnittenen Teile werden nach Limit-Reset (03:10)
nachgezogen.

Gilt mit: `grok-campaign.md` · `grok-workhorse-handoff.md` §2 ·
`LESSONS-lanes.md` R1–R18 · `grok-goals.md` (W1). Start: `START-grok.md`.

---

## ✅ ENTSCHIEDEN (Owner, 2026-08-08 ~00:45)

Die zwei Blocker und zwei W2-Fragen sind entschieden:

1. **Podium-Backfill kommt als Server-WP** (`podfill-1`, unten skizziert):
   content-sicherer FINISHED/Podium-Backfill an den Display-Room. Endziel
   §0.1 bleibt wörtlich bestehen.
2. **WP-E0 zuerst:** FLB-T6 gegen die gefilterte 12-Fragen-Sequenz reparieren
   und grün belegen, DANN spiegeln.
3. **Durchspiele über alle 12 gefilterten Fragen** — Antwort-Strategien für
   fill-blank/matching/drop-pin aus `answer-flow.spec.ts` in die Helfer heben.
4. **Audio entkoppelt von reduced-motion, Bestand nutzen** — löst die
   dependsOn der Audio-Pakete auf: `flbrm-1` baut Variante „immer spielen"
   (FertilizerEffect-Muster wird die Norm), `flbs-1` implementiert den
   Bloom-Sound (achievement/tierGold), `dsgw-1` war ohnehin EXECUTABLE.

### podfill-1 · Podium-Backfill an den Display-Room (Skizze, agy detailliert)
**Lane** grok-build (Rust) · **Branch** `feat/podfill-1-display-podium` ·
**dependsOn:** — (parallel zu WP-E0 möglich)
Anker aus dem Recon: Display-Room-Ausschluss `rust/server/.../status_emit.rs:351-390`,
FINISHED-an-Manager `:645-671`. Aufgabe: beim Übergang zu FINISHED zusätzlich
eine **content-sichere** Podium-Payload an den Display-Room emittieren (keine
Fragen-Inhalte — der Wire-Ausschluss von WP-877 hatte einen Grund, er bleibt
für alles andere bestehen). Client: `play.tsx` konsumiert sie im bestehenden
Podium-Pfad. Gate: `bash rust/gate.sh` + Display-Tests. Detail-Steps schreibt
agy nach R18-Ankerprüfung; grok reviewt vor Umsetzung.

### wp-e0 · FLB-T6 grün machen (Skizze, agy detailliert)
**Lane** grok-build · **Branch** `test/wp-e0-flb-green` · **dependsOn:** —
`e2e/flower-battle.spec.ts` gegen die reale 12-Fragen-Sequenz reparieren
(Fragenliste/Reihenfolge aus dem E-12rev-Filter ableiten, nicht hart raten),
Lauf-Ausgabe verbatim in den Report. Erst wenn dieser Lauf grün ist, starten
die Spiegel-WPs für Pyramide/Tiefsee.

---


## G-G Audio · Die Szenen klingen _(aus W1b-Lauf)_

**Ziel:** Add sound/haptic feedback to silent game-end moments (Deep-Sea victory, Flower bloom) + fix Flower reduced-motion audio inconsistency. All anchors R18-verified against live codebase.

**Definition of Done:**
- Deep-Sea fires game-win sound on game_complete flank (pattern: PyramidScene.ts:276)
- Flower powerup effects have consistent reduced-motion audio policy (all silent OR all play)
- Flower bloom moment audio implemented or comment corrected (WP #944)
- All vitest + tsc --noEmit gates pass; no exit-code failures
- No new npm dependencies introduced; no hardcoded hex colors
- Reports filed via claude-wp-report with verdict lines; R18 anchor verification included

### dsgw-1 · Deep-Sea Game-Win Audio · Review: EXECUTABLE
**Branch** `feat/dsgw-1-deep-sea-game-win` · **Lane** grok-build · Port 5361
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/deep-sea/rendering/TrenchScene.ts`

**Schritte:**
1. 1. Verify anchor: TrenchScene.ts:236–237 isGameCompleteEdge detection (matches PyramidScene.ts:273–277 pattern)
2. 2. Add import at top: { fireFeedback } from '@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService'
3. 3. After line 236, add: if (isGameCompleteEdge) { fireFeedback('game-win') }
4. 4. Verify lastPhase guard on line 237 prevents re-fire on second snapshot
5. 5. Write test TrenchScene.test.ts: game_complete phase → fireFeedback called exactly once
6. 6. Run gate command; exit code 0 required

**Fallen:**
- isGameCompleteEdge is already edge-triggered via lastPhase !== GAME_COMPLETE_PHASE; no risk of double-fire
- Do NOT add to CUE_MAP in experienceFeedbackService.ts; 'game-win' already exists (lines 64–67, maps to podiumFirst sound + hapticWin)
- Test must verify lastPhase assignment (line 336) prevents re-fire on identical second snapshot

**Gate:** `cd packages/web && CI=true pnpm exec vitest run experiences/deep-sea/rendering/__tests__/TrenchScene.test.ts && CI=true pnpm exec vitest run experiences/deep-sea && CI=true pnpm exec tsc --noEmit -p .`

**Abnahme:** When ExperiencePhase transitions to game_complete: audible podiumFirst.mp3 (volume 0.6) plays once + hapticWin pattern ([70,40,70,40,160]) fires. Dedup window (150ms per experienceFeedbackService.ts:76) respected in test. No double-fire on identical re-snapshot.

### flbrm-1 · Flower Powerup Effects Reduced-Motion Consistency · Review: EXECUTABLE
**Branch** `fix/flbrm-1-flower-reduced-motion-consistency` · **Lane** minimax-code · Port 5362
**dependsOn:** — (Owner hat entschieden: Audio immer spielen — Variante B bauen)
**Dateien:** `packages/web/src/experiences/flower-battle/FlowerPowerupEffects.tsx`

**Schritte:**
1. 1. Verify anchor: FertilizerEffect (line 74) calls playFertilizerSound() BEFORE reduced-motion check (lines 79); BUG
2. 2. Verify anchor: SunbeamEffect (line 121) returns early if reduced, only plays sound at line 122 if !reduced; CORRECT
3. 3. Verify anchor: AcidRainEffect (line 206) returns early if reduced, only plays sound at line 207 if !reduced; CORRECT
4. 4. Wait for owner decision: should audio play in reduced-motion mode (Decision required in dependsOn)
5. 5. Apply Choice A (silent in reduced-motion): move playFertilizerSound() call (line 74) into if (!reduced) block
6. 6. Write test: FertilizerEffect with playKey > 0, reduced=true → sound not called
7. 7. Run gate; exit code 0 required

**Fallen:**
- Owner decision REQUIRED before coding: (A) silent in reduced-motion (accessibility-first) vs (B) always play (audio decoupled from motion like haptics.ts:9–11)
- FertilizerEffect uses conditional structure; Sunbeam/AcidRain use early-return; pick pattern consistency per feedback
- Do NOT remove useSound setup (caches audio, avoids stutter on repeated calls in high-frequency powerup scenarios)
- haptics.ts deliberately does NOT gate on prefers-reduced-motion (lines 9–11); audio policy may differ — owner call

**Gate:** `cd packages/web && CI=true pnpm exec vitest run experiences/flower-battle/__tests__/FlowerPowerupEffects.test.tsx && CI=true pnpm exec tsc --noEmit -p .`

**Abnahme:** All three effects (FertilizerEffect, SunbeamEffect, AcidRainEffect) exhibit identical behavior: (A) all silent when reduced=true, or (B) all play regardless. Test coverage: reduced×playKey matrix for each effect. No inconsistency across the three.

### flbs-1 · Flower Bloom Moment Audio · Review: EXECUTABLE
**Branch** `feat/flbs-1-flower-bloom-audio` · **Lane** grok-build · Port 5363
**dependsOn:** — (Owner hat entschieden: implementieren, achievement/tierGold)
**Dateien:** `packages/web/src/experiences/flower-battle/rendering/GardenScene.ts`

**Schritte:**
1. 1. Verify anchor: constants.ts:649–650 claims 'tierGold.mp3 reused for final bloom moment (#944 Audit)', SOUND_DEFAULTS.tierGold = '/sounds/gold.mp3' (line 670)
2. 2. Verify anchor: GardenScene.ts line 240 defines winnerTeamIds field; grep result: 0 matches for 'fireFeedback' in file — NOT IMPLEMENTED
3. 3. Owner decision: implement bloom audio? (Decision required in dependsOn)
4. 4. Assuming YES (Choice A): Add import { fireFeedback } at top; add phase tracking: let lastWinnerTeamIds: readonly string[] = []
5. 5. In updateSnapshot(), after team roster processing, add: if (snapshot.winnerTeamIds?.length > 0 && lastWinnerTeamIds !== snapshot.winnerTeamIds) { fireFeedback('achievement') } then assign lastWinnerTeamIds
6. 6. Write test: winnerTeamIds changes → fireFeedback('achievement') fires exactly once
7. 7. Run gate; exit code 0 required

**Fallen:**
- Anchor lookup found NO phase field in GardenScene (unlike TrenchScene:199, PyramidScene:222); must add lastWinnerTeamIds guard manually
- Use immutable comparison (snapshot.winnerTeamIds !== lastWinnerTeamIds) to gate re-fire; object identity matters
- Do NOT call fireFeedback inside the teams loop; only at phase boundary after all teams processed
- 'achievement' cue (experienceFeedbackService.ts:60–62) maps to tierGold sound; 'game-win' maps to podiumFirst — choose per owner decision (Choice A vs C)
- Comment in constants.ts:649–650 says bloom reuses tierGold but cites '#944 Audit'; verify if that WP already tried + failed or is speculative

**Gate:** `cd packages/web && CI=true pnpm exec vitest run experiences/flower-battle/__tests__/GardenScene.test.ts && CI=true pnpm exec vitest run experiences/flower-battle && CI=true pnpm exec tsc --noEmit -p .`

**Abnahme:** When GardenSceneSnapshot.winnerTeamIds arrives for first time (non-empty): audio cue fires once (tierGold.mp3 for 'achievement' or podiumFirst.mp3 for 'game-win' per choice). Subsequent snapshots with identical winnerTeamIds → no re-fire. Test passes all three choice variants (A/B/C) green.


## Mobile Phone UI for Pyramid Climb & Deep Sea Escape _(aus W1b-Lauf)_

**Ziel:** Bring mobile phone to life in Pyramid and DeepSea experience modes. Phase 1 unblocks TS-gate (DeepSeaPlayerStatus type), mounts live-event infrastructure, and scaffolds HUD components. Phase 2 depends on owner decision for live emits (tens-1 sprint).

**Definition of Done:**
- pnpm -r run types passes (33 TS errors → 0)
- usePyramidPlayerStatusSync hook mounted in $gameId route (verified via grep)
- DeepSeaPlayerStatus HUD renders on reconnect (screenshot: player device, STATUS.SHOW_QUESTION phase)
- PyramidPlayerStatus HUD renders with team rank/score/step (screenshot: player device, Pyramid mode)
- pnpm tokens:validate + pnpm tokens:ai-audit pass (no hardcoded hex, no arbitrary classes)
- Sightcheck: PyramidPlayerStatus matches Razzoozle scene-quality §2 principles (focus, hierarchy, readability @ 375px)
- Sightcheck: DeepSeaPlayerStatus matches deep-sea colour palette (pelagic/abyssal tones, no Pyramid brand colors)

### wp-socket-deepsea-type · Add DeepSeaPlayerStatus wire type to socket.ts (hotfix) · Review: ausstehend (Limit)
**Branch** `wp-socket-deepsea-type` · **Lane** orca-coder · Port 5364
**dependsOn:** —
**Dateien:** `packages/common/src/types/game/socket.ts`

**Schritte:**
1. 1. Open socket.ts; note existing PyramidPlayerStatus export (lines 385-398) and FLOWER_BATTLE_PLAYER_STATUS (lines 370-383)
2. 2. After line 398 (end of PyramidPlayerStatus), add a new exported interface matching Rust deep_sea_player_status: {gameId, playerId, rank, score, streak, progress}
3. 3. In ServerToClientEvents SUCCESS_RECONNECT interface (line 471), add optional field: deepSeaPlayerStatus?: DeepSeaPlayerStatus (mirror line 483 pattern)
4. 4. Verify: grep 'DeepSeaPlayerStatus' socket.ts shows 2 definitions (interface + field in SUCCESS_RECONNECT payload type)
5. 5. Run pnpm -r run types; expect TS errors to drop from 33 → ~20 (DeepSeaPlayerStatus import errors resolved, atmosphere errors remain out-of-scope per pyratm-2)

**Fallen:**
- Must use snake_case in Rust (game_id/player_id), then camelCase output via serde(rename_all=camelCase) — TS receives gameId/playerId. Verify by grep PlayerSuccessReconnect in protocol/src/player.rs:99-125
- Optional field must use #ts(optional) pattern in socket.ts (see line 481-482 FlowerBattlePlayerStatus example)
- Do NOT add to EVENTS constants — DeepSeaPlayerStatus is only in SUCCESS_RECONNECT payload, no separate S2C envelope (unlike FlowerBattle.PLAYER_STATUS)

**Gate:** `pnpm -r run types 2>&1 | grep -c 'DeepSeaPlayerStatus.*no exported member' && echo 'FAIL: still importing' || echo 'PASS: type exported'`

**Abnahme:** pnpm -r run types runs clean (exit 0) for socket.ts layer; grep 'error TS2305.*DeepSeaPlayerStatus' returns 0 matches

### wp-pyramid-hook-mount · Mount usePyramidPlayerStatusSync in $gameId route (enable live Pyramid broadcasts) · Review: ausstehend (Limit)
**Branch** `wp-pyramid-hook-mount` · **Lane** orca-coder · Port 5364
**dependsOn:** wp-socket-deepsea-type
**Dateien:** `packages/web/src/pages/party/$gameId.tsx`

**Schritte:**
1. 1. Open $gameId.tsx; locate useEvent hookups (lines 120-200) — they wire socket events to player store methods
2. 2. After line 177 (FLOWER_BATTLE.PLAYER_STATUS handler), add: const _pyramidSync = usePyramidPlayerStatusSync() [assign to unused var to silence unused-hook lint if present]
3. 3. Import: add usePyramidPlayerStatusSync from '@razzoozle/web/features/game/hooks/usePyramidPlayerStatusSync' to the existing hook imports block (lines 21-25)
4. 4. Add comment: '// Live Pyramid team-climb broadcasts (WP-pyr-p6-b2); hydration-only on reconnect until live events approved'
5. 5. Verify: run pnpm run build --filter=@razzoozle/web; expect no new errors; grep 'usePyramidPlayerStatusSync' $gameId.tsx should match 2 lines (import + call)
6. 6. No render changes yet — hook only sets up event listener infrastructure

**Fallen:**
- Hook must be called during render (top-level, not conditional) to set up useEvent listener registration
- usePyramidPlayerStatusSync.ts is intentionally read-only; it only listens — no emit path exists client-side
- If linter complains about unused result, rename to _pyramidSync or add eslint-disable (check project conventions in AGENTS.md)

**Gate:** `pnpm run build --filter=@razzoozle/web --production 2>&1 | grep -i 'error\|warn' | grep -v 'atmosphere' && echo 'FAIL: new build errors' || echo 'PASS'`

**Abnahme:** Route loads in dev (pnpm dev) without new console errors; useEvent listener for game:experience is registered (verify via React DevTools Hooks Inspector or add console.log inside usePyramidPlayerStatusSync temporarily)

### wp-pyramid-status-hud · Scaffold & style PyramidPlayerStatus HUD component (mobile rank/score card) · Review: ausstehend (Limit)
**Branch** `wp-pyramid-status-hud` · **Lane** orca-coder · Port 5365
**dependsOn:** wp-pyramid-hook-mount
**Dateien:** `packages/web/src/experiences/pyramid/PyramidPlayerStatus.tsx` · `packages/web/src/experiences/pyramid/PyramidPlayerStatus.module.css`

**Schritte:**
1. 1. Use pnpm g:player PyramidHudStatus to scaffold (generates .tsx + .module.css + .test.tsx)
2. 2. Update PyramidPlayerStatus.tsx: accept prop pyramidPlayerStatus: PyramidPlayerStatus | null; destructure {rank, score, step, stepCount, teamId}
3. 3. Render layout (column, align-center, 375px baseline): title 'Klettern' (German) → 3-row grid: (rank: 'Platz #', score: 'Punkte', step: 'Stufe N/M')
4. 4. Styling: use tokens ONLY — bg-surface-1, text-ink, border-brand-primary; NO hardcoded hex. Use design.md Pyramid tokens (source/docs/design/scene-quality-direction.md §8.0 Pyramid color palette)
5. 5. Render null → empty div (defer logic to route's isFlowerBattleGameplay predicate pattern, similar lines 68-74 $gameId.tsx)
6. 6. Import PyramidPlayerStatus type from @razzoozle/common/types/game/socket (verify: grep 'import.*PyramidPlayerStatus' packages/web/src/experiences/pyramid/PyramidPlayerStatus.tsx should match 1)
7. 7. Run pnpm tokens:validate && pnpm tokens:ai-audit (must pass; blocks merging)

**Fallen:**
- stepCount is broadcast array length from game:experience (not from pyramidPlayerStatus); do NOT render maxStep from pyramidPlayerStatus.stepCount (that's a per-player counter). Use pyramidPlayerStatus.step / pyramidPlayerStatus.stepCount (the second is mirrored from PyramidPayload.step_count per socket.ts:390 comment)
- Do NOT render if pyramidPlayerStatus is null (Pyramid-only display, unlike Flower which has explicit GAMEPLAY_STATUSES whitelist). Wrap in conditional near component entry.
- Component must work on 375px viewport (mobile); test via pnpm tokens:neural (pixel compliance checker). No truncation of rank or score labels.
- scene-quality-direction.md forbids hardcoded brand colors — Pyramid scene has specific token palette (check docs/design/scene-quality-direction.md §2 principles: focus on personal progress, not team rank as primary)

**Gate:** `pnpm tokens:validate && pnpm tokens:ai-audit && pnpm build --filter=@razzoozle/web 2>&1 | grep 'error' | grep -v 'atmosphere' && echo 'FAIL' || echo 'PASS'`

**Abnahme:** Component renders without error when passed {rank: 1, score: 100, step: 3, stepCount: 10, teamId: 'team-1', gameId: 'game-x'}; no console warnings. Screenshot (dev tools, 375px viewport): visible rank/score/step labels, all tokens from Tailwind semantic palette

### wp-deepsea-status-hud · Scaffold & style DeepSeaPlayerStatus HUD component (mobile progress card) · Review: ausstehend (Limit)
**Branch** `wp-deepsea-status-hud` · **Lane** orca-coder · Port 5366
**dependsOn:** wp-socket-deepsea-type
**Dateien:** `packages/web/src/features/game/components/player/DeepSeaPlayerStatus.tsx` · `packages/web/src/features/game/components/player/DeepSeaPlayerStatus.module.css`

**Schritte:**
1. 1. Use pnpm g:player DeepSeaHudStatus to scaffold (if g:player exists; fallback: hand-copy PyramidPlayerStatus.tsx structure and adapt)
2. 2. Update DeepSeaPlayerStatus.tsx: accept prop deepSeaPlayerStatus: DeepSeaPlayerStatus | null; destructure {rank, score, streak, progress, playerId}
3. 3. Render layout (column, 375px baseline): title 'Flucht' (German) → 4-row grid: (rank: 'Platz #', score: 'Punkte', streak: 'Streak', progress: 'Fortschritt XX%')
4. 4. Progress bar: render linear progress, width 100%, height 4px, filled amount = progress * 100 (assume 0..1 float)
5. 5. Styling: use tokens ONLY — bg-surface-1, text-ink, border-pelagic (if token exists) or border-brand-secondary; NO hardcoded hex. Source: docs/design/scene-quality-direction.md Tiefsee palette (should use abyssal/pelagic tokens if defined, else fallback to safe surface tokens)
6. 6. Render null → empty div (defer logic to route conditional, similar Pyramid component)
7. 7. Run pnpm tokens:validate && pnpm tokens:ai-audit (must pass; blocks merging)

**Fallen:**
- progress field is 0..1 float (as per Rust DeepSeaPlayerStatus, not percentage). Multiply by 100 for % display or use CSS width calc.
- Do NOT confuse streak (player's streak counter) with progress (depth progress). Render both separate rows.
- DeepSeaPlayerStatus has playerId, NOT teamId (solo mode unlike Pyramid). Update conditional render logic to not assume teamId presence.
- Token palette for Tiefsee must differ from Pyramid (avoid pyramid green/gold). Check docs/design/scene-quality-direction.md or run `image-style-from-context razzoozle deepsea` to get palette hints.

**Gate:** `pnpm tokens:validate && pnpm tokens:ai-audit && pnpm build --filter=@razzoozle/web 2>&1 | grep 'error' | grep -v 'atmosphere' && echo 'FAIL' || echo 'PASS'`

**Abnahme:** Component renders without error when passed {rank: 5, score: 250, streak: 3, progress: 0.65, playerId: 'player-123', gameId: 'game-y'}; progress bar fills ~65%. Screenshot (dev tools, 375px viewport): visible rank/score/streak/progress labels, progress bar visible and proportional


## manager-hud-pyramid-parity _(aus W1b-Lauf)_

**Ziel:** Enable pyramid manager screen to display live countdown and question progress indicators, matching deep_sea parity and preventing blind-flying during pyramid experience mode

**Definition of Done:**
- PyramidDisplay wires countdown and answerCounter to PyramidPresenterHud (matching DeepSeaDisplay lines 100-109 + 181-186 pattern)
- Bottom HUD slots render when data available (showBottomHud conditional in PyramidPresenterHud line 324)
- All tests pass: pnpm verify, tsc --noEmit, pnpm tokens:validate, pnpm tokens:hex-lint
- Manager can see timer countdown (phaseDurationMs → countdown chip) during pyramid questions
- Manager can see question progress (answered/total → answerCounter chip) during pyramid questions
- Visual verification: screenshot from /party/manager/$gameId during pyramid phase showing both chips at bottom-safe-zone (design.md §8.0 mandatory)
- No new npm dependencies, no hardcoded hex colors (use token utilities only)
- Reports via claude-wp-report with verdict line and before/after screenshots

### pyr-hud-chips · Wire countdown and answerCounter chips to PyramidPresenterHud (pyramid-deep_sea parity) · Review: EXECUTABLE
**Branch** `feat/pyr-hud-chips-parity` · **Lane** grok-build · Port 5349
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/pyramid/PyramidDisplay.tsx`

**Schritte:**
1. 1. Verify anchor: Read PyramidDisplay.tsx:237-241 — confirm PyramidPresenterHud currently receives only {variant, teams, stepCount}
2. 2. Verify anchor: Read DeepSeaDisplay.tsx:100-109 — confirm countdown/answerCounter construction pattern from ExperienceTransition
3. 3. Verify anchor: Read DeepSeaDisplay.tsx:181-186 — confirm props passed to DeepSeaPresenterHud
4. 4. Verify anchor: Read PyramidPresenterHud.tsx:313-324 — confirm showBottomHud gate (line 324: showBottomHud = Boolean(countdown || answerCounter))
5. 5. Add countdown construction to PyramidDisplay (after line 147): const countdown = data.phaseDurationMs != null && Number.isFinite(data.phaseDurationMs) && data.phaseDurationMs > 0 ? { seconds: Math.max(0, Math.round(data.phaseDurationMs / 1000)) } : undefined
6. 6. Add answerCounter construction (after countdown): const answerCounter = data.answered != null && data.total != null && Number.isFinite(data.answered) && Number.isFinite(data.total) ? { answered: Math.max(0, data.answered), total: Math.max(0, data.total) } : undefined
7. 7. Update PyramidPresenterHud call (line 237-241): add countdown={countdown} and answerCounter={answerCounter} props
8. 8. Verify no hardcoded hex (pnpm tokens:hex-lint), no new deps, no unmapped arbitrary Tailwind classes
9. 9. Run gate: cd packages/web && CI=true ./node_modules/.bin/vitest run experiences/pyramid && CI=true ../node_modules/.bin/tsc --noEmit -p packages/web && pnpm tokens:validate && pnpm tokens:hex-lint
10. 10. Screenshot verification: Start dev server on assigned port, navigate to /party/manager/$gameId (pyramid mode), trigger question phase, verify countdown and question counter chips visible at bottom-safe-zone with no layout shift

**Fallen:**
- PyramidPresenterHud.tsx line 324 checks showBottomHud = Boolean(countdown || answerCounter) — must pass both to render slots (line 368-391)
- Don't forget the ternary guards: phaseDurationMs > 0 and Number.isFinite checks (match DeepSeaDisplay pattern exactly)
- PyramidTeamState differs from DeepSeaPlayerState — pyramid has no 'answered' field per-team, only envelope-level answered/total for question progress
- Token utilities must be used (not 'bg-[#7c3aed]'); CountdownDisplay and AnswerCounter already use mapped tokens, no new styling needed
- scene-quality-direction.md §8.0 requires visual confirmation from live running app (not screenshot of markup alone)

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && cd packages/web && CI=true ./node_modules/.bin/vitest run experiences/pyramid && CI=true ../node_modules/.bin/tsc --noEmit -p packages/web && pnpm tokens:validate && pnpm tokens:hex-lint && git status`

**Abnahme:** Manager screen at /party/manager/$gameId during pyramid question phase shows: (1) countdown chip at bottom-left showing 'Weiter in Xs' (phaseDurationMs counted down in real-time), (2) question counter chip at bottom-right showing 'X/Y beantwortet' (e.g. '3/10 beantwortet'). Both chips render at bottom safe-zone without overlapping team-rank-row at top. Screenshot shows live running app (browser chrome visible) with both chips present. Before/after comparison: before patch shows only rank row; after patch shows rank row + bottom HUD.

### hud-answer-counter-label-fix · Fix answer counter semantic label: 'beantwortet' → 'Frage' (reflects question progress, not answer count) · Review: EXECUTABLE
**Branch** `fix/hud-answer-counter-label-semantic` · **Lane** grok-build · Port 5350
**dependsOn:** pyr-hud-chips
**Dateien:** `packages/web/src/locales/de/experience_hud.json`

**Schritte:**
1. 1. Verify anchor: Read ExperienceDisplay.tsx:42-45 — confirm 'answered/total' represents question progress (answered = current_question_index, total = quiz.questions.len())
2. 2. Verify anchor: Read scene-quality-direction.md §7.1 line 176 — confirms 'answered' is question progress, not answer submissions
3. 3. Verify anchor: Read experience_hud.json line 10 — confirm current suffix is 'beantwortet'
4. 4. Update experience_hud.json line 10: change 'beantwortet' to 'Fragen' (e.g. display becomes '3/10 Fragen')
5. 5. Run scripts/locale-sync.mjs to propagate German string to all other locales (en, fr, etc.) with appropriate translations
6. 6. Verify locale sync output: check that all 6 locale files updated
7. 7. Run gate: cd packages/web && CI=true ./node_modules/.bin/vitest run experiences/__tests__ && CI=true ../node_modules/.bin/tsc --noEmit -p packages/web
8. 8. Screenshot: pyramid AND deep_sea manager screens showing bottom HUD — both now read 'X/Y Fragen' (not 'beantwortet')

**Fallen:**
- scripts/locale-sync.mjs is mandatory (CLAUDE.md §3: 'i18n-Keys in alle 6 Locales via scripts/locale-sync.mjs — NIE Locale-JSON von Hand')
- The label change affects BOTH deep_sea AND pyramid (once pyr-hud-chips merged); AnswerCounter.tsx line 63 uses the same suffix key
- 'Fragen' (questions) is plural; if singular needed for '1/10', i18n might need a count-aware plural rule — verify with existing i18n pattern in the file
- Locale files are NOT code; changes to .json require full locale-sync run, not partial edits

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && packages/web && CI=true ./node_modules/.bin/vitest run experiences/__tests__ && CI=true ../node_modules/.bin/tsc --noEmit -p packages/web && git status`

**Abnahme:** All 6 locale files (de, en, fr, it, es, pt) have answerCounter.suffix updated to appropriate translation of 'Fragen'/'Questions/Preguntas/etc. Manager screenshots from both pyramid and deep_sea HUD show 'X/Y Fragen' (or translated equivalent). String does NOT appear as fallback key ('answerCounter.suffix') anywhere in UI. Test files verify AnswerCounter component still renders with new suffix.


## Razzoozle W1-Conditional: Owner-Entscheidungen vor Umsetzung _(aus W1b-Lauf)_

**Ziel:** Plan four conditional work-package pairs, each offering both decision variants (A/B/C), ready for immediate execution once owner chooses.

**Definition of Done:**
- Four decision groups planned (game_failed, letzte-runde, aufholmechanik, figur_cleanup)
- Each decision has 2–3 complete WP variants with full steps/gates/acceptance
- All file anchors verified against repository (R18 compliance)
- Branch names, port assignments, dependsOn-chains documented
- Conditi­onal WPs ready for owner selection; no WP built until decision received

### GF-A1 · Display GameFailed Handler via Server Emission · Review: UNCLEAR
**Branch** `feat/gf-a1-display-gamefailed-emit` · **Lane** minimax-code · Port 5354
**dependsOn:** owner-decision:game_failed_architecture
**Dateien:** `rust/server/src/socket/display.rs` · `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts` · `packages/web/src/experiences/deep-sea/rendering/DeepSeaScene.ts`

**Schritte:**
1. Verify evidence (rust/server/src/socket/status_emit.rs:149–165): status_to_experience_phase maps GameStatus::Finished → GameComplete, never GameFailed
2. Locate abort-path emitters (rust/server/src/state/eviction.rs:94, state/empty_grace.rs:61, socket/manager/games_list.rs:153/214/229, manager/players.rs:100, manager/auth.rs:128/144) — all emit game:reset to game_id room
3. Extend status_emit.rs::emit_experience_to_display_room: add conditional block after GameComplete emission. When snapshot.phase is mapped from abort condition (manager disconnect/kick/expiry), emit second envelope with phase=game_failed to display:{game_id} room
4. Pyramid handler: PyramidScene.ts, add phase listener for 'game_failed'. Trigger climberReaction (existing pattern line 237–238) with failure pose (down/dejected). No advancement, render error-visual via fireFeedback('game-error')
5. Deep-Sea handler: DeepSeaScene.ts, similar listener + fishReaction pattern (equivalent to climber reaction)
6. Test: e2e trigger manager disconnect mid-game, observe Display receives game_failed transition within 500ms, sees failure-visual
7. Gate: tsc -b --noEmit, pnpm run verify, shot-series.mjs captures failure-moment at game_failed phase

**Fallen:**
- game_failed could be emitted twice (phase map + explicit server logic) — deduplicate via flag or one-time-per-game-id check
- climberReaction/fishReaction APIs must support 'failure' pose variant — verify Pattern in climberReaction.ts before assuming
- Abort-path detection: eviction.rs lines are Rust struct mutations, not direct display-room emissions — need to hook into the Socket-emit plumbing after state change detects abort
- Display room join: verify that Display already joins both display:{game_id} AND game_id room (recon says yes, display.rs:386–388)

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && tsc -b --noEmit && pnpm run verify && bash rust/gate.sh GO && grep -n 'phase_failed\|game_failed' rust/server/src/socket/status_emit.rs`

**Abnahme:** Manager disconnects mid-game (simulator: close player context). Display receives game_failed phase on socket within 500ms. PyramidScene/DeepSeaScene render failure-pose (distinct from game_complete pose). No console errors. shot-series.mjs: two screenshots, game_complete-pose vs failure-pose visibly different. Both suite tests + tokens:validate pass.

**Review-Hinweise:**
- CRITICAL: File path wrong. Step mentions 'packages/web/src/experiences/deep-sea/rendering/DeepSeaScene.ts' but the file is 'TrenchScene.ts' (verified: ls shows TrenchScene.ts only, no DeepSeaScene.ts)
- CRITICAL: Architecture mismatch. Step claims 'Extend status_emit.rs::emit_experience_to_display_room' but emit_experience_to_display_room at line 227 already exists and is called from broadcast_status line 404. The actual missing piece is: status_to_experience_phase (lines 149-165) NEVER maps to GameFailed — it only maps GameStatus::Finished to GameComplete. The WP must either: (a) modify status_to_experience_phase to detect abort-vs-finish, or (b) emit GameFailed separately in abort paths (eviction.rs, empty_grace.rs, manager handlers). Current steps assume (a) but don't describe how to distinguish abort from normal finish.
- REQUIRED: Clarify abort-detection logic. How does the WP distinguish between manager-disconnect (should emit GameFailed) vs natural game-end (emit GameComplete)? Both trigger the same GameStatus::Finished transition.
- REQUIRED: Verify line 386-388 reference. The steps reference 'display.rs:386–388 — Display already joins display:{game_id} room'. Verified: display.rs has 512 lines; line 386-388 show PAIR handler joining display socket to 'display:{game_id}' room. Anchor correct but not about status emission — it's about room membership. Use correct context in steps.
- CONTEXT: GameFailed enum exists (rust/protocol/src/experience.rs line 46) but is dead vocabulary today — status_to_experience_phase never maps to it. GF-B1 explicitly documents this. GF-A1 should coordinate with GF-B1's architecture decision.
- SCOPE OK: Three files (Rust + 2 TS) is within acceptable scope once architecture is clarified

### GF-B1 · game_failed Dead-Code Documentation + Client-Side game:reset Handler · Review: EXECUTABLE
**Branch** `docs/gf-b1-null-protocol-variant` · **Lane** orca-coder · Port 5355
**dependsOn:** owner-decision:game_failed_architecture
**Dateien:** `docs/superpowers/specs/experience-phase-null-protocol.md` · `packages/web/src/pages/party/$gameId.tsx` · `packages/web/src/pages/display/play.tsx`

**Schritte:**
1. Document protocol finding: Verify experience.rs:46 (GameFailed enum exists), but status_emit.rs:149–165 never maps to it. Conclude: game_failed is dead vocab, retained for future-proofing but server NEVER emits it
2. Write spec doc docs/superpowers/specs/experience-phase-null-protocol.md: explain abort-path flows (eviction→game:reset broadcast), note Display does not listen (R4 pattern violation), propose two futures: (1) remove GameFailed from enum [future WP], or (2) Add server emission [separate conditional]
3. Client side: Abort paths today emit game:reset to game_id room. Display DOES join game_id room (verified recon). Add listener in display/play.tsx (line 130–134 branch condition) or new Hook: onGameReset(): show 'Spiel beendet' overlay with reconnect button
4. Party/$gameId.tsx: Already has useEvent(EVENTS.GAME.RESET) listener (recon). No changes needed; Manager correctly handles this. Verify listener still fires on abort; doc confirms line 270
5. Test: end-to-end game abort via manager disconnect. Both Manager and Display should receive game:reset event simultaneously. Both render abort state (Manager: modal, Display: overlay). No game_failed mention in logs
6. Gate: tsc -b --noEmit, pnpm run verify, bash rust/gate.sh GO, grep 'GameFailed' docs/superpowers/specs/experience-phase-null-protocol.md (verify doc exists and explains rationale)

**Fallen:**
- game_failed Enum removal is out-of-scope; document only, don't refactor
- game:reset is already broadcast by server to game_id room (verified). Display joining game_id room means event should already arrive — test this before changing code
- Display 'Spiel beendet' overlay must not interfere with active ExperienceDisplay renders (z-index, DOM layering)
- Null-protocol variant means no code change to status_emit.rs; all changes are client-side listeners/docs only

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && tsc -b --noEmit && pnpm run verify && test -f docs/superpowers/specs/experience-phase-null-protocol.md && grep -c 'game:reset' packages/web/src/pages/display/play.tsx`

**Abnahme:** Spec doc exists and explains game_failed dead-vocab + game:reset flow. Manager + Display both render abort state when server emits game:reset (manual test: Manager disconnect, observe both screens show abort overlay within 1s, no game_failed references). tsc + verify pass. Spec readable without external questions.

**Review-Hinweise:**
- VERIFIED: GameFailed enum exists in rust/protocol/src/experience.rs line 46
- VERIFIED: Dead-vocab claim correct — status_to_experience_phase (status_emit.rs lines 149-165) never maps to GameFailed; only maps GameStatus::Finished → GameComplete
- VERIFIED: game:reset broadcast confirmed — eviction.rs line 93-94 emits to game_id room via io.to(game_id.clone()).emit(RESET, ...)
- VERIFIED: party/$gameId.tsx has game:reset listener at line 270 (useEvent(EVENTS.GAME.RESET, ...))
- VERIFIED: display/play.tsx currently lacks game:reset listener — step to add it is correct. File has 150 lines, heartbeat logic at lines 56-72, listener should be added similarly.
- VERIFIED: Files exist at correct paths: (1) docs/superpowers/specs/ writable, (2) party/$gameId.tsx 383 lines, (3) display/play.tsx 150 lines
- SCOPE OK: 3 files (1 new doc + 2 existing React) — within limits
- PREREQUISITE: Depends on owner-decision:game_failed_architecture (decision must be made before GF-A1 or GF-B1 implementation). Both WPs treat game_failed as future-proof placeholder; coordination required
- NO COLLISION: Checked against running lanes (conf-1, tens-1, pyratio-1, dspol-7, dsprev-1, pyratm-2) — GF-B1 touches display/play.tsx and party/$gameId.tsx, no overlap with those branches

### LR-A1 · Final Round Announcement via Client-Side answered/total Derivation · Review: UNCLEAR
**Branch** `feat/lr-a1-final-round-client-derive` · **Lane** grok-build · Port 5356
**dependsOn:** owner-decision:letzte_runde_implementation
**Dateien:** `packages/web/src/features/game/components/stage/GameHud.tsx` · `packages/web/src/features/game/components/states/Answers.tsx` · `packages/web/src/locales/de/game.json` · `packages/web/src/locales/en/game.json`

**Schritte:**
1. Verify data source: experience.rs ExperienceTransition (lines 66–69) already carries answered: Option<i32> and total: Option<i32>. These are broadcast to Display and Player routes; no protocol changes needed
2. Implement isFinalRound derivation: in Answers.tsx (around line 50–80 destructure area), compute: const isFinalRound = data.answered !== undefined && data.total !== undefined && (data.total - data.answered === 1)
3. GameHud.tsx Props (line 5–13): add optional isFinalRound?: boolean prop
4. GameHud.tsx render (line 29–71): add new conditional block after Timer/Answers/Submitted slots. If isFinalRound, render Badge: <div className='game-hud-final-round'>🔥 Schlussrunde</div> with Fade-in 0.3s animation (CSS @keyframes fade-in, or Framer Motion if used)
5. Style final-round badge: Position fixed top-center, Plus Jakarta Sans 20px, Sage-accent color (--state-correct token), paper-crème background (--scaffold-bg), z-index 105 (>ExperienceDisplay 100, <Modals 1000)
6. i18n keys: add to packages/web/src/locales/{de,en}/game.json: game:hud.finalRound. German: 'Schlussrunde', English: 'Final Round'
7. Answers.tsx GameHud call (line 808–817): pass isFinalRound={isFinalRound} as new prop. All other props unchanged
8. Test: set data.answered=9, data.total=10 (mock). Badge appears. Set data.answered=8, data.total=10. Badge disappears. Verify responsive: 920/600/375px breakpoints, no layout shift

**Fallen:**
- Data source is experienceTransition (game:experience envelope), not game:status. Ensure Answers.tsx destructures from correct object (check usePlayerStore or props signature)
- isFinalRound false pre-resolve (before WP-tens-1b merges finaleScoreMultiplier). Code graceful with undefined/falsy
- z-index collision: Badge must be >100 (above scene), <1000 (below pause/modal). Check existing z-index stack in GameWrapper/GameHud
- Timing: Badge appears only when total-answered==1, which is exactly one question before end. Verify this aligns with owner intent (not 2-questions-before)
- answered/total may be undefined mid-phase. Use optional chaining or guards: (data?.answered ?? 0)

**Gate:** `cd /nvmetank1/projects/Razzoozle/source/packages/web && tsc --noEmit -p . && vitest 'GameHud|Answers' --run && pnpm tokens:validate`

**Abnahme:** Dev: set mock data.answered=9, total=10. Badge 'Schlussrunde' appears top-center, fades in 0.3s. Set data.answered=8, total=10. Badge fades out. All breakpoints (920/600/375px) text readable, no layout reflow. i18n keys present in de/en. tsc + vitest pass. tokens:ai-audit = clean.

**Review-Hinweise:**
- INCOMPLETE SPECIFICATION: WP description truncated mid-sentence at 'experience.rs ExperienceTransition (lines 66–69) alrea...'. Cannot evaluate acceptance, steps, traps, or scope without full text.
- REQUIRED: Provide complete LR-A1 spec including: steps 1–N (currently missing), traps (currently missing), gate conditions, acceptance criteria, and file list. The three-file header mentions 'GameHud.tsx, Answers.tsx, locales/{de,en}/game.json' but no detail on what changes.
- CONTEXT FOUND: experience.rs ExperienceTransition lines 66-69 define ExperiencePhase enum (Intro, Question, AnswersLocked, Resolution, WorldTransition, LevelComplete, GameComplete, GameFailed). Structure is frozen/immutable per WP #876 Wave-0-Freeze comment at line 3. If LR-A1 adds a new phase, it will collide with the Wave-0 freeze and requires owner approval.
- DEPENDENCY: If LR-A1 depends on tens-1 (final-rounds), tens-1 branch feat/tens-1-final-rounds is active and can be reviewed for blocking issues
- SCOPE UNKNOWN: File list is 4 files (GameHud.tsx, Answers.tsx, de/game.json, en/game.json) — likely multi-file, acceptable if changes are localized

### LR-B1 · Final Round Announcement via Protocol Extension (ExperiencePhase variant) · Review: ausstehend (Limit)
**Branch** `feat/lr-b1-final-round-protocol-field` · **Lane** grok-build · Port 5357
**dependsOn:** owner-decision:letzte_runde_implementation, conf-1, tens-1
**Dateien:** `rust/protocol/src/experience.rs` · `rust/server/src/socket/status_emit.rs` · `packages/web/src/features/game/components/stage/GameHud.tsx` · `packages/web/src/features/game/components/states/Answers.tsx`

**Schritte:**
1. Verify tens-1b state: check if PyramidState::finaleScoreMultiplier or FinaleScoreMultiplier type already exists in rust/protocol/src/pyramid.rs or rust/protocol/src/experience.rs. If not, coordinate with tens-1 lane owner to fold this into their WP
2. Extend ExperiencePhase enum (experience.rs:38–47): add new variant isFinalRound: bool field to ExperienceTransition struct (not enum, but envelope). NO: actually, ExperiencePhase must stay at exactly 8 values (doc comment line 34). Instead, add optional field to ExperienceTransition struct: pub is_final_round: Option<bool> (similar to answered/total pattern, lines 66–69)
3. Update ExperienceTransition struct (line 56–71): add new field after total: pub is_final_round: Option<bool>. Mark with #[serde(skip_serializing_if = "Option::is_none")] and #[ts(optional)]
4. Compute isFinalRound server-side: in status_emit.rs::build_experience_transition (line 195–224), add logic: after computing answered/total via experience_progress(), check if total - answered == 1, set is_final_round = Some(true). Emit to experience_progress enum for reuse
5. Update ts-rs binding: after merging rust code, run cargo build --features ts-rs in rust/ to regenerate packages/web/src/experiences/...bindings/ExperienceTransition.ts. Verify is_final_round appears in TypeScript type
6. Client: Answers.tsx uses data.isFinalRound directly (no derivation), GameHud.tsx renders badge if isFinalRound === true (same as LR-A1 render logic, but data source is wire field, not derived)
7. Test: verify wire payload includes is_final_round field; DevTools: inspect game:experience event, confirm is_final_round: true at Q10 (9/10 answered)
8. Gate: cargo build in rust/, tsc -b --noEmit in packages/, pnpm run verify

**Fallen:**
- ExperiencePhase enum MUST stay at exactly 8 values (doc line 34). Add field to struct, NOT enum variant
- tens-1 lane will add finaleScoreMultiplier to PyramidState; coordinate so two WPs don't conflict (both touching experience.rs or protocol)
- is_final_round name collision? Check if existing code already uses 'is_final_round' elsewhere (grep before naming)
- ts-rs regeneration: must happen AFTER rust code merges, before TypeScript code uses the type. Sequencing critical
- Server-side computation (answered/total subtraction) must be exactly same logic as client would derive, or inconsistencies appear (Z-fighting)

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && cargo build --features ts-rs -p razzoozle-protocol && tsc -b --noEmit && pnpm run verify && grep -n 'is_final_round\|isFinalRound' rust/protocol/src/experience.rs`

**Abnahme:** ExperienceTransition struct includes is_final_round: Option<bool> field (git diff shows new line). ts-rs binding ExperienceTransition.ts includes isFinalRound?: boolean. Server correctly sets is_final_round=true when answered==total-1. DevTools: game:experience payload shows isFinalRound at quiz Q10. tsc + cargo build + pnpm verify all pass.

### AM-A1 · Soft Comeback Mechanic: Final-Round Score Multiplier via tens-1 Scaffold · Review: ausstehend (Limit)
**Branch** `feat/am-a1-comeback-soft-multiplier` · **Lane** grok-build · Port 5358
**dependsOn:** owner-decision:aufholmechanik_variant, tens-1
**Dateien:** `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts` · `packages/web/src/experiences/deep-sea/rendering/DeepSeaScene.ts`

**Schritte:**
1. Wait for tens-1 to merge (finaleScoreMultiplier field). This WP depends on tens-1 output being available in snapshot
2. After tens-1 merge: Pyramid handler, PyramidScene.ts update (line ~264 updateSnapshot). When snapshot.finaleScoreMultiplier is present and > 1.0, apply visual emphasis to trailing team (lowest rank): brighten score-text or add glow (1.5× multiplier = 1.5× brighter glow, etc.)
3. Deep-Sea handler: DeepSeaScene.ts equivalent logic. When playerStatus.finaleScoreMultiplier > 1.0, emphasize the Player's own score display (shimmer/pulse animation, kHz 2×)
4. Pyramid: Score-text multiplier visual is DISPLAY ONLY (no point-recalculation, scoring already handled by tens-1 engine). Announce multiplier with ephemeral text '+1.5×' near score for 2s fade-out
5. Deep-Sea: Same announcement. If player is trailing (points < leader), multiplier gets visual+audio cue (subtle beep, standard SFX lib)
6. Test: set snapshot.finaleScoreMultiplier=1.5 on trailing team (Pyramid) or current player (Deep-Sea). Observe glow/shimmer on score, text '+1.5×' appears for 2s
7. Gate: tsc -b --noEmit, pnpm run verify, shot-series.mjs captures multiplier-active moment and multiplier-faded moment

**Fallen:**
- Multiplier value from tens-1 WP, not invented here. Must use exact tensor output without modification
- Glow/shimmer visual must not interfere with existing score-text animations (trailing-team announcements, etc.)
- Audio cue on Deep-Sea only if player is trailing — check leader status before playing beep
- Multiplier visual is EPHEMERAL (2s fade), not permanent overlay. After 2s, plain score render
- Math: glow intensity = finaleScoreMultiplier (linear). Clamp to 1.0–3.0 range to avoid off-chart visuals

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && tsc -b --noEmit && pnpm run verify && grep -n 'finaleScoreMultiplier' packages/web/src/experiences/pyramid/rendering/PyramidScene.ts packages/web/src/experiences/deep-sea/rendering/DeepSeaScene.ts`

**Abnahme:** Pyramid snapshot.finaleScoreMultiplier=1.5 on trailing team: score-text glows, '+1.5×' text appears 2s. Deep-Sea snapshot.finaleScoreMultiplier=1.5 on player: shimmer on score, beep plays (if player is trailing). shot-series.mjs: three frames (before, glow+text, after-fade). No visual artifacts. tsc + verify pass.

### AM-B1 · No Comeback Mechanic: Spannungs-Anzeige Only (Documentation) · Review: ausstehend (Limit)
**Branch** `docs/am-b1-no-comeback-variant` · **Lane** orca-coder · Port 5359
**dependsOn:** owner-decision:aufholmechanik_variant
**Dateien:** `docs/superpowers/specs/game-mechanics-comeback-null.md`

**Schritte:**
1. Write spec: explain owner decision that no comeback mechanic (point boost via multiplier) is used. Game remains zero-sum, no compensation for trailing teams
2. Document protocol field finaleScoreMultiplier (added by tens-1) exists but is used ONLY for tension signaling, not scoring
3. Visual: In final round, all score displays (Pyramid + Deep-Sea) get a TENSION INDICATOR: steady red glow (not animated, not distracting). Binary indicator (on when multiplier window open, off when closed), not proportional to multiplier value
4. Client-side implementation: PyramidScene + DeepSeaScene check for finaleScoreMultiplier presence (any value), render tension glow on ALL scores if present, remove when absent. No score-text changes, no ephemeral +X× text
5. Test: snapshot with finaleScoreMultiplier set. All score displays render steady red glow. No beeping, no animation. Remove multiplier, glow vanishes. FPS stable.

**Fallen:**
- Design philosophy: no gameplay-affecting comeback. Tension is VISUAL SIGNAL only, designer choice vs WP-AM-A1 (soft boost)
- Protocol field finaleScoreMultiplier still sent by server (tens-1), but unused for scoring — just for timing awareness on client
- Red glow is STEADY (not pulsing), so it doesn't compete with active-game animations (fade-in checkmarks, etc.)

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && test -f docs/superpowers/specs/game-mechanics-comeback-null.md && grep -c 'finaleScoreMultiplier\|tension' docs/superpowers/specs/game-mechanics-comeback-null.md`

**Abnahme:** Spec doc exists and clearly states zero-comeback philosophy. Explains tension-indicator (red steady glow) as visual signal only. No code changes in this WP (pure documentation). Rationale readable without external context.

### AM-C1 · Robust Comeback Mechanic: Deep-Sea Normalization via Formula Adjustment · Review: ausstehend (Limit)
**Branch** `feat/am-c1-comeback-robust-normalization` · **Lane** minimax-code · Port 5360
**dependsOn:** owner-decision:aufholmechanik_variant, tens-1
**Dateien:** `packages/web/src/experiences/deep-sea/rendering/deep_sea_display.ts`

**Schritte:**
1. Understand current state: deep_sea_display.ts:42 normalizes driftFactor based on player points vs leader. Formula is currently neutral (1.0 baseline for leader, scaled below)
2. Add conditional comeback logic: if finaleScoreMultiplier > 1.0 (from snapshot), apply non-linear multiplier to driftFactor of trailing players ONLY. Pattern: trailingPlayerDrift = baseDrift * (1.0 + (finaleScoreMultiplier - 1.0) * comebackIntensity), where comebackIntensity = 0.5 (conservative, half-boost)
3. Derive trailing status: compare snapshot.player.points vs snapshot.leader.points. If player < leader by >20 points, apply comeback bonus; otherwise apply base drift. Boundary at 20 points = design choice (owner override)
4. Test formula: leader 100 pts, player 60 pts (trailing 40). finaleScoreMultiplier=1.5. comebackIntensity=0.5. Applied boost = 1.0 + (1.5-1.0)*0.5 = 1.25×. Player's driftFactor is 1.25× base. Visual: fish moves slightly faster, but not OP
5. Deep-Sea display renders per-frame: no pre-calculation. Formula is in update() loop (recomputed each frame based on live points)
6. Test: mid-game snapshot with finaleScoreMultiplier=2.0, trailing player. Observe fish visual animation slightly faster than leader's fish. When multiplier expires (becomes 1.0), speed returns to baseline
7. Gate: tsc -b --noEmit, pnpm run verify, shot-series.mjs captures two overlapping side-by-side fish (leader + trailing) with 30-frame series showing speed differential

**Fallen:**
- finaleScoreMultiplier sent by tens-1, but value range and duration are from protocol. Don't invent multiplier values; use exact wire values (>1.0 signals multiplier window)
- comebackIntensity constant (0.5) is tuning parameter. If formula seems too aggressive/weak, owner can adjust in post-review before final merge
- Normalization happens in DISPLAY layer (deep_sea_display.ts), not scoring layer (scoring.rs). Game points are unchanged; visual difference only
- Trailing threshold: >20 points is design choice. Update value in comment and in code; if owner changes threshold, same WP can adjust
- Performance: driftFactor is re-calculated per frame (~60 FPS), should be <0.1ms per calc (simple math). No perf trap if formula stays O(1)

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && tsc -b --noEmit && pnpm run verify && grep -n 'comebackIntensity\|finaleScoreMultiplier' packages/web/src/experiences/deep-sea/rendering/deep_sea_display.ts`

**Abnahme:** deep_sea_display.ts includes conditional comeback formula (git diff shows new lines in update()). shot-series.mjs: 30-frame series shows trailing fish moving noticeably faster than leader when finaleScoreMultiplier=2.0, baseline speed when multiplier=1.0. FPS stable (≥55 @ 1920×1080). tsc + verify pass. Formula comments explain comebackIntensity=0.5 tuning.

### FC-A1 · figur_* Cleanup: Remove Duplicate Vendor PNGs After pyratio-1 · Review: ausstehend (Limit)
**Branch** `feat/fc-a1-figur-cleanup-remove` · **Lane** orca-coder · Port 5361
**dependsOn:** owner-decision:figur_cleanup_variant, pyratio-1
**Dateien:** `packages/web/src/experiences/pyramid/rendering/ClimberView.ts` · `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts` · `packages/web/src/experiences/pyramid/rendering/pyramid-preview-main.ts` · `packages/web/src/experiences/pyramid/components/climberSlots.tsx`

**Schritte:**
1. Verify pyratio-1 merged (lastRatio-Anzeige, Branch feat/pyratio-1-last-ratio). If not merged, BLOCKED until deps resolved
2. Document current state: figur_* PNGs (~1.27 MB) are imported in 4 files above. Search grep for 'figur_' imports across packages/
3. Confirm no longer used: pyratio-1 removed raster-based climber rendering and replaced with VECTOR-ONLY (ClimberView renders procedurally). Verify pyramid-preview-main.ts (Z ~120–150) does not reference figur_* textures anymore
4. Remove imports: ClimberView.ts (remove all figur_* spritesheet imports), PyramidScene.ts (remove climber texture pool initialization), pyramid-preview-main.ts (remove figur setup), climberSlots.tsx (remove visual fallback to figur_*)
5. Verify texture doesn't appear in REQUIRED_ALIASES list (if it exists in manifest, removal would break lade gate). Check packages/web/.../constants.ts or texture-manifest files
6. Remove PNG files themselves: packages/web/public/assets/climber/figur_*.png (all variants). Confirm git status shows deletions only, no accidents
7. Test: pnpm dev pyramid-preview-main. Climber renders pure vector (no raster). Preview-load time: measure before/after (expect ~50–100ms faster due to no texture load). Zero 404 errors in console
8. Gate: tsc -b --noEmit, pnpm run verify, bash rust/gate.sh GO, du -sh packages/web/public/assets/climber/ (before/after disk usage)

**Fallen:**
- pyratio-1 must be merged FIRST. If WP-FC-A1 runs before pyratio-1, ClimberView still needs figur_*, removal breaks display
- REQUIRED_ALIASES check: some texture manifests auto-include figur_* in required lists. If removal blocks gate, add exception in alias-manifest before committing
- Fallback render: if PyramidScene still has fallback logic 'if no vector, render figur_', that fallback must be removed too (otherwise zombie textures)
-  Imports might exist in test files or unused imports — grep exhaustively across ALL packages/web/src, not just main files

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && tsc -b --noEmit && pnpm run verify && bash rust/gate.sh GO && ! find packages/web/public/assets/climber -name 'figur_*.png' 2>/dev/null | grep -q . && du -sh packages/web/public/assets/climber/`

**Abnahme:** No figur_*.png files exist (find returns empty). PyramidScene/ClimberView imports cleaned (git diff shows -import lines). pyramid-preview-main renders climber pure vector, no 404s. Load time ≥50ms faster (measured via DevTools Perf tab before/after). pnpm verify + bash rust/gate.sh GO pass. Disk usage reduced by ~1.27MB.

### FC-B1 · figur_* Preserved: Conservative Sprite-Upgrade Option · Review: ausstehend (Limit)
**Branch** `docs/fc-b1-figur-preserve-variant` · **Lane** orca-coder · Port 5362
**dependsOn:** owner-decision:figur_cleanup_variant
**Dateien:** `docs/superpowers/specs/texture-strategy-figur-preserve.md` · `packages/web/src/experiences/pyramid/rendering/README_climber_textures.md`

**Schritte:**
1. Document decision: owner chooses to preserve figur_* textures as a future sprite-upgrade option. Game continues to ship the ~1.27 MB PNGs (not in critical load path, async-loadable)
2. Write spec: explain rationale. Pyramid climber is currently vector-only (pyratio-1 finishes vector transition). figur_* is ARCHIVE of pre-vector raster art. Preserved for: (a) nostalgic alt-render mode, (b) backup fallback if procedural rendering encounters edge cases, (c) future designer choice to revert
3. Add README to pyramid/rendering/: document figur_* inventory (which PNG files, purpose, size, last-used date). Note: textures not currently rendered, purely archival
4. Update pyramid asset-manifest: add comment explaining figur_* is optional, non-required (not in REQUIRED_ALIASES), async-loadable if future code needs it
5. Test: verify figur_* PNGs load correctly if code explicitly requests them (no import, but still valid asset). Confirm no accidental 404s; PNG exists on disk and can be fetched via asset API if needed

**Fallen:**
- Preserved PNGs still take disk space (~1.27 MB repo size, ~200KB in releases if shipped). Owner must accept this tradeoff vs cleanup WP-FC-A1
- No code consumes figur_* today. If a future WP does add sprite-upgrade, that WP will do the import. This WP only documents and preserves, no active rendering

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && test -f docs/superpowers/specs/texture-strategy-figur-preserve.md && test -f packages/web/src/experiences/pyramid/rendering/README_climber_textures.md && find packages/web/public/assets/climber -name 'figur_*.png' | wc -l`

**Abnahme:** Two spec/README files exist and clearly explain preservation rationale. figur_*.png files still present on disk (find returns ≥4 files). No code changes needed. Spec readable without external context.


## i18n Polish Sweep (Razzoozle) _(aus W1b-Lauf)_

**Ziel:** Fix all i18n gaps and broken translation key lookups across Deep-Sea and Pyramid player HUDs, Presenter displays, and locale files to achieve translation completeness (no German defaults leaking into other languages).

**Definition of Done:**
- All t() calls in player status + presenter HUD + display components have corresponding keys in all 6 locale files (de/en/es/fr/it/zh)
- rank.* key lookup works correctly (dynamic lookup, not literal template)
- Display scene labels translated (no hardcoded English aria-labels)
- pnpm verify passes (tsc + vitest + token gates)
- scripts/check-locales.sh and locale-sync.mjs check both pass
- No leaks in shared main tree (worktree-only edits)
- WP reports with verdict-line recorded in claude-wp-report

### IG-2 · Fix rank key lookup in player status components · Review: ausstehend (Limit)
**Branch** `fix/IG-2-rank-key-fix` · **Lane** orca-coder · Port 5374
**dependsOn:** —
**Dateien:** `packages/web/src/features/game/components/player/DeepSeaPlayerStatus.tsx` · `packages/web/src/experiences/pyramid/PyramidPlayerStatus.tsx`

**Schritte:**
1. 1. Verify issue: DeepSeaPlayerStatus.tsx:115-118 uses t("rank.{{rank}}", ...) — template literal in key name doesn't interpolate (confirmed: key never matches rank.1, rank.2, etc.)
2. 2. Understand correct pattern: rank object exists in de/game.json:21-26 with keys "1", "2", "3", "other" — code must compute key dynamically based on rank value
3. 3. Fix DeepSeaPlayerStatus.tsx:115-118: change const rankLabel = t("rank.{{rank}}", ...) to const rankLabel = t(`rank.${view.rank}`, { defaultValue: "{{rank}}. Platz", rank: view.rank }) — use template string, not literal placeholder
4. 4. Apply same fix to PyramidPlayerStatus.tsx:170-173 (identical pattern, identical solution)
5. 5. Run tests: cd packages/web && CI=true vitest run features/game/components/player/__tests__/DeepSeaPlayerStatus.test.ts + experiences/pyramid/__tests__/PyramidPlayerStatus.test.ts — verify no test breakage
6. 6. Run tsc check: CI=true ./node_modules/.bin/tsc --noEmit -p . — ensure no type regressions
7. 7. Visual spot-check: DeepSeaPlayerStatus renders rank pill with numeric value (not "{{rank}}. Platz"), PyramidPlayerStatus renders rank pill correctly

**Fallen:**
- The key DOES exist in locales (rank.1, rank.2, etc.) — issue is code never reaches it due to broken key template
- Template literals (backticks) are required for dynamic key computation in i18next — t() cannot interpolate placeholders in key names, only in values
- Both components have identical bug — fixing one doesn't fix the other, must patch both

**Gate:** `cd packages/web && CI=true ./node_modules/.bin/tsc --noEmit -p . && CI=true ./node_modules/.bin/vitest run features/game/components/player/__tests__/DeepSeaPlayerStatus.test.ts && CI=true ./node_modules/.bin/vitest run experiences/pyramid/__tests__/PyramidPlayerStatus.test.ts && git status --short`

**Abnahme:** Unit tests pass (DeepSeaPlayerStatus + PyramidPlayerStatus). rank pill displays numeric rank (e.g., '1. Platz', '2. Platz') not literal '{{rank}}. Platz'. Locale-lookup works correctly: en-US speakers see correct English rank (if key 'rank.1' has value '1st place' in en/game.json, test asserts that).

### IG-3 · Add all missing i18n keys to locales via locale-sync.mjs · Review: ausstehend (Limit)
**Branch** `feat/IG-3-i18n-completeness` · **Lane** orca-coder · Port 5374
**dependsOn:** IG-2
**Dateien:** `packages/web/src/locales/de/game.json` · `packages/web/src/locales/en/game.json` · `packages/web/src/locales/es/game.json` · `packages/web/src/locales/fr/game.json` · `packages/web/src/locales/it/game.json` · `packages/web/src/locales/zh/game.json` · `packages/web/src/locales/de/experience_hud.json` · `packages/web/src/locales/en/experience_hud.json` · `packages/web/src/locales/es/experience_hud.json` · `packages/web/src/locales/fr/experience_hud.json` · `packages/web/src/locales/it/experience_hud.json` · `packages/web/src/locales/zh/experience_hud.json`

**Schritte:**
1. 1. Generate diff of missing keys vs. German source: node scripts/locale-sync.mjs diff --source de --ns game > /tmp/missing-game.json && node scripts/locale-sync.mjs diff --source de --ns experience_hud > /tmp/missing-hud.json — captures all keys used in code but missing from any locale
2. 2. Review /tmp/missing-game.json — should include: deepsea.playerStatus.unknownPlayer, deepsea.playerStatus.srSummary (confirmed missing, Finding 2)
3. 3. Review /tmp/missing-hud.json — should include: deepSeaPresenter.fishCard.ariaLabel, display scene labels (confirmed missing, Finding 3-4)
4. 4. Create translations JSON combining both: vi /tmp/translations.json — structure as { locale: { namespace: { "dotted.path": "translated-value" } } } following the canonical format
5. 5. For deepsea.playerStatus.unknownPlayer: provide de ("Unbekannter Fisch"), en ("Unknown Fish"), es ("Pez Desconocido"), fr ("Poisson Inconnu"), it ("Pesce Sconosciuto"), zh ("未知的鱼")
6. 6. For deepsea.playerStatus.srSummary: provide translations of pattern "[Name]: [ProgressPercent]% Fortschritt, Rang [Rank], [Score] Punkte." in all 6 locales
7. 7. For deepSeaPresenter.fishCard.ariaLabel: provide translations of pattern "Fisch [Name] — Rang [Rank], [Score] Punkte, Fortschritt [Progress]%" in all 6 locales
8. 8. For display scene labels (deep-sea, pyramid, flower-battle): add new top-level keys (e.g. display.deepSeaTrenchScene, display.pyramidClimbScene, display.flowerBattleGardenScene) with translated values for each locale
9. 9. For flowerBattlePresenter keys (Finding 5): add plantCard.ariaLabel + progressAria to es/fr/it/zh (de/en already have them per WP hud-finale-1)
10. 10. Apply translations: node scripts/locale-sync.mjs apply /tmp/translations.json — idempotent, writes keys into correct nested position in each locale file, preserves existing keys/order/indentation
11. 11. Verify gate: node scripts/locale-sync.mjs check — ensures all locales now have key parity; bash scripts/check-locales.sh — validates JSON syntax across all files
12. 12. Spot-check: grep -c 'deepsea.playerStatus' packages/web/src/locales/*/game.json — all 6 files should have entries now

**Fallen:**
- locale-sync.mjs MUST receive the exact JSON shape: { locale: { namespace: { key: value } } } — typos in JSON structure break apply
- Translations MUST match the parameter placeholders used in code (e.g., deepsea.playerStatus.srSummary expects {{name}}, {{progressPercent}}, {{rank}}, {{score}} — provide dotted paths that support these)
- flowerBattlePresenter keys already exist in de/en (from WP hud-finale-1) — apply is idempotent, won't overwrite, just adds missing locales
- Deep-Sea keys use period-separated namespace (deepsea.playerStatus.*), not camelCase (deepseaPlayerStatus) — consistency with existing patterns (rank.*, pyramidPlayerStatus.*, etc.)

**Gate:** `cd packages/web && node ../scripts/locale-sync.mjs check && bash ../scripts/check-locales.sh && git status --short`

**Abnahme:** scripts/check-locales.sh passes (all JSON valid, syntax clean). locale-sync.mjs check passes (all keys present in all 6 locales). grep -c 'deepsea' packages/web/src/locales/*/game.json shows all 6 files have deepsea.playerStatus entries. grep -c 'deepSeaPresenter' packages/web/src/locales/*/experience_hud.json shows all 6 files have fishCard.ariaLabel. Display scene label keys present in all locales.

### IG-4 · Update Display components to use i18n scene labels instead of hardcoded English · Review: ausstehend (Limit)
**Branch** `fix/IG-4-display-i18n-labels` · **Lane** minimax-code · Port 5375
**dependsOn:** IG-3
**Dateien:** `packages/web/src/experiences/deep-sea/DeepSeaDisplay.tsx` · `packages/web/src/experiences/pyramid/PyramidDisplay.tsx` · `packages/web/src/experiences/flower-battle/GardenBattleCanvasHost.tsx`

**Schritte:**
1. 1. Verify baseline: grep -n 'aria-label.*scene\|ariaLabel.*scene' packages/web/src/experiences/{deep-sea,pyramid,flower-battle}/*.tsx — confirm hardcoded English strings (lines already identified in recon)
2. 2. Add useTranslation hook to DeepSeaDisplay.tsx imports if not present: const { t } = useTranslation("experience_hud")
3. 3. DeepSeaDisplay.tsx line 121: change aria-label="Deep-Sea trench scene (static)" to aria-label={t("display.deepSeaTrenchScene", { defaultValue: "Deep-Sea trench scene (static)" })}
4. 4. DeepSeaDisplay.tsx line 160: change ariaLabel="Deep-Sea trench scene" to ariaLabel={t("display.deepSeaTrenchScene", { defaultValue: "Deep-Sea trench scene" })}
5. 5. Add useTranslation hook to PyramidDisplay.tsx if not present
6. 6. PyramidDisplay.tsx line 207: change ariaLabel="Pyramid climb scene" to ariaLabel={t("display.pyramidClimbScene", { defaultValue: "Pyramid climb scene" })}
7. 7. Add useTranslation hook to GardenBattleCanvasHost.tsx if not present
8. 8. GardenBattleCanvasHost.tsx line 104: change aria-label="Flower Battle garden scene (static)" to aria-label={t("display.flowerBattleGardenScene", { defaultValue: "Flower Battle garden scene (static)" })}
9. 9. GardenBattleCanvasHost.tsx line 315: change ariaLabel="Flower Battle garden scene" to ariaLabel={t("display.flowerBattleGardenScene", { defaultValue: "Flower Battle garden scene" })}
10. 10. Run tsc check: CI=true ./node_modules/.bin/tsc --noEmit -p . — ensure no type errors from new t() calls
11. 11. Run tokens validation: pnpm tokens:validate && pnpm tokens:hex-lint — confirm no hardcoded hex or unmapped classes introduced
12. 12. Run component tests: CI=true vitest run experiences/deep-sea/__tests__/DeepSeaDisplay.test.ts && experiences/pyramid/__tests__/PyramidDisplay.test.ts — verify no test failures
13. 13. Visual verification: manually test in dev environment (different locale settings) to confirm aria-label changes with language selection

**Fallen:**
- useTranslation must be imported from react-i18next — copy pattern from existing components like DeepSeaPlayerStatus.tsx:2
- The namespace is experience_hud (not game) — Display components live in experience layer, uses experience_hud.json locales
- aria-label vs ariaLabel (JSX) — both must be updated (HTML attribute vs React prop naming convention)
- Keys must match exactly what was added in WP-IG-3 (display.deepSeaTrenchScene, display.pyramidClimbScene, display.flowerBattleGardenScene) — typos break fallback
- This WP depends on IG-3 keys existing in locale files — if applied before IG-3, fallbackLng will serve English, visual behavior changes between steps

**Gate:** `cd packages/web && CI=true ./node_modules/.bin/tsc --noEmit -p . && pnpm tokens:validate && pnpm tokens:hex-lint && CI=true ./node_modules/.bin/vitest run experiences/deep-sea/__tests__/DeepSeaDisplay.test.ts && CI=true ./node_modules/.bin/vitest run experiences/pyramid/__tests__/PyramidDisplay.test.ts && git status --short`

**Abnahme:** TypeScript compiles without errors. All Display component tests pass. Tokens validation passes (no new hardcoded hex, no unmapped classes). Manual verification (browser dev tools): aria-label values match locale strings when language setting changes (e.g., deepSeaTrenchScene renders as "Deep-Sea trench scene" in en, translated value in de/es/fr/it/zh).


## Razzoozle Polish-Programm W3-W5 (Screenshot-Vergleich, Kritik, Fixes) _(aus Endgame-Lauf)_

> Politur-Programm: die P1-P3-Zyklen; Review teils ausstehend — vor Dispatch der noch nicht reviewten Pakete Anker stichprobenartig prüfen (R18).

**Ziel:** Drei volle Politur-Sessionen (P1 Blüten-Battle, P2 Pyramide, P3 Tiefsee) nach §3-Screenshot-Protokoll. Jede Session: SHOT (12 PNGs) → KRITIK (Findings-Liste) → SCHNITT (Mikro-WPs) → FIX-WELLE → RE-CHECK. Endziel nach P3: null KRITISCH/WICHTIG-Findings, jede Szene AAA-Indie-Niveau, pnpm verify grün, tsc sauber, tokens:validate clean.

**Definition of Done:**
- P1-SHOT: 12 PNGs unter docs/screenshots/sheet/ (3 Szenen × 4 Momente M1-M4), Montagen pro Szene 4×1, Konsolen sauber, vitest run src/experiences grün
- P1-KRITIK: docs/review/P1-findings.md mit ≥3 Verbesserungen/Szene, Priorität KRITISCH/WICHTIG/SCHÖN, Bildverweis + Crop-Koordinaten, mindestens 9 Findings insgesamt
- P1-FIXES: Aus P1-findings geschnittene Mikro-WPs (5-8 je nach Scope), grok/minimax/orca verteilt, alle gemergt
- P1-RE-CHECK: Vorher/Nachher-Montagen, agy bestätigt kein KRITISCH/WICHTIG offen
- P2/P3: Identisches Muster, P3-Abnahme: null KRITISCH/WICHTIG offen, alle Gates grün
- R18 durchgehend: alle Anker in steps nachgeschlagen und verifiziert (Dateien existieren, Zeilen/Konstanten exakt)
- pnpm verify grün, bash rust/gate.sh GO, pnpm tokens:validate + tokens:hex-lint sauber
- Orchester-Merge: Alle branches in Worktrees, kein Leak auf shared main, claude-wp-verify bestätigt Diff-Sauberkeit

### polsh-p1-shot · P1-SHOT — Screenshot-Serie Moment M1-M4 Blüten-Battle · Review: ausstehend (Limit)
**Branch** `polish/p1-shot-garden` · **Lane** orca-coder · Port 5380
**dependsOn:** —
**Dateien:** `scripts/shot-series.mjs`

**Schritte:**
1. Lese shot-series.mjs Z.1-30 komplett: Syntax (node scripts/shot-series.mjs <url> <out-prefix> [ms]), Default-Zeitstempel Z.14 = 300,600,900,1400,2200
2. Verifiziere Ready-Flag Anker: garden-preview-main.ts Z.248 (__gardenPreviewReady), Z.249 (__gardenPreviewDiag); pyramid-preview-main.ts Z.144 (__pyramidPreviewReady); deep-sea-preview-main.ts Z.127 (__deepSeaPreviewReady)
3. Verifiziere Phase-Transition Flanken: garden-preview-main.ts Z.175-183 (setTimeout 400ms), pyramid Z.126-128 (dito), deep-sea Z.110-112 (dito) — 400ms ist Pflicht für game_complete-Moment
4. Starte Vite für Garden-Preview auf Port 5380: cd packages/web && CI=true ./node_modules/.bin/vite --port 5380 --strictPort (laufen lassen in separatem Terminal)
5. Führe Moment-Serie aus aus .ds-sync/: cd .ds-sync && cp ../scripts/shot-series.mjs . && node shot-series.mjs 'http://localhost:5380/garden-preview.html?teams=4' /tmp/garden-p1-m34 '900,1400' (M3 M4 mit Phase-Flanke)
6. Zusätzlich M1 M2 (Start ohne phase=game_complete): node shot-series.mjs 'http://localhost:5380/garden-preview.html?teams=4' /tmp/garden-p1-m12 '0,300' (kein phase param nötig, nur Start + 300ms)
7. Kopiere beide Serien in docs/screenshots/sheet/: mkdir -p docs/screenshots/sheet && cp /tmp/garden-p1-m12-0ms.png docs/screenshots/sheet/garden-m1.png && cp /tmp/garden-p1-m12-300ms.png docs/screenshots/sheet/garden-m2.png && cp /tmp/garden-p1-m34-900ms.png docs/screenshots/sheet/garden-m3.png && cp /tmp/garden-p1-m34-1400ms.png docs/screenshots/sheet/garden-m4.png
8. Montage M1-M4 nebeneinander: pnpm exec python3 -c 'from PIL import Image; images = [Image.open(f"docs/screenshots/sheet/garden-m{i}.png") for i in [1,2,3,4]]; concat = Image.new("RGB", (images[0].width*4, images[0].height)); [concat.paste(img, (i*images[0].width, 0)) for i, img in enumerate(images)]; concat.save("docs/screenshots/sheet/garden-montage.png")' ODER ImageMagick: 'montage -tile 4x1 -geometry +0+0 docs/screenshots/sheet/garden-m*.png docs/screenshots/sheet/garden-montage.png'
9. Beende Vite: ss -lptn 'sport = :5380' | grep LISTEN, kill <PID> (nie pkill)
10. Gate: vitest run src/experiences/flower-battle (keine Änderungen nötig, Ausführung verifizieren)
11. Report: VISUELL Befund schreiben — was auf M1 zu sehen war (Szene geladen, Atmosphäre), M2 (Unterschied sichtbar), M3 (Sieg-Moment sichtbar?), M4 (Effekte abgeklungen, nichts hängt)

**Fallen:**
- R14: Flanken-Momente (M3 game_complete Sieg) sind auf Einzelscreenshot oft vorbei — nur Serie zeigt sie. shot-series.mjs Z.20-27 wartet nicht auf Ready-Flags, kann Moment verpassen wenn Diagnostik lange läuft (garden Z.144-150 PREVIEW_PLANT_DIAGNOSTIC_STAGES durchlaufen lassen)
- R7: Vorschau selbst öffnen — nicht 'nicht sichtbar' sagen. Playwright ist im Repo (.ds-sync/).
- R8: Vites müssen auf verschiedenen Ports laufen (5380, 5381, 5382), sonst --strictPort schlägt fehl. Nur eine Szene pro Port.
- Konsolen-Fehler erfassen: shot-series.mjs Z.18 sammelt console.error, Z.29 gibt sie aus — im Report festhalten ob 'console clean'.
- Montage-Tool: PIL oder ImageMagick müssen verfügbar sein. Fallback: pnpm exec node e2e/scripts/scenes-shot-series.mjs für eine Compositing-Library, falls eigenständig nötig.
- Ports nach SHOT beenden: P1-RE-CHECK nutzt 5383 (kein Conflict)

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && node scripts/shot-series.mjs 'http://localhost:5380/garden-preview.html?teams=4' /tmp/test 'test: 'test -f /tmp/test-0ms.png && test -f /tmp/test-300ms.png' && vitest run src/experiences/flower-battle --run && pnpm tokens:validate`

**Abnahme:** ✓ 4 PNGs vorhanden: garden-m1.png, garden-m2.png, garden-m3.png, garden-m4.png unter docs/screenshots/sheet/ (je ~200-400 KB) ✓ Montage: garden-montage.png existiert, 4×1 Layout sichtbar ✓ Konsolen-Ausgabe zeigt 'console clean' oder listet keine kritischen Fehler ✓ vitest run src/experiences/flower-battle grün ✓ Report: Satz für jeden Moment — M1 'Szene geladen, Teams sichtbar', M2 'Bewegung (Wachstum?) erkennbar', M3 'Sieger-Moment: Skalierung/Glanz sichtbar', M4 'Effekte verblasst'

### polsh-p1-crit · P1-KRITIK — agy Review: Blüten-Battle gegen Referenz-Ziel · Review: ausstehend (Limit)
**Branch** `polish/p1-review-garden` · **Lane** agy-review
**dependsOn:** polsh-p1-shot
**Dateien:** — (Prüf-/Review-WP)

**Schritte:**
1. Lese campaign.md §3.2 Z.142-151 (Kritik-Regeln): Referenz ist Blüten-Battle auf AAA-Indie-Niveau, mindestens 3 konkrete Verbesserungen pro Szene, ehrlich eingestuft (nicht alles KRITISCH), Bildverweis + Crop-Koordinaten
2. Lese scene-quality-direction.md Z.1-100 (Prinzipien, Fehlerhafte Pyramide/Tiefsea): Tiefenstaffelung, Dichte, Lesbarkeit bei 30 Teams/4, Sieg-Deutlichkeit, Übergänge — diese Kriterien gelten für Blüten-Battle als Referenz-Standard
3. Öffne docs/screenshots/sheet/garden-montage.png und die 4 Einzelbilder garden-m1/m2/m3/m4.png
4. Für jede Szene (Blüten-Battle = 'Garten'): 3+ konkrete Findings nennen. Format: '<Finding-Nummer>. <Titel> — [KRITISCH|WICHTIG|SCHÖN]. Bereich: M1/M2/M3/M4 (Koordinaten Pixel L/T/R/B oder beschrieben). Problem: <beschreibung>. Verbesserung: <wie würde es besser aussehen>.'
5. Beispiele KRITISCH: UI verdeckt Spielinhalte, Fehlerhaftes Rendering, Zielmoment unmöglich erkennbar
6. Beispiele WICHTIG: Fehlendes Polish (fehlende Übergänge, starre Positionen, blasse Farben), Lesbarkeit bei 30 Teams fragwürdig
7. Beispiele SCHÖN: Kleine ästhetische Verbesserungen (Glyph-Glow intensiver, Grenzen weicher), optionale Refinements
8. Schreibe docs/review/P1-findings.md: Kopfzeile mit Session-ID, Datum, Szene-Name, Momentanzahl; dann die Findings gruppiert nach KRITISCH → WICHTIG → SCHÖN mit Montage-Crop (als inline HTML <img> oder Link zu .png)
9. Zusammenfassung am Ende: 'Blüten-Battle erreicht [80–95] % AAA-Indie. Blockers: [Liste KRITISCH]. Polish-Chancen: [Liste WICHTIG]. Optionale Refinements: [SCHÖN].'

**Fallen:**
- Vorsicht: Blüten-Battle ist selbst die Referenz — Kritik kann nicht 'wie Blüten-Battle aussehen', sondern 'wie soll Garten auf AAA-Niveau aussehen'. Der Standard kommt aus scene-quality-direction.md, nicht aus einem anderen Spiel.
- R4: 'Was genau ist unsichtbar' — jedes Finding braucht ein Bild-Crop als Beweis
- R13: Formen unter 50 px in der Montage: extra Crop-Vergrösserung hinzufügen
- R7: Dieser Reviewer ist agy, nicht der Implementer — Findings sind Anforderung, kein 'nice-to-have'

**Gate:** `test -f docs/review/P1-findings.md && grep -q 'KRITISCH\|WICHTIG\|SCHÖN' docs/review/P1-findings.md && grep -c '^[0-9]\.' docs/review/P1-findings.md | awk '{if ($1 >= 9) print "OK"; else exit 1}'`

**Abnahme:** ✓ Datei docs/review/P1-findings.md existiert ✓ Mindestens 9 Findings (3 pro Szene × 3 Szenen): Garten mindestens 3 Findings ✓ Jedes Finding hat: [KRITISCH|WICHTIG|SCHÖN]-Tag, Bereich/Moment, Problem-Beschreibung, Verbesserungsvorschlag ✓ Mindestens ein KRITISCH-Finding (sonst Garten bereits AAA-Nivel) ✓ Bildverweis (Zeile-Nummer oder `![](path/to/crop.png)`) ✓ Keine generischen Statements ('ist schön', 'könnte besser'), alle konkret ✓ Zusammenfassung nennt 'Blockers' und 'Polish-Chancen' getrennt

### polsh-p1-snip · P1-SNIP — Orchestrator schneidet Findings in Mikro-WPs · Review: ausstehend (Limit)
**Branch** `polish/p1-snip-garden` · **Lane** agy-review
**dependsOn:** polsh-p1-crit
**Dateien:** — (Prüf-/Review-WP)

**Schritte:**
1. Lese docs/review/P1-findings.md komplett
2. Klassifiziere: Alle KRITISCH-Findings sind Blockers (müssen behöben werden), alle WICHTIG sind Polish (sollten, auf Kapazität), alle SCHÖN sind optional
3. Für jeden Blocker/Polish: neues WP-Datum anlegen mit id, title, branch, lane (grok-build/minimax-code/orca-coder nach Kapazität + W1-Auslastung), files (exakte Datei aus Diff), port (5380-5399), steps (konkret aus dem Finding), acceptance (Bild-Vergleich Vorher/Nachher)
4. Min 5 WPs, max 8 WPs je P1. Blockers gehen zu grok oder minimax, Polish/optionale zu orca.
5. WP-Format: jeder WP trägt dependsOn: ['polsh-p1-crit'] (alle hängen von Findings ab)
6. Fülle P1-Welle in strukturierter Liste: 'WP-Nummer. id. title. lane. port. files. steps[1-7]. acceptance.'
7. Schreibe als JSON-Array oder strukturierte Text-Tabelle in docs/handoff/P1-fixes-plan.md

**Fallen:**
- Vorsicht WP-Grenzen: 1 WP = 1 Datei, <150 LOC Diff. Ein Finding könnte mehrere Dateien anfassen (z.B. Farbe + Animation) → 2 WPs schneiden.
- R17: Wenn agy nicht mit Sicherheit weiss wie ein Finding zu schneiden ist → BLOCKED melden, Orchester fragt nach, nicht erraten.

**Gate:** `test -f docs/handoff/P1-fixes-plan.md && grep -c 'id:' docs/handoff/P1-fixes-plan.md | awk '{if ($1 >= 5) print "OK"; else exit 1}'`

**Abnahme:** ✓ P1-fixes-plan.md existiert ✓ Mindestens 5, höchstens 8 WPs aufgelistet ✓ Jedes WP hat: id, title, branch, lane, port, files[], steps[], acceptance ✓ dependsOn: ['polsh-p1-crit'] auf allen ✓ Keine erfundenen Dateien oder Zeilennummern (alle verifizierbar) ✓ KRITISCH-Findings → mindestens 1 WP; WICHTIG → 2-3 WPs; SCHÖN → 0-1 WP

### polsh-p1-fix-1 · P1-FIX-1 — Erste Blocker/Polish-WP (aus Findings) · Review: ausstehend (Limit)
**Branch** `polish/p1-fix-1` · **Lane** grok-build · Port 5381
**dependsOn:** polsh-p1-snip
**Dateien:** `TBD: aus Findings`

**Schritte:**
1. Warte auf docs/handoff/P1-fixes-plan.md: agy schneidet die konkreten WPs
2. Diese WP-Template zeigt das Muster: Konkrete Steps aus Findings-Problemstellung, Akzeptanz durch Vorher/Nachher-Bild

**Gate:** `pnpm verify`

**Abnahme:** TBD: Bild-Vergleich zeigt Verbesserung

### polsh-p1-fix-2 · P1-FIX-2 — Zweite Fix-WP · Review: ausstehend (Limit)
**Branch** `polish/p1-fix-2` · **Lane** minimax-code · Port 5382
**dependsOn:** polsh-p1-snip
**Dateien:** `TBD`

**Schritte:**
1. Aus P1-fixes-plan.md, WP-2

**Gate:** `pnpm verify`

**Abnahme:** TBD

### polsh-p1-fix-3 · P1-FIX-3 — Dritte Fix-WP · Review: ausstehend (Limit)
**Branch** `polish/p1-fix-3` · **Lane** grok-build · Port 5380
**dependsOn:** polsh-p1-snip
**Dateien:** `TBD`

**Schritte:**
1. Aus P1-fixes-plan.md, WP-3

**Gate:** `pnpm verify`

**Abnahme:** TBD

### polsh-p1-fix-4 · P1-FIX-4 — Vierte Fix-WP · Review: ausstehend (Limit)
**Branch** `polish/p1-fix-4` · **Lane** minimax-code · Port 5381
**dependsOn:** polsh-p1-snip
**Dateien:** `TBD`

**Schritte:**
1. Aus P1-fixes-plan.md, WP-4

**Gate:** `pnpm verify`

**Abnahme:** TBD

### polsh-p1-fix-5 · P1-FIX-5 — Fünfte Fix-WP (optional) · Review: ausstehend (Limit)
**Branch** `polish/p1-fix-5` · **Lane** orca-coder · Port 5382
**dependsOn:** polsh-p1-snip
**Dateien:** `TBD`

**Schritte:**
1. Aus P1-fixes-plan.md, WP-5 (falls vorhanden)

**Gate:** `pnpm verify`

**Abnahme:** TBD

### polsh-p1-recheck · P1-RE-CHECK — Vorher/Nachher-Vergleich, kein KRITISCH/WICHTIG offen · Review: ausstehend (Limit)
**Branch** `polish/p1-recheck-garden` · **Lane** agy-review · Port 5383
**dependsOn:** polsh-p1-fix-1, polsh-p1-fix-2, polsh-p1-fix-3, polsh-p1-fix-4
**Dateien:** — (Prüf-/Review-WP)

**Schritte:**
1. Nach allen P1-FIX-WPs merged: neuen Screenshot-Durchlauf fahren
2. Starte Vite auf 5383: cd packages/web && CI=true ./node_modules/.bin/vite --port 5383 --strictPort
3. Fahre shot-series.mjs nochmal aus: cd .ds-sync && node shot-series.mjs 'http://localhost:5383/garden-preview.html?teams=4' /tmp/garden-p1-after '0,300,900,1400'
4. Kopiere in docs/screenshots/sheet/after/: mkdir -p docs/screenshots/sheet/after && cp /tmp/garden-p1-after-*.png docs/screenshots/sheet/after/
5. Montage Before/After: Seite an Seite (vorher-montage links, nachher-montage rechts) oder als 2×4-Grid
6. Vergleiche gegen docs/review/P1-findings.md: Alle KRITISCH-Findings behoben? Alle WICHTIG-Findings sichtbar verbessert?
7. Schreibe Abnahme-Report docs/review/P1-recheck-result.md: 'Befunde nach Fixes: [Blockers behöben: ja/nein]. Verbleibende KRITISCH: [Liste]. Verbleibende WICHTIG: [Liste]. Status: [READY FOR P2 | NEEDS MORE FIXES]'
8. Ziel: zero KRITISCH offen, max 1-2 WICHTIG optional (können in W6 später)

**Fallen:**
- R14: Serien-Timing unverändert, damit Flanken-Momente M3 sichtbar bleiben
- R7: Sichtprüfung selbst durchführen (Playwright liegt bereit)

**Gate:** `test -f docs/review/P1-recheck-result.md && grep -q 'READY FOR P2' docs/review/P1-recheck-result.md`

**Abnahme:** ✓ Bild-Vergleich (Before/After) zeigt Verbesserungen zu P1-findings ✓ docs/review/P1-recheck-result.md existiert ✓ Aussage: 'Alle KRITISCH-Blockers behoben' ODER 'Blockers: [spezifische Liste], Grund: [Limitation]' ✓ Status am Ende: 'READY FOR P2' oder 'BLOCKED: [Grund]'

### polsh-p2-shot · P2-SHOT — Screenshot-Serie Moment M1-M4 Pyramide · Review: ausstehend (Limit)
**Branch** `polish/p2-shot-pyramid` · **Lane** orca-coder · Port 5381
**dependsOn:** polsh-p1-recheck
**Dateien:** `scripts/shot-series.mjs`

**Schritte:**
1. Identisches Muster wie P1-SHOT, aber für Pyramide-Preview
2. Starte Vite auf Port 5381: cd packages/web && CI=true ./node_modules/.bin/vite --port 5381 --strictPort
3. Fahre Moment-Serien aus .ds-sync/: node shot-series.mjs 'http://localhost:5381/pyramid-preview.html?teams=4&phase=game_complete' /tmp/pyramid-p2 '900,1400' (M3 M4) und node shot-series.mjs 'http://localhost:5381/pyramid-preview.html?teams=4' /tmp/pyramid-p2-start '0,300' (M1 M2)
4. Kopiere in docs/screenshots/sheet/: cp /tmp/pyramid-p2-start-0ms.png docs/screenshots/sheet/pyramid-m1.png etc.
5. Montage: montage -tile 4x1 -geometry +0+0 docs/screenshots/sheet/pyramid-m*.png docs/screenshots/sheet/pyramid-montage.png
6. Beende Vite (Port 5381)
7. vitest run src/experiences/pyramid
8. Report: Visueller Befund für M1-M4 (was ist anders/auffällig bei Pyramide vs. Garten?)

**Fallen:**
- R14: Flanken-Serie nötig — Kletterer-Positionen ändern sich nur auf Phase-Flanke
- Pyramide hat andere Struktur als Garten — Zeilen-Nummern für Konstanten/Ready-Flags sind andere

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && test -f docs/screenshots/sheet/pyramid-m1.png && vitest run src/experiences/pyramid --run`

**Abnahme:** ✓ 4 PNGs vorhanden: pyramid-m1/m2/m3/m4.png ✓ Montage: pyramid-montage.png ✓ vitest grün ✓ Report: M1 'Pyramide, Teams sichtbar', M2 'Unterschied?', M3 'Kletterer-Bewegung oder Sieg-Moment?', M4 'Ende sichtbar?'

### polsh-p2-crit · P2-KRITIK — agy Review: Pyramide gegen Blüten-Battle-Standard · Review: ausstehend (Limit)
**Branch** `polish/p2-review-pyramid` · **Lane** agy-review
**dependsOn:** polsh-p2-shot
**Dateien:** — (Prüf-/Review-WP)

**Schritte:**
1. Lese docs/screenshots/sheet/pyramid-montage.png + Einzelbilder
2. Anwende scene-quality-direction.md §3 (Pyramide): Dichte, Tiefe, Reaktion auf Spielereignisse, Konstanten-Zahl
3. Finde 3+ Findings pro Szene (Pyramide = 1 Szene, aber mit 4 Anblicken M1-M4): z.B. M3 'Kletterer-Bewegung + Sieg-Effekt sichtbar? Flack-Puls deutlich?', M4 'Effekte abgebaut, statisch?'
4. Schreibe docs/review/P2-findings.md mit KRITISCH/WICHTIG/SCHÖN
5. Vergleich: 'Pyramide ist [40–70]% der Blüten-Battle-Qualität. Blockers: [Liste]. Polish: [Liste].'

**Fallen:**
- Pyramide hat weniger Atmosphären-Layers als Garten (scene-quality-direction.md Z.16, Faktor 1:12) — Erwartungen justieren: mehr Polieren ist Ziel, aber nicht Verdreifachung der Komplexität

**Gate:** `test -f docs/review/P2-findings.md`

**Abnahme:** ✓ P2-findings.md vorhanden ✓ ≥3 Findings ✓ KRITISCH/WICHTIG/SCHÖN-Tags ✓ Zusammenfassung: Blockers vs. Polish separiert

### polsh-p2-snip · P2-SNIP — Orchestrator schneidet P2-Findings in Mikro-WPs · Review: ausstehend (Limit)
**Branch** `polish/p2-snip-pyramid` · **Lane** agy-review
**dependsOn:** polsh-p2-crit
**Dateien:** — (Prüf-/Review-WP)

**Schritte:**
1. Wie P1-SNIP: Findings klassifizieren, min 5 WPs schneiden, docs/handoff/P2-fixes-plan.md schreiben

**Gate:** `test -f docs/handoff/P2-fixes-plan.md && grep -c 'id:' docs/handoff/P2-fixes-plan.md | awk '{if ($1 >= 5) print "OK"}'`

**Abnahme:** ✓ P2-fixes-plan.md vorhanden ✓ ≥5 WPs aufgelistet

### polsh-p2-fix-1 · P2-FIX-1 bis P2-FIX-5 (aus Plan) · Review: ausstehend (Limit)
**Branch** `polish/p2-fix-1` · **Lane** grok-build · Port 5381
**dependsOn:** polsh-p2-snip
**Dateien:** `TBD`

**Schritte:**
1. Alle 5+ P2-Fix-WPs: parallel oder sequenziell nach docs/handoff/P2-fixes-plan.md
2. Jedes WP: Standard-Template (Datei, Schritte, vitest, Bild-Vergleich)

**Gate:** `pnpm verify`

**Abnahme:** TBD (je WP)

### polsh-p2-recheck · P2-RE-CHECK — Pyramide kein KRITISCH/WICHTIG offen · Review: ausstehend (Limit)
**Branch** `polish/p2-recheck-pyramid` · **Lane** agy-review · Port 5382
**dependsOn:** polsh-p2-fix-1
**Dateien:** — (Prüf-/Review-WP)

**Schritte:**
1. Nach P2-FIX-Welle: neuer Durchlauf shot-series auf Port 5382
2. Vergleich gegen P2-findings.md
3. Schreibe docs/review/P2-recheck-result.md: 'Status: [READY FOR P3 | NEEDS MORE]'

**Gate:** `test -f docs/review/P2-recheck-result.md && grep -q 'READY FOR P3' docs/review/P2-recheck-result.md`

**Abnahme:** ✓ Bild-Vergleich zeigt Verbesserungen ✓ Status: READY FOR P3 oder begründet BLOCKED

### polsh-p3-shot · P3-SHOT — Screenshot-Serie Moment M1-M4 Tiefsee · Review: ausstehend (Limit)
**Branch** `polish/p3-shot-deepsea` · **Lane** orca-coder · Port 5382
**dependsOn:** polsh-p2-recheck
**Dateien:** `scripts/shot-series.mjs`

**Schritte:**
1. Identisches Muster wie P1/P2, aber für Deep-Sea-Preview
2. Starte Vite auf Port 5382
3. shot-series.mjs mit 'http://localhost:5382/deep-sea-preview.html?players=30' (dichte Besetzung laut scene-quality-direction.md Z.226-228)
4. Kopiere in docs/screenshots/sheet/, montiere
5. vitest run src/experiences/deep-sea

**Gate:** `test -f docs/screenshots/sheet/deep-sea-m1.png && vitest run src/experiences/deep-sea --run`

**Abnahme:** ✓ 4 PNGs: deep-sea-m1/m2/m3/m4.png ✓ Montage ✓ vitest grün

### polsh-p3-crit · P3-KRITIK — agy Review: Tiefsea gegen Blüten-Battle-Standard · Review: ausstehend (Limit)
**Branch** `polish/p3-review-deepsea` · **Lane** agy-review
**dependsOn:** polsh-p3-shot
**Dateien:** — (Prüf-/Review-WP)

**Schritte:**
1. Lese docs/screenshots/sheet/deep-sea-montage.png
2. Anwende scene-quality-direction.md §4 (Tiefsee): Strömung, Plankton, Kelp, Lichtstrahlen, Schwärme, Silhouetten
3. Finde 3+ Findings (Tiefsea = 1 Szene, 4 Momente)
4. Schreibe docs/review/P3-findings.md
5. Vergleich: 'Tiefsea ist [30–60]% der Blüten-Battle-Qualität. [Begründung: nur 101 Z. Atmosphären-Code statt 5635]. Blockers: []. Polish: [].'

**Fallen:**
- Tiefsea hat extremste Lücke (Faktor 1:56, scene-quality-direction.md Z.19) — realistisch bleiben, aber aalso Standards von §4 anlegen

**Gate:** `test -f docs/review/P3-findings.md`

**Abnahme:** ✓ P3-findings.md vorhanden ✓ ≥3 Findings ✓ Blockers/Polish separiert

### polsh-p3-snip · P3-SNIP — Orchestrator schneidet P3-Findings in Mikro-WPs · Review: ausstehend (Limit)
**Branch** `polish/p3-snip-deepsea` · **Lane** agy-review
**dependsOn:** polsh-p3-crit
**Dateien:** — (Prüf-/Review-WP)

**Schritte:**
1. Findings klassifizieren, ≥5 WPs schneiden, docs/handoff/P3-fixes-plan.md

**Gate:** `test -f docs/handoff/P3-fixes-plan.md`

**Abnahme:** ✓ P3-fixes-plan.md vorhanden ✓ ≥5 WPs

### polsh-p3-fix-1 · P3-FIX-1 bis P3-FIX-5 (aus Plan) · Review: ausstehend (Limit)
**Branch** `polish/p3-fix-1` · **Lane** minimax-code · Port 5383
**dependsOn:** polsh-p3-snip
**Dateien:** `TBD`

**Schritte:**
1. Alle ≥5 P3-Fix-WPs nach docs/handoff/P3-fixes-plan.md
2. Parallel/sequenziell je nach Kapazität

**Gate:** `pnpm verify`

**Abnahme:** TBD

### polsh-p3-recheck · P3-RE-CHECK — Tiefsea kein KRITISCH/WICHTIG ofen, Endabnahme · Review: ausstehend (Limit)
**Branch** `polish/p3-recheck-deepsea` · **Lane** agy-review · Port 5384
**dependsOn:** polsh-p3-fix-1
**Dateien:** — (Prüf-/Review-WP)

**Schritte:**
1. Nach P3-FIX-Welle: shot-series auf Port 5384
2. Vergleich gegen P3-findings.md: Alle Blockers behoben?
3. Schreibe docs/review/P3-recheck-result.md: 'Status: READY FOR W5 ENDABNAHME'
4. Zusätzlich: docs/review/CAMPAIGN-SUMMARY.md schreiben: 'Alle drei Szenen durch Politur. P1 [X/12] Blockiers offen (Garten). P2 [X/12] (Pyramide). P3 [X/12] (Tiefsea). Empfehlung: [grün für W5 Endabnahme | noch 1-2 weitere Durchläufe].'

**Gate:** `test -f docs/review/P3-recheck-result.md && test -f docs/review/CAMPAIGN-SUMMARY.md && grep -q 'READY FOR W5 ENDABNAHME' docs/review/CAMPAIGN-SUMMARY.md`

**Abnahme:** ✓ Alle drei re-checks fertig ✓ Summary zeigt Status aller drei Szenen ✓ Null KRITISCH offen, oder Liste von 1-2 akzeptierten technischen Limitationen ✓ Empfehlung: Ready für W5 Endabnahme (Gates, e2e-Tests, Owner-Demo) ODER zurück zu weiteren Fixes


## Razzoozle Release-Härtung (Deployment-Readiness) _(aus Endgame-Lauf)_

> Politur-Programm: die P1-P3-Zyklen; Review teils ausstehend — vor Dispatch der noch nicht reviewten Pakete Anker stichprobenartig prüfen (R18).

**Ziel:** Spielbare Version überlebt den Weg zum echten Gerät: Prod-Build-Gate sichert Web-Output, PWA-Strategie ist dokumentiert, Twin-Deploy-Szenarien sind testbar. Keine spekulativen Infra-Umbauten.

**Definition of Done:**
- WP-CI-WEB: Web-Build-Gate im CI läuft grün vor Docker-Build
- WP-PWA-AUDIT: Precache-Strategie analysiert, Findings dokumentiert, Owner-Entscheidung klar
- WP-TWIN-DEPLOY: E2E-Verifikations-Skelet für Live-Deploy vorgeplant (Implementierung nach W2)
- Alle Anker verifiziert (R18 Rule), keine erfundenen Befunde
- Drei WPs gebunden an konkrete Prod-Lücken, keine spekulativen Umbauten

### WP-CI-WEB · Web-Build-Gate im CI hinzufügen · Review: ausstehend (Limit)
**Branch** `ci/web-build-gate` · **Lane** grok-build · Port 5380
**dependsOn:** —
**Dateien:** `.gitea/workflows/ci.yml`

**Schritte:**
1. 1. .gitea/workflows/ci.yml:25-58 (lint-typecheck-Job) und :60-127 (rust-Job dormant) durchlesen
2. 2. Nach lint-typecheck-Job und VOR rust-Job neuen Job 'web-build' einfügen mit steps: checkout, corepack enable, pnpm install --frozen-lockfile --ignore-scripts, pnpm --filter @razzoozle/web build
3. 3. web-build-Job: needs: [lint-typecheck], runs-on: ubuntu-latest
4. 4. build-Job (Z.129): needs: [rust] ODER needs: [web-build] je nach Rust-Job-Status (wenn rust: false bleibt, dann nur web-build)
5. 5. Commit-Message: 'ci: add web build gate to validate vite output before docker build'
6. 6. git diff main..ci/web-build-gate -- .gitea/workflows/ci.yml prüfen, yaml-lint bestätigen

**Fallen:**
- R3: pnpm install --frozen-lockfile vor pnpm build ist Pflicht, keine node_modules im Worktree
- Web-Build braucht ~120s pro Lauf (kein sccache für TypeScript/Vite)
- rust-Job ist if: false (dormant) — build-Job kann auf ihn nicht warten, sonst würde build nie laufen
- Wenn rust-Job später aktiviert wird, needs: [rust, web-build] setzen damit beide durchlaufen

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && git diff main..ci/web-build-gate -- .gitea/workflows/ci.yml && yaml-lint .gitea/workflows/ci.yml && cat .gitea/workflows/ci.yml | grep -A 25 'web-build:' | head -20`

**Abnahme:** ✓ git diff zeigt web-build-Job nach lint-typecheck ✓ yaml-lint keine Fehler ✓ web-build hat 'needs: [lint-typecheck]' ✓ build-Job referenziert web-build ✓ pnpm build läuft im web-build-Job ✓ Manual-Test: Push auf test-Branch, Gitea CI zeigt neuen web-build-Job

### WP-PWA-AUDIT · PWA-Precache-Strategie auditieren (read-only Review) · Review: ausstehend (Limit)
**Branch** `docs/pwa-precache-audit` · **Lane** agy-review · Port 5381
**dependsOn:** —
**Dateien:** — (Prüf-/Review-WP)

**Schritte:**
1. 1. packages/web/vite.config.ts:54 lesen: globPatterns: ['**/*.{js,css,woff2,woff,svg,png,webp}']
2. 2. packages/web/vite.config.ts:59 lesen: globIgnores: ['**/dicebear-*.js']
3. 3. packages/web/vite.config.ts:65-83 Workbox runtimeCaching lesen: nur HTML (NetworkFirst) + Sounds (CacheFirst) konfiguriert
4. 4. Szenen-Assets auflisten: find packages/web/public -name '*.png' -type f | wc -l; find packages/web/src -name '*.png' -o -name '*.webp' | xargs du -sh
5. 5. Recon-Befund verifizieren: Precache-Grösse 13.4 MiB Sprite-Sheets
6. 6. Bericht schreiben docs/analysis/pwa-precache-audit.md (200-400 Wörter): Findings (Precache-Grösse, Asset-Breakdown), Impact (erste Install 13.4 MB, Spieler-Handy Implikationen), Option A (Precache halten, schneller Start), Option B (Sprites auf CacheFirst Runtime, kein Waste für Nicht-Spieler), Empfehlung (je nach Audience: 4G+ oder nicht)
7. 7. Bericht dokumentiert: Welche Assets sind wo, Vite-Build-Prozess, globPatterns-Wirkung

**Fallen:**
- Asset-Pfade: public/ vs src/assets vs src/experiences-Sprites werden alle in dist/ bei Vite-Build gemergt
- Precache-Analyse muss auf Vite dist-Manifest laufen, nicht auf Source-Struktur
- dicebear Ausnahme ist absichtlich (lazy loaded), andere Sprites sind NOT ausgenommen
- Owner-Entscheidung: Audit macht KEINE Code-Änderung, nur Findings + Empfehlung
- Build-Performance: echte Grössen sieht man nach 'pnpm build', Pre-build Schätzung ist ok für Audit

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && test -f docs/analysis/pwa-precache-audit.md && grep -q 'Option A\|Option B' docs/analysis/pwa-precache-audit.md && grep -q 'Empfehlung:' docs/analysis/pwa-precache-audit.md`

**Abnahme:** ✓ Datei docs/analysis/pwa-precache-audit.md existiert ✓ Report nennt Precache-Grösse in MiB ✓ Report nennt Asset-Breakdown (JS, CSS, PNG, Webp) ✓ Report nennt Impact auf mobile Installationen ✓ Report nennt zwei Optionen ✓ Report nennt explizite Empfehlung mit Begründung ✓ Kein Code geändert (read-only)

### WP-TWIN-DEPLOY · Twin-Deploy-Verifikations-Szenario (E2E-Skelet) · Review: ausstehend (Limit)
**Branch** `test/twin-deploy-verification` · **Lane** grok-build · Port 5382
**dependsOn:** WP-E1, WP-E2
**Dateien:** `e2e/twin-deploy.spec.ts`

**Schritte:**
1. 1. Voraussetzung: W2-WPs (Pyramide + Tiefsee Durchspiel-Specs WP-E1, WP-E2) sind gemergt auf main
2. 2. Neue Spec e2e/twin-deploy.spec.ts anlegen: Vorlage aus e2e/flower-battle.spec.ts (FLB-T6, 24-step main-flow Pattern)
3. 3. Drei test()-Blöcke pro Szene: 'flower-battle twin deploy', 'pyramid twin deploy', 'deep-sea twin deploy'
4. 4. Jeder test()-Block: Host+Player-Flow (ala FLB-T6): Manager-Login → enable modes → pick quiz → set experience mode + team auto → 2 players join → host start → Q1..Q10 → game_complete → assert Podium sichtbar
5. 5. Assertions: alle Szenen laden (200 HTTP), kein 404-Fehler, game_complete erreicht, Podium testid vorhanden
6. 6. Screenshots per shot-series.mjs: M1 Start (Phase=answering), M2 Mitte (Phase=answering, ~5s elapsed), M3 Finale (Phase=game_complete 420-1600ms Serie ala grok-campaign §3.1 R14)
7. 7. Helpers: optional twin-deploy-helpers.ts für gemeinsame Host/Join-Logik (falls Code-Duplikation > 100 LOC)
8. 8. Gate-Command: pnpm tsc --noEmit e2e/twin-deploy.spec.ts

**Fallen:**
- R14: game_complete-Moment ist auf einzelnem Screenshot kaum erkennbar, muss Series sein (420-1600ms)
- Prod-URL erst nach Deployment erreichbar, WP kann nur nach Live-Deploy laufen (nicht lokal)
- External-Twins sind Vorbedingung (Manager, Playground, Display nicht im CI)
- game_complete in deep-sea war bisher nie getestet (nur Pyramid + Blüten). Nach W2-E2 sollte es gehen.
- E2E-Vorbedingungen: twins extern, E2E_PW gesetzt, Quiz upserted (ala grok-campaign §0)

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && test -f e2e/twin-deploy.spec.ts && grep -q 'flower-battle' e2e/twin-deploy.spec.ts && grep -q 'pyramid' e2e/twin-deploy.spec.ts && grep -q 'deep.*sea' e2e/twin-deploy.spec.ts && pnpm tsc --noEmit e2e/twin-deploy.spec.ts`

**Abnahme:** ✓ Spec-Datei e2e/twin-deploy.spec.ts existiert ✓ Spec hat 3 test()-Blöcke (flower-battle, pyramid, deep-sea) ✓ Jeder test() startet Host+Players+Display Flow ✓ Assertions auf Szenen-Ladeerfolg (200 HTTP) ✓ Assertions auf game_complete Erreichung ✓ Assertions auf Podium-Testid vorhanden ✓ TypeScript-Check bestanden ✓ Manual Run (nach Prod-Deploy): alle 3 Specs grün ✓ Screenshots zeigen drei Szenen-Finale-Momente


---

## Offene Owner-Fragen (konsolidiert, nach Gewicht)

- Endziel §0.1 'Podium erreicht das Display': Der Display-Room bekommt unter Experience-Modus NIE den raw FINISHED-Status (WP-877-Wire-Ausschluss, status_emit.rs:351-390; FINISHED nur an Manager-Socket, 645-671) — auch nach disppod-2 bliebe die Display-Bühne beim Podium leer. Soll W2 ein eigenes Server-WP bekommen (content-sicherer FINISHED/Podium-Backfill an den Display-Room), oder gilt 'Podium auf Host + Szenen-Finale auf Display' als Erfüllung von §0.1?
- Der FLB-Referenz-Spec ist laut letztem aufgezeichnetem Lauf (2026-08-04 14:18) ROT — mutmasslich wegen des E-12rev-Filters (12 statt 17 Fragen, Reihenfolge divergiert ab Spiel-Q4). Soll VOR WP-E1/E2 ein WP-E0 'FLB-T6 gegen die gefilterte 12-Fragen-Sequenz reparieren + grün belegen' geschnitten werden? Ohne grüne Referenz spiegeln E1/E2 ein kaputtes Vorbild.
- Sollen die vollen Durchspiele (WP-E1/E2) alle 12 gefilterten Fragen spielen (inkl. fill-blank/matching/drop-pin, Strategien aus answer-flow.spec.ts in die Helper heben) — oder bleibt der Kampagnen-Wortlaut 'Q1..Q10' massgeblich (dann endet das Spiel NICHT und das Podium wird nie erreicht)?
- WP-E4 Reconnect: 'Spieler-Kontext schliessen und neu öffnen' verliert localStorage und damit player_token:${gameId} ($gameId.tsx:123-126) — der Reconnect schlüge als Neubeitritt fehl. Reicht page.reload() im selben Kontext als Beleg, oder soll der Token explizit in einen frischen Kontext übertragen werden (härterer Beweis, mehr Aufwand)?
- WP-S1 (shot-sheet-1) überlappt mit den bereits geplanten W1-WPs e2eshot-1/e2erun-1 (grok-goals G-E) und scripts/shot-series.mjs existiert schon. Zusammenlegen (WP-S1 = nur Vergleichsblatt-Compositing auf Basis von e2eshot-1-Output) oder bewusst getrennt lassen?
- M1-Parameter Pyramide: Kampagne §3.1 nennt nur '?teams=4' — soll 'teams=4&steps=9' als verbindliche M1-URL festgeschrieben werden (Preview-Default ist teams=2, das Blatt waere sonst duenn besetzt)?
- Reduced-Motion: scene-quality §8.1 fordert je Szene ein reduced-motion-Beweisbild, die Kampagnen-Momente M1-M4 kennen es nicht — soll WP-S1 ein fuenftes Blatt-Bild (M1 mit reducedMotion:'reduce') aufnehmen oder bleibt das WP-Abnahme-Sache ausserhalb des Sheets?
- Vergleichsblatt-Form: pro Szene ein eigenes Blatt (4 Momente nebeneinander) — soll zusaetzlich das Garden-Referenzbild des gleichen Moments mit auf jedes Blatt montiert werden, damit agy den §3.2-Vergleich im selben Bild hat?
- Montage-Werkzeug: PIL und ImageMagick sind beide auf dem Host verifiziert — Praeferenz, oder darf WP-S1 das simplere ImageMagick-montage nehmen (eine Kommandozeile statt Python-Script)?
- Soll RAZZOOLE_DEV=1 auf dem Produktions-Container bleiben (Observability-/Log-Endpunkte live, nur durch DEV_API_KEY geschützt), oder gehört ein Release-WP 'Dev-Mode aus in Prod' in die Härtungs-Welle?
- Darf das Prod-Env-File aus source/scratchpad/rust.runenv (Klartext-Secrets, 644, flüchtiges gitignortes Scratch-Verzeichnis) in einen stabilen Ort mit 600er-Rechten bzw. auf das vorhandene .secrets/*_FILE-Pattern umziehen — inkl. Anpassung von rust-cd-poll.sh:65?
- Ist der PWA-Precache von 13.4 MiB (alle Szenen-Sprite-Sheets inklusive) für Spieler-Handys akzeptiert, oder soll ein WP die Experience-Assets auf Runtime-Caching umstellen (Anker: vite.config.ts:54 globPatterns / :59 globIgnores)?
- CI hat kein Test-/e2e-/Webbuild-Gate (rust-Job dormant per if:false, Lint warn-only): ist für die Release-Härtung (a) ein vitest+vite-build-Schritt im lint-typecheck-Job, (b) die Provisionierung des rust-ci-Runners, oder (c) bewusst nur lokale Gates gewollt?
- Sollen die Legacy-Node-CD-Reste (cd-poll.sh, compose.yml im Projekt-Root, deploy.yml-Referenz in ci.yml:6) im Zuge der Release-Politur entfernt/korrigiert werden, oder bleiben sie als Referenz liegen?
- Tiefsee/Deep-Sea ist komplett stumm (0 Audio-/Haptik-Aufrufe) — soll die Szene einen Audio/Haptik-Pass bekommen, und welche Momente haben Priorität (Abtauch-Flanke, Layer-Wechsel, Sieg-Moment analog Pyramide game-win)?
- Der finale Bloom-Moment im Blüten-Battle ist stumm, obwohl der #944-Kommentar in constants.ts:649-650 die tierGold.mp3-Wiederverwendung behauptet — soll der Sound implementiert (1 fireFeedback-/useSound-Aufruf, Asset existiert) oder der Kommentar korrigiert werden?
- powerup-ready/powerup-activate/shield-block laufen auf show/boump-Platzhalter: sollen dedizierte SOUND_SLOTS + neue Assets kommen? Neue Sounds können nicht mit Bordmitteln erzeugt werden — Asset-Beschaffung (Quelle/Lizenz) ist eine Owner-Entscheidung.
- Reduced-Motion-Politik für Sounds: Fertilizer spielt unter reduced-motion, Sunbeam/AcidRain nicht (FlowerPowerupEffects.tsx:74 vs. :121/:206). Soll Audio konsequent von Motion entkoppelt werden (wie haptics.ts:9-11 es für Haptik begründet)?
- Es gibt nur einen binären Mute-Toggle, keine Lautstärke-Regelung; die Einzel-Volumes streuen 0.1-0.6 über sieben Stellen. Reicht das fürs AAA-Ziel, oder ist ein zentraler Gain (z.B. Master-Volume im Sound-Store) gewünscht?
- Sollen Pyramide + Tiefsee live personalisierte Player-Status-Emits bekommen (analog game:flowerBattle:playerStatus, rust-Emit im Scoring-/Reveal-Pfad)? Ohne das bleibt das Handy den ganzen Modus über stumm. Achtung: rust/engine scoring+state ist tens-1-Sperrzone → als dependsOn planen, plus neue S2C-Event-Namen = Wire-Contract-Erweiterung (Owner-Freigabe nötig).
- Paritätsziel fürs Handy in Pyramide/Tiefsee: reicht ein passives Live-HUD, oder sollen (wie Blüten-Battle-Power-up-Votes) interaktive Elemente kommen, damit 'spielbare Version' die AAA-Referenz trifft? Betrifft W2-Durchspiel-Umfang.
- DeepSeaPlayerStatus-Typ in packages/common/src/types/game/socket.ts sofort als Mini-Hotfix-WP nachziehen (Rust-Vorlage: protocol/src/player.rs PlayerSuccessReconnect + DeepSeaPlayerStatus-Binding)? main reißt aktuell mit 33 TS-Fehlern das pnpm verify types-Gate — blockiert glaubwürdige Gates aller laufenden Lanes.
- Handy-Finale in Experience-Modi: FINISHED zeigt heute das generische PlayerFinished ohne Modus-Bezug. Der W1-geplante Sieger/Verlierer-Moment deckt nur FLB — soll ein Pyramiden-/Tiefsee-Pendant fürs Handy (z.B. finaler Rang/Stufe/Zieleinlauf-Karte) eingeplant werden, oder bewusst Non-Goal?
- Wer besitzt die atmosphere-TS-Fehler (TrenchAtmosphere* u.a., ~21 Stück auf main)? Falls aus einer bereits gemergten Welle: eigener Fix-WP oder Rückgabe an die Ursprungs-Lane (dsprev-1/pyratm-2-Umfeld)?
- Soll der Manager auf seinem Steuergerät während pyramid/deep_sea die Frage + Live-Antwortstand sehen (Server backfillt ihm die vollen STATUS-Daten bereits — nur die UI verwirft sie zugunsten der Beamer-Szene), oder ist Content-frei auch für das Host-Gerät gewollt (z. B. weil der Host-Screen für Spieler sichtbar sein kann)?
- Pyramid-Parität mit deep_sea: Countdown-Chip, Fragen-Zähler-Chip und Team-Score liegen im Envelope an, werden aber nicht durchgereicht — Parität herstellen oder ist die reduzierte Pyramid-HUD Absicht (pyr-p6-a "kein Sonder-HUD")? Achtung: pyramid atmosphere/* ist Sperrzone (pyratm-2), PyramidScene via pyratio-1 — ein solches WP müsste auf PyramidDisplay.tsx/PyramidPresenterHud.tsx beschränkt bleiben bzw. dependsOn führen.
- Deep-sea-Chip "X/Y beantwortet" transportiert Fragen-Fortschritt, nicht Antworten — umbenennen ("Frage X/Y") oder auf echte Antwortzahl (game:playerAnswer liegt raum-weit an) umverdrahten? Letzteres würde auch die Mid-Question-Blindheit des Managers beheben.
- Soll der Manager im Experience-Modus einen tickenden Rest-Timer bekommen (phaseStartedAtServerMs + phaseDurationMs liegen im Envelope, CountdownDisplay ist bewusst tick-frei — Anker-Logik müsste beim Caller landen)? Ohne ihn sind die ±10s-Buttons Blindflug.
- Ist die nicht-full-bleed-Darstellung (px-4-Rahmen, Klassik-Toolbar oben) für pyramid/deep_sea auf der Manager-Route akzeptabel, oder sollen beide die FLB-Behandlung (fullBleedCanvas) bekommen? Betrifft $gameId.tsx:189-191 — eine Zeile, aber Layout-Sichtprüfung nach scene-quality-direction §8.0 nötig.
- Welche Display-Hardware ist fürs Kiosk-Finale gesetzt (garantierte Hardware-WebGL?)? Ohne GPU kollabieren die Szenen auf 1.7-5 fps (gemessen) — soll ein Runtime-FPS-Watchdog automatisch high->low->static demotieren, oder reicht ein Startup-Renderer-Check (SwiftShader erkannt -> static)?
- Tier-Vokabular: soll _core AtmosphereQuality um 'medium' erweitert werden oder mappt Deep-Sea medium->low? main ist durch diesen Konflikt aktuell verify-rot (33 tsc-Fehler, Commit dsatm-1) — wer fixt: Follow-up der Atmosphäre-Lane oder eigenes WP? (Achtung Sperrzone: pyratm-2 läuft auf pyramid atmosphere/*, der Fix liegt aber in deep-sea + _core.)
- Soll ExperienceDisplay je ein quality-Prop durchreichen (Geräte-Setting, URL-Param für Previews), oder ist 'high' + Reduced-Motion-Demotion der gewollte Endzustand? Aktuell sind medium/low tote Tiers ohne Aufrufer.
- Welches Perf-Budget gilt als Abnahme-Anker fürs Ziel-Display (60fps@1080p? 4K/dpr>1? maxDpr-Cap von 3 in den Attach-Layern beibehalten?) — gebraucht für die e2e-Perf-Assertion aus dem Mess-WP.
- Darf das unreferenzierte src/features/theme/quantumUIMatrix.ts (toter 'Quantum-QUBO'-Pseudo-Code) in einem Hygiene-WP entfernt werden?
- game_failed: Welche Bauart, falls überhaupt — (1) Server mappt die bestehenden Abbruch-Pfade (managerDisconnected/kicked/expired, heute game:reset an den game_id-Raum) zusätzlich als game_failed-Experience-Transition in den Display-Raum und die Szenen behandeln sie sichtbar, oder (2) Null-Protokoll-Variante: die Display-Route abonniert das bereits bei ihr ankommende game:reset? Heute erreicht kein Abbruch-Signal die Display-Logik — wortloses Einfrieren.
- Letzte-Runde-Ansage: Reicht die Client-Ableitung aus bereits gesendeten Feldern (Envelope answered/total: total-answered==1 = letzte Frage; nach tens-1 zusätzlich finaleScoreMultiplier>1.0 = Finale-Fenster letzte zwei Fragen), oder soll eine echte Protokoll-Ankündigung kommen? Letzteres kollidiert doppelt: tens-1b UND conf-1b patchen beide rust/protocol/src/experience.rs — ein Protokoll-Paket müsste dependsOn beide Lanes tragen.
- Aufholmechanik §7.3: Falls gebaut wird — an welcher der drei Schrauben? (1) scoring.rs-Multiplikatoren (kollidiert tens-1), (2) Pyramide-delta-Vertrag pyramid_display.rs:76 (kollidiert tens-1 UND conf-1, die den ≥0-Vertrag bereits signed macht), (3) Tiefsee-Normalisierung deep_sea_display.rs:42 (Führender fix bei 1.0 — reines Punkte-Tuning bewegt ihn nie, ein Gummiband braucht Formel-Änderung; Datei liegt im tens-1b-Diff). Jede Variante ist dependsOn conf-1 + tens-1.
- figur_*: Ausbauen spart ~1.27 MB Vendor-PNGs (doppelt importiert) plus fünf Plumbing-Stationen und gefährdet kein Lade-Gate (nicht in REQUIRED_ALIASES) — aber das Entfernen-Paket berührt exakt die vier Dateien der laufenden Lane pyratio-1 (ClimberView/PyramidScene/climberSlots/pyramid-preview-main) und muss hinter ihr eingeplant werden. Behalten kostet dauerhaft Ladezeit für nachweislich nicht mehr konsultierte Texturen (ClimberView rendert seit pyrpol-6 rein vektoriell). Entscheidung: entfernen nach pyratio-1, oder als Sprite-Upgrade-Option konservieren?
- Lobby-Bild auf dem Beamer (Experience-Modi): Soll statt des generischen Spinners ein content-freier Szenen-Teaser laufen (Ambient-Szene + Join-Hinweis/QR)? Das kollidiert nicht mit der WP-877-Sicherheitsregel (Szene enthält keine Fragen-Daten), braucht aber serverseitig ein Envelope für ShowRoom (heute bewusster Blackout, status_emit.rs:149-152) — Nähe zu den laufenden Rust-Lanes conf-1/tens-1, Reihenfolge bitte festlegen.
- Presenter-Timer: Soll der Display-Countdown clientseitig ticken (Restzeit aus phaseStartedAtServerMs + phaseDurationMs — der Util existiert bereits in features/experience/timeline/createTimelineSnapshot.ts)? Und sollen Pyramid + FlowerBattle den Countdown-/AnswerCounter-Chip überhaupt bekommen (heute: gar kein Zeitsignal auf dem Beamer)?
- Sprachen-Scope der Experience-Flächen: hud-finale-1 nennt 'Status quo: nur DE/EN'. Gilt DE/EN auch für die Player-Status-/HUD-Backfills aus diesem Sweep, oder sollen es/fr/it/zh (plantCard-Lücke, rank-Map) mitgezogen werden? Kanonischer Schreibweg wäre scripts/locale-sync.mjs apply (HARTE REGEL aus IG-1).
- i18n-Gate: Soll check-locales.sh um einen Code-vs-Locale-Abgleich erweitert werden (verwendete t()-Keys gegen de/*.json)? Die Klasse 'Key fehlt in ALLEN Locales, lebt nur als deutsche defaultValue' passiert heute jedes Gate und hat die Deep-Sea-Leaks erzeugt.
- aria-live-Dichte im Deep-Sea-Rennen: Ist eine volle Roster-Ansage pro Runde (ein Satz pro Fisch, inkl. Score+Prozent) gewollt, oder soll die Live-Region auf relevante Flanken reduziert werden (z. B. nur Führungswechsel + eigene Rangänderung)?
- Tiefsee-Backdrop: soll analog zum Pyramiden-1920er ein generierter Trench-Backdrop beschafft werden (image-zturbo/grok-imagine, ORCHESTRATOR-Lane), oder bleibt die Szene bewusst voll-prozedural?
- Pyramid-Void-Aliases stone_/clouds_/fauna_ (8 Aliases, ~1MB): aus der Registry streichen (Load+Bundle sparen) oder sind sie für eine geplante Welle reserviert (dann Reservierungs-Kommentar wie seinerzeit bei den Figuren nachziehen)? Achtung Sperrzone pyratm-2 falls clouds für Atmosphäre gedacht.
- Coral-Dichte: 10 von 13 Coral-Texturen (inkl. 441K reef-flora-sheet) werden nie gezeichnet — CORAL_SPOTS erweitern (Dichte-Pass Richtung AAA-Look) oder Registry verschlanken? Das reef-flora-sheet wäre nur per Frame-Slicing sinnvoll nutzbar.
- Audio Pyramide/Tiefsee: sollen Szenen-SFX (Shark-Dash, Climber-Steps, Glyph-Reveal, Sieger-Moment) beschafft werden? Die Beschaffungs-Pipeline (Vecteezy/zturbo/grok) deckt nur Bilder ab — Audio-Quelle wäre zu klären (Kenney-CC0-Audio-Packs wären lizenz-konsistent zum bestehenden Kenney-Bestand).
- Pyramid-Backdrop DPR: ist Kiosk-DPR>1 ein Abnahme-Ziel? Falls ja: 2×-Variante des 1920er-Backdrops beschaffen (@image-upscale-z auf 4K) und structure_-Budget anheben.
- Tote Sheets/Source-SVGs (~2MB: fish-flat-sheet, ocean-life-sheet, shark-sheets, maya-pyramids.svg): aus dem Repo entfernen oder als Rohmaterial für kommende Frame-Slicing-WPs behalten?
- FLB pollen/sparkle/ring (observation-only, 174K im Bundle): in geplante W1-Effekte (Sieger/Verlierer-Moment, Wetten-Ergebnis) einbauen oder aus dem Loader nehmen?
- Tiefsee-Überholmanöver (leerer if-Block TrenchScene.ts:319): soll der Bubble-Burst über die existierende, tote createBubbleBurster-API laufen (BoundTrenchAtmosphere müsste burst(x,y) exposen — kleinster Eingriff) oder als eigener Pool im layer-particles nach dem Sparkle-Muster? (fishSlot.ts ist dspol-7-Sperrzone → dependsOn)
- FLB-Powerup-Einschläge auf dem Pixi-Kiosk: sollen sunbeam/acid_rain/umbrella_shield/fertilizer In-Canvas-Effekte nach dem Locust-Muster bekommen, oder bleibt die DOM-FlowerEventBubble die alleinige Kiosk-Ansage (dann wäre nur der instant-fertilizer-Einschlag ein Kandidat für einen Growth-Puff-Reuse)?
- Pixi-EventBannerController (komplett gebaut, null Konsumenten, dupliziert FlowerEventBubble): verdrahten oder löschen? Toter Code widerspricht §8.1-Geist, Löschung wäre aber ein eigenes Aufräum-WP ausserhalb Effekt-Scope.
- Zwischenrunden-Phasen (resolution/level_complete/world_transition/game_failed, Server sendet sie mit 5-6s-Dauer): visuelle Reaktion in Pyramide/Tiefsee gewünscht, oder gehört das vollständig zur laufenden Endgame-/W1-Planung (Schlussrunden-Ansage deckt nur die Schlussrunde)?
- FLB-Schrumpfen (Acid-Rain-Stage-Verlust) feuert heute denselben feierlichen Growth-Puff wie ein Aufstieg — bewusst (Zurückhaltung) oder soll die Richtung unterschieden werden (z.B. Puff nur bei Zuwachs, Locust-artiges Damage-Cue bei Verlust)?
- Saison-Flankenwechsel FLB: soll ein Wechsel (z.B. Sommer→Herbst) einen sichtbaren Übergang bekommen (Leaf-Sweep/Himmels-Tint via bestehender GardenParticleController/setSkyFinaleNight-Muster), oder bleibt Saison ein reines Gameplay-Gate?
- Tiefsee-Sieger ohne Audio-Cue (fireFeedback fehlt, Pyramide hat es): der W1b-Audio-Lane zuschlagen oder als Mini-WP hier einplanen?

---

## Nachzuziehen nach Limit-Reset (03:10)

- Endgame: `recon:final-acceptance`, **`plan:w2-playthrough`** (wichtigster
  fehlender Teil — die Recon-Befunde liegen vor), `review:release-hardening`
- W1b: `plan:performance`, Reviews player-phone + polish-sweep,
  Revision conditional-decisions
- Assets/Effekte: **beide Plan-Phasen** (Recons fertig, Befunde oben in den
  Owner-Fragen sichtbar: ~2 MB tote Assets, 10/13 Coral-Texturen nie
  gezeichnet, leerer Überhol-if-Block `TrenchScene.ts:319`, toter
  EventBannerController)
