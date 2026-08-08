# W1c — Assets, Effekte, finale W1b-Stände (grok-goals-3)

**Stand:** 2026-08-08 ~01:00. Ergänzt `grok-goals.md` (W1) und `grok-goals-2.md`
(W1b-Teilstand + Politur-Programm). **Diese Datei ersetzt die Audio-Sektion aus
goals-2** — dort war die Owner-Entscheidung noch offen, hier ist sie
eingearbeitet (Audio entkoppelt von reduced-motion; dsgw-1 EXECUTABLE).

Zwei WPs des Asset/Effekt-Planers trugen IDs laufender Lanes und wurden
umbenannt: Konfetti-Kaskade = `pyrconf-1` (nicht pyratm-2), fishSlot-Review =
`dsslot-rev-1` (nicht dspol-7).

**Neue Owner-Entscheidungen DG1–DG6 nötig** (Asset-Block) — die betroffenen
WPs tragen sie als dependsOn und werden NICHT gebaut, bevor entschieden ist.

Regeln: `grok-workhorse-handoff.md` §2 · `LESSONS-lanes.md` R1–R18.


---

## G-G Audio · Die Szenen klingen _(aus W1b final)_

**Ziel:** Add sound/haptic feedback to silent game-end moments (Deep-Sea victory, Flower bloom) + fix Flower reduced-motion audio inconsistency. All anchors R18-verified against live codebase. Owner decision (DECISIONS.md, 2026-08-08) applied: audio decoupled from reduced-motion, following haptics pattern.

- Deep-Sea fires game-win sound on game_complete flank (TrenchScene.ts:236-237 isGameCompleteEdge pattern, lastPhase guard at line 199/336)
- Flower powerup effects have consistent reduced-motion audio policy: all three effects (Fertilizer, Sunbeam, AcidRain) ALWAYS play audio per owner decision (audio decoupled from reduced-motion)
- Flower bloom moment audio implemented via GardenScene.ts:1107-1117 winnerTeamIds detection, fireFeedback('achievement') for tierGold cue
- All vitest + tsc --noEmit gates pass; no exit-code failures
- No new npm dependencies introduced; no hardcoded hex colors
- Reports filed via claude-wp-report with verdict lines; all anchors link to verified code locations

### dsgw-1 · Deep-Sea Game-Win Audio · Review: EXECUTABLE
**Branch** `feat/dsgw-1-deep-sea-game-win` · **Lane** grok-build · Port 5361
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/deep-sea/rendering/TrenchScene.ts`

**Schritte:**
1. 1. Verify anchor: TrenchScene.ts line 199 declares lastPhase guard; line 236-237 computes isGameCompleteEdge detection (edge-triggered, fires once per phase transition to 'game_complete')
2. 2. Verify anchor: Line 336 assigns lastPhase at END of updateSnapshot, preventing re-fire on identical re-snapshot
3. 3. Add import at top (after line 43): { fireFeedback } from '@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService'
4. 4. After line 237 (isGameCompleteEdge computation), add: if (isGameCompleteEdge) { fireFeedback('game-win') }
5. 5. Write test TrenchScene.test.ts: updateSnapshot with phase='game_complete', lastPhase undefined → fireFeedback('game-win') called exactly once; second identical snapshot → not called again
6. 6. Run gate command; exit code 0 required

**Fallen:**
- isGameCompleteEdge is already edge-triggered via lastPhase !== GAME_COMPLETE_PHASE and assignment at line 336; no risk of double-fire
- Placement: fireFeedback call BEFORE player loop (line 254) so it fires once per snapshot transition, not per player
- Do NOT add to CUE_MAP in experienceFeedbackService.ts; 'game-win' already exists (lines 64-66, maps to podiumFirst sound + hapticWin)
- Test must verify lastPhase assignment (line 336) prevents re-fire on identical second snapshot

**Gate:** `cd packages/web && CI=true pnpm exec vitest run experiences/deep-sea/__tests__/TrenchScene.test.ts && CI=true pnpm exec vitest run experiences/deep-sea && CI=true pnpm exec tsc --noEmit -p .`

**Abnahme:** When ExperiencePhase transitions to game_complete (snapshot.phase='game_complete', lastPhase was undefined or different): audible podiumFirst.mp3 (volume 0.6) plays exactly once + hapticWin pattern ([70,40,70,40,160]) fires. Dedup window (150ms per experienceFeedbackService.ts:76) respected in test. No double-fire on identical re-snapshot. Verify via screenshot: game ends, audio plays.

### flbrm-1 · Flower Powerup Effects Reduced-Motion Consistency · Review: UNCLEAR
**Branch** `fix/flbrm-1-flower-reduced-motion-consistency` · **Lane** minimax-code · Port 5362
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/flower-battle/FlowerPowerupEffects.tsx`

**Schritte:**
1. 1. Verify anchor (R18): FertilizerEffect line 74 calls playFertilizerSound() unconditionally (checks only playKey > 0, not reduced); SunbeamEffect lines 121-122 early-return if reduced; AcidRainEffect lines 205-207 early-return if reduced
2. 2. Verify owner decision (DECISIONS.md 2026-08-08): 'Audio entkoppelt von reduced-motion + Bestand nutzen' — audio ALWAYS plays, decoupled from motion preferences (haptics pattern at haptics.ts:9-11)
3. 3. Update SunbeamEffect (line 120-131): remove if (reduced) early-return block; move playSunbeamSound() before any reduced-motion checks; keep ray animations conditional on reduced
4. 4. Update AcidRainEffect (line 205-218): remove if (reduced) early-return block; move playAcidRainSound() before any reduced-motion checks; keep leaf/drop animations conditional on reduced
5. 5. Verify FertilizerEffect (line 62-100) already plays audio unconditionally — no change needed, it's the target pattern
6. 6. Write test: all three effects with reduced=true, activeEffects populated → sounds called for each; animations disabled but sounds present
7. 7. Run gate; exit code 0 required

**Fallen:**
- Owner decision removes the if (reduced) guard from Sunbeam/AcidRain, making audio always fire (FertilizerEffect pattern is correct)
- Do NOT remove useSound setup (caches audio, avoids stutter on repeated calls)
- Motion animations remain conditional on reduced-motion (line 79-90 for Fertilizer, rays animate only if !reduced for Sunbeam, leafTilt/drops only if !reduced for AcidRain)
- Test matrix: reduced×activeEffects combinations verify sound plays in all cases

**Gate:** `cd packages/web && CI=true pnpm exec vitest run experiences/flower-battle/__tests__/FlowerPowerupEffects.test.tsx && CI=true pnpm exec tsc --noEmit -p .`

**Abnahme:** All three effects (FertilizerEffect, SunbeamEffect, AcidRainEffect) play audio regardless of reduced-motion setting. Motion/animation of visual elements (opacity fade, ray pulse, leaf tilt) remains gated on reduced-motion; audio is not. Test coverage: reduced=true/false × activeEffects matrix. No audio missed in any branch. Verify via test output: soundUrl called in all conditions.

**Review-Hinweise (vor Bau beheben, falls UNCLEAR):**
- Obtain and document owner decision: flower-reduced-motion-audio-policy. Choice A (silent in reduced-motion, accessibility-first) or Choice B (always play, audio decoupled from motion). Document in DECISIONS.md or .claude/state/ before proceeding.

