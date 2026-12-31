/**
 * GardenBattleCanvasHost — Flower Battle adapter over the generic
 * `ExperienceCanvasHost` (CORE-4, `_core/pixi-host`) for the presenter scene
 * (WP-02 / WP-PIX-05B / ADR-013).
 *
 * The generic host owns mount/resize/visibility/destroy, refs-against-
 * reattach, the error boundary, the render-quality resolver, snapshot
 * threading, and the guarded E2E probe. This adapter keeps every FLB-visible
 * behaviour and prop surface (`GardenBattleCanvasHostProps`) unchanged: it
 * maps `teams`/`season` into the live snapshot, buffers the last non-empty
 * roster, and injects the FLB-specific fallback markup, background token,
 * asset-loading `attach` wrapper, and team/event overlays.
 *
 * Also hosts the FlowerEventBubble overlay (WP-D-2 / SDD §20.5): subscribes to
 * the S2C `game:flowerBattle:powerupApplied` envelope, surfaces a transient
 * comic speech bubble in the safe area, and advances the queue on auto-dismiss.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import type { Application } from "pixi.js"
import { useTranslation } from "react-i18next"

import { EVENTS } from "@razzoozle/common/constants"
import { collectGardenExperienceLayoutDiagnostics } from "./experienceLayoutDiagnostics"
import type { PowerupApplied } from "@razzoozle/common/types/game/socket"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useSceneAmbient } from "@razzoozle/web/features/game/hooks/useSceneAmbient"

import {
  ExperienceCanvasHost,
  resolveExperienceRenderQuality,
  useExperienceCanvasHost,
  type ExperienceAttachFn,
  type ExperienceFinaleCallbacks,
} from "../_core/pixi-host"
import { CURRENT_GARDEN_RECIPE_VERSION } from "./background"
import {
  attachGardenPixiApplication,
  type AttachGardenPixiOptions,
  type GardenPixiEnvironment,
} from "./attachGardenPixiApplication"
import {
  EVENT_BUBBLE_VISIBLE_MS,
  FlowerEventBubble,
  type FlowerEventBubbleEvent,
} from "./FlowerEventBubble"
import { FlowerGardenScene } from "./FlowerGardenScene"
import { GardenTeamOverlay } from "./GardenTeamOverlay"
import type { FlowerBattleTeamState } from "./flower-battle-scene.types"
import {
  GARDEN_CANVAS_BACKGROUND,
  type GardenBattleCanvasHostProps,
  type GardenPixiHookValue,
  type GardenRenderQuality,
  type GardenScene,
  type GardenSceneLiveSnapshot,
} from "./garden-pixi.types"
import type { GardenSceneSeasonSnapshot } from "./rendering/GardenScene"

/** URLSearchParams flag that enables the canvas-local E2E identity probe. */
const GARDEN_E2E_PROBE_PARAM = "gardenE2EProbe"

/** Non-enumerable property name attached to the host canvas only. */
const GARDEN_E2E_PROBE_PROPERTY = "__razzoozleGardenE2E"

const QUEUED_BUBBLE_VISIBLE_MS = 900

/**
 * Access the live Pixi Application / scene from a descendant of
 * GardenBattleCanvasHost. Outside the host tree returns the idle defaults.
 */
export function useGardenPixiApplication(): GardenPixiHookValue {
  return useExperienceCanvasHost() as unknown as GardenPixiHookValue
}

export type { GardenBattleCanvasHostProps, GardenRenderQuality }

/** Resolve quality: static wins; reduced-motion demotes high → low. */
export const resolveGardenRenderQuality = resolveExperienceRenderQuality

interface StaticFallbackProps {
  teams: GardenBattleCanvasHostProps["teams"]
  seed?: number | string
  recipeVersion?: number | string
  fallback?: ReactNode
  reason: "static" | "error"
  /** The power-up message, which the scene itself does not know. */
  bubble: ReactNode
}

function GardenStaticFallback({
  teams,
  seed = 0,
  recipeVersion = CURRENT_GARDEN_RECIPE_VERSION,
  fallback,
  reason,
  bubble,
}: StaticFallbackProps) {
  const { t } = useTranslation()
  return (
    <div
      data-testid="garden-static-fallback"
      data-fallback-reason={reason}
      className="bg-surface relative h-full w-full overflow-hidden"
      role="region"
      aria-label={t("experience_hud:display.flowerGardenStatic")}
    >
      {fallback ?? (
        <FlowerGardenScene
          staticMode
          seed={seed}
          recipeVersion={recipeVersion}
          teams={teams}
        />
      )}
      {bubble}
    </div>
  )
}

