# Experience-Kit Migration Map — Wave 3 Sequence

**Status:** Planning (WP-906)  
**Reference Audit:** WP-904 (`docs/audit/experience-kit-animation-inventory.md`, 2026-07-30, 143 entries)  
**Reference Architecture:** WP-905 (ADR-012 `docs/adr/012-experience-kit-boundaries.md`)  
**Target Deliverable:** Consolidated experience-kit layer with shared animation/audio/haptics across game, manager, and console surfaces  

---

## Overview

Wave 3 consolidates the Experience-Kit across five functional categories:

1. **Hintergrund/Lobby** — Background + Lobby experience layer
2. **Podium** — Podium/Results celebration experience
3. **Awards** — Achievement unlock + visual award experience
4. **Achievements** — Achievement badge system + medal tier display
5. **Confetti/Audio/Haptik** — Central celebration service + audio/haptics orchestration

Each category aggregates multiple wave-3 work packages (WP-KIT-04 through WP-KIT-18) with clear ownership, lifecycle constraints (per ADR-012 §4), and regression test coverage.

---

## Category 1: Hintergrund/Lobby

**Scope:** Background + Lobby visual experience layer for game entry and waiting states.

**Current State (per WP-904 audit):**

| Component | File | Type | Animation | Reduced Motion | Decision |
|-----------|------|------|-----------|---|---|
| `Background.tsx` | [Background.tsx](../../packages/web/src/components/Background.tsx) | Global | Static branding and layout | N/A | REUSE_AS_IS |
| Scene selection | [scene.ts](../../packages/web/src/features/theme/scene.ts) | Global | Theme surface by game state and route | N/A | REUSE_AS_IS |
| Lobby avatar bob | `index.css:424` | CSS @keyframes | `lobby-bob` animation (2-3s loop) | ✓ @media guard line 424 | REUSE_AS_IS |
| `GameWrapper.tsx` | `packages/web/src/features/game/components/GameWrapper.tsx` | Page | Fade transition with wait mode | via useReducedMotion() | REUSE_AS_IS |

**Shared Infrastructure Reference:**

- `packages/web/src/experiences/_core/atmosphere/` — particle pool, wind simulation, noop fallback
- `packages/web/src/experiences/shared/stage/ExperienceViewport.tsx` — viewport sizing, safe area boundaries
- `packages/web/src/experiences/shared/stage/ExperienceLayer.tsx` — layer composition + z-index management
- `packages/common/src/theme-tokens.ts` — surface and primary colour tokens

**Wave-3 Work Packages:**

| WP-ID | Title | Component | Changes | Dependencies |
|-------|-------|-----------|---------|---|
| **WP-KIT-04** | Consolidate Background.tsx animation detection | Background.tsx | Verify gradient/particle animation state; extract static CSS to shared constants | None |
| **WP-KIT-05** | Lobby bob presets migration | index.css + lobby components | Move `lobby-bob` @keyframes to `common/animation/presets.ts`; replace inline CSS with preset imports | WP-KIT-04 |
| **WP-KIT-06** | Viewport + safe-area lifecycle compliance | ExperienceViewport.tsx | Add mount-on-visibility pattern; verify unmount cleanup for particle pools | WP-KIT-04 |

**Regression Test Plan:**

1. **Visibility Test** — Background renders only when parent GameWrapper is visible; no animation loop runs in hidden state.
   - **Probe:** `diag-lobby-render.mjs` checks `canvas.hidden` after 500ms
   - **Gate:** E2E via `answer-flow.e2e.ts` StartScreen state
   
2. **Reduced-Motion Compliance** — Lobby bob animation disabled when `prefers-reduced-motion: reduce`.
   - **Probe:** `@media (prefers-reduced-motion)` guard verified; animation-name set to none
   - **Gate:** CSS validator `pnpm tokens:validate`
   
3. **Z-Index Safety** — Background never overlaps toolbar (z-10) or game content (z-30).
   - **Probe:** `grep -n "z-" index.css | grep -E "background|lobby"` returns z-index ≤ z-5
   - **Gate:** Design token audit `pnpm tokens:ai-audit`
   
