# Experience-Kit Architecture

**Status:** Wave 5 documentation  
**Reference:** WP-KIT-25 · SDD §10 (Layer Model) · SDD §9 (Boundaries) · ADR-012 (Lifecycle)

## Overview

The **Experience-Kit** is a client-only presentation layer orchestrating visual and audio/haptic feedback across game surfaces. It unifies celebration (confetti, achievement reveals), effects (particle animations), and stage lifecycle (viewport, layer composition, z-index management) into a single, reusable module consumed by game modes (Pyramids, Deep Sea, Flower Battle) and broadcast displays (manager consoles, kiosk displays).

**Key principle:** The Kit is **domain-agnostic**. It contains no scoring rules, no win conditions, no mode-specific thresholds — only visual presentation primitives. Domain logic lives in Rust (server) or Game Mode adapters (frontend feature modules).

---

## Folder Structure

```
packages/web/src/experiences/shared/
├── stage/                    # Viewport lifecycle, layer composition, z-index
│   ├── ExperienceViewport.tsx       # Mountable viewport container, safe-area boundaries
│   ├── ExperienceLayer.tsx          # DOM layer composition (z-index management)
│   ├── ExperienceSafeArea.tsx       # Notch/overscan boundaries for mobile/kiosk
│   ├── z-index.ts                  # Central z-index constants (z-5 bg, z-30 game, z-40 confetti)
│   └── experience-stage.types.ts    # Viewport + Layer TypeScript contracts
│
├── celebration/             # Confetti, achievement reveals, audio/haptic coordination
│   ├── CelebrationService.ts        # Central dispatch for celebration events
│   ├── CelebrationLayer.tsx         # Z-indexed celebration surface (renders confetti/popups)
│   ├── ConfettiAdapter.ts           # canvas-confetti v1.4 wrapper (tier-aware bursts)
│   ├── celebration.types.ts         # CelebrationRequest shape (kind, origin, colorRoles)
│   └── *.test.ts                    # Unit tests for deduplication, event dispatch
│
├── effects/                 # Particle engine, effect presets, registry
│   ├── EffectRegistry.ts            # Handler registration (presetId → handler mapping)
│   ├── ParticleEngine.ts            # Canvas particle simulation (CPU-friendly)
│   ├── ParticleCanvas.tsx           # React component wrapping particle engine
│   ├── presets.ts                   # 11 preset generators (dust-burst, bubble-trail, etc.)
│   ├── effect-anchor.ts             # Anchor resolution (normalized / DOM / SVG coords)
│   ├── particle-engine.types.ts     # Particle, Emission, Random contract
│   └── *.test.ts                    # Preset + lifecycle tests
│
├── hud/                     # HUD overlays (countdown, phase indicator, progress)
│   ├── CountdownDisplay.tsx         # Shared TimeBar in a game-world HUD
│   ├── PhaseIndicator.tsx           # Round/phase label display
│   ├── StatusBanner.tsx             # Toast-style status messages
│   ├── RoundProgress.tsx            # Round progress bar
│   └── *.test.tsx                   # HUD lifecycle + accessibility tests
│
├── random/                  # Seeded PRNG for deterministic effects
│   ├── createSeededRandom.ts        # Seed → PRNG factory (deterministic particle spread)
│   ├── stableVisualSeed.ts          # Seed derivation from game/player/question ID
│   └── *.test.ts                    # Seed collision + distribution tests
│
├── items/                   # Item registry (power-ups, virtual goods)
│   ├── ItemRegistry.ts              # Item ID → metadata mapping
│   └── itemTypes.ts                 # Item type definitions
│
├── types/                   # Shared TypeScript contracts
│   └── experience-effect.ts         # ExperienceEffectDescriptor, ExperienceEffectPresetId
│
└── test-utils/              # DOM shim for SSR-safe testing
    └── dom-shim.ts                  # canvas, requestAnimationFrame polyfills

```

---

## Layer Model (SDD §10)

The Kit organizes presentation across three independent layers that compose on a shared viewport:

### 1. **Stage Layer** (`z-5`)
Container for permanent game UI chrome.

```tsx
// From: packages/web/src/experiences/shared/stage/ExperienceStage.tsx
<ExperienceViewport width={1920} height={1080} safeAreaPadding={40}>
  <ExperienceLayer zIndex={5}>
    {/* Game board, answer tiles, scoreboards */}
    <GameBoard />
  </ExperienceLayer>
</ExperienceViewport>
```

**Responsibilities:**
- Viewport sizing and safe-area boundaries (mobile notch, kiosk overscan)
- Z-index foundation (z-5 for static game UI, reserved z-10 for toolbar)

