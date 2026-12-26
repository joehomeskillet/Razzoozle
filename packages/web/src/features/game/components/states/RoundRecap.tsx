/**
 * RoundRecap — the per-round recap highlights on their OWN full-screen manager
 * presentation page, shown BETWEEN the answer reveal (Responses) and the
 * leaderboard. It is a thin shell that mounts the shared `RecapSequence` with
 * the round's awards (the SAME card-by-card screen the end-of-game recap uses,
 * one component / two data sources), so it is 1:1 the same look + interaction.
 *
 * GameWrapper hides its own toolbar "Weiter" button while SHOW_ROUND_RECAP is
 * active (SDD §17.2 — exactly one advance action), so RecapSequence's own
 * final-cue completion is the host's ONLY way off this screen. `onComplete`
 * therefore wires up the SAME advance the toolbar button would otherwise have
 * emitted for this status (MANAGER_SKIP_EVENTS[SHOW_ROUND_RECAP] in
 * utils/constants.ts): MANAGER.SHOW_LEADERBOARD — the server interposes this
 * screen, so the first SHOW_LEADERBOARD (from SHOW_RESPONSES) lands here and
 * this second one proceeds to the actual leaderboard. RecapSequence guards its
 * `onComplete` call to fire at most once per mount (auto-timer + the
 * final-cue button can both be in flight), so a stray double-click can't
 * double-emit. In auto-mode the server still owns the dwell pacing between
 * rounds; this only governs the client-side hand-off once the recap ends.
 *
 * Host and display follow the same cards. Phones keep the awards inline on
 * SHOW_RESULT so the answer verdict stays available.
 */

import { EVENTS } from "@razzoozle/common/constants"
import type { RecapProgress } from "@razzoozle/common/types/game/socket"
import type { ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useHostCommand } from "@razzoozle/web/features/game/hooks/useHostCommand"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import RecapSequence from "@razzoozle/web/features/game/components/RecapSequence"
import { useCallback, useState } from "react"

interface Props {
  data: ManagerStatusDataMap["SHOW_ROUND_RECAP"]
  controls?: boolean
  progress?: RecapProgress | null
}

const RoundRecap = ({ data: { roundRecap, round }, controls = true, progress }: Props) => {
  const { sendCommand } = useHostCommand()
  const { socket } = useSocket()
  const { gameId, recapProgress } = useManagerStore()
  const saved = controls && recapProgress?.gameId === gameId ? recapProgress : progress
  // RecapSequence completes once per mount. An advance that got lost starts it
  // again, otherwise the host would have no way off this screen. A refused one
  // does not: the game has already left this screen.
  const [attempt, setAttempt] = useState(0)

  const handleComplete = useCallback(async () => {
    if (!gameId) return
    if ((await sendCommand(EVENTS.MANAGER.SHOW_LEADERBOARD, { gameId })) === false) {
      setAttempt((count) => count + 1)
    }
  }, [sendCommand, gameId])

  const reportProgress = useCallback((progress: RecapProgress) => {
    if (gameId && round !== undefined && socket.connected) {
      socket.emit(EVENTS.DISPLAY.SET_RECAP, { gameId, round, ...progress })
    }
  }, [socket, gameId, round])

  return (
    <div data-testid="round-recap" className="relative flex h-full w-full flex-1 flex-col">
      <RecapSequence
        key={`${round ?? 0}-${attempt}`}
        roundAwards={roundRecap}
        controls={controls}
        progress={round !== undefined && saved?.round === round ? saved : null}
        onProgress={controls && round !== undefined ? reportProgress : undefined}
        onComplete={controls ? handleComplete : undefined}
      />
    </div>
  )
}

export default RoundRecap
