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
import { useCallback, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { EVENTS } from "@razzoozle/common/constants"
import { computeClockOffset } from "@razzoozle/common/utils/clock-sync"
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
import { useSceneAmbient } from "@razzoozle/web/features/game/hooks/useSceneAmbient"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import type { CountdownDisplayProps } from "../shared/hud/CountdownDisplay"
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
      quality: inject?.quality ?? opts.quality,
      onReady: (handle, nextScene) => {
        inject?.onReady?.(handle, nextScene)
        opts.onReady(handle, nextScene)
      },
    },
    opts.environment,
  )
}

export function DeepSeaDisplay({
  data,
  quality,
  onSceneReady,
  onFinaleShown,
}: DeepSeaDisplayProps) {
  const { t } = useTranslation(["experience_hud", "game"])
  const race = data.payload?.mode === "deepSea" ? data.payload.data : undefined
  const players: DeepSeaPlayerState[] = race?.players ?? []
  const background = race?.background ?? DEFAULT_DEEP_SEA_BACKGROUND

  // Background ambient loop — under the cue sounds, respects global mute.
  useSceneAmbient("/sounds/ambient/deepsea-ambient.mp3")

  const syncedClockOffset = useLowLatencyStore((state) =>
    state.synced ? state.offsetMs : null,
  )
  const [healthClockOffset, setHealthClockOffset] = useState<number | null>(null)
  const clockOffsetMs = syncedClockOffset ?? healthClockOffset
  const [tickingCountdown, setTickingCountdown] =
    useState<CountdownDisplayProps>()

  const { phaseDurationMs, phaseStartedAtServerMs } = data
  useEffect(() => {
    if (
      clockOffsetMs !== null ||
      phaseStartedAtServerMs == null ||
      !Number.isFinite(phaseStartedAtServerMs) ||
      phaseDurationMs == null ||
      !Number.isFinite(phaseDurationMs) ||
      phaseDurationMs <= 0
    ) {
      return
    }

    // Paired displays cannot use player/manager clock pings. Rust health returns
    // a server timestamp without authentication or a database query.
    const controller = new AbortController()
    const clientSendMonoMs = monoNow()
    const timeoutMs = 2000
    const timeout = setTimeout(() => controller.abort(), timeoutMs)
    void fetch("/api/v1/health", {
      cache: "no-store",
      credentials: "omit",
      signal: controller.signal,
    })
      .then(async (response) => {
        const clientRecvMonoMs = monoNow()
        if (!response.ok || clientRecvMonoMs - clientSendMonoMs > timeoutMs) return
        const { ts }: { ts?: unknown } = await response.json()
        if (controller.signal.aborted || typeof ts !== "string") return

        const sample = computeClockOffset([
          { clientSendMonoMs, clientRecvMonoMs, serverNowMs: Date.parse(ts) },
        ])
        if (sample) setHealthClockOffset(sample.offsetMs)
      })
      .catch(() => {
        // Local timing stays available if the health route cannot be reached.
      })
      .finally(() => clearTimeout(timeout))

    return () => {
      clearTimeout(timeout)
      controller.abort()
    }
  }, [clockOffsetMs, phaseDurationMs, phaseStartedAtServerMs])

  useEffect(() => {
    // Only tick if we have a valid duration and phase start time
    if (
      phaseDurationMs == null ||
      !Number.isFinite(phaseDurationMs) ||
      phaseDurationMs < 0 ||
      phaseStartedAtServerMs == null ||
      !Number.isFinite(phaseStartedAtServerMs)
    ) {
      setTickingCountdown(undefined)
      return
    }

    let timer: ReturnType<typeof setTimeout>
    const updateCountdown = () => {
      clearTimeout(timer)
      const now = clockOffsetMs === null ? Date.now() : monoNow() + clockOffsetMs
      const endTime = phaseStartedAtServerMs + phaseDurationMs
      const remainingMs = Math.min(phaseDurationMs, Math.max(0, endTime - now))
      const seconds = Math.ceil(remainingMs / 1000)
      const variant = remainingMs <= phaseDurationMs / 4 ? "critical" : "default"
      setTickingCountdown((previous) =>
        previous?.seconds === seconds && previous.variant === variant
          ? previous
          : { seconds, variant },
      )
      if (remainingMs > 0 && !document.hidden) {
        const next = Math.max((seconds - 1) * 1000, variant === "default" ? phaseDurationMs / 4 : 0)
        timer = setTimeout(updateCountdown, Math.max(1, Math.ceil(endTime - now - next)))
      }
    }
    updateCountdown()
    document.addEventListener("visibilitychange", updateCountdown)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", updateCountdown)
    }
  }, [
    phaseDurationMs,
    phaseStartedAtServerMs,
    clockOffsetMs,
  ])

  const countdown =
    tickingCountdown ??
    (phaseDurationMs != null && Number.isFinite(phaseDurationMs) && phaseDurationMs > 0
      ? { seconds: Math.ceil(phaseDurationMs / 1000) }
      : undefined)

  const isQuestion = data.phase === "question"
  const isBeforeReveal = isQuestion || data.phase === "intro"
  const phaseIndicator =
    data.answered != null &&
    data.total != null &&
    Number.isFinite(data.answered) &&
    Number.isFinite(data.total) &&
    data.total > 0
      ? {
          current: Math.min(
            data.total,
            Math.max(1, data.answered + (isBeforeReveal ? 1 : 0)),
          ),
          total: data.total,
        }
      : undefined

  // The race snapshot seeds joins/reconnects. Answer events update the active question.
  const [liveAnswers, setLiveAnswers] = useState<{
    startedAt?: number
    question?: number
    count: number
  }>()
  const question = phaseIndicator?.current
  const onPlayerAnswer = useCallback(
    (count: number) => {
      if (isQuestion && Number.isFinite(count)) {
        setLiveAnswers({ startedAt: phaseStartedAtServerMs, question, count })
      }
    },
    [isQuestion, phaseStartedAtServerMs, question],
  )
  useEvent(EVENTS.GAME.PLAYER_ANSWER, onPlayerAnswer)

  const liveCount =
    liveAnswers &&
    liveAnswers.startedAt === phaseStartedAtServerMs &&
    liveAnswers.question === question
      ? liveAnswers.count
      : undefined
  const answerCounter =
    isQuestion && race
      ? {
          answered: Math.min(
            players.length,
            liveCount ?? players.filter((player) => player.answered).length,
          ),
          total: players.length,
        }
      : undefined

  const snapshot = useMemo<TrenchSceneSnapshot>(
    () => ({ players, background, phase: data.phase, questionCount: phaseIndicator?.total }),
    [players, background, data.phase, phaseIndicator?.total],
  )

  const fallback = (
    <div
      data-testid="deep-sea-static-fallback"
      className="relative h-full w-full overflow-hidden"
      role="region"
      aria-label={t("display.deepSeaTrenchScene")}
    >
      <ol
        className="absolute inset-x-8 z-20 space-y-1 overflow-y-auto text-[var(--game-fg)]"
        data-testid="deep-sea-standings"
        tabIndex={players.length > 0 ? 0 : undefined}
        style={{
          bottom: "var(--experience-safe-bottom, 7.5rem)",
          maxHeight:
            "calc(100% - var(--experience-safe-top, 4.75rem) - var(--experience-safe-bottom, 7.5rem))",
        }}
      >
        {players.map((p) => (
          <li
            key={p.playerId}
            data-progress={p.progress}
            data-rank={p.rank}
            className="flex items-center gap-3 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] px-4 py-2"
          >
            <span className="shrink-0 tabular-nums">{`${p.rank}.`}</span>
            <span className="min-w-0 flex-1 wrap-anywhere font-semibold">{p.name}</span>
            <span className="shrink-0 tabular-nums">{`${p.score} ${t("game:podium.points")}`}</span>
          </li>
        ))}
      </ol>
    </div>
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
        fallback={fallback}
        backgroundToken={DEEP_SEA_CANVAS_BACKGROUND}
        attach={attachTrench}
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
          phaseIndicator={phaseIndicator}
          countdown={countdown}
          answerCounter={answerCounter}
          hideRankPills={true}
          variant="overlay"
        />
      </div>
    </div>
  )
}

export default DeepSeaDisplay
