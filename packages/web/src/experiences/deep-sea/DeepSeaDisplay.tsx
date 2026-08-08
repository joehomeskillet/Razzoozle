/**
 * DeepSea presenter display — content-free (never question text).
 * Reads only the race projection from the game:experience envelope.
 * Design: docs/design/tiefsee-fischrennen-design.md §3.
 *
 * Scene Wave 3 / Task 5: mounts the procedural TrenchScene via the generic
 * `ExperienceCanvasHost` (CORE-4). The Task-2 fish-standings strip becomes
 * the static/error fallback — player names/progress already render inside
 * the live scene as fish name labels (rendering/fishSlot.ts), so showing
 * them a second time as a DOM overlay would be redundant on the live path.
 *
 * HUD overlay: DeepSeaPresenterHud mounts as an absolute overlay above the
 * canvas, rendering live fish rankings, status messages, countdown timer, and
 * answer counters (dshud-1).
 */
import { useMemo } from "react"

import type {
  DeepSeaBackground,
  DeepSeaPlayerState,
  ExperienceTransition,
} from "@razzoozle/common/types/game/experience"

import {
  ExperienceCanvasHost,
  type ExperienceAttachFn,
  type ExperienceRenderQuality,
} from "../_core/pixi-host"
import { useSceneAmbient } from "@razzoozle/web/features/game/hooks/useSceneAmbient"
import {
  attachTrenchPixiApplication,
  DEEP_SEA_CANVAS_BACKGROUND,
  type AttachTrenchPixiOptions,
  type HostedTrenchScene,
  type TrenchPixiEnvironment,
} from "./attachTrenchPixiApplication"
import type { TrenchSceneSnapshot } from "./rendering/TrenchScene"
import { DeepSeaPresenterHud } from "./DeepSeaPresenterHud"

export interface DeepSeaDisplayProps {
  data: ExperienceTransition
  /** Render quality tier — omitted defaults to "high" (see ExperienceCanvasHost). */
  quality?: ExperienceRenderQuality
}

/** Deterministic fallback background when the envelope has none yet. */
const DEFAULT_DEEP_SEA_BACKGROUND: DeepSeaBackground = {
  seed: "0",
  recipeVersion: 1,
}

/**
 * Minimal DOM-level layout probe (canvas rect only). No §16.2-style
 * immersive-layout contract exists for deep-sea yet this wave — unlike
 * Garden's collectGardenExperienceLayoutDiagnostics, this stays a small
 * inline helper rather than a new diagnostics module.
 */
function collectDeepSeaLayoutDiagnostics(canvas: HTMLCanvasElement): {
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
 * Attach wrapper: forwards the resolved quality + test-injected options to
 * `attachTrenchPixiApplication` (Application init, palette resolution, and
 * scene factory all stay there, untouched), then reports back through the
 * generic host's `onReady` callback alongside any test-injected `onReady`.
 * Pattern: GardenBattleCanvasHost's `attachGarden`.
 */
const attachTrench: ExperienceAttachFn<
  HostedTrenchScene,
  AttachTrenchPixiOptions,
  TrenchPixiEnvironment
> = (canvas, opts) => {
  const inject = opts.attachOptions
  return attachTrenchPixiApplication(
    canvas,
    {
      ...inject,
      quality: inject?.quality ?? opts.quality,
      onReady: (handle, nextScene) => {
        inject?.onReady?.(handle, nextScene)
        opts.onReady(handle, nextScene)
      },
    },
    opts.environment,
  )
}

export function DeepSeaDisplay({ data, quality }: DeepSeaDisplayProps) {
  const players: DeepSeaPlayerState[] = data.payload?.data?.players ?? []
  const background: DeepSeaBackground =
    data.payload?.data?.background ?? DEFAULT_DEEP_SEA_BACKGROUND

  // Background ambient loop — under the cue sounds, respects global mute.
  useSceneAmbient("/sounds/ambient/deepsea-ambient.mp3")

  const countdown =
    data.phaseDurationMs != null && Number.isFinite(data.phaseDurationMs) && data.phaseDurationMs > 0
      ? { seconds: Math.max(0, Math.round(data.phaseDurationMs / 1000)) }
      : undefined

  const answerCounter =
    data.answered != null && data.total != null &&
    Number.isFinite(data.answered) && Number.isFinite(data.total)
      ? { answered: Math.max(0, data.answered), total: Math.max(0, data.total) }
      : undefined

  const snapshot = useMemo<TrenchSceneSnapshot>(
    () => ({ players, background, phase: data.phase }),
    [players, background, data.phase],
  )

  const fallback = (
    <div
      data-testid="deep-sea-static-fallback"
      className="relative h-full w-full overflow-hidden"
      role="region"
      aria-label="Deep-Sea trench scene (static)"
    >
      <ol
        className="absolute inset-x-8 bottom-[var(--experience-safe-bottom)] z-20"
        data-testid="deep-sea-standings"
      >
        {players.map((p) => (
          <li key={p.playerId} data-progress={p.progress} data-rank={p.rank}>
            <span
              className="inline-block"
              style={{ marginInlineStart: `${Math.round(p.progress * 100)}%` }}
            >
              {p.name}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      data-testid="deep-sea-display"
      style={{
        background: "var(--deep-sea-water-mid)",
        ["--experience-safe-top" as string]: "var(--experience-safe-top, 4rem)",
        ["--experience-safe-bottom" as string]:
          "var(--experience-safe-bottom, 4rem)",
      }}
    >
      <ExperienceCanvasHost<
        TrenchSceneSnapshot,
        HostedTrenchScene,
        AttachTrenchPixiOptions,
        TrenchPixiEnvironment
      >
        testId="deep-sea-canvas-slot"
        canvasTestId="deep-sea-pixi-canvas"
        ariaLabel="Deep-Sea trench scene"
        className="absolute inset-0"
        quality={quality}
        seed={background.seed}
        recipeVersion={background.recipeVersion}
        defaultRecipeVersion={1}
        phase={data.phase}
        fallback={fallback}
        backgroundToken={DEEP_SEA_CANVAS_BACKGROUND}
        attach={attachTrench}
        snapshot={snapshot}
        e2eProbeQueryParam="deepSeaE2EProbe"
        e2eProbePropertyName="__razzoozleDeepSeaE2E"
        collectLayoutDiagnostics={collectDeepSeaLayoutDiagnostics}
      />

      {/* Presenter HUD overlay — renders live fish rankings, status, timer above canvas */}
      <div
        data-testid="deep-sea-hud-overlay"
        className="pointer-events-none absolute inset-0 z-10"
      >
        <DeepSeaPresenterHud
          players={players}
          countdown={countdown}
          answerCounter={answerCounter}
          variant="overlay"
        />
      </div>
    </div>
  )
}

export default DeepSeaDisplay
