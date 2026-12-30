import { EVENTS, TEAMS } from "@razzoozle/common/constants"
import type { PyramidConfidenceLevel } from "@razzoozle/common/types/game/experience"
import Button from "@razzoozle/web/components/Button"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { TimeBar, type TimeBarClock } from "../display/TimeBar"
import { VoteBoard } from "@razzoozle/web/features/game/phone/states/VoteBoard"
import { useAnswerClock } from "@razzoozle/web/features/game/phone/useAnswerClock"
import type { PhoneSelection } from "@razzoozle/web/features/game/phone/answers/types"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"
import clsx from "clsx"
import { Check } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { moveVoteRadio } from "./voteRadio"

const LEVELS: readonly PyramidConfidenceLevel[] = ["low", "medium", "high"]

const TITLE_ID = "pyramid-confidence-title"
const DESCRIPTION_ID = "pyramid-confidence-description"
const VOTE_ACK_TIMEOUT_MS = 4000

export interface PyramidConfidenceSelectorProps {
  /** Optional override; defaults to player-store gameId. */
  gameId?: string | null
  board?: boolean
  clock?: TimeBarClock | null
  clockSource?: { data: PhoneSelection; receivedAt: number }
}

const NO_CLOCK = { timeLimit: false } as const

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
  board = false,
  clock,
  clockSource,
}: PyramidConfidenceSelectorProps) {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const storeGameId = usePlayerStore((s) => s.gameId)
  const teamId = usePlayerStore((s) => s.pyramidPlayerStatus?.teamId)
  const gameId = gameIdProp ?? storeGameId
  // shortcut: Use the first positive tick for old WAIT replays until they carry a time anchor.
  const [replayed, setReplayed] = useState<{ time: number; receivedAt: number }>()
  useEvent(EVENTS.GAME.COOLDOWN, (time) => {
    if (board && !clock && !clockSource && time > 0) {
      setReplayed((previous) => previous ?? { time, receivedAt: Date.now() })
    }
  })
  // After answering we receive WAIT and cooldown ticks, without a fresh synced deadline.
  const receivedClock = clockSource ? { ...clockSource.data, serverSeq: undefined } : replayed ?? NO_CLOCK
  const liveClock = useAnswerClock(receivedClock, clockSource?.receivedAt ?? replayed?.receivedAt, false)

  const [selected, setSelected] = useState<PyramidConfidenceLevel | null>(null)
  const [status, setStatus] = useState<"idle" | "sending" | "confirmed" | "rejected" | "unconfirmed" | "missingToken">("idle")
  const requestRef = useRef<symbol | null>(null)

  // Fresh SHOW_RESULT mount per question remounts Result — still reset if the
  // same component instance is reused across games.
  useEffect(() => {
    setSelected(null)
    setStatus("idle")
    return () => { requestRef.current = null }
  }, [gameId])

  if (!gameId) return null

  const cardsDisabled = status === "sending" || status === "confirmed"
  const errorMessage =
    status === "rejected" || status === "unconfirmed" || status === "missingToken"
      ? t(`game:pyramid.confidence.status.${status}`)
      : null
  const submitLabel = status === "confirmed"
    ? t("game:pyramid.confidence.submitted")
    : status === "sending" ? t("game:sending") : t("game:pyramid.confidence.submit")

  const handleSelect = (level: PyramidConfidenceLevel) => {
    if (cardsDisabled) return
    setSelected(level)
    setStatus("idle")
  }

  const handleSubmit = (choice: PyramidConfidenceLevel | null) => {
    if (!choice || cardsDisabled || requestRef.current) return

    // SEC-01: required on the wire — no token → no doomed emit.
    const playerToken = localStorage.getItem(`player_token:${gameId}`)
    if (!playerToken) {
      setStatus("missingToken")
      return
    }
    if (!socket.connected) {
      setStatus("unconfirmed")
      return
    }

    const request = Symbol("confidence vote")
    requestRef.current = request
    if (board) setSelected(choice)
    setStatus("sending")
    // Flat { gameId, confidence, playerToken } — PlayerSelectConfidence.
    socket.timeout(VOTE_ACK_TIMEOUT_MS).emit(EVENTS.PLAYER.SELECT_CONFIDENCE, {
      gameId,
      confidence: choice,
      playerToken,
    }, (error, accepted) => {
      if (requestRef.current !== request) return
      requestRef.current = null
      setStatus(error ? "unconfirmed" : accepted ? "confirmed" : "rejected")
    })
  }

  if (board) {
    const copy = "game:phone.worlds.confidence"
    return (
      <VoteBoard
        title={t(`${copy}.title`)}
        band={TEAMS.find(team => team === teamId)}
        clock={clock ?? liveClock}
        testId="pyramid-confidence-selector"
        options={(["high", "medium", "low"] as const).map(id => ({
          id,
          name: t(`${copy}.${id}.name`),
          note: t(`${copy}.${id}.note`),
          testId: `pyramid-confidence-${id}`,
        }))}
        onPick={handleSubmit}
        status={{
          selected,
          locked: cardsDisabled,
          message: cardsDisabled ? submitLabel : undefined,
          error: errorMessage ?? undefined,
        }}
      />
    )
  }

  return (
    <div
      data-testid="pyramid-confidence-selector"
      className={`mx-auto mt-4 w-full max-w-md p-4 ${ANSWER_TILE_SURFACE}`}
    >
      {clock && <TimeBar {...clock} />}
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
        {status === "idle" && selected
          ? t("game:pyramid.confidence.status.selected", {
              level: t(`game:pyramid.confidence.levels.${selected}`),
            })
          : cardsDisabled ? submitLabel : null}
      </div>

      <div
        role="radiogroup"
        aria-labelledby={TITLE_ID}
        aria-describedby={DESCRIPTION_ID}
        className="mt-3 grid grid-cols-3 gap-2"
        onKeyDown={(event) => {
          const next = moveVoteRadio(event)
          if (next !== undefined && LEVELS[next]) handleSelect(LEVELS[next])
        }}
      >
        {LEVELS.map((level, index) => {
          const isSelected = selected === level
          return (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={isSelected}
              tabIndex={isSelected || (!selected && index === 0) ? 0 : -1}
              data-testid={`pyramid-confidence-${level}`}
              disabled={cardsDisabled}
              onClick={() => handleSelect(level)}
              className={clsx(
                "relative rounded-theme border border-hairline px-2 py-3 text-sm font-semibold transition-colors",
                // Stage ink, not the themeable accent: the ring must stay visible on white.
                isSelected && "ring-2 ring-game-fg",
                cardsDisabled ? "cursor-not-allowed bg-surface-3 text-ink-muted" : "bg-surface text-ink",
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

      {errorMessage && <p role="alert" className="mt-3 text-center text-sm text-status-offline-text">{errorMessage}</p>}
      <div className="mt-3 flex justify-center">
        <Button
          type="button"
          data-testid="pyramid-confidence-submit"
          disabled={!selected || cardsDisabled}
          onClick={() => handleSubmit(selected)}
        >
          {submitLabel}
        </Button>
      </div>
    </div>
  )
}

export default PyramidConfidenceSelector
