import { EVENTS, TEAMS } from "@razzoozle/common/constants"
import type { LeaderboardPlayer } from "@razzoozle/common/types/game/socket"
import type { PlayerStatusDataMap } from "@razzoozle/common/types/game/status"
import Button from "@razzoozle/web/components/Button"
import { useLandscapeFit } from "@razzoozle/web/components/landscapeFit"
import Avatar from "@razzoozle/web/components/Avatar"
import Loader from "@razzoozle/web/components/Loader"
import AvatarPicker from "@razzoozle/web/features/game/components/join/AvatarPicker"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { useStickyActions } from "@razzoozle/web/features/game/audience"
import { ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"
import { isTeamsUnbalanced } from "@razzoozle/web/features/game/utils/teamBalance"
import { teamSwatch } from "@razzoozle/web/features/game/utils/teams"
import { Check, Scale } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { useCallback, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  data: PlayerStatusDataMap["WAIT"]
  waitAnswer?: "game:sending" | "game:hud.answerSaved"
}

const Wait = ({ data: { text, teamMode, teamAssignment }, waitAnswer }: Props) => {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const reveal = useReveal()
  const saved = waitAnswer === "game:hud.answerSaved"
  const [showPicker, setShowPicker] = useState(true)
  const moveAvatarFocus = useRef(false)
  // Kept in the store, because the server decides: the host can balance the teams,
  // and a reload brings the team back with the reconnect state.
  const player = usePlayerStore((s) => s.player)
  const selectedTeam = player?.teamId
  const [teamsUnbalanced, setTeamsUnbalanced] = useState(false)
  // Only the lobby wait (pre-game) lets the player pick an avatar; the same WAIT
  // state is reused between questions where the picker would be out of place.
  const isLobby = text === "game:waitingForPlayers"
  const checkTeams = isLobby && Boolean(teamMode)

  // Continuous avatar reconciliation: the server-broadcast roster
  // (UPDATE_LEADERBOARD) is the single source of truth for every player's
  // avatar. The local player store is set optimistically (random auto-assign on
  // join, then picker/upload), so it can drift from what the server actually
  // stored + re-broadcast to the lobby roster — e.g. an uploaded image the
  // server transcoded to a /media URL, or a random avatar that lost a race. On
  // each roster update we locate our OWN record by this connection's socket ID and, if
  // the authoritative avatar differs from the local one, re-sync the store so
  // the player's own screen (picker preview) always matches the lobby. Keyed on
  // the existing socket event — no polling. Cheap: a single find + equality
  // check per broadcast; only writes the store on an actual drift.
  // Only the team-imbalance badge (WP #952) depends on other players.
  const reconcileOwnPlayer = useCallback(
    ({ leaderboard }: { leaderboard: LeaderboardPlayer[] }) => {
      if (checkTeams) setTeamsUnbalanced(isTeamsUnbalanced(leaderboard))
      const own = leaderboard.find((p) => p.id === socket.id)

      if (!own) {
        return
      }

      const store = usePlayerStore.getState()

      if (own.avatar && own.avatar !== store.player?.avatar) {
        store.setAvatar(own.avatar)
      }

      // The team follows the same roster, so "balance teams" shows on the phone.
      const teamId = own.teamId ?? null

      if (teamId !== (store.player?.teamId ?? null)) {
        store.setPlayer({ teamId })
      }
    },
    [socket, checkTeams],
  )

  useEvent(EVENTS.PLAYER.UPDATE_LEADERBOARD, reconcileOwnPlayer)

  useStickyActions(isLobby && showPicker)
  // The open avatar choice needs the whole screen.
  useLandscapeFit(isLobby && showPicker ? "none" : "full")
  const autoAssigned = teamAssignment === "auto"
  const assignedTeam = TEAMS.find((team) => team === selectedTeam)

  const toggleAvatarPicker = (open: boolean) => {
    moveAvatarFocus.current = true
    setShowPicker(open)
  }

  const focusAvatarControl = (button: HTMLButtonElement | null | undefined) => {
    if (!button || !moveAvatarFocus.current) return
    moveAvatarFocus.current = false
    button.focus()
  }

  return (
    <section
      data-testid={isLobby ? "waiting-room" : undefined}
      className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-center"
    >
      {/* Team choice — only in the lobby of a team-mode game. Automatic
          assignment names the given team and offers no buttons; the server
          drops a pick. Outside team mode the picker would be a dead control.
          It comes first: on a small phone the open avatar choice fills the
          screen down to the sticky "done" row. */}
      {isLobby && autoAssigned && assignedTeam && (
        <motion.div
          data-testid="assigned-team"
          variants={reveal.item()}
          initial="hidden"
          animate="visible"
          transition={reveal.spring}
          className={`mt-4 w-full max-w-md px-4 py-3 ${ANSWER_TILE_SURFACE}`}
        >
          <p className="text-center text-lg font-bold text-field-ink">
            {t("game:teams.assigned", {
              team: t(`game:teams.${assignedTeam}`),
            })}
          </p>
        </motion.div>
      )}

      {isLobby && teamMode && !autoAssigned && (
        <motion.div
          variants={reveal.item()}
          initial="hidden"
          animate="visible"
          transition={reveal.spring}
          className={`mt-4 w-full max-w-md px-4 py-3 ${ANSWER_TILE_SURFACE}`}
        >
          <p className="mb-1 text-center text-lg font-bold text-field-ink">
            {t("game:teams.pick")}
          </p>
          <div className="flex gap-3" role="group" aria-label={t("game:teams.pick")}>
            {TEAMS.map((team) => {
              const swatch = teamSwatch(team)
              const isSelected = selectedTeam === team
              const handleSelect = () => {
                usePlayerStore.getState().setPlayer({ teamId: team })
                socket.emit(EVENTS.PLAYER.SELECT_TEAM, { teamId: team })
              }

              return (
                <button
                  key={team}
                  type="button"
                  onClick={handleSelect}
                  aria-pressed={isSelected}
                  aria-label={t(`game:teams.${team}`, {
                    defaultValue:
                      team.charAt(0).toUpperCase() + team.slice(1),
                  })}
                  className={`flex flex-1 flex-col items-center gap-1 rounded-lg p-2 ${
                    isSelected
                      ? `ring-2 ring-offset-1 ${swatch.ring}`
                      : "hover:outline hover:outline-field-ink"
                  }`}
                >
                  <span
                    className={`size-10 rounded-full ${swatch.bg}`}
                  />
                  <span className={`text-xs font-bold ${swatch.label}`}>
                    {t(`game:teams.${team}`, {
                      defaultValue:
                        team.charAt(0).toUpperCase() + team.slice(1),
                    })}
                  </span>
                </button>
              )
            })}
          </div>
        </motion.div>
      )}

      {checkTeams && teamsUnbalanced && (
        <motion.div
          role="status"
          data-testid="teams-unbalanced-badge"
          variants={reveal.item()}
          initial="hidden"
          animate="visible"
          transition={reveal.spring}
          className={`mt-4 flex w-full max-w-md items-center gap-2 px-4 py-3 ${ANSWER_TILE_SURFACE}`}
        >
          <span
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-3 text-ink-muted"
            aria-hidden
          >
            <Scale className="size-4" />
          </span>
          <span className="text-sm font-semibold text-field-ink">
            {t("game:teams.unbalanced")}
          </span>
          {/* Mini bar chart: tallest bar hints at uneven team sizes */}
          <span className="ml-auto flex h-5 items-end gap-0.5" aria-hidden>
            <span className="h-full w-1.5 rounded-sm bg-team-red" />
            <span className="h-2 w-1.5 rounded-sm bg-team-blue" />
            <span className="h-3.5 w-1.5 rounded-sm bg-team-green" />
            <span className="h-2.5 w-1.5 rounded-sm bg-team-yellow" />
          </span>
        </motion.div>
      )}

      {isLobby && (
        <AnimatePresence mode="wait" initial={false}>
          {showPicker ? (
            <motion.div
              key="avatar-picker"
              ref={(card) => {
                // After a photo upload no style is pressed: start at the first one.
                const style =
                  card?.querySelector<HTMLButtonElement>('[role="group"] button[aria-pressed="true"]') ??
                  card?.querySelector<HTMLButtonElement>('[role="group"] button')
                focusAvatarControl(style)
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && !event.defaultPrevented) {
                  event.preventDefault()
                  toggleAvatarPicker(false)
                }
              }}
              variants={reveal.item()}
              initial="hidden"
              animate="visible"
              exit="hidden"
              transition={reveal.spring}
              className={`mt-4 w-full max-w-md p-4 ${ANSWER_TILE_SURFACE}`}
            >
              <AvatarPicker />
            </motion.div>
          ) : (
            <motion.div
              key="avatar-change"
              variants={reveal.item()}
              initial="hidden"
              animate="visible"
              exit="hidden"
              transition={reveal.spring}
              className="mt-6 flex w-full flex-col items-center gap-4 text-center text-scene-fg"
            >
              <Avatar src={player?.avatar} name={player?.username ?? ""} size={80} />
              <h2 className="text-3xl font-bold">{t("game:waitingRoom.joined")}</h2>
              <p className="text-lg">{t("game:waitingRoom.soon")}</p>
              <Button
                ref={focusAvatarControl}
                variant="stage"
                onClick={() => toggleAvatarPicker(true)}
              >
                {t("game:avatar.change")}
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {/* Not behind the open avatar choice: "done" leads to it. */}
      {!isLobby && (
        <div className="flex flex-col items-center gap-2 text-center text-scene-fg">
          {saved && (
            <motion.span
              className="mb-2 flex size-16 items-center justify-center rounded-full bg-brand-primary text-primary-contrast-text"
              variants={reveal.pop()}
              initial="hidden"
              animate="visible"
              transition={reveal.spring}
            >
              <Check className="size-10" strokeWidth={3} aria-hidden />
            </motion.span>
          )}
          {/* Announced by the live region of the page. */}
          {waitAnswer ? (
            <p
              data-testid={saved ? "answer-submitted" : undefined}
              className="text-2xl font-bold"
            >
              {t(waitAnswer)}
            </p>
          ) : <Loader className="h-30" />}
          <h2 className={waitAnswer ? "text-base" : "text-3xl font-bold md:text-4xl"}>
            {t(text)}
          </h2>
        </div>
      )}

      {/* Last child of the screen, not of the avatar card: a sticky row stops at
          the end of its parent, so inside the card it left the name bar as soon
          as the card ended. */}
      {isLobby && showPicker && (
        <div
          data-testid="answer-actions"
          className="sticky bottom-0 z-10 -mx-4 mt-4 flex justify-center self-stretch bg-scene-bg px-4 py-2"
        >
          <Button
            onClick={() => toggleAvatarPicker(false)}
            className="w-full max-w-xs"
          >
            {t("game:avatar.done")}
          </Button>
        </div>
      )}
    </section>
  )
}

export default Wait
