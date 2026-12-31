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
import { useMemo, type CSSProperties } from "react"
import { useTranslation } from "react-i18next"

import type {
  ExperienceTransition,
  PyramidBackground,
  PyramidTeamState,
  PyramidItemSpawn,
} from "@razzoozle/common/types/game/experience"

import {
  ExperienceCanvasHost,
  type ExperienceAttachFn,
  type ExperienceFinaleCallbacks,
  type ExperienceRenderQuality,
  type ExperienceScene,
} from "../_core/pixi-host"
import { useSceneAmbient } from "@razzoozle/web/features/game/hooks/useSceneAmbient"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import {
  attachPyramidPixiApplication,
  PYRAMID_CANVAS_BACKGROUND,
  type AttachPyramidPixiOptions,
  type HostedPyramidScene,
  type PyramidPixiEnvironment,
} from "./attachPyramidPixiApplication"
import type { PyramidSceneSnapshot as PyramidSceneInternalSnapshot } from "./rendering/PyramidScene"
import { PyramidPresenterHud } from "./PyramidPresenterHud"
import { usePresenterProgress } from "../_core/usePresenterProgress"

export interface PyramidDisplayProps extends ExperienceFinaleCallbacks {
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
  itemSpawns?: PyramidItemSpawn[]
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
        itemSpawns: contractSnapshot.itemSpawns,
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
      signal: opts.signal,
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

export function PyramidDisplay({ data, quality, onSceneReady, onFinaleShown }: PyramidDisplayProps) {
  const climb = data.payload?.mode === "pyramid" ? data.payload.data : undefined
  const { t } = useTranslation()
  const audience = useGameAudience()
  const wireTeamSteps = climb?.teamSteps
  // The server sends the team id as name. HUD, canvas and fallback all read the
  // name from here; `teamId` stays the stable identity.
  const teamSteps = useMemo<PyramidTeamState[]>(
    () =>
      (wireTeamSteps ?? []).map((team) => ({
        ...team,
        name: t(`game:teams.${team.teamId}`, { defaultValue: team.name }),
      })),
    [wireTeamSteps, t],
  )
  const stepCount = climb?.stepCount ?? 0
  const isFinalStretch = climb?.isFinalStretch ?? false
  const background = climb?.background ?? DEFAULT_PYRAMID_BACKGROUND
  const { countdown, answerCounter, phaseIndicator } = usePresenterProgress(
    data,
    teamSteps.reduce((total, team) => total + team.memberCount, 0),
    teamSteps.reduce((total, team) => total + team.answeredCount, 0),
  )

  // Background ambient loop — under the cue sounds, respects global mute.
  useSceneAmbient("/sounds/ambient/pyramid-ambient.mp3")

  const snapshot = useMemo<PyramidSceneSnapshot>(
    () => ({ teamSteps, stepCount, background, itemSpawns: climb?.itemSpawns, phase: data.phase }),
    [teamSteps, stepCount, background, climb?.itemSpawns, data.phase],
  )

  const fallback = (
    <div
      data-testid="pyramid-static-fallback"
      className="relative h-full w-full overflow-hidden"
      role="region"
      aria-label={t("experience_hud:display.pyramidStandings")}
    >
      <ol
        className="absolute inset-x-8 bottom-[var(--experience-safe-bottom)] z-20 text-stage-label"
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
        // A paired display inherits the immersive layout but has no toolbar.
        "--experience-safe-top": audience === "display" ? "0.75rem" : undefined,
        "--experience-safe-bottom-pad":
          audience === "display" ? undefined : "var(--experience-safe-bottom, 0.75rem)",
      } as CSSProperties}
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
        ariaLabel={t("experience_hud:display.pyramidScene")}
        className="absolute inset-0"
        quality={quality}
        seed={background.seed}
        recipeVersion={background.recipeVersion}
        defaultRecipeVersion={1}
        phase={data.phase}
        onSceneReady={onSceneReady}
        onFinaleShown={onFinaleShown}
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
          rules={data.phase === "game_complete" ? "finale" : data.phase === "intro" && data.answered === 0 ? "intro" : undefined}
          isFinalStretch={isFinalStretch}
          phaseIndicator={audience === "display" || (data.phase === "question" && countdown) ? phaseIndicator : undefined}
          countdown={data.phase === "question" ? countdown : undefined}
          answerCounter={answerCounter}
        />
      </div>
    </div>
  )
}

export default PyramidDisplay