### 2. **Effect Layer** (`z-30` to `z-35`)
Particle effects (dust bursts, bubbles, sparkles) anchored to game elements.

```tsx
// From: packages/web/src/experiences/shared/effects/ParticleCanvas.tsx
export function ParticleCanvas({ presetId, descriptor, canvasRef }: Props) {
  const registry = useEffectRegistry()
  
  useEffect(() => {
    const unregister = registry.register(
      presetId || descriptor?.presetId || "dust-burst",
      (descriptor, seed, instanceId) => {
        // Handler receives normalized anchor, resolves to pixel coordinates
        // Particle emission runs on this canvas without touching DOM
      }
    )
    return unregister
  }, [presetId, registry])
  
  return <canvas ref={canvasRef} aria-hidden="true" tabIndex={-1} />
}
```

**Responsibilities:**
- Particle simulation (no DOM, canvas-only for performance)
- Anchor resolution (normalized [0,1], DOM element, SVG element → pixel coordinates)
- Seed-driven determinism (never influences gameplay)

### 3. **Celebration Layer** (`z-40`)
Confetti bursts, achievement popups, audio/haptic coordination.

```tsx
// From: packages/web/src/experiences/shared/celebration/CelebrationLayer.tsx
export function CelebrationLayer({ reduced }: Props) {
  const { dispatch } = celebrationService
  
  return (
    <motion.div
      className="pointer-events-none fixed inset-0"
      style={{ zIndex: 40 }}
      aria-hidden="true"
    >
      {/* Canvas for confetti (canvas-confetti library) */}
      <ConfettiCanvas />
      
      {/* Achievement popup, tier reveal (motion.div) */}
      <AchievementPopup />
    </motion.div>
  )
}
```

**Responsibilities:**
- Confetti burst orchestration (tier-based: bronze/silver/gold/diamant)
- Achievement unlock animations + audio playback
- Haptic feedback coordination (independent of sound toggle)
- Reduced-motion respect (disables confetti, respects muted audio toggle)

---

## Core APIs

### `CelebrationService.dispatch(request, reduced)`

Central gateway for celebration events. Deduplicates by `request.id` (revision tracking).

**File:** `packages/web/src/experiences/shared/celebration/CelebrationService.ts`

**Example (Real Code):**
```typescript
// From: packages/web/src/features/game/components/states/Result.tsx:199
const timer = setTimeout(() => {
  fireTierConfetti(ids, reduced)
}, 300)
```

**Usage Pattern:**
```typescript
import { celebrationService } from "@razzoozle/web/experiences/shared/celebration"

// Dispatch a celebration event (kind → adapter routing)
await celebrationService.dispatch(
  {
    id: `achievement-${playerId}`,
    kind: "achievement",
    revision: 1,
    achievementIds: ["silver-medal", "first-correct"],
    colorRoles: ["success"],
    zIndex: 40,
  },
  false // reduced: false when prefers-reduced-motion is false
)
```

**Supported kinds** (routed via `ConfettiAdapter`):
- `"achievement"` → fires tier-based confetti (bronze/silver/gold/diamant)
- `"center-salvo"` → center burst with custom colors
- `"award-reveal"` → full-screen non-recycling burst
- `"game-win"` → podium full-screen celebration

### Game-world results on the projector

[`FinalePresenter`](../../packages/web/src/features/game/components/display/FinalePresenter.tsx)
switches between the game-world results and the overall standings. Flower
Battle, Pyramid Climb and Deep Sea use the same
[`WorldStandings`](../../packages/web/src/features/game/components/display/WorldStandings.tsx)
board to show place, name and the points that decide the ranking. Equal scores
share a place. Classic keeps its own podium and awards recap.

### `EffectRegistry.register(presetId, handler)`

Registers a handler for a named effect preset. Returned disposer idempotently unregisters.

**File:** `packages/web/src/experiences/shared/effects/EffectRegistry.ts`

**Interface:**
```typescript
export type EffectHandler = (
  descriptor: ExperienceEffectDescriptor,  // Anchor + seed + colorRoles
  seed: number | string,                  // Deterministic PRNG seed
  instanceId: string                      // Dedup key
) => void

export class EffectRegistry {
  register(presetId: string, handler: EffectHandler): EffectUnregister
  resolve(presetId: string): EffectHandler | null
  trigger(presetId: string, descriptor, instanceId: string): void
  release(instanceId: string): void
}
```