/**
 * Builds the reason-aware GardenStaticFallback as a function fallback: the
 * host calls it synchronously with its own current `error` (top-level
 * static/attach-failure path) or the error boundary calls it synchronously
 * with the error it just caught (render-crash path) — both resolve
 * `reason` on the very first paint, no context round-trip / extra render.
 */
function makeGardenFallback(
  props: Omit<StaticFallbackProps, "reason">,
): (error: Error | null) => ReactNode {
  return (error) => (
    <GardenStaticFallback {...props} reason={error ? "error" : "static"} />
  )
}

export interface GardenBattleCanvasHostInternalProps
  extends GardenBattleCanvasHostProps, ExperienceFinaleCallbacks {
  /** Test-only: inject attach options (Application/scene factories). */
  attachOptions?: AttachGardenPixiOptions
  /** Test-only: inject browser environment for attach. */
  environment?: GardenPixiEnvironment
}

/**
 * Map a POWERUP_APPLIED envelope to the minimal presenter bubble payload. Drops
 * the gameId and applied result. Self-buffs can also carry a targetTeamId.
 */
const toBubbleEvent = (payload: PowerupApplied): FlowerEventBubbleEvent | null => {
  if (!payload || typeof payload.sourceTeamId !== "string") return null
  const isAttack = payload.optionId === "acid_rain" || payload.optionId === "locust_swarm"
  return {
    teamId: payload.sourceTeamId,
    powerupType: payload.optionId as FlowerEventBubbleEvent["powerupType"],
    targetTeamId: isAttack && typeof payload.targetTeamId === "string"
      ? payload.targetTeamId
      : undefined,
    issuedAtServerMs: Date.now(),
  }
}

/**
 * Attach wrapper: forwards the resolved quality + test-injected options to
 * `attachGardenPixiApplication` (asset loading, scene factory, background
 * token resolution all stay there, untouched), then reports back through the
 * generic host's `onReady` callback alongside any test-injected `onReady`.
 */
const attachGarden: ExperienceAttachFn<
  GardenScene,
  AttachGardenPixiOptions,
  GardenPixiEnvironment
> = (canvas, opts) => {
  const inject = opts.attachOptions
  return attachGardenPixiApplication(
    canvas,
    {
      ...inject,
      signal: opts.signal,
      // Forward the resolved quality tier (V3 QUALITY): an injected
      // test quality still wins, but production callers previously had
      // no quality on the wire at all (inject is undefined outside
      // tests), so explicit quality='medium'|'low' never reached
      // createGardenScene's atmosphere input.
      quality: inject?.quality ?? opts.quality,
      onReady: (handle, nextScene) => {
        inject?.onReady?.(handle, nextScene)
        opts.onReady(handle, nextScene)
      },
    },
    opts.environment,
  )
}

/**
 * React host for the Pixi garden canvas. Default quality path initializes
 * PixiJS; `quality="static"` or init errors fall back to FlowerGardenScene.
 */
