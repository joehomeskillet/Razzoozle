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
 * answer counters (dshud-1). Rank pills are hidden (Pixi HUD shows them instead).
 */
import { useMemo } from "react"
import { useTranslation } from "react-i18next"

import type {
  DeepSeaBackground,
  DeepSeaPlayerState,
  ExperienceTransition,
} from "@razzoozle/common/types/game/experience"

import {
  ExperienceCanvasHost,
  type ExperienceAttachFn,
  type ExperienceFinaleCallbacks,
  type ExperienceRenderQuality,
} from "../_core/pixi-host"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { useRowsThatFit } from "@razzoozle/web/features/game/hooks/useRowsThatFit"
import { useSceneAmbient } from "@razzoozle/web/features/game/hooks/useSceneAmbient"
import { usePresenterProgress } from "../_core/usePresenterProgress"
import {
  attachTrenchPixiApplication,
  DEEP_SEA_CANVAS_BACKGROUND,
  type AttachTrenchPixiOptions,
  type HostedTrenchScene,
  type TrenchPixiEnvironment,
} from "./attachTrenchPixiApplication"
import type { TrenchSceneSnapshot } from "./rendering/TrenchScene"
import { DeepSeaPresenterHud } from "./DeepSeaPresenterHud"

export interface DeepSeaDisplayProps extends ExperienceFinaleCallbacks {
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
      signal: opts.signal,
      quality: inject?.quality ?? opts.quality,
      onReady: (handle, nextScene) => {
        inject?.onReady?.(handle, nextScene)
        opts.onReady(handle, nextScene)
      },
    },
    opts.environment,
  )
}

function DeepSeaFallback({ players }: { players: DeepSeaPlayerState[] }) {
  const { t } = useTranslation(["experience_hud", "game"], { useSuspense: false })
  const display = useGameAudience() === "display"
  const { list, hint, count, hintHeight } = useRowsThatFit(display, players.length, players[0]?.playerId)
  // Keep a row to measure when the first players arrive in an empty fallback.
  const visible = players.slice(0, Math.max(1, count))
  const missing = players.length - visible.length

  return (
    <div
      data-testid="deep-sea-static-fallback"
      className="relative h-full w-full overflow-hidden"
      role="region"
      aria-label={t("display.deepSeaTrenchScene")}
    >
      <div
        className="absolute inset-x-8 z-20 text-stage-label leading-tight text-field-ink"
        style={{
          top: "var(--experience-safe-top, 4.75rem)",
          bottom: "var(--experience-safe-bottom, 7.5rem)",
        }}
      >
        <ol
          ref={list}
          className={`grid h-full auto-rows-min grid-cols-1 gap-1 ${display ? "content-end overflow-hidden" : "content-start overflow-y-auto"}`}
          data-testid="deep-sea-standings"
          tabIndex={!display && players.length > 0 ? 0 : undefined}
          style={{ paddingBottom: missing > 0 ? hintHeight : undefined }}
        >
          {visible.map((p) => (
            <li
              key={p.playerId}
              data-progress={p.progress}
              data-rank={p.rank}
              className="flex items-center gap-3 rounded-theme border-2 border-hairline bg-surface px-3.75"
            >
              <span className="shrink-0 py-1.75 tabular-nums">{`${p.rank}.`}</span>
              <span title={p.name} className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
              <span className="shrink-0 tabular-nums">{`${p.score} ${t("game:podium.points")}`}</span>
            </li>
          ))}
        </ol>
        {display && (
          <p ref={hint} className={`absolute inset-x-0 bottom-0 bg-surface px-3 pt-2 ${missing === 0 ? "invisible" : ""}`}>
            {missing > 0 ? t("game:leaderboard.andMore", { count: missing }) : "\u00a0"}
          </p>
        )}
      </div>
    </div>
  )
}

export function DeepSeaDisplay({
  data,
  quality,
  onSceneReady,
  onFinaleShown,
}: DeepSeaDisplayProps) {
  const { t } = useTranslation(["experience_hud", "game"], { useSuspense: false })
  const audience = useGameAudience()
  const race = data.payload?.mode === "deepSea" ? data.payload.data : undefined
  const players: DeepSeaPlayerState[] = race?.players ?? []
  const background = race?.background ?? DEFAULT_DEEP_SEA_BACKGROUND

  // Background ambient loop — under the cue sounds, respects global mute.
  useSceneAmbient("/sounds/ambient/deepsea-ambient.mp3")

  const { countdown, answerCounter, phaseIndicator } = usePresenterProgress(
    data,
    players.length,
    players.filter((player) => player.answered).length,
  )

  const snapshot = useMemo<TrenchSceneSnapshot>(
    () => ({ players, background, phase: data.phase, questionCount: phaseIndicator?.total }),
    [players, background, data.phase, phaseIndicator?.total],
  )

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      data-testid="deep-sea-display"
      style={{ background: "var(--deep-sea-water-mid)" }}
    >
      <ExperienceCanvasHost<
        TrenchSceneSnapshot,
        HostedTrenchScene,
        AttachTrenchPixiOptions,
        TrenchPixiEnvironment
      >
        testId="deep-sea-canvas-slot"
        canvasTestId="deep-sea-pixi-canvas"
        ariaLabel={t("display.deepSeaTrenchScene")}
        className="absolute inset-0"
        quality={quality}
        seed={background.seed}
        recipeVersion={background.recipeVersion}
        defaultRecipeVersion={1}
        phase={data.phase}
        onSceneReady={onSceneReady}
        onFinaleShown={onFinaleShown}
        fallback={<DeepSeaFallback players={players} />}
        backgroundToken={DEEP_SEA_CANVAS_BACKGROUND}
        attach={attachTrench}
        attachOptions={{ moreLabel: (count) => t("game:leaderboard.andMore", { count }) }}
        snapshot={snapshot}
        e2eProbeQueryParam="deepSeaE2EProbe"
        e2eProbePropertyName="__razzoozleDeepSeaE2E"
        collectLayoutDiagnostics={collectDeepSeaLayoutDiagnostics}
      />

      {/* Presenter HUD overlay — rank pills hidden (Pixi HUD shows them).
          Question progress, timer and answer counter remain visible.

          NOTE: statusBanner is intentionally omitted from DeepSeaPresenterHud props.
          No envelope-backed signal (phase/lead-change/streak) has a verified UX source.
          Pyramid & FlowerBattle PresenterHuds follow the same pattern (grep confirms
          no statusBanner in their Display call-sites). Aligns with Razzoozle issue
          dspol-2b decision to close the gap via documentation rather than implement
          new event logic. The Hud retains the optional prop for future use;
          DeepSeaDisplay simply does not exercise it today. See dsbug-2 (b2e923c1b)
          for precedent. */}
      <div data-testid="deep-sea-display-hud" className="pointer-events-none absolute inset-0 z-20">
        <DeepSeaPresenterHud
          players={players}
          phaseIndicator={audience === "display" || (data.phase === "question" && countdown) ? phaseIndicator : undefined}
          countdown={data.phase === "question" ? countdown : undefined}
          answerCounter={answerCounter}
          hideRankPills={true}
          variant="overlay"
        />
      </div>
    </div>
  )
}

export default DeepSeaDisplay
