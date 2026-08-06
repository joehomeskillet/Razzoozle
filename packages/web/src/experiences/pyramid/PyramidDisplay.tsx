/**
 * Pyramid presenter display — content-free (never question text).
 * Reads only the climb projection from the game:experience envelope.
 * Design: docs/design/pyramid-maya-design.md §3.
 * Contract: docs/design/pyramid-wps/contracts/client-contract.md §6.
 *
 * pyr-p2-c (this wave): mounts the static standings strip (fallback) plus
 * a generic ExperienceCanvasHost slot for the live scene. The real
 * PyramidScene wiring (palette + layers + climber slots) lands in pyr-p3-e;
 * for now the host's attach is a no-op passthrough so the slot exists
 * wired end-to-end without depending on Pixi scenes that are still
 * being built. The fallback itself must always be renderable so the
 * presenter holds a coherent standings strip the moment the envelope
 * arrives, never a half-mounted canvas or a question-text leak.
 */
import { useMemo } from "react"

import type {
  ExperienceTransition,
  PyramidBackground,
  PyramidTeamState,
} from "@razzoozle/common/types/game/experience"
import type { CssTokenName } from "@razzoozle/common/theme-tokens"

import {
  ExperienceCanvasHost,
  type ExperienceAttachFn,
  type ExperienceRenderQuality,
  type ExperienceScene,
} from "../_core/pixi-host"
import { PyramidPresenterHud } from "./PyramidPresenterHud"

export interface PyramidDisplayProps {
  data: ExperienceTransition
  /** Render quality tier — omitted defaults to "high" (see ExperienceCanvasHost). */
  quality?: ExperienceRenderQuality
}

/** Deterministic fallback background when the envelope has none yet. */
const DEFAULT_PYRAMID_BACKGROUND: PyramidBackground = {
  seed: "0",
  recipeVersion: 1,
}

/**
 * Canvas clear-color token — sky gradient so any uncovered pixel
 * matches the palace heights (mirrors `_core/canvas-background` pattern
 * via the existing token block, pyr-p2-a1).
 */
const PYRAMID_CANVAS_BACKGROUND = "--pyramid-sky" satisfies CssTokenName

/**
 * Live-scene snapshot threaded into the ExperienceCanvasHost — placeholder
 * shape until pyr-p3-e replaces the attach with the real PyramidScene.
 * Today the host accepts the snapshot and the placeholder stub discards it
 * (no Pixi Application yet to push into), so the waveform remains
 * contract-honoring without leaking any question content.
 */
export interface PyramidSceneSnapshot {
  teamSteps: PyramidTeamState[]
  stepCount: number
  background: PyramidBackground
  phase?: string
}

type PyramidSceneStub = ExperienceScene<PyramidSceneSnapshot>

/**
 * Minimal DOM-level layout probe (canvas rect only). No §16.2-style
 * immersive-layout contract exists for pyramid yet this wave — mirrors
 * DeepSea's lightweight inline helper rather than introducing a new
 * diagnostics module.
 */
function collectPyramidLayoutDiagnostics(canvas: HTMLCanvasElement): {
  canvasRect: DOMRect | null
} {
  return {
    canvasRect:
      typeof canvas.getBoundingClientRect === "function"
        ? canvas.getBoundingClientRect()
        : null,
  }
}

/**
 * Attach placeholder — passes the resolved quality through to the host
 * (so SSR / static-quality fallback path stays correct) and returns a
 * stub scene that owns the host-required `updateSnapshot` /
 * `updateLayout` / `destroy` surface. No Pixi Application is created.
 * pyr-p3-e replaces this with the real `attachPyramidPixiApplication`
 * that builds the palette + layers + climber slots.
 */
const attachPyramid: ExperienceAttachFn<
  PyramidSceneStub,
  unknown,
  unknown
> = async (_canvas, opts) => {
  await Promise.resolve(opts.quality)
  const stub: PyramidSceneStub = {
    updateLayout: () => {},
    destroy: () => {},
    updateSnapshot: () => {},
  }
  return {
    scene: stub,
    dispose: () => {},
  }
}

export function PyramidDisplay({ data, quality }: PyramidDisplayProps) {
  const teamSteps: PyramidTeamState[] = data.payload?.data?.teamSteps ?? []
  const stepCount: number = data.payload?.data?.stepCount ?? 0
  const background: PyramidBackground =
    data.payload?.data?.background ?? DEFAULT_PYRAMID_BACKGROUND

  const snapshot = useMemo<PyramidSceneSnapshot>(
    () => ({ teamSteps, stepCount, background, phase: data.phase }),
    [teamSteps, stepCount, background, data.phase],
  )

  const fallback = (
    <div
      data-testid="pyramid-static-fallback"
      className="relative h-full w-full overflow-hidden"
      role="region"
      aria-label="Pyramid climb standings (static)"
    >
      <ol
        className="absolute inset-x-8 bottom-[var(--experience-safe-bottom)] z-20"
        data-testid="pyramid-standings"
      >
        {teamSteps.map((team) => (
          <li
            key={team.teamId}
            data-step={team.step}
            data-rank={team.rank}
            data-step-count={stepCount}
          >
            <span className="inline-block">{team.name}</span>
          </li>
        ))}
      </ol>
    </div>
  )

  return (
    <div
      className="display-stage relative h-full w-full overflow-hidden"
      data-testid="pyramid-display"
      data-presenter-layout="experience-immersive"
      style={{
        background: "var(--pyramid-sky)",
        ["--experience-safe-top" as string]:
          "var(--experience-safe-top, 4.75rem)",
        ["--experience-safe-bottom" as string]:
          "var(--experience-safe-bottom, 7.5rem)",
        ["--experience-safe-bottom-pad" as string]:
          "var(--experience-safe-bottom, 0.75rem)",
        ["--experience-safe-left" as string]:
          "var(--experience-safe-left, 0.75rem)",
        ["--experience-safe-right" as string]:
          "var(--experience-safe-right, 0.75rem)",
      }}
    >
      {/* z=0 full-bleed game canvas — never a flow sibling under HUD */}
      <ExperienceCanvasHost<PyramidSceneSnapshot, PyramidSceneStub>
        testId="pyramid-canvas-slot"
        canvasTestId="pyramid-pixi-canvas"
        ariaLabel="Pyramid climb scene"
        className="absolute inset-0"
        quality={quality}
        seed={background.seed}
        recipeVersion={background.recipeVersion}
        defaultRecipeVersion={1}
        phase={data.phase}
        fallback={fallback}
        backgroundToken={PYRAMID_CANVAS_BACKGROUND}
        attach={attachPyramid}
        snapshot={snapshot}
        e2eProbeQueryParam="pyramidE2EProbe"
        e2eProbePropertyName="__razzoozleE2EE"
        collectLayoutDiagnostics={collectPyramidLayoutDiagnostics}
      />

      {/* z=5 decorative atmosphere padding — no pointer capture */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-[5]"
        data-testid="pyramid-atmosphere-overlay"
      />

      {/* z=20 React HUD overlay (pyr-p6-a): transparent root, slots
          pinned to safe-zones so climbers (centre of the canvas) never
          cover question/timer/controls (Design §3). */}
      <div
        data-testid="pyramid-display-hud"
        className="pointer-events-none absolute inset-0 z-20"
      >
        <PyramidPresenterHud
          variant="overlay"
          teams={teamSteps}
          stepCount={stepCount}
        />
      </div>
    </div>
  )
}

export default PyramidDisplay
