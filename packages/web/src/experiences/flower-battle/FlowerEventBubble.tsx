/**
 * FlowerEventBubble — Comic-style speech bubble for power-up events in the
 * Flower Battle presenter garden (SDD §20.5).
 *
 * Rendered as an HTML overlay above the Pixi canvas host. Auto-dismisses after
 * its visible lifetime, reuses one bubble across queued events, and respects
 * prefers-reduced-motion (opacity-only fade, no slide/scale). Stands in the
 * sky under the HUD row, so it covers neither the clock nor a plant.
 */

import { useEffect, useId, useRef } from "react"
import { useTranslation } from "react-i18next"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"

import {
  POWERUP_TYPES,
  type PowerupType,
} from "@razzoozle/web/features/game/components/player/flower-battle.types"

/** Visible lifetime of a single bubble; deterministic per SDD §20.5. */
export const EVENT_BUBBLE_VISIBLE_MS = 3_000

/**
 * Authoritative presenter event — drives the bubble. Built from the
 * POWERUP_APPLIED envelope but trimmed to the fields the presenter actually
 * needs (no scoring/effect details, no gameId).
 */
export interface FlowerEventBubbleEvent {
  teamId: string
  powerupType: PowerupType
  targetTeamId?: string
  issuedAtServerMs: number
}

export interface FlowerEventBubbleProps {
  event: FlowerEventBubbleEvent | null
  onDismiss: () => void
  visibleMs?: number
}

/** `optionId` on the wire is one of the 4 PowerupType ids. */
const POWERUP_I18N_NAME_KEYS: Record<PowerupType, string> = {
  fertilizer: "flowerBattle.powerupVote.options.fertilizer.name",
  sunbeam: "flowerBattle.powerupVote.options.sunbeam.name",
  umbrella_shield: "flowerBattle.powerupVote.options.umbrella_shield.name",
  acid_rain: "flowerBattle.powerupVote.options.acid_rain.name",
  locust_swarm: "flowerBattle.powerupVote.options.locust_swarm.name",
}

const POWERUP_DEFAULTS: Record<PowerupType, string> = {
  fertilizer: "Dünger",
  sunbeam: "Sonnenstrahl",
  umbrella_shield: "Schirm-Schild",
  acid_rain: "Saurer Regen",
  locust_swarm: "Heuschrecken",
}

/**
 * Schedule a deterministic dismiss after EVENT_BUBBLE_VISIBLE_MS. Exported so
 * the timer contract (visible window + cancellation) is testable in isolation
 * without standing up a DOM for React's effect loop.
 */
export const scheduleBubbleDismiss = (
  onDismiss: () => void,
  setHandle: (handle: ReturnType<typeof setTimeout> | null) => void,
  visibleMs: number = EVENT_BUBBLE_VISIBLE_MS,
  setTimeoutImpl: typeof setTimeout = setTimeout,
): (() => void) => {
  const handle = setTimeoutImpl(() => {
    setHandle(null)
    onDismiss()
  }, visibleMs)
  setHandle(handle)
  return () => {
    if (handle !== null) {
      clearTimeout(handle)
      setHandle(null)
    }
  }
}

/**
 * Resolve a powerup optionId from the wire to a known PowerupType, falling back
 * to the first known type when the wire payload is missing/unknown. The bubble
 * never renders a blank label.
 */
const resolvePowerupType = (raw: string): PowerupType => {
  if ((POWERUP_TYPES as readonly string[]).includes(raw)) {
    return raw as PowerupType
  }
  return POWERUP_TYPES[0]
}

/**
 * FlowerEventBubble — transient floating speech bubble. Renders nothing when
 * `event` is null. Owns its own dismiss timer; parent only needs to clear its
 * `event` state when calling onDismiss or when swapping to a new event.
 */
export function FlowerEventBubble({
  event,
  onDismiss,
  visibleMs = EVENT_BUBBLE_VISIBLE_MS,
}: FlowerEventBubbleProps) {
  const reduced = Boolean(useReducedMotion())
  const { t } = useTranslation("game", { useSuspense: false })
  const labelId = useId()
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Reset the timer when the next event is shown or the queue needs to speed up.
  useEffect(() => {
    if (!event) return
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
    }
    const cancel = scheduleBubbleDismiss(onDismiss, (h) => {
      timerRef.current = h
    }, visibleMs)
    return cancel
  }, [event, onDismiss, visibleMs])

  if (!event) return <AnimatePresence />

  const powerup = resolvePowerupType(event.powerupType)
  const teamName = t(`teams.${event.teamId}`, {
    defaultValue: event.teamId,
  })
  const powerupName = t(POWERUP_I18N_NAME_KEYS[powerup], {
    defaultValue: POWERUP_DEFAULTS[powerup],
  })
  const message = event.targetTeamId
    ? t("flowerBattle.eventBubble.teamAttack", {
        defaultValue: "Team {{teamName}}: {{powerupName}} trifft {{targetTeamName}}",
        teamName,
        powerupName,
        targetTeamName: t(`teams.${event.targetTeamId}`, { defaultValue: event.targetTeamId }),
      })
    : t("flowerBattle.eventBubble.teamAction", {
        defaultValue: "Team {{teamName}}: {{powerupName}}",
        teamName,
        powerupName,
      })

  return (
    <AnimatePresence>
    <motion.div
      data-testid="flower-event-bubble"
      data-team-id={event.teamId}
      data-powerup-type={powerup}
      data-issued-at-server-ms={event.issuedAtServerMs}
      data-reduced-motion={reduced ? "true" : "false"}
      role="status"
      aria-live="polite"
      aria-labelledby={labelId}
      initial={reduced ? false : { opacity: 0, scale: 0.85 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.12, ease: "linear" } }}
      transition={{ duration: reduced ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="pointer-events-none absolute left-1/2 top-[calc(var(--experience-safe-top,4.75rem)+14vh)] z-10 -translate-x-1/2"
    >
      <div
        data-testid="flower-event-bubble-card"
        className="border-line bg-surface-2 text-ink relative inline-flex max-w-[80vw] items-center gap-3 rounded-theme border-2 px-5 py-3 text-stage-label leading-tight"
      >
        {/* Comic accent burst — small SVG sticker that anchors the bubble to the
            comic language. Pure stroke + current color, no hardcoded hex. */}
        <svg
          data-testid="flower-event-bubble-burst"
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="text-accent size-[1em] shrink-0 fill-current"
          focusable="false"
        >
          <path d="M12 1 14.5 8.5 22 11l-7.5 2.5L12 22l-2.5-8.5L2 11l7.5-2.5z" />
        </svg>
        <span id={labelId} className="font-semibold">
          {message}
        </span>
      </div>
    </motion.div>
    </AnimatePresence>
  )
}

export default FlowerEventBubble