export function GardenBattleCanvasHost({
  teams,
  quality,
  onReady,
  onError,
  onSceneReady,
  onFinaleShown,
  className = "",
  seed,
  recipeVersion,
  phase,
  season,
  fallback,
  attachOptions,
  environment,
  winnerTeamIds,
}: GardenBattleCanvasHostInternalProps) {
  const { t } = useTranslation()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const teamSnapshotRef = useRef<GardenBattleCanvasHostProps["teams"]>([])
  // FB-HUD4: live viewport size for the team-card overlay. Re-measured on
  // mount + every resize via ResizeObserver so card positions track the
  // canvas during fullscreen / window resize.
  const [overlayViewport, setOverlayViewport] = useState<{
    width: number
    height: number
  }>({ width: 0, height: 0 })
  // WP-D-2: transient presenter event surfaced as a comic speech bubble
  // (SDD §20.5). Show each event in arrival order, one at a time.
  const [bubbleEvents, setBubbleEvents] = useState<FlowerEventBubbleEvent[]>([])
  const currentEvent = bubbleEvents[0] ?? null

  // Background ambient loop — under the cue sounds, respects global mute.
  useSceneAmbient("/sounds/ambient/garden-ambient.mp3")

  const dismissBubble = useCallback(() => {
    setBubbleEvents((events) => events.slice(1))
  }, [])

  const renderedTeams =
    teams.length > 0 ? teams : teamSnapshotRef.current

  // Keep the last non-empty roster for transient wire glitches. This avoids
  // empty packets blanking HUD cards while Pixi/overlay re-anchor.
  useEffect(() => {
    if (teams.length <= 0) return
    teamSnapshotRef.current = teams.map((team: FlowerBattleTeamState) => ({
      ...team,
    }))
  }, [teams])

  // A stable listener stays subscribed while the queue advances.
  const enqueueBubble = useCallback((payload: PowerupApplied) => {
    const next = toBubbleEvent(payload)
    if (next) setBubbleEvents((events) => [...events, next])
  }, [])
  useEvent(EVENTS.FLOWER_BATTLE.POWERUP_APPLIED, enqueueBubble)

  // FB-HUD4: track host size for the per-plant overlay positioning.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const update = () => {
      const rect =
        typeof host.getBoundingClientRect === "function"
          ? host.getBoundingClientRect()
          : ({ width: 0, height: 0 } as DOMRect)
      const next = {
        width: Math.round(rect.width ?? 0),
        height: Math.round(rect.height ?? 0),
      }
      // Ignore transient 0x0 measurements during mount/read-to-ready handoff.
      // Keeping prior overlay dimensions avoids one-frame disappearances on
      // initial paint.
      setOverlayViewport((current) => {
        if (next.width > 0 && next.height > 0) return next
        return current
      })
    }
    update()
    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(update)
      ro.observe(host)
    }
    return () => ro?.disconnect()
  }, [])

  // Same dependency set as the pre-extraction updateSnapshot effect
  // ([scene, renderedTeams, phase, seed, season]) minus `scene` — the
  // generic host now owns the scene-identity half of that comparison.
  const snapshot = useMemo<GardenSceneLiveSnapshot>(() => {
    const seasonSnapshot: GardenSceneSeasonSnapshot | undefined = season
      ? {
          mode: season.mode,
          kind: season.current,
          weather:
            season.activeWeather?.kind === "rain" ||
            season.activeWeather?.kind === "thunderstorm" ||
            season.activeWeather?.kind === "snow"
              ? season.activeWeather.kind
              : undefined,
          finaleNight: season.mode !== "off" && season.current === "finale",
        }
      : undefined
    return {
      teams: renderedTeams.map((team: FlowerBattleTeamState) => ({
        name: team.name,
        growthStage: team.growthStage,
        effects: team.effects,
      })),
      phase,
      gameSeed: seed,
      season: seasonSnapshot,
      winnerTeamIds,
    }
  }, [renderedTeams, phase, seed, season, winnerTeamIds])

  // WP-D-2: transient comic speech bubble for power-up events (SDD §20.5). Sits
  // in the sky under the presenter HUD row, clear of the cards and the clock.
  const bubble = (
    <FlowerEventBubble
      event={currentEvent}
      visibleMs={bubbleEvents.length > 1 ? QUEUED_BUBBLE_VISIBLE_MS : EVENT_BUBBLE_VISIBLE_MS}
      onDismiss={dismissBubble}
    />
  )
  const resolveFallback = makeGardenFallback({
    teams: renderedTeams,
    seed,
    recipeVersion,
    fallback,
    bubble,
  })

  return (
    <ExperienceCanvasHost<
      GardenSceneLiveSnapshot,
      GardenScene,
      AttachGardenPixiOptions,
      GardenPixiEnvironment
    >
      testId="garden-battle-canvas-host"
      canvasTestId="garden-pixi-canvas"
      ariaLabel={t("experience_hud:display.flowerGardenScene")}
      className={className}
      quality={quality}
      seed={seed}
      recipeVersion={recipeVersion}
      defaultRecipeVersion={CURRENT_GARDEN_RECIPE_VERSION}
      phase={phase}
      onReady={(pixiApp) => onReady?.(pixiApp as Application)}
      onError={onError}
      onSceneReady={onSceneReady}
      onFinaleShown={onFinaleShown}
      fallback={resolveFallback}
      overlays={
        <>
          {/* FB-HUD4: DOM overlay of PlantTeamCards anchored over the
              canvas. Renders only when teams exist; static-fallback path
              already covers the cards via FlowerGardenScene. */}
          <GardenTeamOverlay teams={renderedTeams} viewport={overlayViewport} />
          {bubble}
        </>
      }
      backgroundToken={GARDEN_CANVAS_BACKGROUND}
      attach={attachGarden}
      snapshot={snapshot}
      e2eProbeQueryParam={GARDEN_E2E_PROBE_PARAM}
      e2eProbePropertyName={GARDEN_E2E_PROBE_PROPERTY}
      collectLayoutDiagnostics={collectGardenExperienceLayoutDiagnostics}
      attachOptions={attachOptions}
      environment={environment}
      hostRef={hostRef}
    />
  )
}

export default GardenBattleCanvasHost