4. **Memory Leak Check** — Particle pool cleanup on GameWrapper unmount (e.g., return to lobby).
   - **Probe:** `diag-memory-growth.mjs` monitors heap delta after game exit
   - **Gate:** Long-session smoke test (30 min looped gameplay)

---

## Category 2: Podium

**Scope:** Podium reveal + results celebration experience (countdown, fanfare, leaderboard animations).

**Current State (per WP-904 audit):**

| Component | File | Type | Animation | Audio | Haptics | Decision |
|-----------|------|------|-----------|-------|---------|---|
| `Podium.tsx` (top-3 reveal) | `packages/web/src/features/game/components/Podium.tsx:25-40` | Results reveal | motion.div cascade + AnimatePresence | 4× useSound (three/second/roll/first countdown sounds) | hapticWin/hapticSuccess on medal reveal | REUSE_AS_IS |
| `SharePage.tsx` (results share) | `packages/web/src/features/game/components/SharePage.tsx:22` | Share overlay | Lazy react-confetti import | None | None | REUSE_AS_IS |
| `CircularTimer.tsx` (countdown ring) | `packages/web/src/features/game/components/CircularTimer.tsx` | Timer animation | CSS stroke transition (snap on reduced-motion) | countdown sounds via game clock | None | REUSE_AS_IS |
| `Leaderboard.tsx` (final ranks) | `packages/web/src/features/manager/components/results/Leaderboard.tsx` | Rank reveal | motion.div list stagger + useReducedMotion() | None (manager surface) | None | REUSE_AS_IS |

**Shared Infrastructure Reference:**

- `packages/web/src/common/animation/presets.ts` (planned, WP-905) — reveal, stagger, spring configs
- `packages/web/src/common/audio/sfx.ts` — SOUND_SLOTS mapping (three, second, roll, first countdown sounds)
- `packages/web/src/common/audio/haptics.ts` — hapticWin/hapticSuccess patterns
- `packages/web/src/experiences/shared/celebration/CelebrationLayer.tsx` — celebration service boundary

**Wave-3 Work Packages:**

| WP-ID | Title | Component | Changes | Dependencies |
|-------|-------|-----------|---------|---|
| **WP-KIT-07** | Podium countdown sequence consolidation | Podium.tsx | Extract countdown animation + audio sequence into shared preset; verify haptic unlock on iOS | WP-905 (boundaries) |
| **WP-KIT-08** | Leaderboard list-motion migration | Leaderboard.tsx + manager animations | Move listContainerMotion()/listItemMotion() from manager/listMotion.ts to common/animation/presets.ts; update all call sites | WP-KIT-05 |
| **WP-KIT-09** | CircularTimer lifecycle + unmount cleanup | CircularTimer.tsx | Add useEffect cleanup for CSS transition state; verify stop() called on Podium exit | WP-KIT-07 |

**Regression Test Plan:**

1. **Countdown Sequence Timing** — Podium reveals top-3 in exact 3→2→1→fanfare sequence with correct audio/haptic timings.
   - **Probe:** `podium-countdown.mjs` verifies event order: `three_sound` → 1s → `second_sound` → 1s → `roll_sound` → 1s → `fanfare_sound` + hapticWin
   - **Gate:** E2E via `podium.e2e.ts` Result state
   
2. **Leaderboard Stagger Motion** — Player rows animate in with 100ms stagger per row (max 500ms for 30-row board).
   - **Probe:** `diag-podium-stagger.mjs` measures animation keyframe spacing
   - **Gate:** E2E via `podium.e2e.ts` Leaderboard component
   
3. **Reduced-Motion Disables Podium Animations** — When prefers-reduced-motion is active, all animations snap to final state (no stagger).
   - **Probe:** motion.div variants check `reducedMotion ? duration: 0 : duration: 300`
   - **Gate:** Motion preset unit tests `packages/web/src/common/animation/__tests__/presets.spec.ts`
   