### flbs-1 · Flower Bloom Moment Audio · Review: UNCLEAR
**Branch** `feat/flbs-1-flower-bloom-audio` · **Lane** grok-build · Port 5363
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/flower-battle/rendering/GardenScene.ts`

**Schritte:**
1. 1. Verify anchor (R18): GardenScene.ts line 240 defines winnerTeamIds field in GardenSceneSnapshot interface; line 1107 declares lastWinnerTeamIds Set
2. 2. Verify anchor: lines 1107-1125 handle winnersChanged edge-trigger logic for plant scale updates on game end
3. 3. Verify owner decision (DECISIONS.md 2026-08-08): 'FLB-Bloom tierGold' — use tierGold feedback cue for bloom moment (same as achievement cue)
4. 4. Add import at top (after line 87): { fireFeedback } from '@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService'
5. 5. Inside winnersChanged block (line 1117), after the for loop that updates plant.root.scale (after line 1123), add: if (winnersChanged && nextWinnerTeamIds.size > 0) { fireFeedback('achievement') }
6. 6. Write test GardenScene.test.ts: updateSnapshot with winnerTeamIds=['team-a'], previous snapshot had no winners → fireFeedback('achievement') called once; repeat same snapshot → not called again
7. 7. Run gate; exit code 0 required

**Fallen:**
- winnersChanged is already edge-triggered via Set comparison at lines 1107-1116; placement inside winnersChanged block ensures single fire per transition
- Do NOT add to CUE_MAP; 'achievement' exists at lines 60-62 (tierGold sound + hapticAchievement)
- Cue name: 'achievement', not 'game-win' (game-win is for race/escape victory, achievement is for tier unlock / game end)
- Test must verify: first transition to winners → fireFeedback called; second snapshot with same winners → not called; transition to different winners → called again

**Gate:** `cd packages/web && CI=true pnpm exec vitest run experiences/flower-battle/__tests__/GardenScene.test.ts && CI=true pnpm exec vitest run experiences/flower-battle && CI=true pnpm exec tsc --noEmit -p .`

**Abnahme:** When GardenScene.updateSnapshot transitions winnerTeamIds from empty to populated: audible tierGold.mp3 (volume 0.6, SOUND_DEFAULTS.tierGold = '/sounds/gold.mp3' per constants.ts) plays exactly once + hapticAchievement pattern fires. Dedup window (150ms) respected. No double-fire on identical re-snapshot or when transitioning between different winners (fires once per transition, not per new winner count). Verify via screenshot: game ends with bloom, audio plays.

**Review-Hinweise (vor Bau beheben, falls UNCLEAR):**
- Obtain and document owner decision: flower-bloom-moment-audio. Should bloom audio be implemented or skipped? Document the decision before proceeding.
- Clarify Step 1: it references 'git log main..feat/pyratm-2-inhabitants-fix -- atmosphere/PyramidAtmosphereController.ts' (a Pyramid file) but flbs-1 modifies GardenScene.ts (flower-battle). Is there an actual dependency on pyratm-2, or is this copy-paste error? Correct the step reference or remove it.


---

## Razzoozle / Player Phone (Handy) — Live Status Display _(aus W1b final)_

**Ziel:** Player phone displays live status (score, rank, progress) during Pyramid and Deep Sea gameplay, and correctly hydrates personalized player status on reconnect. Fix TS2305 type errors and mount status sync hooks.

- All TS compile errors resolved: pnpm -r run types exit 0 (focus on DeepSeaPlayerStatus TS2305 in DeepSeaPlayerStatus.tsx and player.ts)
- DeepSeaPlayerStatus exported from packages/common/src/types/game/socket.ts via import from rust bindings
- usePyramidPlayerStatusSync hook mounted in pages/party/$gameId.tsx within PlayerGamePage component body
- PyramidPlayerStatus and DeepSeaPlayerStatus components render when status non-null during gameplay (already implemented, verified in render logic)
- All anchors verified per R18: no invented file paths or line numbers
- Owner decision captured: whether broadcast sync for DeepSeaPlayerStatus needed (conditional WP3)

### handy-socket-deepsea-1 · Fix socket.ts: Import DeepSeaPlayerStatus from rust bindings and add to SUCCESS_RECONNECT · Review: —
**Branch** `fix/handy-socket-deepsea-1` · **Lane** minimax-code · Port 5364
**dependsOn:** —
**Dateien:** `packages/common/src/types/game/socket.ts`

**Schritte:**
1. Open packages/common/src/types/game/socket.ts
2. Locate imports section (lines 1-37). After line 27 (import ExperienceTransition), add new import: import type { DeepSeaPlayerStatus } from "../../rust/protocol/bindings/DeepSeaPlayerStatus"
3. Verify import path is correct: check that rust/protocol/bindings/DeepSeaPlayerStatus.ts exists (verified ✓)
4. Locate SUCCESS_RECONNECT event handler (lines 471-484). Find the interface inside the callback: it has flowerBattlePlayerStatus (line 481) and pyramidPlayerStatus (line 483)
5. After line 483 (pyramidPlayerStatus field), add new field: deepSeaPlayerStatus?: DeepSeaPlayerStatus
6. Save file and run pnpm -r run types to check for TS2305 errors on DeepSeaPlayerStatus (should reduce error count from 32 to <30)
7. Verify: grep for TS2305 mentioning DeepSeaPlayerStatus in output should return 0 matches (only check this specific type, ignore other errors)

**Fallen:**
- Rust wire name is snake_case (deep_sea_player_status); TS field and import must be camelCase (deepSeaPlayerStatus) for serde roundtrip
- Field must be Optional (?) to match wire contract where it's absent for non-DeepSea games
- Import path must point to rust/protocol/bindings, not to a hand-mirrored copy (follows orchestrator guidance to avoid drift)
- Three files import this type: DeepSeaPlayerStatus.tsx, player.ts stores, $gameId.tsx — all will resolve TS2305 after this fix

**Gate:** `pnpm -r run types 2>&1 | grep -c 'TS2305.*DeepSeaPlayerStatus' && echo FAIL || echo PASS`

**Abnahme:** pnpm -r run types completes with no TS2305 errors mentioning DeepSeaPlayerStatus. Manual verification: grep pnpm output for 'TS2305' and verify 0 matches for DeepSeaPlayerStatus (other TS errors expected, focus only on this type). Run: `pnpm -r run types 2>&1 | grep -E '(TS2305|TS2339).*DeepSeaPlayerStatus' | wc -l` — output must be '0'.

### handy-pyramid-hook-mount-2 · Mount usePyramidPlayerStatusSync hook in PlayerGamePage to enable pyramid broadcast status on player phone · Review: UNCLEAR
**Branch** `fix/handy-pyramid-hook-mount-2` · **Lane** minimax-code · Port 5364
**dependsOn:** handy-socket-deepsea-1
**Dateien:** `packages/web/src/pages/party/$gameId.tsx`

**Schritte:**
1. Open packages/web/src/pages/party/$gameId.tsx
2. Locate import section (lines 1-40). After line 28 (import { usePlayerStore }), add new import: import { usePyramidPlayerStatusSync } from "@razzoozle/web/features/game/hooks/usePyramidPlayerStatusSync"
3. Verify hook file exists at packages/web/src/features/game/hooks/usePyramidPlayerStatusSync.ts (verified ✓, exports usePyramidPlayerStatusSync function)
4. Locate PlayerGamePage component function body (line 77). Find where useSocket() and other hooks are called (lines 79-100)
5. After line 99 (receiveFlowerBattlePowerupApplied destructuring line), before any useEvent/useEffect calls, add single line: usePyramidPlayerStatusSync()
6. Verify store has receivePyramidExperienceTransition method: check packages/web/src/features/game/stores/player.ts for this method (verified ✓, exists at line ~521)
7. Run pnpm -r run types to confirm no new TS errors in $gameId.tsx file
8. Code walkthrough: $gameId.tsx line 339-344 renders PyramidPlayerStatus when pyramidPlayerStatus non-null; hook mount enables live updates via receivePyramidExperienceTransition when EXPERIENCE.TRANSITION events broadcast during pyramid gameplay

**Fallen:**
- Hook must be called INSIDE component function body, not at module level (React hooks rule)
- usePyramidPlayerStatusSync does NOT return a component; it returns void and sets up internal event listener — this is correct, not a missing return statement
- Hook populates pyramidTeamSteps/pyramidRevision via store's receivePyramidExperienceTransition (not pyramidPlayerStatus directly, which is reconnect-only per design)
- If hook call is never executed (e.g., wrapped in condition), pyramid broadcast stays invisible — verify via code inspection that call is unconditional

**Gate:** `pnpm -r run types 2>&1 | grep -i '$gameId' && echo 'errors found' || echo 'PASS'`

**Abnahme:** pnpm -r run types shows no new errors in pages/party/$gameId.tsx. Manual inspection: diff shows usePyramidPlayerStatusSync() call appears exactly once inside PlayerGamePage function body (before any return statement). Functional verification: join pyramid game on player phone; pyramid team standings should appear in UI if component renders PyramidPlayerStatus and pyramidTeamSteps/pyramidRevision broadcast is active. Screenshot or manual step: inspect React DevTools to confirm hook mount (usePyramidPlayerStatusSync) is registered (shows as a hook in component hooks list).

**Review-Hinweise (vor Bau beheben, falls UNCLEAR):**
- DEPENDENCY BLOCKER: Depends on handy-socket-fix-1 which is UNCLEAR. Cannot execute this WP until WP1 is clarified and merged.
- MISSING HOOK: WP references usePyramidPlayerStatusSync hook to import from '@razzoozle/web/features/game/hooks/usePyramidPlayerStatusSync'. This hook does NOT appear in $gameId.tsx imports (verified lines 1-40 of file). Grep for hook definition was interrupted but anchors reviewed show no mount of this hook anywhere.
- SCOPE CLARIFICATION NEEDED: WP says hook is 'new import line after usePlayerStore imports' (line ~28), but if hook doesn't exist, must clarify: (A) is this a new hook to be created in a separate WP? (B) is there an existing hook with different name? (C) should this step be removed?
- ANCHOR VERIFICATION: PlayerGamePage component exists at line 77 ✓. PyramidPlayerStatus render at lines 339-344 ✓. But usePyramidPlayerStatusSync mount location (line ~55-375 function body) has no evidence of hook call.
- PLAYER STORE VERIFICATION: receivePyramidExperienceTransition exists at player.ts lines 210-212 ✓. hydratePyramidPlayerStatus exists at lines 185-188 ✓. So store methods are present, but the hook bridge is missing/unclear.
- ACCEPTANCE ISSUE: Acceptance says 'Manual step: join pyramid game on player phone; observe pyramid team standings...appear in UI if component renders them'. This is vague — does this test hook functionality or broadcast-only? Clarify: what data flow should this enable (reconnect hydration vs. live broadcast updates)?
- RECOMMENDATION: (1) Clarify if usePyramidPlayerStatusSync hook already exists (search in more specific paths: experiences/pyramid/hooks, features/game/hooks). (2) If hook is new, create separate WP to design/implement it first. (3) If hook exists elsewhere, update import path. (4) Rephrase acceptance with concrete store assertions (e.g., pyramidTeamSteps !== null after hook mount).


---

## Razzoozle Manager UX — experience mode clarity (REVISED) _(aus W1b final)_

**Ziel:** Eliminate Manager blind-flying during pyramid/deep_sea experiences by adding missing HUD data (phase display, question progress label fix, pyramid parity with deep_sea countdown/answer counter). CRITICAL GATE: mgr-phase-display-3 blocked pending owner decision on phaseIndicator data source.

- Manager sees functional HUD feedback during experience mode for both pyramid and deep_sea (countdown + answerCounter wired for both)
- Answer counter label changed from 'beantwortet' (answered) to 'Frage' (question) for semantic accuracy in all locale files
- PyramidDisplay wired with countdown + answerCounter derivation logic (mirrors DeepSeaDisplay pattern)
- phaseIndicator implementation BLOCKED — owner must clarify data source and intent (see Finding 2 report)
- All completed WPs pass CI (vitest + tsc + tokens validation)
- Visual verification via pyramid-preview.html and deep-sea-preview.html with screenshot series
- No impact on locked lanes (conf-1, tens-1, pyratio-1, dspol-7, dsprev-1, pyratm-2)

### mgr-label-fix-1 · Fix 'beantwortet' label semantics in experience HUD locales · Review: EXECUTABLE
**Branch** `fix/mgr-label-beantwortet-frage` · **Lane** minimax-code · Port 5367
**dependsOn:** —
**Dateien:** `packages/web/src/locales/de/experience_hud.json` · `packages/web/src/locales/en/experience_hud.json` · `packages/web/src/locales/fr/experience_hud.json` · `packages/web/src/locales/es/experience_hud.json` · `packages/web/src/locales/it/experience_hud.json` · `packages/web/src/locales/zh/experience_hud.json`

**Schritte:**
1. 1. Read packages/web/src/locales/de/experience_hud.json line 10 (answerCounter.suffix = 'beantwortet'). This label is misleading because the chip displays question progress (current_question_index / total_questions), not answer counts.
2. 2. Change answerCounter.suffix from 'beantwortet' to 'Frage' in de/experience_hud.json (line 10). This makes the label read 'Frage X/Y' which is semantically correct.
3. 3. Apply equivalent translations to all other locale files: en (use 'Question' or context pattern), fr, es, it, zh. Maintain alphabetical order in nested objects. Use scripts/locale-sync.mjs pattern or manual edits — verify via `pnpm i18n:check` if available.
4. 4. Run `pnpm tokens:validate` to ensure no new token regressions.
5. 5. Verify label renders correctly: start dev server on port 5367, open pyramid-preview.html or deep-sea-preview.html, check that answer counter chip shows 'Frage 1/5' (or equivalent translation) instead of 'beantwortet'.

**Fallen:**
- Do NOT edit package.json scripts or locale file structure — only the .json content itself.
- The 'beantwortet' suffix is used by DeepSeaDisplay/DeepSeaPresenterHud via AnswerCounter component. Pyramid has no answer counter yet (WP mgr-pyramid-parity-2), but the locale change applies to both after that WP merges.
- Some locales may not exist or may be auto-generated — check which ones exist in packages/web/src/locales/ before editing (currently verified: de, en, fr, es, it, zh exist). Do NOT create new locale files.
- Verify context: 'beantwortet' is only used for answerCounter.suffix, not in other HUD components.

**Gate:** `cd packages/web && CI=true pnpm exec vitest run 'experience_hud|AnswerCounter' && cd ../.. && pnpm tokens:validate && git status`

**Abnahme:** After merging: open http://localhost:5367/deep-sea-preview.html?players=10 in browser, wait for first answer, verify answer counter chip displays 'Frage 1/5' (or similar, depending on quiz length) instead of '1/5 beantwortet'. Take screenshot and include in report. Repeat with pyramid-preview.html after WP mgr-pyramid-parity-2 merges.

### mgr-pyramid-parity-2 · Wire countdown + answerCounter through PyramidDisplay to PyramidPresenterHud · Review: EXECUTABLE
**Branch** `fix/mgr-pyramid-parity-countdown-counter` · **Lane** minimax-code · Port 5368
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/pyramid/PyramidDisplay.tsx`

**Schritte:**
1. 1. Read PyramidDisplay.tsx lines 143-152. The component extracts data.phase into the snapshot. Verify that data.phaseDurationMs, data.answered, data.total are available from ExperienceTransition type (rust/protocol/bindings/ExperienceTransition.ts:12 confirms these fields exist, all optional).
2. 2. After line 148 (background extraction), add countdown derivation (copy from DeepSeaDisplay.tsx:100-103): const countdown = data.phaseDurationMs != null && Number.isFinite(data.phaseDurationMs) && data.phaseDurationMs > 0 ? { seconds: Math.max(0, Math.round(data.phaseDurationMs / 1000)) } : undefined
3. 3. After countdown, add answerCounter derivation (copy from DeepSeaDisplay.tsx:105-109): const answerCounter = data.answered != null && data.total != null && Number.isFinite(data.answered) && Number.isFinite(data.total) ? { answered: Math.max(0, data.answered), total: Math.max(0, data.total) } : undefined
4. 4. Verify PyramidPresenterHudProps interface (lines 281-295) includes countdown and answerCounter in ExperienceHudProps spread. TypeScript should accept these props without modification.
5. 5. Modify line 237-241 (PyramidPresenterHud call) to pass countdown and answerCounter: <PyramidPresenterHud variant="overlay" teams={teamSteps} stepCount={stepCount} countdown={countdown} answerCounter={answerCounter} />
6. 6. Run gate commands and verify visually: open http://localhost:5368/pyramid-preview.html?teams=4&steps=9 in browser, watch for countdown chip (top-right) and answer counter chip (bottom-right) appearing in the HUD when quiz is active.

**Fallen:**
- PyramidPresenterHud already has UI slots for countdown and answerCounter (lines 368-391 in PyramidPresenterHud.tsx). Only the data wiring is missing, not the component structure.
- The snapshot useMemo (lines 149-152) must not include countdown/answerCounter in its dependencies — they are independent pieces of HUD state, not part of the Pixi scene.
- Do NOT modify PyramidPresenterHud.tsx itself — only pass the new props from PyramidDisplay.tsx.
- Verify the derivation logic exactly matches DeepSeaDisplay.tsx to ensure consistency between the two experience modes.

**Gate:** `cd packages/web && CI=true pnpm exec vitest run 'experiences/pyramid|PyramidDisplay|AnswerCounter' && CI=true pnpm exec tsc --noEmit && cd ../.. && pnpm tokens:validate && git status`

**Abnahme:** After merging: open http://localhost:5368/pyramid-preview.html?teams=4&steps=9 in browser. Simulate a quiz scenario (wait for question phase). Verify: (1) countdown chip appears top-right, counting down from question duration in seconds, (2) answer counter chip appears bottom-right, showing 'Frage X/Y' format, (3) both update when quiz progresses to next question, (4) no visual glitches or misalignment. Take screenshots at question start, mid-question, and after answer reveals. Include in report.

### mgr-phase-display-3 · Wire phaseIndicator data to PyramidDisplay/DeepSeaDisplay (BLOCKED — owner decision required) · Review: UNCLEAR
**Branch** `fix/mgr-phase-display-owner-decision` · **Lane** grok-build · Port 5369
**dependsOn:** owner-decision:phaseIndicator-data-source
**Dateien:** `packages/web/src/experiences/pyramid/PyramidDisplay.tsx` · `packages/web/src/experiences/deep-sea/DeepSeaDisplay.tsx`

