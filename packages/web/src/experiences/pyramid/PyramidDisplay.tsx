/**
 * Pyramid presenter display — content-free (never question text).
 * Reads only the climb projection from the game:experience envelope.
 * Design: docs/design/pyramid-maya-design.md §3.
 * Contract: docs/design/pyramid-wps/contracts/client-contract.md §6.
 *
 * pyr-p3-e (this wave): Mounts the procedural PyramidScene via the generic
 * `ExperienceCanvasHost` (CORE-4). The fallback is the static standings strip
 * from pyr-p2-c — team names/steps render inside the live scene as climber
 * position labels, so the DOM overlay is redundant on the live path.
 *
 * KNOWN ISSUE (pyr-p3-c Lücke): PyramidScene.ts uses 'teams' but the contract
 * specifies 'teamSteps'. This display bridges the gap with a scene adapter
 * that wraps the scene to satisfy the contract. See WP-REPORT.
 */
import { useMemo } from "react"

import type {
  ExperienceTransition,
  PyramidBackground,
  PyramidTeamState,
} from "@razzoozle/common/types/game/experience"

import {
  ExperienceCanvasHost,
  type ExperienceAttachFn,
  type ExperienceRenderQuality,
  type ExperienceScene,
} from "../_core/pixi-host"
import { useSceneAmbient } from "@razzoozle/web/features/game/hooks/useSceneAmbient"
import {
  attachPyramidPixiApplication,
  PYRAMID_CANVAS_BACKGROUND,
  type AttachPyramidPixiOptions,
  type HostedPyramidScene,
  type PyramidPixiEnvironment,
} from "./attachPyramidPixiApplication"
import type { PyramidSceneSnapshot as PyramidSceneInternalSnapshot } from "./rendering/PyramidScene"
import { PyramidPresenterHud } from "./PyramidPresenterHud"
import { PyramidItemButtons } from "@razzoozle/web/features/game/items/PyramidItemButtons"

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
 * Contract-compliant snapshot shape (matches the binding contract).
 * Maps to PyramidScene's internal shape via adapter.
 */
export interface PyramidSceneSnapshot {
  teamSteps: PyramidTeamState[]
  stepCount: number
  background: PyramidBackground
  phase?: string
}

/**
 * Wrapper scene that adapts HostedPyramidScene (which uses 'teams') to
 * PyramidSceneSnapshot (which uses 'teamSteps'). This satisfies both the
 * contract and the internal scene implementation.
 *
 * TODO (pyr-p3-c): PyramidScene.ts should use 'teamSteps' to match the contract.
 */
function createAdaptedScene(
  innerScene: HostedPyramidScene,
): ExperienceScene<PyramidSceneSnapshot> {
  return {
    updateSnapshot(contractSnapshot: PyramidSceneSnapshot) {
      const internalSnapshot: PyramidSceneInternalSnapshot = {
        teamSteps: contractSnapshot.teamSteps,
        stepCount: contractSnapshot.stepCount,
        background: contractSnapshot.background,
        phase: contractSnapshot.phase,
      }
      innerScene.updateSnapshot(internalSnapshot)
    },
    updateLayout(width: number, height: number) {
      innerScene.updateLayout(width, height)
    },
    destroy() {
      innerScene.destroy()
    },
  }
}

/**
 * Minimal DOM-level layout probe (canvas rect only). No §16.2-style
 * immersive-layout contract exists for pyramid yet this wave — mirrors
 * DeepSea's lightweight inline helper.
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
 * Attach wrapper: forwards the resolved quality + options to
 * `attachPyramidPixiApplication` (Application init, palette resolution, and
 * scene factory all stay there), then wraps the result to match the contract.
 * Pattern: DeepSeaDisplay's `attachTrench`.
 */
const attachPyramid: ExperienceAttachFn<
  ExperienceScene<PyramidSceneSnapshot>,
  AttachPyramidPixiOptions,
  PyramidPixiEnvironment
> = async (canvas, opts) => {
  const inject = opts.attachOptions
  const result = await attachPyramidPixiApplication(
    canvas,
    {
      ...inject,
      quality: inject?.quality ?? opts.quality,
      onReady: inject?.onReady,
    },
    opts.environment,
  )

  const adaptedScene = createAdaptedScene(result.scene)

  if (inject?.onReady) {
    inject.onReady(result.app, result.scene)
  }
  opts.onReady(result.app, result.scene)

  return {
    scene: adaptedScene,
    dispose: result.dispose,
  }
}

export function PyramidDisplay({ data, quality }: PyramidDisplayProps) {
  const teamSteps: PyramidTeamState[] = data.payload?.data?.teamSteps ?? []
  const stepCount: number = data.payload?.data?.stepCount ?? 0
  const isFinalStretch: boolean = data.payload?.data?.isFinalStretch ?? false
  const background: PyramidBackground =
    data.payload?.data?.background ?? DEFAULT_PYRAMID_BACKGROUND

  // Background ambient loop — under the cue sounds, respects global mute.
  useSceneAmbient("/sounds/ambient/pyramid-ambient.mp3")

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
      className="relative h-full w-full overflow-hidden"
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
      <ExperienceCanvasHost<
        PyramidSceneSnapshot,
        ExperienceScene<PyramidSceneSnapshot>,
        AttachPyramidPixiOptions,
        PyramidPixiEnvironment
      >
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
          isFinalStretch={isFinalStretch}
        />

        {/* Item buttons (WP p0-add-items-skeleton). The kit itself lives in
            packages/web/src/features/game/items/; this is purely a mount
            point that pipes `data.phase` through and pins the cluster
            bottom-centre inside the safe-zone. The component reads
            pyramidPlayerStatus itself and renders nothing when the
            player is not in a Pyramid game. */}
        <div
          data-testid="pyramid-item-buttons-slot"
          className="pointer-events-auto absolute z-20"
          style={{
            bottom: "var(--experience-safe-bottom-pad, 0.75rem)",
            left: "50%",
            transform: "translateX(-50%)",
          }}
        >
          <PyramidItemButtons phase={data.phase} />
        </div>
      </div>
    </div>
  )
}

export default PyramidDisplay