**Example Usage:**
```typescript
import { EffectRegistry } from "@razzoozle/web/experiences/shared/effects"
import { dustBurst } from "@razzoozle/web/experiences/shared/effects/presets"

const registry = new EffectRegistry()

// Register a preset handler
const unregister = registry.register("dust-burst", (descriptor, seed, instanceId) => {
  // Handler receives anchor (normalized [0,1] or DOM element)
  // and deterministic seed for particle spread variation
  particleEngine.emit(
    dustBurst({ intensity: "normal", random: createSeededRandom(seed) })
  )
})

// Trigger the effect (deduped by instanceId)
registry.trigger("dust-burst", {
  seed: 42,
  anchor: { type: "normalized", x: 0.5, y: 0.5 },
  colorRoles: ["primary"],
  presetId: "dust-burst",
}, `effect-${Date.now()}`)

// Cleanup
unregister() // Safe to call multiple times
registry.release(instanceId)
```

### Confetti Adapter (`fireTierConfetti`, `fireCenterSalvo`, `fireFullScreenBurst`)

Low-level confetti firing functions. These are **called by the CelebrationService**; direct imports are discouraged (see **Governance Rules** below).

**File:** `packages/web/src/features/game/utils/confetti.ts`

**Signature (Real Code):**
```typescript
export async function fireTierConfetti(
  achievementIds: string[],
  reduced: boolean,
): Promise<void> {
  if (shouldSkipBurst(reduced) || achievementIds.length === 0) return

  const tiers = achievementIds
    .map((id) => ACHIEVEMENT_META[id]?.tier)
    .filter((t): t is NonNullable<typeof t> => t !== undefined)

  const top = highestTier(tiers)
  if (!top) return

  const colors = TIER_COLORS[top] ?? []
  const fire = await createWorkerConfetti()

  if (top === "diamant") {
    // Two-sided stream
    const baseOpts = {
      particleCount: 80,
      spread: 70,
      startVelocity: 55,
      ticks: 200,
      colors,
      zIndex: CONFETTI_Z_INDEX,
      disableForReducedMotion: true,
    }
    void fire({ ...baseOpts, origin: { x: 0, y: 0.6 }, angle: 60 })
    void fire({ ...baseOpts, origin: { x: 1, y: 0.6 }, angle: 120 })
  } else {
    void fire({
      particleCount: 60,
      spread: 60,
      origin: { x: 0.5, y: 0.65 },
      colors,
      ticks: 160,
      zIndex: CONFETTI_Z_INDEX,
      disableForReducedMotion: true,
    })
  }
}
```

**Key traits:**
- Dynamically imports `canvas-confetti` (lazy chunk, not eager bundle)
- Worker-backed for main-thread performance
- Respects `prefers-reduced-motion` via `disableForReducedMotion: true`
- Z-index = 40 (below toolbar z-10, above game z-30)

### Particle Presets (`dustBurst`, `bubbleTrail`, `sparkle`, etc.)

11 preset generators for effect emissions. Each accepts `{ intensity, random, colorRoles }`.

**File:** `packages/web/src/experiences/shared/effects/presets.ts`

**Available Presets:**
```typescript
import { dustBurst, sandTrail, bubbleTrail, bubbleBurst, speedLines, 
         sparkleBurst, rainShower, leafBurst, granuleDrop, shieldDeflect, softPoof } 
from "@razzoozle/web/experiences/shared/effects/presets"

const emission = dustBurst({
  intensity: "normal",         // "subtle" | "normal" | "strong"
  random: createSeededRandom(42),
  colorRoles: ["primary"],     // Theme token roles, resolved at render-time
})
```

---

## Boundaries of the Kit (SDD §9)

### What IS in the Kit

✅ **Visual presentation only:**
- Particle effects (dust, bubbles, sparkles, rain, leaves)
- Confetti bursts (tier-based or custom color)
- Achievement popup animations (scale/fade)
- Countdown timers and phase indicators
- Audio playback and haptic feedback coordination

✅ **Lifecycle & composition:**
- Viewport sizing and safe-area management
- Z-index hierarchy (stage, game, effects, celebration, toolbar)
- Effect deduplication (by instance ID)
- Reduced-motion and accessibility gates

✅ **Determinism:**
- Seeded PRNG for particle spread (never game outcomes)
- Effect descriptor serialization (anchor, colors, preset ID)

### What is NOT in the Kit

❌ **No game logic:**
- No scoring rules (e.g., "Dünger gibt +2 Punkte")
- No win conditions (e.g., "Level 10 gewinnt")
- No mode-specific thresholds
- No achievement rule evaluation

❌ **No persistence:**
- No localStorage, no database queries
- Achievement state lives in Rust backend
- Kit never commits scores or rankings