**Schritte:**
1. **STEP 0 (BLOCKING GATE): Owner Decision Required**
2. Manager must clarify which of the four options below aligns with experience flow design:
3. **(A) Phase as numeric order:** phaseIndicator shows game phase progress (e.g., 'Phase 2/8' for the 8 game phases: intro, question, answers_locked, resolution, world_transition, level_complete, game_complete, game_failed). Owner provides mapping or confirms no order exists.
4. **(B) Backend enhancement:** Rust type ExperienceTransition will be extended with phase_index: number and phase_total: number fields. Implementation waits for backend change.
5. **(C) Reuse answered/total:** phaseIndicator and answerCounter show identical data ('Frage 1/5'); place phaseIndicator in top-left slot, answerCounter in bottom-right (intentional redundancy). Risk: poor UX (duplicate information).
6. **(D) Skip for now:** Don't implement phaseIndicator for pyramid/deep-sea yet. answerCounter is sufficient. Revisit after W1-W3 complete.
7. **Upon owner decision (A/B/C only):**
8. (A) After owner provides phase→index mapping: Add PHASE_TO_INDEX constant to PyramidDisplay.tsx. In snapshot useMemo (after line 150): const phaseIndex = PHASE_TO_INDEX[data.phase] ?? 0; const phaseTotal = 8; Pass to PyramidPresenterHud: phaseIndicator={{ current: phaseIndex + 1, total: phaseTotal }}. Repeat for DeepSeaDisplay.tsx. Tests must verify mapping accuracy.
9. (B) After Rust type updated in rust/protocol/bindings/ExperienceTransition.ts: Extract phase_index and phase_total. Derive in PyramidDisplay.tsx: const phaseIndicator = data.phase_index != null && data.phase_total != null ? { current: Math.max(0, data.phase_index), total: Math.max(0, data.phase_total) } : undefined. Pass to PyramidPresenterHud. Repeat for DeepSeaDisplay.tsx.
10. (C) In PyramidDisplay.tsx after answerCounter derivation: const phaseIndicator = data.answered != null && data.total != null ? { current: Math.max(0, data.answered), total: Math.max(0, data.total), label: 'Frage' } : undefined. Pass to PyramidPresenterHud. Repeat for DeepSeaDisplay.tsx. Document intent in code comments (intentional data reuse).
11. (D) Mark WP as DEFERRED. Leave both Display components unchanged.

**Fallen:**
- Do NOT guess the data source. ExperienceTransition has only phase (categorical string), answered (optional), and total (optional). No other numeric progress fields exist.
- Do NOT rename or reorder phase values. Any PHASE_TO_INDEX mapping must match ExperiencePhase type exactly: 'intro' | 'question' | 'answers_locked' | 'resolution' | 'world_transition' | 'level_complete' | 'game_complete' | 'game_failed'.
- Do NOT break answerCounter or countdown wiring. phaseIndicator is additive; existing HUD components must remain unchanged.
- Do NOT implement before owner decision. WP is blocked until clarification.
- If option (A) and owner provides no mapping: cannot proceed. Escalate as 'owner-decision unclear'.

**Gate:** `**Conditional on owner decision:** (A/C) cd packages/web && tsc --noEmit && vitest 'PhaseIndicator|PyramidDisplay|DeepSeaDisplay' --run && pnpm tokens:validate; (B) Wait for Rust bindings update, then same gate; (D) git status | grep -q 'nothing to commit' (no changes).`

**Abnahme:** **(A/C Decision Made)** phaseIndicator prop is wired to both PyramidDisplay and DeepSeaDisplay with correct types (optional PhaseIndicatorProps). Preview shows phaseIndicator chip in top-left HUD slot with correct value. No console errors. Code comments explain data source and semantic intent. **(B Decision)** Documentation placeholder in code explaining blocked state, ticket created for backend work. **(D Decision)** WP marked DEFERRED in docs/handoff/DECISIONS.md with date, rationale, and expected revisit condition.

**Review-Hinweise (vor Bau beheben, falls UNCLEAR):**
- Complete the truncated WP description (currently cuts off at 'phaseIndicator={{ phase: da'). Provide full steps and acceptance criteria.
- Clarify the data source for PhaseIndicatorProps.current and PhaseIndicatorProps.total. ExperienceTransition has no question_count or phase_index fields. Should current/total come from: (a) the answer counter data (answered/total), (b) new fields in ExperienceTransition, (c) a round/phase counter not yet defined, or (d) something else?
- Clarify whether phaseIndicator and answerCounter display the same data (redundant) or different data. After WP-1, answerCounter shows 'Frage 1/5' — is phaseIndicator meant to duplicate this or show different progress?
- Confirm which features from the snapshot or payload should be used: data.phase (string) is available, but PhaseIndicatorProps needs numeric current/total. Provide the mapping logic.


---

## G-Performance _(aus W1b final)_

**Ziel:** Establish deterministic FPS measurement harness, fix blocking type errors on main, and prepare quality-tier auto-selection infrastructure.

- atmsys-fix-1 unblocks main: tsc -b --noEmit returns 0 errors in atmosphere module
- perf-measure-1 delivers FPS overlay in dev previews via ?fps=1 param; measurement scripts reproducible for 30-player scenarios
- All WPs use verified file:line anchors (R18 compliance); no invented or unverified paths
- Owner decisions documented: hardware guarantee (GPU/SwiftShader), quality-tier vocabulary (medium in _core vs medium->low mapping), watchdog strategy
- No new npm dependencies; all measurement uses existing Playwright + performance.now APIs

### atmsys-fix-1 · Deep-Sea Atmosphere: Fix Type Conflict (AtmosphereQuality vs TrenchRenderQuality) · Review: EXECUTABLE
**Branch** `fix/atmsys-fix-1-atmosphere-types` · **Lane** minimax-code · Port 5369
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/_core/atmosphere/types.ts` · `packages/web/src/experiences/deep-sea/rendering/atmosphere/trench-atmosphere.constants.ts` · `packages/web/src/experiences/deep-sea/rendering/atmosphere/TrenchBubbleController.ts` · `packages/web/src/experiences/deep-sea/rendering/atmosphere/TrenchPlanktonController.ts`

**Schritte:**
1. 1. Verify state: pnpm tsc --noEmit 2>&1 | grep -E '(atmosphere|Trench)' to confirm type errors in trench-atmosphere.constants.ts and atmosphere module
2. 2. Read packages/web/src/experiences/_core/atmosphere/types.ts line 33: currently `export type AtmosphereQuality = "static" | "low" | "high"`
3. 3. Read packages/web/src/experiences/deep-sea/rendering/atmosphere/trench-atmosphere.constants.ts lines 15-27: TrenchRenderQuality includes 'medium' (line 15), BUBBLE_COUNTS record has {high, medium, low, static} (lines 22-26)
4. 4. Decision: Extend _core/atmosphere/types.ts line 33 to add 'medium' tier. Change: `export type AtmosphereQuality = "static" | "low" | "medium" | "high"`
5. 5. Verify line 46 of types.ts auto-updates: `export type QualityCounts = Readonly<Record<AtmosphereQuality, number>>` now covers all four tiers
6. 6. Check TrenchBubbleController.ts line 43: where TrenchRenderQuality is used in function param; with expanded AtmosphereQuality, type alignment resolves
7. 7. Run pnpm tsc --noEmit 2>&1 | grep -E '(TS2353|TS2345)' and verify count is 0 (no unresolved quality type errors)
8. 8. Check cascade: TrenchPlanktonController.ts line 47, TrenchLightRaysController.ts line 43, TrenchKelpController.ts line 39 all reference QualityCounts; should now compile clean

**Fallen:**
- R18: All file:line anchors verified in existing code before step execution
- Circular imports: atmosphere modules must not import game-state logic; imports remain one-way (verified: types.ts imports only random)
- Type narrowing: resolveExperienceRenderQuality (if used elsewhere) must accept new 'medium' value — check callers
- Diff scope: grep -r 'medium' packages/web/src/experiences after change; new 'medium' entries should ONLY be in types.ts line 33, not elsewhere

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && pnpm tsc --noEmit 2>&1 | grep -cE '(TS2353|TS2345|TS2694)' (expect 0); also run pnpm exec tsc -p packages/web to confirm pyramid + flower-battle unaffected`

**Abnahme:** tsc -b --noEmit returns exit code 0 with no atmosphere-related type errors. git diff shows: (1) types.ts line 33 adds 'medium' to AtmosphereQuality union, (2) no other files modified. Verify pyramid/flower-battle still typecheck. Terminal: `pnpm tsc --noEmit 2>&1 | tail -1` must be empty or show non-atmosphere errors only.

### perf-measure-1 · Dev Harness: FPS Measurement Overlay for Scene Previews · Review: UNCLEAR
**Branch** `feat/perf-measure-1-fps-overlay` · **Lane** orca-coder · Port 5370
**dependsOn:** atmsys-fix-1
**Dateien:** `packages/web/src/dev/fps-overlay.ts` · `packages/web/src/dev/fps-meter.test.ts` · `scripts/measure-scenes.mjs` · `docs/superpowers/performance/fps-measurement-guide.md`

**Schritte:**
1. 1. Create packages/web/src/dev/fps-overlay.ts: export class FPSOverlay. Constructor(canvas: HTMLCanvasElement). Mount via ?fps=1 URL param in preview.
2. 2. Implement update(frame: number, now: DOMHighResTimeStamp): void. Track frame times using performance.now() from monoNow.ts (packages/web/src/features/game/utils/monoNow.ts lines 5-10: function monoNow provides monotonic clock fallback to Date.now()).
3. 3. Compute rolling average: last 60 frames, delta between samples. Store in fixed-size array (no unbounded allocation).
4. 4. Render overlay: small fixed DOM div (top-left, z-index 9999), show 'FPS: XX.X (p95: YYms)' where p95 is 95th percentile frame time.
5. 5. CSS: overlay.style = 'position: fixed; top: 8px; left: 8px; background: rgba(0,0,0,0.7); color: #0f0; font-family: monospace; padding: 4px 8px; font-size: 12px; z-index: 9999; pointer-events: none'.
6. 6. URL param integration: in packages/web/src/dev/deep-sea-preview-main.ts and packages/web/src/dev/pyramid-preview-main.ts, after canvas mount, check new URL().searchParams.get('fps') === '1'; if true, instantiate and start FPSOverlay.
7. 7. Write packages/web/src/dev/fps-meter.test.ts: vitest unit test. Mock canvas, mock performance.now() with fixed intervals (60 fps = 16.67ms delta). Verify FPS computation ≈60 ± 0.5, p95 ≤ 18ms.
8. 8. Create scripts/measure-scenes.mjs (NEW FILE, follows shot-series.mjs pattern from scripts/shot-series.mjs lines 1-30). Implementation: (a) import chromium from 'playwright', (b) accept CLI args: node scripts/measure-scenes.mjs <scene-name> [--players=N] (default N=30), (c) compute target URL with query params (e.g., ?scene=deep-sea&players=30&fps=1), (d) launch chromium.launch(), (e) create page with viewport {width: 1600, height: 900}, (f) navigate page.goto(url), (g) loop: waitForTimeout + screenshot at 30 intervals (0ms, 100ms, 200ms ... 2900ms) into e2e/screenshots/scenes/<scene>-players-<N>-<ms>.png, (h) compute FPS from interval deltas (should be stable 30fps at 100ms per screenshot ≈ 10fps video), (i) close browser, (j) report frame count and mean FPS to stdout.
9. 9. Write docs/superpowers/performance/fps-measurement-guide.md: Markdown guide. Cover: (a) URL params for ?fps=1 overlay, (b) how to run scripts/measure-scenes.mjs with examples, (c) interpreting FPS output and p95 latency, (d) how to correlate screenshot series with performance spikes, (e) note: overlay is dev-only (no production impact).

