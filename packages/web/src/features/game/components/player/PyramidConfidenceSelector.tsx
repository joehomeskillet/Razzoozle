import { EVENTS } from "@razzoozle/common/constants"
import type { PyramidConfidenceLevel } from "@razzoozle/common/types/game/experience"
import Button from "@razzoozle/web/components/Button"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import clsx from "clsx"
import { Check } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const LEVELS: readonly PyramidConfidenceLevel[] = ["low", "medium", "high"]

const TITLE_ID = "pyramid-confidence-title"
const DESCRIPTION_ID = "pyramid-confidence-description"

export interface PyramidConfidenceSelectorProps {
  /** Optional override; defaults to player-store gameId. */
  gameId?: string | null
}

/**
 * PyramidClimb confidence wager UI (WP conf-1).
 *
 * Mount while the player waits for other answers or reconnects after answering.
 * The team votes on the confidence level (High/Medium/Low) before the answer is
 * revealed, following Blüten-Battle voting patterns. Higher stakes = more points if
 * correct, costs more if wrong. Emits `player:selectConfidence` with SEC-01
 * `playerToken` (same pattern as FlowerPowerupVote). Double-submit is blocked
 * client-side; server also rejects once the round has been resolved.
 */
export function PyramidConfidenceSelector({
  gameId: gameIdProp,
}: PyramidConfidenceSelectorProps) {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const storeGameId = usePlayerStore((s) => s.gameId)
  const gameId = gameIdProp ?? storeGameId

  const [selected, setSelected] = useState<PyramidConfidenceLevel | null>(null)
  const [locked, setLocked] = useState(false)
  const [statusMessage, setStatusMessage] = useState("")
  const votedForGameRef = useRef<string | null>(null)

  // Fresh SHOW_RESULT mount per question remounts Result — still reset if the
  // same component instance is reused across games.
  useEffect(() => {
    setSelected(null)
    setLocked(false)
    setStatusMessage("")
    if (votedForGameRef.current !== gameId) {
      votedForGameRef.current = null
    }
  }, [gameId])

  if (!gameId) return null

  const cardsDisabled = locked

  const handleSelect = (level: PyramidConfidenceLevel) => {
    if (cardsDisabled) return
    setSelected(level)
    setStatusMessage(
      t("game:pyramid.confidence.status.selected", {
        level: t(`game:pyramid.confidence.levels.${level}`),
      }),
    )
  }

  const handleSubmit = () => {
    if (!selected || cardsDisabled || !gameId) return
    if (votedForGameRef.current === gameId && locked) return

    // SEC-01: required on the wire — no token → no doomed emit.
    const playerToken = localStorage.getItem(`player_token:${gameId}`)
    if (!playerToken) return

    votedForGameRef.current = gameId
    setLocked(true)
    setStatusMessage(t("game:pyramid.confidence.status.submitted"))

    // Flat { gameId, confidence, playerToken } — PlayerSelectConfidence.
    socket.emit(EVENTS.PLAYER.SELECT_CONFIDENCE, {
      gameId,
      confidence: selected,
      playerToken,
    })
  }

  return (
    <div
      data-testid="pyramid-confidence-selector"
      className="mx-auto mt-[var(--game-space-4)] w-full max-w-md rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-4 shadow-[var(--shadow-flat)]"
    >
      <h3
        id={TITLE_ID}
        className="text-center text-lg font-bold text-ink"
      >
        {t("game:pyramid.confidence.title")}
      </h3>
      <p
        id={DESCRIPTION_ID}
        className="mt-1 text-center text-sm text-ink-subtle"
      >
        {t("game:pyramid.confidence.description")}
      </p>

      <div role="status" aria-live="polite" className="sr-only">
        {statusMessage}
      </div>

      <div
        role="radiogroup"
        aria-labelledby={TITLE_ID}
        aria-describedby={DESCRIPTION_ID}
        className="mt-3 grid grid-cols-3 gap-2"
      >
        {LEVELS.map((level) => {
          const isSelected = selected === level
          return (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={isSelected}
              data-testid={`pyramid-confidence-${level}`}
              disabled={cardsDisabled}
              onClick={() => handleSelect(level)}
              className={clsx(
                "relative rounded-[var(--radius-theme)] border border-[var(--border-hairline)] px-2 py-3 text-sm font-semibold transition-colors",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
                // Stage ink, not the themeable accent: the ring must stay visible on white.
                isSelected && "ring-2 ring-[var(--game-fg)]",
                cardsDisabled ? "cursor-not-allowed bg-surface-3 text-ink-muted" : "bg-[var(--surface)] text-ink",
              )}
            >
              {t(`game:pyramid.confidence.levels.${level}`)}
              {isSelected && (
                <Check
                  aria-hidden="true"
                  data-testid={`pyramid-confidence-${level}-check`}
                  strokeWidth={3}
                  className="absolute top-1 right-1 size-3.5"
                />
              )}
            </button>
          )
        })}
      </div>

      <div className="mt-3 flex justify-center">
        <Button
          type="button"
          data-testid="pyramid-confidence-submit"
          disabled={!selected || cardsDisabled}
          onClick={handleSubmit}
        >
          {locked
            ? t("game:pyramid.confidence.submitted")
            : t("game:pyramid.confidence.submit")}
        </Button>
      </div>
    </div>
  )
}

export default PyramidConfidenceSelector