4. **Audio Mute Prevents Countdown Sounds** — If useSoundStore.muted, no countdown/fanfare audio plays; haptics still fire (independent toggle).
   - **Probe:** `diag-podium-muted.mjs` verifies AudioContext.state or useSound stop() called
   - **Gate:** Audio integration test `packages/web/src/common/audio/__tests__/sfx.spec.ts`
   
5. **Haptic Unlock (iOS)** — First haptic gesture during Podium reach (AvToggles toggle) unlocks iOS vibration API via navigator.vibrate(0).
   - **Probe:** Manual iOS device + DevTools console: `window.navigator.vibrate([30, 40, 30])`
   - **Gate:** E2E via `haptics.e2e.ts` on iOS test device

---

## Category 3: Awards

**Scope:** Achievement unlock experience (badge reveal, tier progression, visual celebration).

**Current State (per WP-904 audit):**

| Component | File | Type | Animation | Trigger | Decision |
|-----------|------|------|-----------|---------|---|
| `AchievementBadge.tsx` (badge pulse) | `packages/web/src/features/game/components/AchievementBadge.tsx:15-25` | Badge reveal | motion.span scale + opacity cascade | Achievement unlock event | REUSE_AS_IS |
| `AchievementMedal.tsx` (medal in results) | `packages/web/src/features/game/components/AchievementMedal.tsx` | Medal badge | Motion reveal cascade (bronze/silver/gold/diamant tier) | Result reveal phase | REUSE_AS_IS |
| `achievementVisuals.ts` (icon registry) | `packages/web/src/features/game/utils/achievementVisuals.ts` | SVG refs + tier mapping | Static SVG registry (no animation) | N/A | REUSE_AS_IS |
| Badge tier colors | `packages/common/src/constants.ts:860-880` | Color mapping | TIER_COLORS: bronze/silver/gold/diamant RGB tuples | Tier resolver | REUSE_AS_IS |

**Shared Infrastructure Reference:**

- `packages/web/src/experiences/shared/celebration/CelebrationService.ts` — central award event dispatch
- `packages/web/src/experiences/shared/celebration/CelebrationLayer.tsx` — z-indexed celebration surface (z-40 for confetti, z-35 for badges)
- `packages/web/src/common/animation/confetti.ts` — `fireTierConfetti(tier)` API for tier-based celebration bursts
- `packages/common/src/theme-tokens/` — badge color tokens (brand-bronze, brand-silver, brand-gold, brand-diamant)

**Wave-3 Work Packages:**

| WP-ID | Title | Component | Changes | Dependencies |
|-------|-------|-----------|---------|---|
| **WP-KIT-10** | Achievement badge animation + confetti integration | AchievementBadge.tsx + CelebrationLayer.tsx | On unlock, fire badge animation (scale 0→1.2→1 via spring) + call `fireTierConfetti(tier)` centrally; add onAnimationEnd callback | WP-KIT-07 (podium consolidated) |
| **WP-KIT-11** | Tier color token migration (TIER_COLORS → design tokens) | constants.ts + achievementVisuals.ts | Replace hardcoded TIER_COLORS tuples with getThemeTokenCssVar() calls; verify color parity against design.md §7 | None |
| **WP-KIT-12** | Achievement medal reveal sequencing (results phase) | AchievementMedal.tsx + Result.tsx | Extract medal reveal animation to shared preset; ensure sequential reveal (bronze → silver → gold → diamant) with 150ms stagger | WP-KIT-10, WP-KIT-11 |

**Regression Test Plan:**

1. **Badge Unlock Animation** — Achievement badge scales from 0 to 1.2 (spring physics) then settles at 1.0 over 400ms; confetti burst fires simultaneously.
   - **Probe:** `diag-achievement-unlock.mjs` measures badge transform and confetti particle count at T+0ms, T+200ms, T+400ms
   - **Gate:** E2E via `achievement-unlock.e2e.ts` (custom test suite)
   