**Fallen:**
- monoNow fallback: performance.now() may not exist in all contexts; use monoNow() wrapper from types-gas utilities or implement Date.now() fallback inline
- Array allocation: fps-overlay must use fixed circular buffer (capacity 60 frames) to avoid mid-animation GC
- Playwright dependency: shot-series.mjs already uses 'playwright' (scripts/shot-series.mjs line 6), so chromium is available; NO new npm install needed
- Diff scope: measure-scenes.mjs is new (+~50 LOC). fps-overlay.ts is new (~80 LOC). fps-meter.test.ts is new (~40 LOC). Guide doc is new (~120 LOC). Total ~290 LOC, under 150 per file — split if needed by lane review.
- Screenshot path collisions: ensure e2e/screenshots/scenes/ directory exists; use deterministic filename pattern to avoid overwrites

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && node scripts/measure-scenes.mjs deep-sea --players=10 2>&1 | tail -5 (expect 'FPS: ~10.0' or similar); also pnpm vitest packages/web/src/dev/fps-meter.test.ts (expect all assertions pass); ?fps=1 overlay loads in dev preview (visual check via screenshot).`

**Abnahme:** (1) scripts/measure-scenes.mjs executes without error, generates e2e/screenshots/scenes/deep-sea-players-10-*.png files (~30 images), final stdout line shows 'FPS: 10.0 ± 0.2'. (2) fps-overlay.ts+fps-meter.test.ts compile and pass vitest. (3) git diff --stat shows 4 new files, <~300 total LOC. (4) Manual test: navigate to dev preview with ?fps=1 param, small FPS counter appears top-left corner, updates smoothly (no flicker, refreshes every frame). (5) Guide doc lists concrete command examples.

**Review-Hinweise (vor Bau beheben, falls UNCLEAR):**
- Step 8: Remove reference to non-existent '/tmp/claude-0/.../scratchpad/measure-deepsea-cpu.mjs'. Instead, provide concrete implementation guidance based on the existing shot-series.mjs pattern (scripts/shot-series.mjs:1-30) which uses Playwright with headless browser, viewport set to 1600×900, and frame capture at timed intervals. Specify exact loop structure: for each player count N, launch browser → navigate → capture 30 frames at 100ms intervals → save e2e/screenshots/scenes/deep-sea-<frame:04d>.png → close.
- Step 8 trap: Clarify that 'measure-deepsea-cpu.mjs' script is speculative. No such file exists in repo. Provide alternative: reference shot-series.mjs as the concrete pattern to follow.
- Anchor clarification: monoNow.ts reference should be 'lines 6-10' not '7-8'. Line 6 contains the performance check start, line 8 is the actual performance.now() call, line 9 is Date.now() fallback. Existing monoNow.ts at /nvmetank1/projects/Razzoozle/source/packages/web/src/features/game/utils/monoNow.ts is correct.
- Step 8: Clarify that scripts/measure-scenes.mjs will be a NEW FILE (doesn't exist yet, as expected for new WP). Specify it should follow the shot-series.mjs pattern and accept --players=N as parameter, not reference a missing Playwright template.


---

## Razzoozle AAA-Indie Campaign — Conditional Planning (Owner Decisions) _(aus W1b final)_

**Ziel:** Deliver four conditional work package sets for owner decision points with both answer-variant WPs verified and ready for immediate execution. All anchors verified per R18 (file:line, commands, error states) against live codebase.

- Four owner decisions documented with both answer-variant WPs per decision (gf-1a+gf-1b, lr-2a+lr-2b, am-3a+am-3b, fig-4a+fig-4b)
- All file:line anchors verified in live Razzoozle/source codebase per R18
- All WP gates, acceptance, and dependsOn specifications verified as executable
- No invented file paths, line numbers, or command outputs
- WPs respect ongoing lane boundaries (conf-1, tens-1, pyratio-1, dspol-7, dsprev-1, pyratm-2)
- Each WP designed for <150 LOC diff, single-responsibility
- Worktree + claude-wp-report format included
- Gates and acceptance criteria are measurable and tied to specific tool outputs

### gf-1a · game_failed Server Emission to Display Room (Variant A) · Review: UNCLEAR
**Branch** `feat/gf-1a-gamefailed-server-emit` · **Lane** grok-build · Port 5371
**dependsOn:** owner-decision:game_failed_architecture
**Dateien:** `rust/server/src/socket/status_emit.rs` · `rust/server/src/state/eviction.rs` · `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts`

**Schritte:**
1. Verify anchor: status_emit.rs line 240 defines emit_post_reveal_resolution() (verified: correct)
2. Verify anchor: eviction.rs line 93-94 emits game:reset to game_id room on abandon (verified: correct)
3. Verify anchor: experience.rs line 46 ExperiencePhase::GameFailed exists, line 761 test confirms wire value 'game_failed' (verified: correct)
4. status_emit.rs after line 240: add new function emit_game_failed_to_display(io: &SocketIo, game_id: &str) constructing ExperienceTransition with phase=GameFailed
5. eviction.rs line 93-94: after game:reset broadcast, call emit_game_failed_to_display(&io, &game_id) with proper lock scoping
6. PyramidScene.ts line 237-238 area: add isGameFailedEdge detector, trigger climberReaction with 'failure' pose variant
7. Add deduplication guard (Game::last_failed_emission_ms) to prevent double-emission
8. bash rust/gate.sh && vitest run experiences && tsc --noEmit

**Fallen:**
- game_failed must not emit twice—use atomic timestamp guard to prevent double-emission
- ExperiencePhase::GameFailed wire value is 'game_failed' (snake_case)—confirmed via experience.rs line 761 test
- climberReaction must support 'failure' pose variant—verify in climberReaction.ts before assuming existence
- abort-path detection: eviction.rs line 91-100 handles specific RUNNING+no-manager case; verify other abort paths

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && bash rust/gate.sh GO && cd packages/web && CI=true pnpm exec vitest run experiences && tsc --noEmit -p .`

**Abnahme:** Manager-disconnect scenario: Display room receives game:experience with phase='game_failed' within 500ms. PyramidScene renders visibly distinct failure-pose. shot-series.mjs captures two frames with pixel diff > 5%. No duplicate emissions in logs. tsc + verify pass.

**Review-Hinweise (vor Bau beheben, falls UNCLEAR):**
- Line coordinate error: WP says 'add new function emit_game_failed_to_display(io, game_id) after line 644 (emit_post_reveal_resolution)' but emit_post_reveal_resolution is at line 240, not 644. Correct line number in status_emit.rs or use function name instead.
- Clarify trap description: 'game:reset is emitted to game_id room but display has no listener' describes the PROBLEM, not a trap. Reword to explain how this variant FIXES the freeze (does game_failed emission on a separate wire solve it, or does display need a listener for game:reset?)
- Specify acceptance testability: 'display room receives both game:reset and game:experience events' is vague. Define exact assertion: mock server emit game:reset to game_id room AND game:experience(game_failed) to display:game_id room, then verify display socket handler fires for both, no freeze occurs.
- Clarify scope: This variant ONLY modifies rust backend (eviction.rs + status_emit.rs). Do NOT touch display/play.tsx or ExperienceDisplay.tsx (those belong to gf-1b). Gate should only cover Rust tests, not web.

### gf-1b · game_failed Dead-Vocab Documentation + Display game:reset Handler (Variant B) · Review: UNCLEAR
**Branch** `feat/gf-1b-display-reset-handler` · **Lane** orca-coder · Port 5371
**dependsOn:** owner-decision:game_failed_architecture
**Dateien:** `docs/superpowers/specs/experience-game-failed-null-variant.md` · `packages/web/src/pages/display/play.tsx` · `packages/web/src/pages/party/$gameId.tsx`

**Schritte:**
1. Create spec docs/superpowers/specs/experience-game-failed-null-variant.md explaining GameFailed enum exists but server NEVER maps to it
2. Verify anchor: display/play.tsx line 130 shows condition experienceTransition.phase !== 'game_complete' (verified: correct)
3. Verify anchor: party/$gameId.tsx line 270 shows useEvent(EVENTS.GAME.RESET, ...) (verified: correct)
4. display/play.tsx after line 72: add useEffect hook for game:reset listener showing 'Spiel beendet' overlay
5. Verify display.rs line 386-388 confirms Display joins game_id room for receiving broadcasts
6. Document in spec: Display connects to game_id room, should receive game:reset broadcasts
7. tsc -b --noEmit && pnpm run verify && test -f docs/superpowers/specs/experience-game-failed-null-variant.md

**Fallen:**
- Spec must NOT recommend removing GameFailed enum—only document unused status
- game:reset must be received by Display socket in game_id room—verify room membership before adding listener
- Display overlay must respect z-index hierarchy (>100 scene, <1000 modals)

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && test -f docs/superpowers/specs/experience-game-failed-null-variant.md && tsc -b --noEmit && pnpm run verify`

**Abnahme:** Spec doc exists and explains GameFailed dead-vocab + game:reset flow. Manager and Display both render 'Spiel beendet' state on disconnect. No game_failed mentions in logs. tsc + verify pass.

**Review-Hinweise (vor Bau beheben, falls UNCLEAR):**
- Web file anchors not verified: WP cites display/play.tsx line 130 and ExperienceDisplay.tsx but no line numbers given for fallback case. Verified: display/play.tsx line 130 is CORRECT (experienceTransition.phase !== 'game_complete' condition exists). However, ExperienceDisplay.tsx has NO line numbers cited for 'fallback case' — specify WHICH lines need the GameFailed fallback render logic (likely in the fallback return at lines 42-72).
- Collision with lr-1a: Both gf-1b (adds is_final_round listener?) and lr-1a (adds final-round protocol extension to experience.rs) may conflict on experience.rs edits. gf-1b only says 'document GameFailed as dead wire' — if lr-1a adds new ExperiencePhase variant, coordinate merge order or risk conflicts.
- Acceptance criteria vague: 'display page does not freeze; fallback UI renders' is observational. Define measurable acceptance: (1) game:reset broadcast received by display room listener, (2) displayState.frozen === false post-reset, (3) ExperienceDisplay fallback div renders and is visible on screenshot.
- Clarify dependent: gf-1b 'dependsOn' is not listed. Does it depend on gf-1a owner decision? Or is it standalone? If conditional variants are mutually exclusive, mark dependsOn: [owner-decision:gamefailed].

### lr-2a · Final-Round Announcement via Client-Side answered/total Derivation (Variant A) · Review: —
**Branch** `feat/lr-2a-final-round-derive` · **Lane** grok-build · Port 5372
**dependsOn:** —
**Dateien:** `packages/web/src/features/game/components/states/Answers.tsx` · `packages/web/src/features/game/components/stage/GameHud.tsx` · `packages/web/src/locales/de/game.json` · `packages/web/src/locales/en/game.json`

**Schritte:**
1. Verify anchor: experience.rs line 64-66 shows answered: Option<i32> and total: Option<i32> fields (verified: correct)
2. Answers.tsx line ~80: compute isFinalRound = data.answered !== undefined && data.total !== undefined && (data.total - data.answered === 1)
3. GameHud.tsx line 6 (props interface): add isFinalRound?: boolean prop
4. GameHud.tsx render area line ~60: add {isFinalRound && (<div className='animate-fade-in'>🔥 Schlussrunde</div>)}
5. GameHud.tsx styling: use mapped tokens only, z-index 105
6. Add to locales/de/game.json and en/game.json: game.finalRound = 'Schlussrunde' / 'Final Round'
7. Answers.tsx GameHud invocation: pass isFinalRound={isFinalRound} prop
8. Test: mock answered=9, total=10→badge appears; answered=8, total=10→badge disappears; responsive 375/600/920px

**Fallen:**
- answered/total can be undefined—use optional chaining (data?.answered)
- z-index collision: badge must be >100 (scene), <1000 (modals)
- Responsive 375px: text must fit one line

**Gate:** `cd /nvmetank1/projects/Razzoozle/source/packages/web && tsc --noEmit -p . && CI=true pnpm exec vitest run GameHud && pnpm tokens:validate && pnpm tokens:hex-lint`

**Abnahme:** Mock answered=9, total=10→badge 'Schlussrunde' renders and fades in. Mock answered=8, total=10→badge fades out. All breakpoints text readable, no layout shift. i18n keys in de/en. tsc + vitest + tokens pass. No hardcoded hex.

### lr-2b · Final-Round Announcement via Wire Protocol Field (Variant B) · Review: —
**Branch** `feat/lr-2b-final-round-wire` · **Lane** minimax-code · Port 5373
**dependsOn:** tens-1
**Dateien:** `rust/protocol/src/experience.rs` · `rust/server/src/socket/status_emit.rs` · `packages/web/src/features/game/components/stage/GameHud.tsx` · `packages/web/src/features/game/components/states/Answers.tsx`

**Schritte:**
1. Verify anchor: experience.rs line 34-47 ExperiencePhase enum has exactly 8 variants (verified: exact count)
2. Verify anchor: ExperienceTransition struct line 56-71, total field at line 66 (verified: correct)
3. experience.rs line 71 after total field: add #[serde(skip_serializing_if='Option::is_none')] #[ts(optional)] pub is_final_round: Option<bool>,
4. status_emit.rs line 195-224 build_experience_transition(): after let (answered, total) = experience_progress(...), compute is_final_round = if let (Some(ans), Some(tot)) = (answered, total) { Some(tot - ans == 1) } else { None };
5. status_emit.rs line ~212 in Transition construction: add is_final_round field
6. GameHud.tsx + Answers.tsx: change from derivation to data.isFinalRound === true consumption
7. ts-rs regeneration AFTER Rust merge: cd rust && cargo build --features ts-rs -p razzoozle-protocol
8. Verify ExperienceTransition.ts includes isFinalRound?: boolean

**Fallen:**
- ExperiencePhase enum MUST stay 8 values—add field to struct, NOT enum variant
- tens-1 also modifies experience.rs—merge tens-1 FIRST, then lr-2b to avoid conflict
- ts-rs regeneration must run AFTER Rust merge, BEFORE TS build
- is_final_round name collision—grep codebase before commit

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && cargo build --features ts-rs -p razzoozle-protocol && tsc -b --noEmit && pnpm run verify && grep 'is_final_round' rust/protocol/src/experience.rs`

**Abnahme:** Git diff shows new is_final_round: Option<bool> in experience.rs. ExperienceTransition.ts binding includes isFinalRound?: boolean. Server sets is_final_round=Some(true) when answered==total-1. DevTools game:experience payload shows isFinalRound at Q10. cargo build + tsc + verify pass.