❌ **No domain contracts:**
- No protocol envelope (that's #876)
- No Display-DTO definitions (that's #877)
- No Team-Vote-Engine logic (that's #880)

❌ **No third-party bundles:**
- No full animation libraries (motion/react is allowed for UI, not for game logic)
- No canvas rendering outside particle/confetti engines
- No custom audio synthesis

### Mode Adapters (External Consumers)

Three game modes consume the Kit; they implement mode-specific domain logic:

| Adapter | WP | Location | Purpose |
|---------|----|-----------| --------|
| **Pyramids** | #886/EXP-12 | `packages/web/src/features/pyramid/` | Pyramid-specific celebrations, layer positioning |
| **Deep Sea** | #895/EXP-21 | `packages/web/src/features/deepsea/` | Depth tier effects, pressure animations |
| **Flower Battle** | (SDD §50) | In Flower Battle Program | Bloom phase effects, pollen particles |

**Adapter pattern:**
```typescript
// Adapter (in feature module, NOT in Kit) maps game event → celebration request
import { celebrationService } from "@razzoozle/web/experiences/shared/celebration"

export async function onPyramidTierReached(tier: string) {
  // Domain logic: map tier → colors + effect
  const colorRoles = tier === "gold" ? ["primary", "accent"] : ["secondary"]
  
  await celebrationService.dispatch({
    id: `pyramid-tier-${tier}`,
    kind: "center-salvo",
    colorRoles,
  }, false)
}
```

---

## Governance Rules

### Lint Rule: Prevent Direct Confetti/Motion Imports Outside Kit

**Rationale:** Centralizing celebration logic through `CelebrationService` ensures:
- Consistent z-index management (z-40 reserved for Kit)
- Unified reduced-motion / audio-mute gating
- Audit trail of celebration events

**Rule:** Direct imports of `canvas-confetti`, `react-confetti`, or `motion/react` low-level motion APIs are flagged as violations outside:
- `packages/web/src/experiences/shared/**`
- Registered mode adapter paths (e.g., `packages/web/src/features/*/adapters/*`)

**Violation Example:**
```typescript
// ❌ FLAGGED: Direct import outside Kit
import confetti from "canvas-confetti"
confetti({ particleCount: 50 }) // Violation: bypasses CelebrationService

// ✅ ALLOWED: Using Kit API
import { celebrationService } from "@razzoozle/web/experiences/shared/celebration"
await celebrationService.dispatch({ kind: "center-salvo" }, false)
```

**Verification Command:**
```bash
pnpm tokens:ai-audit
```

---

## Performance Notes

### Confetti & Particles

- **Confetti:** canvas-confetti v1.4 with worker backend (offloads to Web Worker on load)
- **Particles:** Canvas-only (no DOM), CPU-friendly particle engine for 60 FPS
- **Lazy loading:** canvas-confetti imported dynamically (separate chunk, ~35 KB gzipped)
- **Reduced-motion:** Early-return (no particles, no confetti) when `prefers-reduced-motion: reduce`

### Audio & Haptics

- **Audio:** Muted by `useSoundStore.muted` toggle (independent of reduced-motion)
- **Haptics:** Navigator.vibrate API (iOS unlock via gesture on first interaction)
- **Coordination:** `experienceFeedbackService` (planned WP-KIT-16) orchestrates audio + haptics per celebration event

---

## Testing

### Unit Tests

**Files:**
- `packages/web/src/experiences/shared/effects/__tests__/presets.spec.ts` — Preset intensity mapping, particle count scaling
- `packages/web/src/experiences/shared/celebration/__tests__/CelebrationService.spec.ts` — Event dispatch, deduplication, revision tracking
- `packages/web/src/experiences/shared/effects/__tests__/effect-anchor.spec.ts` — Anchor resolution (normalized, DOM, SVG)

**Environment:** Vitest with SSR mode (`environment: node`), canvas/requestAnimationFrame polyfills via `test-utils/dom-shim.ts`

### E2E Tests

**Suites:**
- `e2e/achievement-unlock.e2e.ts` — Badge animation + confetti integration
- [`e2e/game-end.spec.ts`](../../e2e/game-end.spec.ts) — Final results, standings and classic podium
- [`standingsBounds.spec.ts`](../../packages/web/src/__tests__/e2e/standingsBounds.spec.ts) — Layout of standings and trophy tiles on the host and projector

---

## References

- **[WP-904 (Audit)](../audit/experience-kit-animation-inventory.md)** — Animation/audio/haptics inventory (143 entries)
- **[ADR-012 (Boundaries)](../adr/012-experience-kit-boundaries.md)** — Lifecycle rules, tech freeze, mode adapters
- **[Design System](../../design.md)** — Color tokens, animation presets
- **[Module Boundaries](../module-boundaries.md)** — Cross-package import rules

---

**Document Version:** 2026-08-13 (WP-KIT-25)  
**Last Updated:** Wave 5 documentation complete