2. **Tier Color Correctness** — Badge color matches tier (bronze=#d4a574, silver=#c0c0c0, gold=#ffd700, diamant=#b9f3fc).
   - **Probe:** Canvas screenshot pixel-sample at badge center; CssColor comparison
   - **Gate:** `pnpm tokens:neural` viewport compliance check
   
3. **Confetti Burst Tier-Aware** — `fireTierConfetti(SILVER)` releases silver confetti particles only; unmatched tier defaults to [] (no burst).
   - **Probe:** `diag-confetti-tier.mjs` injects tier events and counts particle colors
   - **Gate:** Unit test `packages/web/src/common/animation/__tests__/confetti.spec.ts`
   
4. **Reduced-Motion Disables Badge Animation** — When prefers-reduced-motion active, badge appears instantly (no scale animation); confetti still fires.
   - **Probe:** motion.span spring physics duration = 0 if reducedMotion true
   - **Gate:** Motion preset unit tests + CSS @media guard
   
5. **Medal Reveal Sequence** — Results screen shows medals in bronze→silver→gold→diamant order with 150ms stagger; final reveal completes in 600ms total.
   - **Probe:** `diag-medal-sequence.mjs` records modal state transitions
   - **Gate:** E2E via `result.e2e.ts` Result state

---

## Category 4: Achievements

**Scope:** Achievement badge system + medal tier display (game UI integration, manager configuration).

**Current State (per WP-904 audit):**

| Component | File | Scope | Usage | Tests | Decision |
|-----------|------|-------|-------|-------|---|
| `AchievementBadge.tsx` | `packages/web/src/features/game/components/AchievementBadge.tsx` | Game surface | Displays unlock badge with pulse + shine animation | e2e via answer-flow-suite | REUSE_AS_IS |
| `BadgeRow.tsx` (manager config) | `packages/web/src/features/manager/components/configurations/BadgeRow.tsx` | Manager surface | Admin badge preview + tier selector | ConfigAchievements.test | REUSE_AS_IS |
| `ConfigAchievements.tsx` (admin UI) | `packages/web/src/features/manager/components/configurations/ConfigAchievements.tsx` | Manager surface | Manager achievement settings + preview | ConfigAchievements.test | REUSE_AS_IS |
| Achievement icon registry | `packages/web/src/features/game/utils/achievementVisuals.ts` | Shared | SVG icon mapping per achievement ID | grep verified | REUSE_AS_IS |
| Badge DB schema | `packages/common/src/types/` | Protocol/types | Achievement state + tier progression (wire schema via ts-rs) | R23 verified | REUSE_AS_IS |

**Shared Infrastructure Reference:**

- `packages/web/src/experiences/shared/celebration/CelebrationService.ts` — achievement event listener interface
- `packages/web/src/features/game/stores/achievement.ts` (if exists) or `packages/web/src/features/game/hooks/useAchievements.ts` — achievement state hook
- `packages/web/src/features/manager/components/configurations/` — admin surface boundaries

**Wave-3 Work Packages:**

| WP-ID | Title | Component | Changes | Dependencies |
|-------|-------|-----------|---------|---|
| **WP-KIT-13** | Achievement badge unified display system | AchievementBadge.tsx + manager BadgeRow.tsx | Unify badge rendering logic into single shared component (game + manager); extract tier→icon→color flow | WP-KIT-11 (tier tokens) |
| **WP-KIT-14** | Manager achievement preview animation parity | ConfigAchievements.tsx + ConfigMedia preview | Ensure manager badge preview uses same animation preset as game surface; add mock celebration layer to preview | WP-KIT-13 |

**Regression Test Plan:**

1. **Badge Display Parity (Game ↔ Manager)** — Achievement badge renders identically in game surface and manager config preview.
   - **Probe:** Screenshot comparison: game unlock modal vs. manager ConfigAchievements preview
   - **Gate:** Visual regression test `packages/web/src/features/game/components/__tests__/AchievementBadge.test.tsx`
   
2. **Badge Animation Consistency** — Pulse animation in game and manager previews use identical spring physics (stiffness, damping, duration).
   - **Probe:** motion.span spring config inspected in both contexts
   - **Gate:** Unit test `packages/web/src/common/animation/__tests__/presets.spec.ts`
   
3. **Tier Progression Rendering** — Manager admin UI correctly displays all 4 tiers (bronze → silver → gold → diamant) in ConfigAchievements list.
   - **Probe:** `diag-achievement-tiers.mjs` counts rendered badge rows
   - **Gate:** E2E via `manager-config-achievements.e2e.ts`
   
4. **Icon Fallback Path** — If achievement ID has no icon in registry, render placeholder icon (e.g., star outline) instead of empty space.
   - **Probe:** grep `achievementVisuals.ts` for fallback logic
   - **Gate:** Unit test `packages/web/src/features/game/utils/__tests__/achievementVisuals.spec.ts`

---

## Category 5: Confetti/Audio/Haptik

**Scope:** Central celebration service orchestrating confetti bursts, audio playback, and haptic feedback.

**Current State (per WP-904 audit):**

| Component | File | Purpose | Consumer | Reduced Motion | Decision |
|-----------|------|---------|----------|---|---|
| Central confetti API | `packages/web/src/common/animation/confetti.ts` | Fire confetti bursts (tier-based) | Result, SoloAnswers, podium celebration | ✓ disableForReducedMotion | REUSE_AS_IS |
| Confetti canvas worker | `packages/web/src/common/animation/confetti.ts:15-30` | Worker-backed particle simulation | Canvas offload from main thread | N/A | REUSE_AS_IS |
| Audio SOUND_SLOTS enum | `packages/common/src/constants.ts:635-700` | SFX URL→slot mapping (8 slots: show/answersMusic/podiumThree/…) | game surface sounds | User muted toggle | REUSE_AS_IS |
| useSound integration | `packages/web/src/features/game/components/Answers.tsx, Podium.tsx, Responses.tsx, etc.` | Audio playback hook | Answer/reveal/countdown sounds | User muted toggle | REUSE_AS_IS |
| Haptics primitives | `packages/web/src/common/audio/haptics.ts:1-108` | Navigator.vibrate() + iOS fallback | Game events (tap/success/error/win/achievement) | Respects haptics store (independent of sound) | REUSE_AS_IS |
| Celebration event bus | `packages/web/src/experiences/shared/celebration/CelebrationService.ts` | Central dispatch for celebration events (unlock/tier/confetti/audio) | Achievement unlock, result reveal, podium celebration | N/A | NEEDS_TESTS |

**Shared Infrastructure Reference:**

- `packages/web/src/experiences/shared/celebration/ConfettiAdapter.ts` — canvas-confetti v1.4+ wrapper
- `packages/web/src/experiences/shared/celebration/CelebrationLayer.tsx` — z-indexed celebration surface (z-40)
- `packages/web/src/features/game/stores/sound.ts` — useSoundStore (muted toggle, LS persistence)
- `packages/web/src/features/game/stores/haptics.ts` — useHapticsStore (haptics toggle, LS persistence, independent of sound)

**Wave-3 Work Packages:**

| WP-ID | Title | Component | Changes | Dependencies |
|-------|-------|-----------|---------|---|
| **WP-KIT-15** | Celebration service event schema standardization | CelebrationService.ts | Define event types (AchievementUnlocked, TierReached, PodiumReveal, etc.); ensure all callers emit canonical events | WP-KIT-07, WP-KIT-10 |
| **WP-KIT-16** | Audio/haptics orchestration layer | experience-kit/feedback/experienceFeedbackService.ts | Central service coordinating audio + haptics per celebration event; add SoundContext null-check + iOS gesture-unlock pattern | WP-905 (lifecycle), WP-KIT-15 |
| **WP-KIT-17** | Confetti/audio/haptic reduced-motion gate | CelebrationService.ts + common/animation/confetti.ts | Verify all three (confetti, audio, haptics) respect useReducedMotion() independently; audio respects useSoundStore.muted; haptics respects useHapticsStore.haptics | WP-KIT-15 |
| **WP-KIT-18** | Test coverage: celebration service unit tests | `packages/web/src/experiences/shared/celebration/__tests__/` | Add Vitest suite for CelebrationService event dispatch + ConfettiAdapter unmount cleanup | WP-KIT-15 |

**Regression Test Plan:**

1. **Celebration Event Dispatch** — CelebrationService emits canonical events (AchievementUnlocked, TierReached, PodiumReveal); all callers routed through service.
   - **Probe:** `diag-celebration-events.mjs` subscribes to CelebrationService and logs event types
   - **Gate:** Unit test `packages/web/src/experiences/shared/celebration/__tests__/CelebrationService.spec.ts`
   
2. **Audio-Haptics Parity** — When celebration event fires: audio plays + haptics fire; muting sound does NOT mute haptics (independent toggles).
   - **Probe:** `diag-audio-haptics-sync.mjs` checks useSoundStore.muted vs. useHapticsStore.haptics vs. event handlers
   - **Gate:** Integration test `packages/web/src/features/experience-kit/feedback/__tests__/experienceFeedbackService.spec.ts`
   
3. **Confetti Z-Order Safety** — Confetti at z-40 renders below toolbar (z-10) and above game content (z-30).
   - **Probe:** `grep -n "CONFETTI_Z_INDEX" packages/web/src/` returns z-40; verify z-index layer hierarchy
   - **Gate:** Design token audit `pnpm tokens:ai-audit`
   
4. **Reduced-Motion Propagation** — When prefers-reduced-motion active: confetti disabled, audio plays, haptics disabled.
   - **Probe:** motion-reduce-aware checks in confetti.ts + experienceFeedbackService.ts
   - **Gate:** Accessibility test `packages/web/src/experiences/shared/celebration/__tests__/reduced-motion.spec.ts`
   
5. **Audio Context Recovery (iOS)** — Haptic gesture in AvToggles calls navigator.vibrate(0) to unlock iOS audio context; subsequent audio plays.
   - **Probe:** Manual iOS device: toggle haptics, observe audio unlock
   - **Gate:** E2E via `ios-audio-unlock.e2e.ts` on iOS test device (if available; else manual sign-off)
   
6. **Memory Leak Prevention** — ConfettiAdapter cleanup called on CelebrationLayer unmount; no canvas/particle references persist.
   - **Probe:** `diag-memory-celebration.mjs` monitors heap delta after celebration events (100 fires in loop)
   - **Gate:** Long-session smoke test + heap snapshot analysis

---

## Wave 3 Execution Order & Parallelization

### Phase A (WP-KIT-04 through WP-KIT-06) — Foundation: Background & Lobby
**Duration:** ~2 days  
**Parallelizable:** Yes (independent lifecycle/viewport work)

- **WP-KIT-04:** Background.tsx inspection + CSS consolidation
- **WP-KIT-05:** Lobby bob preset migration
- **WP-KIT-06:** Viewport lifecycle compliance
- **Blocker check:** Animation preset module structure ready (ADR-012 §1)

### Phase B (WP-KIT-07 through WP-KIT-09) — Podium Experience
**Duration:** ~3 days  
**Parallelizable:** Partial (WP-KIT-08 depends on WP-KIT-05)

- **WP-KIT-07:** Podium countdown + audio consolidation
- **WP-KIT-08:** Leaderboard list-motion migration
- **WP-KIT-09:** CircularTimer lifecycle
- **Blocker check:** Common animation presets live (WP-KIT-05)

### Phase C (WP-KIT-10 through WP-KIT-12) — Awards & Achievements
**Duration:** ~3 days  
**Parallelizable:** Partial (WP-KIT-12 depends on WP-KIT-10, WP-KIT-11)

- **WP-KIT-10:** Achievement badge + confetti integration
- **WP-KIT-11:** Tier color token migration
- **WP-KIT-12:** Medal reveal sequencing
- **Blocker check:** Confetti API stable, tier mapping exhaustive

### Phase D (WP-KIT-13, WP-KIT-14) — Unified Badge System
**Duration:** ~2 days  
**Parallelizable:** Sequential (game component parity first)

- **WP-KIT-13:** Unified badge display (game ↔ manager)
- **WP-KIT-14:** Manager preview animation parity
- **Blocker check:** Badge component scaffolding via `pnpm g:question AchievementBadge`

### Phase E (WP-KIT-15 through WP-KIT-18) — Celebration Service & Test Coverage
**Duration:** ~4 days  
**Parallelizable:** Partial (WP-KIT-16, WP-KIT-17 depend on WP-KIT-15)

- **WP-KIT-15:** Celebration event schema standardization
- **WP-KIT-16:** Audio/haptics orchestration layer
- **WP-KIT-17:** Reduced-motion/mute gate verification
- **WP-KIT-18:** Unit test suite for celebration service
- **Blocker check:** All prior WPs (A–D) complete with regression tests passing

---

## Cross-Wave Dependencies & Risks

### Tier-1 Risks (Must Resolve Before Wave 3 Start)
1. **Animation preset module location not finalized** — ADR-012 §1 specifies `common/animation/`, but directory creation may need PR-stage gating
   - **Mitigation:** WP-905 final approval must include pre-created directory structure
   
2. **Confetti tier mapping incomplete** — TIER_COLORS in constants.ts has gaps for custom achievement tiers
   - **Mitigation:** Audit achievement_*.sql (backend schema) to list all possible tiers; add fallback to default color

3. **iOS haptic unlock pattern not hardened** — Navigator.vibrate(0) edge cases (low-power mode, etc.) untested on real devices
   - **Mitigation:** Manual iOS device testing required for WP-KIT-16 sign-off; document fallback UX if haptics unavailable

### Tier-2 Risks (Mitigation During Wave 3)
4. **Audio mute vs. reduced-motion confusion** — Developers may tie audio mute to prefers-reduced-motion instead of independent toggles
   - **Mitigation:** WP-KIT-17 unit tests enforce independence; code review checklist in CLAUDE.md §Safeguards

5. **Canvas-confetti memory leaks under extended play** — Particle pool cleanup may not scale to 1000+ celebration events in 8-hour tournament
   - **Mitigation:** WP-KIT-18 includes long-session smoke test (100+ celebration events in loop); heap profiling

6. **Design token color parity (hardcoded → mapped)** — WP-KIT-11 migration may introduce hex mismatches if design.md §7 colors don't align with constants.ts
   - **Mitigation:** Pre-flight audit: compare TIER_COLORS RGB tuples against design.md badge section; diff before WP-KIT-11 PR

---

## Acceptance Criteria (Per WP)

### WP-KIT-04 through WP-KIT-06 Complete When:
- ✓ Background.tsx animation state inspected; CSS consolidated to presets
- ✓ Lobby bob animation moved to common/animation/presets.ts; all call sites updated
- ✓ ExperienceViewport mount-on-visibility pattern active; unmount cleanup verified
- ✓ All regression tests in Category 1 pass

### WP-KIT-07 through WP-KIT-09 Complete When:
- ✓ Podium countdown sequence audio/haptic timing verified to spec
- ✓ Leaderboard listMotion migration complete; 6 manager call sites updated
- ✓ CircularTimer unmount cleanup in useEffect; no lingering CSS state
- ✓ All regression tests in Category 2 pass (including audio mute + reduced-motion gates)

### WP-KIT-10 through WP-KIT-12 Complete When:
- ✓ Achievement badge fires confetti via `fireTierConfetti(tier)` on unlock
- ✓ TIER_COLORS replaced with getThemeTokenCssVar() calls; color parity verified
- ✓ Medal reveal sequence (bronze→silver→gold→diamant) runs in 600ms with 150ms stagger
- ✓ All regression tests in Category 3 pass

### WP-KIT-13, WP-KIT-14 Complete When:
- ✓ Badge component unified (single source for game + manager rendering)
- ✓ Manager preview animations use shared presets; parity verified via screenshot comparison
- ✓ All regression tests in Category 4 pass

### WP-KIT-15 through WP-KIT-18 Complete When:
- ✓ CelebrationService event schema standardized; all callers emitting canonical events
- ✓ experienceFeedbackService.ts orchestrates audio + haptics per event; null-check guards active
- ✓ useReducedMotion() + mute toggles independently gate confetti/audio/haptics
- ✓ CelebrationService unit tests + long-session smoke tests all pass
- ✓ All regression tests in Category 5 pass

---

## Testing Infrastructure

### Test File Structure (New)

```
packages/web/src/common/animation/__tests__/
  ├── presets.spec.ts                    (Spring, stagger, reduced-motion variants)
  ├── interactionFeedback.spec.ts        (PRESS_FEEDBACK_099/097 parity)
  ├── confetti.spec.ts                   (Tier mapping, worker cleanup)
  └── lifecycle.spec.ts                  (Mount-on-visibility, unmount patterns)

packages/web/src/experiences/shared/celebration/__tests__/
  ├── CelebrationService.spec.ts         (Event dispatch, canonicalization)
  ├── ConfettiAdapter.spec.ts            (Canvas cleanup, particle pool)
  ├── reduced-motion.spec.ts             (Confetti disabled + audio plays)
  └── audio-haptics-sync.spec.ts         (Mute toggle independence)

packages/web/src/features/experience-kit/feedback/__tests__/
  ├── experienceFeedbackService.spec.ts  (Audio + haptics orchestration)
  └── ios-audio-unlock.spec.ts           (Manual sign-off or device E2E)
```

### E2E Test Suite (Existing + New)

| Suite | File | Scope | Status |
|-------|------|-------|--------|
| answer-flow-suite (existing) | `e2e/answer-flow.e2e.ts` | Game loop + celebration events | Extend for podium + achievement unlocks |
| podium (new) | `e2e/podium.e2e.ts` | Countdown sequence + leaderboard stagger | New for WP-KIT-07/08/09 |
| achievement-unlock (new) | `e2e/achievement-unlock.e2e.ts` | Badge animation + confetti integration | New for WP-KIT-10 |
| result (new) | `e2e/result.e2e.ts` | Result reveal + medal sequence | New for WP-KIT-12 |
| manager-config-achievements (new) | `e2e/manager-config-achievements.e2e.ts` | Badge preview parity | New for WP-KIT-14 |

### Diagnostic Scripts (Existing + New)

| Script | Location | Purpose |
|--------|----------|---------|
| diag-lobby-render.mjs | `.ds-sync/` | Verify lobby animation visibility state |
| diag-podium-stagger.mjs | `.ds-sync/` | Measure leaderboard row stagger timing |
| diag-achievement-unlock.mjs | `.ds-sync/` | Badge scale + confetti particle count |
| diag-celebration-events.mjs | `.ds-sync/` | CelebrationService event logging |
| diag-audio-haptics-sync.mjs | `.ds-sync/` | Mute toggle independence verification |
| diag-memory-celebration.mjs | `.ds-sync/` | Heap growth check after 100 celebration events |

---

## Success Metrics

**Wave 3 Complete When:**

1. ✅ All 15 work packages (WP-KIT-04 through WP-KIT-18) merged to main and deployed to staging
2. ✅ All regression tests (per category) pass with 0 flakes over 3 consecutive CI runs
3. ✅ No new confetti/audio/haptic issues filed during 1-week staging validation window
4. ✅ Design token audit (`pnpm tokens:ai-audit`) shows 0 hardcoded hex colors in celebration/animation layer
5. ✅ Long-session smoke test (30 min looped gameplay with 50+ celebration events) shows <5% heap growth
6. ✅ iOS device sign-off: haptic unlock + audio playback verified on Safari (if test device available)

---

## References

- **WP-904 (Audit):** `docs/audit/experience-kit-animation-inventory.md` (143 entries, 2026-07-30)
- **WP-905 (ADR-012):** `docs/adr/012-experience-kit-boundaries.md` (architecture decisions, lifecycle rules, tech freeze)
- **SDD §2, §9, §18:** `docs/wave6-7-sdd.md` (technology spec, boundary principles, lifecycle rules)
- **Design System:** `docs/design.md` (color tokens, animation presets, component scaffolding)
- **CLAUDE.md §Safeguards:** `.claude/CLAUDE.md` (code review gates, animation/audio/haptics gates)

---

**Document Generated:** 2026-08-13 | **WP-906 Status:** Planning → Implementation Ready