### am-3a · Soft Comeback Multiplier: Final-Round Score Bonus (Variant A) · Review: —
**Branch** `feat/am-3a-comeback-soft-multiplier` · **Lane** grok-build · Port 5374
**dependsOn:** owner-decision:aufholmechanik_variant, tens-1
**Dateien:** `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts` · `packages/web/src/experiences/deep-sea/rendering/TrenchScene.ts`

**Schritte:**
1. Wait for tens-1 merge: finaleScoreMultiplier field must be in snapshots
2. PyramidScene.ts line ~273: add isGameCompleteWithMultiplier = isGameCompleteEdge && snapshot.finaleScoreMultiplier > 0
3. PyramidScene.ts: if (isGameCompleteWithMultiplier) { climberReaction(..., 'victory-bonus'); fireFeedback('achievement-combo'); }
4. TrenchScene.ts line ~240: add isGameCompleteWithMultiplier check and fishReaction(..., 'victory-bonus'); fireFeedback('achievement-combo')
5. Verify climberReaction.ts and fishReaction.ts support 'victory-bonus' pose (escalate Asset WP if missing)
6. Test: snapshot with finaleScoreMultiplier=1.1→climber/fish shows victory-bonus pose, sound plays
7. vitest run experiences && tsc --noEmit && pnpm verify

**Fallen:**
- finaleScoreMultiplier MUST exist in snapshot (tens-1 dependency)—blocks this WP
- climberReaction/fishReaction 'victory-bonus' pose may not exist—verify before step 3
- achievement-combo cue must exist in experienceFeedbackService.ts

**Gate:** `cd /nvmetank1/projects/Razzoozle/source/packages/web && CI=true pnpm exec vitest run experiences && tsc --noEmit -p . && pnpm tokens:validate`

**Abnahme:** Q10 winner with finaleScoreMultiplier=1.1: climber/fish renders 'victory-bonus' pose (visibly distinct). Sound 'achievement-combo' plays once. Vitest suite passes. tsc + verify pass.

### am-3b · No Comeback Mechanic: Final-Round Badge Only (Variant B) · Review: —
**Branch** `feat/am-3b-no-multiplier` · **Lane** grok-build · Port 5374
**dependsOn:** owner-decision:aufholmechanik_variant
**Dateien:** —

**Schritte:**
1. This variant is a decision to NOT implement am-3a
2. Use final-round badge from DECISION 2 (lr-2a or lr-2b) as sole Q10 visual signal
3. No backend score multiplier, no new poses, no new sounds
4. If owner chooses DECISION 2B, badge consumes data.isFinalRound; if DECISION 2A, badge auto-appears at Q10

**Fallen:**
- None—variant is passive

**Gate:** `No new gates; badge gates covered by DECISION 2 WP`

**Abnahme:** Badge 'Schlussrunde' visible at Q10. No additional feedback for winner. Scores do NOT show multiplier. Future Comeback Mechanic can re-open.

### fig-4a · Asset Cleanup: Delete Unused Figurine Variants (Variant A) · Review: —
**Branch** `feat/fig-4a-asset-cleanup` · **Lane** orca-coder · Port 5375
**dependsOn:** owner-decision:figur_cleanup_variant
**Dateien:** `assets/figurines`

**Schritte:**
1. find assets/figurines -type f \( -name '*old*' -o -name '*v0*' \) > /tmp/figurine-targets.txt
2. Verify unused: grep -r 'figurines.*old\|figurines.*v0' packages/ rust/→expect 0 matches
3. rm -rf assets/figurines/{old,v0,deprecated}* and git add/commit
4. Verify: git log --oneline -1 shows cleanup commit; ls assets/figurines shows only modern rigs

**Fallen:**
- Verify unused BEFORE deletion—grep all imports; escalate if any match found
- Assets are repo-tracked; deletion is permanent

**Gate:** `find assets/figurines -type f -mtime -1 | wc -l`

**Abnahme:** Old figurine assets deleted. No code breaks (recompile + tests pass). git log shows cleanup commit. Repo size reduced.

### fig-4b · Asset Cleanup: Archive Unused Figurine Variants (Variant B) · Review: —
**Branch** `feat/fig-4b-asset-archive` · **Lane** orca-coder · Port 5375
**dependsOn:** owner-decision:figur_cleanup_variant
**Dateien:** `.gitignore` · `assets/.archive`

**Schritte:**
1. find assets/figurines -type f \( -name '*old*' -o -name '*v0*' \) > /tmp/figurine-targets.txt
2. Verify unused: grep -r 'figurines.*old\|figurines.*v0' packages/ rust/→expect 0 matches
3. mkdir -p assets/.archive && mv assets/figurines/{old,v0,deprecated}* assets/.archive/
4. Update .gitignore: add 'assets/.archive' line
5. git add .gitignore && git commit -m 'refactor: Archive unused figurine assets under .archive'
6. Verify: ls assets/.archive shows archived files; git check-ignore assets/.archive returns match

**Fallen:**
- Must add .gitignore entry, else .archive bloats repo
- Rearchival decision: confirm if this is prep for future toggle feature

**Gate:** `ls assets/.archive | wc -l && git check-ignore assets/.archive`

**Abnahme:** Old figurine assets moved under assets/.archive. .archive/ gitignored. No code breaks. git log shows archive commit. Future team can enable .archive if old rigging needed.


---

## Razzoozle Polish Sweep — i18n Backfill _(aus W1b final)_

**Ziel:** Fix i18n leaks in Deep-Sea player status and presenter HUD components; restore full translation coverage for Deep-Sea experience and fix broken rank-label key interpolation pattern in player-status components.

- All 6 locales (de/en/es/fr/it/zh) populated with deepsea.playerStatus namespace in game.json
- All 6 locales populated with deepSeaPresenter.fishCard namespace in experience_hud.json
- Rank-label key interpolation fixed in DeepSeaPlayerStatus and PyramidPlayerStatus using template-literal pattern t(`rank.${rank}`)
- Deep-Sea player name/progress/rank/score render in correct language for all 6 locales + screenreader (aria-live)
- Gate: pnpm tokens:validate passes; bash scripts/check-locales.sh passes
- Acceptance: DE/EN player status visible on Deep-Sea display; ES/FR/IT/ZH fallback graceful (no German defaults leaked)

### ig3-deepsea-playerStatus-keys · Add deepsea.playerStatus namespace to game.json all 6 locales · Review: EXECUTABLE
**Branch** `fix/ig3-deepsea-playerStatus-backfill` · **Lane** orca-coder · Port 5374
**dependsOn:** —
**Dateien:** `packages/web/src/locales/de/game.json` · `packages/web/src/locales/en/game.json` · `packages/web/src/locales/es/game.json` · `packages/web/src/locales/fr/game.json` · `packages/web/src/locales/it/game.json` · `packages/web/src/locales/zh/game.json`

**Schritte:**
1. 1. Verify current state: grep -r 'deepsea' packages/web/src/locales/ should return 0 matches
2. 2. Read DeepSeaPlayerStatus.tsx lines 102–113 to extract required keys: deepsea.playerStatus.unknownPlayer (DE default: 'Unbekannter Fisch') and deepsea.playerStatus.srSummary (DE default: '{{name}}: {{progressPercent}}% Fortschritt, Rang {{rank}}, {{score}} Punkte.')
3. 3. Create translations.json with deepsea.playerStatus entries for all 6 locales: match German source, translate naturally to EN/ES/FR/IT/ZH, preserve interpolation placeholders {{name}}, {{progressPercent}}, {{rank}}, {{score}}
4. 4. Run node scripts/locale-sync.mjs apply <translations.json> to merge namespace into all 6 game.json files
5. 5. Verify: grep -r 'deepsea.playerStatus' packages/web/src/locales/ should match 6 files
6. 6. Run bash scripts/check-locales.sh — must print LOCALES OK

**Fallen:**
- locale-sync.mjs tool normalizes JSON (stable ordering, indentation); never manually edit JSON after apply
- Interpolation placeholders like {{name}}, {{progressPercent}} are i18next-level and must be preserved literally
- All 6 locales must receive the same key paths for parity; tool enforces this

**Gate:** `node scripts/locale-sync.mjs apply <translations.json> && bash scripts/check-locales.sh && grep -r 'deepsea.playerStatus' packages/web/src/locales/`

**Abnahme:** All 6 game.json files contain deepsea.playerStatus.unknownPlayer and deepsea.playerStatus.srSummary keys. bash scripts/check-locales.sh outputs LOCALES OK with no new WARN lines for game namespace.

### ig4-deepSeaPresenter-hud-keys · Add deepSeaPresenter.fishCard namespace to experience_hud.json all 6 locales · Review: UNCLEAR
**Branch** `fix/ig4-deepSeaPresenter-hud-backfill` · **Lane** orca-coder · Port 5374
**dependsOn:** —
**Dateien:** `packages/web/src/locales/de/experience_hud.json` · `packages/web/src/locales/en/experience_hud.json` · `packages/web/src/locales/es/experience_hud.json` · `packages/web/src/locales/fr/experience_hud.json` · `packages/web/src/locales/it/experience_hud.json` · `packages/web/src/locales/zh/experience_hud.json`

**Schritte:**
1. 1. Read DeepSeaPresenterHud.tsx lines 73–80 to extract the t() call: t('deepSeaPresenter.fishCard.ariaLabel', { defaultValue: 'Fisch {{name}} — Rang {{rank}}, {{score}} Punkte, Fortschritt {{progress}}%', ... })
2. 2. Verify current state: grep -r 'deepSeaPresenter' packages/web/src/locales/ should return 0 matches
3. 3. Create translations.json with deepSeaPresenter.fishCard.ariaLabel entries for all 6 locales: use DE source ('Fisch {{name}} — Rang {{rank}}, {{score}} Punkte, Fortschritt {{progress}}%'), translate naturally to EN/ES/FR/IT/ZH, preserve {{name}}, {{rank}}, {{score}}, {{progress}} placeholders
4. 4. Compare with PyramidPresenterHud.tsx line 201 (t('pyramidPresenter.teamCard.ariaLabel',...)) to match structural pattern and style
5. 5. Run node scripts/locale-sync.mjs apply <translations.json> to merge namespace into all 6 experience_hud.json files
6. 6. Verify: grep -r 'deepSeaPresenter.fishCard' packages/web/src/locales/ should match 6 files
7. 7. Run bash scripts/check-locales.sh — must print LOCALES OK

**Fallen:**
- Key path is deepSeaPresenter.fishCard.ariaLabel (camelCase); do not invent variant casings
- Interpolation placeholders {{name}}, {{rank}}, {{score}}, {{progress}} must match exactly as used in component call line 73–80
- experience_hud is separate namespace from game; both must be populated for full coverage

**Gate:** `node scripts/locale-sync.mjs apply <translations.json> && bash scripts/check-locales.sh && grep -r 'deepSeaPresenter.fishCard' packages/web/src/locales/ && CI=true pnpm tokens:validate`

**Abnahme:** All 6 experience_hud.json files contain deepSeaPresenter.fishCard.ariaLabel key. bash scripts/check-locales.sh outputs LOCALES OK with no new WARN lines for experience_hud namespace. pnpm tokens:validate passes.

**Review-Hinweise (vor Bau beheben, falls UNCLEAR):**
- Input plan is truncated mid-sentence at 'From DeepSeaPresenterHud.tsx line 73-80, identi'. Provide complete plan text including full steps array, complete traps array, and full gate/acceptance/dependsOn fields to enable review.

### ig2-rank-fix · Fix rank-label key interpolation in PlayerStatus components · Review: EXECUTABLE
**Branch** `fix/ig2-rank-interpolation-fix` · **Lane** orca-coder · Port 5374
**dependsOn:** ig3-deepsea-playerStatus-keys
**Dateien:** `packages/web/src/features/game/components/player/DeepSeaPlayerStatus.tsx` · `packages/web/src/experiences/pyramid/PyramidPlayerStatus.tsx`

**Schritte:**
1. 1. Read DeepSeaPlayerStatus.tsx line 115–118: current broken pattern is t('rank.{{rank}}', { defaultValue: '{{rank}}. Platz', rank: view.rank }) which treats the key name as literal string containing {{rank}} instead of interpolating at lookup time
2. 2. Change line 115–118 in DeepSeaPlayerStatus.tsx to use template-literal key: const rankLabel = t(`rank.${view.rank}`, { defaultValue: '{{rank}}. Platz', rank: view.rank })
3. 3. Search PyramidPlayerStatus.tsx for identical broken pattern t('rank.{{rank}}' (expected around line 170–173 based on structure similarity)
4. 4. Apply same fix in PyramidPlayerStatus.tsx: change to t(`rank.${view.rank}`, ...)
5. 5. Verify both components fallback correctly when rank > 3 uses the 'other' key entry from rank.json (e.g., '{{rank}}. Platz' for German, '{{rank}}th place' for English)
6. 6. Run pnpm verify and check both components render without runtime errors in dev mode

**Fallen:**
- Template-literal interpolation MUST use backticks (`) not single quotes (affects key lookup)
- defaultValue fallback only triggers if key doesn't exist in locale (keys should now exist from ig3)
- Edge case: if view.rank is NaN/Infinity after clamping, verify clampRank() output is always finite and ≥1

**Gate:** `cd packages/web && CI=true ./node_modules/.bin/vitest run features/game/components/player/__tests__/DeepSeaPlayerStatus.test.ts && CI=true ./node_modules/.bin/vitest run experiences/pyramid/__tests__/PyramidPlayerStatus.test.ts && CI=true ../node_modules/.bin/tsc --noEmit -p packages/web`

**Abnahme:** Deep-Sea standings pill reads correct rank label in DE and EN (1. Platz / 1st place, etc.). Pyramid standings pill reads correct rank label in DE and EN. No console warnings about missing translation keys. Both render without errors in dev mode.


---

## Razzoozle Assets & Scene Quality (Pyramid & Deep-Sea to AAA-Indie) _(aus Assets/Effekte final)_

**Ziel:** Bring Pyramid and Deep-Sea experiences to AAA-Indie visual quality by eliminating void-assets, acquiring depth-enabling backdrops, and wiring them into scene loaders with zero dead assets, zero wasted bandwidth, and AAA-reference atmosphere layer density.

- All void-assets identified and removed from loaders + disk (verified zero re-imports in grep)
- Pyramid and Deep-Sea backdrops acquired (file exists, visual match to scene palette, no blur)
- Backdrops wired to PyramidScene + TrenchScene (layers render at z=0 without visual pop-in)
- LESSONS R18 compliance: every step-anchor verified in repo (file:line, command, error message)
- All WPs completed with Verdict-Schlusszeile (WP-REPORT: DONE|BLOCKED — <1 line>)
- Zero hard-coded hex colors in new code (only token utilities from design system)
- No new npm dependencies introduced
- Reduced-Motion respected (backdrops visible even if animation-reduced)

### asset-void-rm-1 · Remove void-assets: unused Pyramid/Deep-Sea aliases + dead vendor files · Review: UNCLEAR
**Branch** `fix/asset-void-rm-1-cleanup` · **Lane** orchestrator-media · Port 5400
**dependsOn:** — (Owner 2026-08-08: DG1/DG5=LÖSCHEN, DG6=EXPAND — Korallen werden per Dichte-Pass eingebaut, NICHT gelöscht; das Coral-Slim-Teilstück dieses WPs entfällt, dafür neues WP `dscoral-1`: CORAL_SPOTS auf die 10 ungenutzten Texturen erweitern, seeded, Safe-Zones wie dsdet-1)
**Dateien:** `packages/web/src/experiences/pyramid/assets/loadPyramidSceneAssets.ts (remove stone_/clouds_/fauna_ from pickAliasGroup ~L242-250)` · `packages/web/src/experiences/deep-sea/rendering/trenchLayers.ts (verify coral render only uses 3 of 13, document or shrink registry ~L579-583)` · `packages/web/src/assets/experiences/deep-sea/vendor/ (delete fish-flat-sheet.png, ocean-life-sheet.png, shark-pose-sheet.png, shark-variant-sheet.png if DG5=delete)` · `packages/web/src/assets/experiences/pyramid/source/vendor/ (delete maya-pyramids.svg, mayanmask.svg, pyramid-icon.svg if DG5=delete)` · `docs/design/scene-quality-direction.md (append footnote re: void-asset removal rationale)`

**Schritte:**
1. Decision DG1 locked (verify in claude-decisions list --status accepted): pyramid aliases (stone_/clouds_/fauna_). If DELETE: execute step 2; if RESERVE: document in L51-56 comment.
2. Decision DG5 locked (verify in claude-decisions list --status accepted): dead vendor files. If DELETE: git rm packages/web/src/assets/experiences/deep-sea/vendor/fish-flat-sheet.png packages/web/src/assets/experiences/deep-sea/vendor/ocean-life-sheet.png packages/web/src/assets/experiences/deep-sea/vendor/shark-pose-sheet.png packages/web/src/assets/experiences/deep-sea/vendor/shark-variant-sheet.png && git rm packages/web/src/assets/experiences/pyramid/source/vendor/maya-pyramids.svg packages/web/src/assets/experiences/pyramid/source/vendor/mayanmask.svg packages/web/src/assets/experiences/pyramid/source/vendor/pyramid-icon.svg; if KEEP: skip deletions.
3. Decision DG6 locked (verify in claude-decisions list --status accepted): coral density. If SLIM: remove unused aliases from loadDeepSeaSceneAssets.ts; if EXPAND: document plan in BACKLOG.
4. Audit coral rendering (packages/web/src/experiences/deep-sea/rendering/trenchLayers.ts:579-583): CORAL_SPOTS entry count. Confirm only indices 0-2 used in paintCoralFans (line 616-629).
5. Per DG1=DELETE: Edit loadPyramidSceneAssets.ts: remove lines 242-250 (pickAliasGroup calls for stone_, clouds_, fauna_); or per DG1=RESERVE: add comment '// Reserved for future inhabitants layer (DG1 owner decision, locked <date>)'
6. Verify deleted files have zero re-imports: git grep -E '(stone_|clouds_|fauna_)' -- '*.ts' '*.tsx' ':!__tests__' ':!node_modules' | wc -l (should be 0 if DG1=DELETE)
7. Commit with DG decision summary: include in commit body: 'DG1: [DELETE|RESERVE], DG5: [DELETE|KEEP], DG6: [SLIM|EXPAND]. Rationale: scene-quality-direction.md §1, §3. Verified via scene-quality-direction.md footnote (R18 anchor: docs/design/scene-quality-direction.md#1).'

**Fallen:**
- DG1/DG5/DG6 decisions must be ACCEPTED status before editing — partial removal is a regression (void loading still happens elsewhere)
- Grep verification must exclude __tests__ dirs (legitimate frame-test sheets may still be referenced in test stubs)
- If coral aliases shrunk (DG6=slim), must also update loadDeepSeaSceneAssets.ts coral count + CORAL_SPOTS total
- No new code, purely deletion — but any removal must have zero re-imports verified via git grep after commit

**Gate:** `cd packages/web && pnpm install --frozen-lockfile --ignore-scripts && pnpm lint && pnpm type-check && git grep -E '(stone_|clouds_|fauna_)' -- '*.ts' '*.tsx' ':!__tests__' ':!node_modules' 2>/dev/null | wc -l; test $(git grep -E '(stone_|clouds_|fauna_)' -- '*.ts' '*.tsx' ':!__tests__' ':!node_modules' 2>/dev/null | wc -l) -eq 0 || exit 1`

**Abnahme:** Void-asset groups deleted from loader (loadPyramidSceneAssets.ts lines 242-250 removed or commented per DG1). Dead vendor files deleted if DG5=delete (git log --oneline shows rm commands). Coral inventory documented (CORAL_SPOTS = 3 or 13 per DG6, commit message notes the decision). Zero broken imports. All R18 anchors in commit body verified against repo state at commit time.

**Review-Hinweise (vor Bau beheben, falls UNCLEAR):**
- Lock DG1, DG5, DG6 decisions: verify `claude-decisions list | grep -E 'DG[156]'` returns ACCEPTED status for each. If any is PROPOSED/missing, escalate to owner and mark WP BLOCKED until approved.
- Fix gate grep syntax: replace `git grep -i 'stone_|clouds_|fauna_'` with `git grep -E '(stone_|clouds_|fauna_)' -- '*.ts' '*.tsx' ':!__tests__' ':!node_modules'`
- Replace conditional step logic ('if answer=...') with deterministic execution keyed to locked DG decisions. Example: 'Per DG1 decision (already ACCEPTED), execute: if DELETE then sed -i '/pickAliasGroup.*stone_/d' ... else add comment'
- Specify commit message encoding format: 'Commit body must include: DG1: [DELETE|RESERVE], DG5: [DELETE|KEEP], DG6: [SLIM|EXPAND] with rationale from scene-quality-direction.md §1, §3 and locked decision ID.'
- Clarify R18 anchoring process: specify how decision results are encoded in commit message per project's R18/LESSONS standard (e.g., 'R18: DG1-delete verified, stone_* aliases removed from loadPyramidSceneAssets.ts:242-250').

### img-pyr-backdrop-1 · Acquire Pyramid backdrop image (1920×1440, optional 4K for DPR>1) · Review: UNCLEAR
**Branch** `asset/img-pyr-backdrop-1-acquire` · **Lane** orchestrator-media · Port 5401
**dependsOn:** — (Owner 2026-08-08: via @grok-imagine — 2×-DPR-Variante der Pyramide; Vecteezy-Zweig entfällt, keine Lizenzfrage)
**Dateien:** `packages/web/src/assets/experiences/pyramid/optimized/pyramid-backdrop.png (NEW, 1920×1440, sRGB, PNG)` · `packages/web/src/experiences/pyramid/assets/pyramid-backdrop-source.md (NEW, license + acquisition method)`

**Schritte:**
1. Decision DG2 locked (verify in claude-decisions list --status accepted): backdrop acquisition method. Priority: (1) Vecteezy if DG2=yes (search 'mayan temple pyramid dusk flat cartoon', commercial-use license required); (2) fallback @image-zturbo via ComfyUI (2s/image, 0 cost); (3) fallback @grok-imagine for cloud quality.
2. Decision DG4 locked (verify in claude-decisions list --status accepted): licensing & attribution. If Vecteezy: verify 'Commercial use: Yes' or 'CC0' license badge before download; if cloud method: verify usage rights for 1024²/720p-6s output.
3. Acquisition: Execute per DG2 decision. Document method used (Vecteezy search-term, seed/variant if AI, date downloaded) in pyramid-backdrop-source.md.
4. QA palette-match validation: install imagemagick if missing. Run: identify -verbose packages/web/src/assets/experiences/pyramid/optimized/pyramid-backdrop.png | grep -A 20 Histogram. Verify ≥85% of non-transparent pixels cluster in L* ranges [45±5, 52±5, 68±5] per scene-quality-direction.md §3 palette. If <85%, reject and re-run acquisition with different seed/variant.
5. QA tiling seam test (if cloud method at 1024²): Create 2×2 tile mockup in GIMP/ImageMagick. Visual inspection: no color/brightness discontinuities at tile boundaries. If seams visible, escalate to @image-upscale-z or re-acquire.
6. QA size & format check: file stat shows 1920×1440, PNG, sRGB color space (not grayscale), alpha channel optional. Max file size 5MB uncompressed.
7. Document in pyramid-backdrop-source.md: timestamp, acquisition method (source URL or seed if AI), license type (screenshot or URL proof), palette validation result (histogram distribution), QA gate result (pass/fail).

**Fallen:**
- DG2 decision undefined or PROPOSED (not ACCEPTED) → WP BLOCKED. Escalate to owner and lock decision first.
- Vecteezy: v2-Download needs Account-ID in URL path (/v2/$AID/resources/<rid>/download); key + AID in /root/.vecteezy-{key,account-id} per reference_vecteezy_api.md.
- Cloud method (grok-imagine): files land in ~/.grok/sessions/ with mtime marker; subagent copies to /nvmetank1/AI/grok-imagine/output/. Never trust grok stdout, verify file exists.
- Seams: if tiling required and seams visible, 1024² is unshippable. Escalate to @image-upscale-z (4K capable, ControlNet-based) or different source.
- Palette mismatch: if histogram shows >15% out-of-range, backdrop is jarring. Owner-review before shipping.

**Gate:** `test -f packages/web/src/assets/experiences/pyramid/optimized/pyramid-backdrop.png && identify -q packages/web/src/assets/experiences/pyramid/optimized/pyramid-backdrop.png | grep -E '1920x1440' && file packages/web/src/assets/experiences/pyramid/optimized/pyramid-backdrop.png | grep -i PNG`

**Abnahme:** Pyramid backdrop file exists at packages/web/src/assets/experiences/pyramid/optimized/pyramid-backdrop.png (1920×1440, PNG, sRGB). pyramid-backdrop-source.md documents acquisition method, license type, and QA validation (palette histogram ≥85% in target range, no visible tiling seams if applicable). License proof attached (screenshot or URL). File size reasonable (<5MB). All R18 anchors (Vecteezy API recipe reference_vecteezy_api.md, grok-imagine subagent process) verified in memory docs.

**Review-Hinweise (vor Bau beheben, falls UNCLEAR):**
- Lock DG2, DG4 decisions: verify both are ACCEPTED in `claude-decisions list`. If not, escalate and mark WP BLOCKED.
- Specify acquisition method priority order and fallback logic: 'Attempt in order: (1) Vecteezy if DG2=yes (search 'mayan temple pyramid dusk flat cartoon', commercial-use license required); (2) if unavailable, fallback to @image-zturbo via ComfyUI; (3) if quota exhausted, fallback to @grok-imagine. Document which method was used in pyramid-backdrop-source.md.'
- Formalize QA palette-match tooling and criteria: 'Install imagemagick. Run: identify -verbose pyramid-backdrop.png | grep -A 20 Histogram. Verify that ≥85% of non-transparent pixels cluster in L* ranges [45±5, 52±5, 68±5] per scene-quality-direction.md §3 palette. If <85%, reject and re-run acquisition with different seed/variant. Document histogram distribution in QA gate output.'
- Add follow-on WP for scene integration: 'Create separate WP "img-pyr-backdrop-2-integrate" to wire pyramid-backdrop.png into pyramid scene renderer (pyramidLayers.ts, load as background layer at Z=-100, behind all foreground elements). Depend on img-pyr-backdrop-1 completion. This WP is SEPARATE and must be assigned to a different worker/wave.'
- Add license fork handling to QA steps: 'For Vecteezy: filter search results for "Commercial use: Yes" or "CC0" license badge before download. If only non-commercial licenses available, reject item and continue searching. Document license type and proof (screenshot or license URL) in pyramid-backdrop-source.md.'
- Formalize tiling seam test in acceptance criteria (not just trap): 'If acquired via cloud method at 1024² resolution: acceptance includes 2×2 tiling test in harness and visual inspection confirming seams are invisible (no color/brightness discontinuities at tile boundaries). If seams visible, escalate to @image-upscale-z for re-upscale to 1920×1440 with continuity preservation.'
- Clarify Vecteezy asset filename format: 'Vecteezy API returns item ID (e.g., 211685 for maya-pyramids). Downloaded files should be renamed to match vendor directory convention (e.g., source/vendor/structure/211685_maya-pyramids.svg) and verified for zero re-imports before acceptance via `git grep 211685 -- '*.ts' '*.tsx' ':!__tests__'`.' 

### img-pyr-backdrop-2 · Wire Pyramid backdrop into scene renderer (Z=-100 background layer) · Review: —
**Branch** `feat/img-pyr-backdrop-2-integrate` · **Lane** minimax-code · Port 5402
**dependsOn:** img-pyr-backdrop-1
**Dateien:** `packages/web/src/experiences/pyramid/rendering/pyramidLayers.ts (add backdrop sprite, render at Z=-100)` · `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts (load backdrop texture, attach to scene)`

**Schritte:**
1. Read pyramidLayers.ts line 1-80 (layer structure contract). Verify PYRAMID_LAYER_LABELS immutable. Backdrop must render at Z=-100, behind all foreground elements (PYRAMID layer 0 = ground, backdrop -100 = further back).
2. PyramidScene.ts: After loadPyramidSceneAssets() call (line ~142), check if sceneAssets.layers.sceneBackdrop exists. If undefined, skip backdrop rendering (graceful fallback).
3. pyramidLayers.ts: In createPyramidLayers() (line ~200-300), after creating all foreground layers, add new Pixi.Sprite from sceneAssets.layers.sceneBackdrop. Set sprite.zIndex = -100, sprite.position.set(0, 0), add to layerContainer.
4. Test integration: pnpm run dev:web, navigate to pyramid-preview-main.html, verify backdrop visible behind climbers and glyphs. No z-order pop-in (backdrop must fade-in with scene, not appear suddenly).
5. Reduced-Motion check: backdrop is static image, no animation. Verify it renders identically in prefers-reduced-motion:reduce mode (no visual change expected, backdrop is visual-only).
6. git diff review: ensure only loadPyramidSceneAssets sprite usage added, no new packages/files, no breaking layer-order changes.

**Fallen:**
- Z-index must be negative (-100) to stay behind all other layers (PYRAMID layer 0 is minimum foreground Z)
- If sceneAssets.layers.sceneBackdrop undefined (missing from img-pyr-backdrop-1 asset), graceful skip — don't error
- Backdrop sprite dimensions: 1920×1440 may need letterboxing for mobile (375×667). Handle via CSS transform or procedural scaling — check scene-quality-direction.md §8.1 breakpoint rules (375/600/920px).
- Layer-order frozen (section-quality-direction.md §11). Adding backdrop must NOT change existing PYRAMID_LAYER_LABELS or reorder. Backdrop is insertion into existing layer-system, not new layer type.

**Gate:** `cd packages/web && pnpm run type-check -- src/experiences/pyramid/rendering/pyramidLayers.ts src/experiences/pyramid/rendering/PyramidScene.ts && pnpm run vitest -- 'pyramidLayers' --run && pnpm run vitest -- 'PyramidScene' --run`

**Abnahme:** Pyramid-preview-main.html: backdrop visible at Z=-100 behind climbers and glyphs (verified via Inspector: backdrop sprite.zIndex=-100). No rendering error if backdrop missing (graceful fallback). Type-check clean. Vitest suite for PyramidScene/pyramidLayers all pass. All R18 anchors (PYRAMID_LAYER_LABELS line numbers, layer-order contract from scene-quality-direction.md §11) verified in commit message.

### img-deepsea-backdrop-1 · Acquire Deep-Sea backdrop image (1920×1440, underwater theme) · Review: —
**Branch** `asset/img-deepsea-backdrop-1-acquire` · **Lane** orchestrator-media · Port 5403
**dependsOn:** — (Owner 2026-08-08: via @grok-imagine, Trench-Backdrop; Stil-Prompt aus DeepSeaPalette ableiten)
**Dateien:** `packages/web/src/assets/experiences/deep-sea/optimized/deep-sea-backdrop.png (NEW, 1920×1440, sRGB, PNG)` · `packages/web/src/experiences/deep-sea/assets/deep-sea-backdrop-source.md (NEW, license + acquisition method)`

**Schritte:**
1. Decision DG3 locked (verify in claude-decisions list --status accepted): Deep-Sea backdrop theme. Options: (1) Trench/abyss (dark blue/purple, pressure-visual); (2) pelagic zone (lighter blue, open water). Acquisition method same as pyramid (Vecteezy → @image-zturbo → @grok-imagine).
2. Acquisition: Execute per DG3 decision theme. Search term for Vecteezy: 'deep ocean trench abyssal dark underwater' (if abyss) or 'pelagic open ocean blue water' (if open). Document method + search-term in deep-sea-backdrop-source.md.
3. QA palette-match validation: extract color distribution of existing Deep-Sea scene (coral, plankton, fish colors). Target backdrop palette must complement (not conflict). Run: identify -verbose packages/web/src/assets/experiences/deep-sea/optimized/deep-sea-backdrop.png | grep Histogram. Verify dominant color range does not clash with active character colors (fish, players).
4. QA luminosity check: Backdrop must be darker than or equal to median fish-sprite luminosity to ensure fish remain visually prominent (depth effect). Measure via imagemagick luminosity histogram.
5. QA tiling seam test (if cloud method): same as pyramid WP. If seams visible, re-acquire or escalate.
6. Document in deep-sea-backdrop-source.md: timestamp, acquisition method, theme selected (abyss/pelagic per DG3), license proof, palette validation + luminosity check result.

**Fallen:**
- DG3 decision undefined → WP BLOCKED. Lock with owner first.
- Deep-Sea is unique: plankton, fish, kelp, light-rays are semi-transparent overlays. Backdrop must not be too bright or character visibility suffers. Luminosity test is critical.
- Abyss theme (DG3=dark) may risk player readability on small screens. Mobile QA at 375px breakpoint with backdrop + characters all visible.

**Gate:** `test -f packages/web/src/assets/experiences/deep-sea/optimized/deep-sea-backdrop.png && identify -q packages/web/src/assets/experiences/deep-sea/optimized/deep-sea-backdrop.png | grep -E '1920x1440' && file packages/web/src/assets/experiences/deep-sea/optimized/deep-sea-backdrop.png | grep -i PNG`

**Abnahme:** Deep-Sea backdrop file exists (1920×1440, PNG, sRGB). deep-sea-backdrop-source.md documents theme (abyss/pelagic), acquisition method, license, palette validation (dominant color range), and luminosity check (backdrop darker-or-equal to fish sprites). License proof attached. All R18 anchors verified.

### img-deepsea-backdrop-2 · Wire Deep-Sea backdrop into scene renderer (Z=-100 background layer) · Review: —
**Branch** `feat/img-deepsea-backdrop-2-integrate` · **Lane** minimax-code · Port 5404
**dependsOn:** img-deepsea-backdrop-1
**Dateien:** `packages/web/src/experiences/deep-sea/rendering/trenchLayers.ts (add backdrop sprite, render at Z=-100)` · `packages/web/src/experiences/deep-sea/rendering/TrenchScene.ts (load backdrop texture, attach to scene)`

**Schritte:**
1. Read trenchLayers.ts line 1-80 (layer structure, verify TRENCH_LAYER_LABELS immutable). Backdrop renders at Z=-100, behind all foreground fish/kelp/plankton.
2. TrenchScene.ts: After loadDeepSeaSceneAssets() call (line ~130), check if sceneAssets.layers.sceneBackdrop exists. If undefined, skip backdrop rendering.
3. trenchLayers.ts: In createTrenchLayers() (line ~180-250), after creating all foreground layers, add Pixi.Sprite from sceneAssets.layers.sceneBackdrop. Set sprite.zIndex=-100, sprite.position.set(0, 0).
4. Test integration: pnpm run dev:web, navigate to deep-sea-preview-main.html, verify backdrop visible behind fish and all particle effects. No pop-in.
5. Reduced-Motion check: backdrop static, no animation. Verify identical render in prefers-reduced-motion:reduce.
6. git diff: only loadDeepSeaSceneAssets sprite usage added, no breaking layer changes.

**Fallen:**
- Z=-100 must be negative to stay behind all foreground layers
- If sceneAssets.layers.sceneBackdrop undefined, graceful skip
- Mobile viewport: 375×667 vs 1920×1440 may require letterbox or fit-to-screen. Reference scene-quality-direction.md §8.1 breakpoint handling.

**Gate:** `cd packages/web && pnpm run type-check -- src/experiences/deep-sea/rendering/trenchLayers.ts src/experiences/deep-sea/rendering/TrenchScene.ts && pnpm run vitest -- 'trenchLayers' --run && pnpm run vitest -- 'TrenchScene' --run`

**Abnahme:** Deep-Sea-preview-main.html: backdrop visible at Z=-100 behind all foreground elements (verified via Inspector). No error if missing (graceful fallback). Type-check clean. Vitest suite passes. All R18 anchors verified.


---

## Razzoozle Effects & Dramaturgie _(aus Assets/Effekte final)_

**Ziel:** Identify and plan 4–8 small effect WPs to fill documented gaps in Pyramide, Tiefsea, and FLB scenes, following §8.1 constraint (reuse existing pools, no new systems), and answer Owner's 7 architectural questions. All anchors verified against R18 codebase state.

- Comprehensive inventory of all effect systems + wiring status across three scenes complete
- All 7 Owner questions answered with clear recommendations (WP, defer to other lane, or keep-as-is)
- 4 concrete WPs drafted with full acceptance criteria, anchors, traps, and dependsOn (verified R18)
- 3 questions scoped OUT OF SCOPE (W1-Endgame, W1b-Audio, future-post-W1)
- Plan acknowledges dead code (trenchBubbles.ts, unwired EventBanner Pixi) without scope-creep
- All step anchors (Datei:Zeile, Konstanten, Methoden) verified against repo — fbef-2 corrected from findings
- Reduced-Motion handling confirmed for all planned effects (pattern: !reducedMotion guards + snap-to-end under reduced motion)

### dsef-1 · Wire Tiefsea overtaking (rank-down) bubble burst via existing trenchBubbles API · Review: EXECUTABLE
**Branch** `feat/dsef-1-tiefsea-overtaking-bubble` · **Lane** minimax-code · Port 5405
**dependsOn:** dsslot-rev-1
**Dateien:** `packages/web/src/experiences/deep-sea/rendering/atmosphere/TrenchBubbleController.ts` · `packages/web/src/experiences/deep-sea/rendering/atmosphere/TrenchAtmosphereController.ts` · `packages/web/src/experiences/deep-sea/rendering/TrenchScene.ts`

**Schritte:**
1. Read TrenchBubbleController.ts:100–118 (createBubbleBurster function): internal burster teleports 3 random bubbles to (x,y) and sets burstT=BUBBLE_BURST_DURATION_MS (~500ms), causing 2.2× speed boost in updateBubbles at line 90
2. Verify burster is NOT exposed in controller return object (lines 120–162); add public burst(x: number, y: number): void method that wraps internal burster, guarding with !destroyed
3. Read TrenchAtmosphereController.ts:82–88 (createBubbleController call); currently bubbles controller is NOT exposed in public return object (lines 116–164). Add public burst(x,y) method that delegates to bubbles.burst(x,y), guarding with !destroyed
4. Verify TrenchScene.ts:318–320 empty if-block at rank-down flank: if (!reducedMotion && player.rank < slot.lastRank) { } — replace with atmosphere.burst(targetX, slot.laneY)
5. Confirm BUBBLE_BURST_DURATION_MS (~500ms) from trench-atmosphere.constants.ts:24 and BUBBLE_SEED consistency between base pool (line 56) and burster seed (line 105, seed + BUBBLE_SEED + 1000)
6. Reduced-motion guard at TrenchScene:319 already gates !reducedMotion, so bubbles only burst under normal motion (correct pattern)
7. Write test spy in TrenchScene.test.ts or new TrenchAtmosphere.test.ts to verify atmosphere.burst(targetX, slot.laneY) is called during rank-down flank and NOT called when reducedMotion=true
8. Run: pnpm verify && bash rust/gate.sh GO && pnpm tokens:validate

**Fallen:**
- BubbleController.destroy() must clean up internal burster's Graphics; don't expose raw burster, only burst() facade
- Layer depth: bubbles render in layers.bubbles (TRENCH_LAYER_LABELS); confirm they don't overlap HUD, fish names, or player-fish layer (layers.ordered at TrenchScene:159–161)
- Seed offset consistency: burster seed = base_seed + BUBBLE_SEED + 1000; if this differs from updateBubbles' expectations, burst timing will feel off-phase
- Double-dispatch risk: only TrenchAtmosphereController should own burster, not both atmosphere + scene; keep bubble burst behind atmosphere.burst() facade

**Gate:** `pnpm verify green + bash rust/gate.sh GO + pnpm tokens:validate (no hardcoded hex, no arbitrary classes)`

**Abnahme:** Visual proof (screenshot/video) from deep-sea-preview.html shows 3–4 ambient bubbles teleported to rank-up fish position, rising with 2.2× speedup over 500ms, then fading back into ambient pool. Reduced-motion variant: bubbles visible but stationary (no rise, opacity-only fade if any). Test coverage: spy on atmosphere.burst() verifies call during rank-down flank, NOT called under reducedMotion=true.

### fbef-2 · Add transient sky-tint pulse on season-flank transition (garden dramaturgy accent) — REVISED · Review: UNCLEAR
**Branch** `feat/fbef-2-flb-season-transition` · **Lane** minimax-code · Port 5406
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/flower-battle/rendering/gardenLayers.ts` · `packages/web/src/experiences/flower-battle/rendering/GardenScene.ts`

**Schritte:**
1. FINDING CORRECTION: setSkyFinaleNight is in gardenLayers.ts:517 (NOT GardenParticleController). Read gardenLayers.ts:517–540 to understand sky layer manipulation pattern (pure visibility toggle, no color tinting)
2. Design season-to-color approach: ASSUME Option A (alpha pulse only). Keep palette.sky, pulse opacity 100% → 85% → 100% over 600ms during season transition (no new palette tokens). Alternative: if palette.skyAutumn etc. exist, check gardenPalette.ts for season-specific tokens
3. Read gardenLayers.ts:226–425 (buildSkyLayer function): sky-sprite is full-bleed Sprite (line 233) or Graphics fallback (line 397). For alpha pulse, modify sky-sprite container alpha directly
4. Locate season-transition guard in GardenScene.ts (~line 1076, search for setSkyFinaleNight or season logic); identify exact flank where newSeason !== oldSeason
5. Add helper function setSkyTintPulse(skyLayer, durationMs=600): (tFraction) => void to gardenLayers.ts OR inline logic directly in GardenScene season-flank handler. Example: alpha = 1.0 - 0.15 * sin(tFraction * π) at tFraction ∈ [0, 1]
6. Wire flank in GardenScene: when newSeason !== oldSeason && !reducedMotion, call pulse function with ramp 0 → 1 over 600ms via per-frame update loop tFraction = elapsedMs / 600
7. Reduced-motion handling: if reducedMotion=true, snap sky alpha directly to 1.0, skip 600ms ramp (pattern: TrenchScene:319 guard !reducedMotion)
8. Test coverage: GardenScene.test.ts spy verifies setSkyTintPulse called during season flank, alpha pulsed 0 → 1 over 600ms, alpha stays 1.0 under reducedMotion=true
9. Run: pnpm verify && bash rust/gate.sh GO && pnpm tokens:validate

**Fallen:**
- Sky-sprite label consistency: procedural path uses 'cloud-fallback' (line 397); handle both label variants or rely on Sprite-only (tests pass, so Sprite variant is safe)
- Alpha inheritance: sky layer has no alpha set by default (stays 1.0); modifying child sprite alpha is safe, but confirm no parent container's alpha override elsewhere
- Pulse math verification: sin(t*π) ∈ [0, 1, 0]; alpha = 1.0 - 0.15*sin(...) reaches min 0.85 at t=0.5. Take screenshot at 50% pulse point to verify 15% darkening reads as 'subtle' (visual validation required)

**Gate:** `pnpm verify green + bash rust/gate.sh GO + pnpm tokens:validate`

**Abnahme:** Visual proof from flower-battle-preview.html or game session showing sky alpha pulsing smoothly when season transition fires. Screenshot captures pulse at 50% (darkest, ~15% intensity reduction). Reduced-motion variant: screenshot shows sky at full opacity (no pulse) when prefers-reduced-motion enabled. Test coverage: GardenScene.test.ts verifies setSkyTintPulse called during season flank with ramp 0 → 1 over 600ms.

**Review-Hinweise (vor Bau beheben, falls UNCLEAR):**
- Fix step 3: The pattern reference is WRONG. The WP says 'Read GardenParticleController.ts top-level to understand setSkyFinaleNight pattern' — setSkyFinaleNight is actually in gardenLayers.ts:52-67, not GardenParticleController. GardenParticleController has setNightMode() for motes/fireflies, which is a different concern. Correct the step to read gardenLayers.ts setSkyFinaleNight or reference the actual pattern location.
- Fix step 4: Clarify scope — the WP asks to 'Add flank-guard in GardenScene.ts' which is correct, but then says 'Implement setSkyTintPulse(season: Season, durationMs: number): void in GardenParticleController' which is WRONG. Sky manipulation happens in gardenLayers.ts (via setSkyFinaleNight), not in GardenParticleController. Either: (a) add a helper function setSkyTintPulse() to gardenLayers.ts and call it from GardenScene, OR (b) handle the tint inline in GardenScene like setSkyFinaleNight is handled at line 1076.
- Fix step 4: Clarify season-to-color mapping. The WP doesn't specify what the sky color should be per season. The palette (gardenPalette.ts) has palette.sky (day) and palette.skyNight (finale), but no season-specific variants. Either: (a) add season-specific token names like '--flower-battle-sky-autumn', '--flower-battle-sky-summer', etc., OR (b) specify that the tint should use the existing palette.sky and apply an alpha pulse overlay instead of a color change.
- Fix acceptance criteria: The WP says 'screenshot must show a subtle sky-tint pulse (600ms sinus fade-in/fade-out, intensity ≤15%)' but doesn't complete the sentence and doesn't specify: which direction (what is the 'from' and 'to' color), is it an alpha pulse or a hue shift, and what visual target should the worker aim for. Define the exact effect: e.g., 'alpha pulse from 100% to 85% over 600ms' or 'color shift from day-sky to season-sky and back'.

### pyrconf-1 · Wire confetti cascade on final-countdown entry flank (Pyramide dramaturgy accent) (umbenannt von pyratm-2 — Namenskollision mit laufender Lane) · Review: —
**Branch** `feat/pyrconf-1-confetti-cascade` · **Lane** minimax-code · Port 5407
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/pyramid/rendering/PyramidScene.ts` · `packages/web/src/experiences/pyramid/rendering/atmosphere/PyramidAtmosphereController.ts`

**Schritte:**
1. Search PyramidScene.ts for 'countdown' or 'finale' phase guards; identify exact line(s) where final-countdown phase is detected as state-change flank (pattern: TrenchScene dsfin-1 at lines 236–237: isGameCompleteEdge = snapshot.phase === GAME_COMPLETE_PHASE && lastPhase !== GAME_COMPLETE_PHASE)
2. Determine if confetti pool already exists: check PyramidAtmosphereController for pool definition (search createConfetti*, createCelebration*). If exists, expose public burst(x,y) or cascade(x,y) method; if not, scaffold new pool following deepsea-celebration-effect.ts pattern (seeded 20–30 particles, rise+fade over 800ms)
3. If pool is new: create PyramidConfettiController.ts parallel to TrenchBubbleController.ts, with burst(x,y) entry point and internal particle lifecycle (baseX, burstT, alpha fade)
4. Wire flank in PyramidScene.updateSnapshot: at isCountdownStartedEdge detection, call atmosphere.cascade(centerX, centerY) guarding with !reducedMotion (pattern: TrenchScene:326–330 celebration burst)
5. Verify Pyramid layer depth: confetti should mount to layer-ambient or layer-weather (confirm against pyramid layer constants, NOT buried under score HUD or player visuals)
6. Reduced-motion handling: under reducedMotion=true, cascade() is not called (no particles spawn); if particles are already visible, they remain static (no rise/fade animation)
7. Test coverage: PyramidScene.test.ts spy verifies atmosphere.cascade(centerX, centerY) called at countdown-started flank, NOT called when reducedMotion=true
8. Run: pnpm verify && bash rust/gate.sh GO

**Fallen:**
- Pyramid layer z-order differs from Deep-Sea; confirm confetti layer doesn't obscure score displays or player status overlays
- Confetti particle positioning: if player count/score layout changes mid-cascade, verify burst position tracking (e.g., if centerX is derived from a dynamic layout, re-sample on each update or cache at flank time)
- Pool exhaustion: with 30+ particles bursting, confirm pool size ≥ 50 to avoid particle reuse mid-animation (each burst claims 3–4 particles, 600ms decay; if second burst fires too soon, particles may re-use before visual fade completes)

**Gate:** `pnpm verify green + bash rust/gate.sh GO`

**Abnahme:** Screenshot showing 20+ confetti particles bursting from center or winner position on countdown-started flank, rising over 800ms, fading out smoothly. Reduced-motion variant: particles visible but static or opacity-only fade. Test coverage: spy on atmosphere.cascade() verifies call at countdown-started flank, not called under reducedMotion=true.

### dsslot-rev-1 · Deep-Sea fishSlot.ts: finalize reaction stability & document traps (umbenannt von dspol-7 — Namenskollision mit laufender Lane) · Review: —
**Branch** `feat/dsslot-rev-1-fishslot-stability` · **Lane** minimax-code · Port 5408
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/deep-sea/rendering/fishSlot.ts`

**Schritte:**
1. Review fishSlot.ts entire span (~700 lines, currently 28–200+ shown); confirm FishReactionController lifecycle: init (lines 77–98) → update() each frame (144–169) → isSettled() queries (check if method exists) work correctly
2. Verify ensemble parts (tail, fins, aura, Graphics) lifecycle mirrors slot destruction: when slot.root.destroy() called, no orphaned Graphics remain in parent layers (pattern: TrenchScene:243–244 removeChild + destroy)
3. Confirm all edge-triggered reaction methods properly guard !reducedMotion and reset timing counters: boost (104–111) sets glideActive = !reducedMotion; shake (125–130) sets shakeActive = !reducedMotion; bumpLabel (133–136) sets bumpActive = !reducedMotion; pulseAura (139–142) sets pulseActive = !reducedMotion. All follow same pattern.
4. Document traps as inline JSDoc comments: (1) Sprite-hydration: when vendor sprite provided, procedural body skipped (no double-draw). (2) Aura layer is layer-particles (safe z-depth, never buried). (3) LABEL_VISIBILITY_RANK_THRESHOLD = 12 (line 68) is fixed, no dynamic hiding. (4) Ensemble WeakMap (private parts) prevents test introspection — tests must spy on reaction API, not internal Graphics.
5. Confirm all public exports are intentional: FishReactionController exported for test spies (line 46); FishSlot shape stable (only .root, .aura, .nameLabel, .reaction, .laneY exposed to TrenchScene)
6. Run all Deep-Sea tests: bash rust/gate.sh GO (TrenchScene.test.ts + fishSlot.test.ts must both pass); verify no console errors during deep-sea-preview.html playthrough with 30+ players, multiple rank changes, correct/incorrect answer cycling
7. Update or create inline documentation block at top of FishReactionController class (lines 77–78) explaining the timing model, reduced-motion semantics, and test-spy expectations

**Fallen:**
- Ensemble WeakMap encapsulation: internal tail/fins Graphics are stored in private WeakMap keyed by FishSlot; tests cannot directly spy on tail rotation or fin alpha. All introspection must go through FishReactionController public API (boost, shake, pulseAura)
- FishSlot index-reuse pattern: slots are mutated in-place (TrenchScene:276–323 updateSnapshot); confirm all reaction fields are reset on slot reuse, not left in residual state from previous player
- Reduced-motion edge case: if reducedMotion changes mid-game (user toggling system preference), any active FX snaps immediately to endpoint. Verify this doesn't cause jarring visual pop (likely acceptable, but test on device)

**Gate:** `bash rust/gate.sh GO (all Deep-Sea + fishSlot tests pass, zero console errors during playthrough)`

**Abnahme:** All TrenchScene + fishSlot integration tests pass with full spy coverage of edge-triggered reactions. No console errors or warnings during deep-sea-preview.html playthrough (30+ players, multiple rank changes). JSDoc documentation block added to FishReactionController explaining timing model and test expectations.


---

## Neue Owner-Fragen aus diesen Läufen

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
