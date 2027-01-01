import { EVENTS, TEAMS, type Team } from "@razzoozle/common/constants"
import type { LeaderboardPlayer } from "@razzoozle/common/types/game/socket"
import type { PlayerStatusDataMap } from "@razzoozle/common/types/game/status"
import Avatar from "@razzoozle/web/components/Avatar"
import Button from "@razzoozle/web/components/Button"
import AvatarPicker from "@razzoozle/web/features/game/components/join/AvatarPicker"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { TeamHead } from "@razzoozle/web/features/game/utils/teams"
import { Check } from "lucide-react"
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type JSX, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Board } from "../Board"
import { FitText } from "../FitText"
import { PhoneFigure } from "../PhoneFigure"
import { PhoneHead } from "../PhoneHead"
import { PhoneNotice } from "../PhoneNotice"
import { TeamEmblem } from "../TeamEmblem"
import { usePhoneGame } from "../phoneGame"
import { useKeyboard } from "../useKeyboard"
import { useTeamArt } from "../useTeamArt"

const LOBBY = "game:waitingForPlayers"

const TEAM_FACE: Record<Team, string> = {
  red: "bg-team-red text-team-red-contrast",
  blue: "bg-team-blue text-team-blue-contrast",
  green: "bg-team-green text-team-green-contrast",
  yellow: "bg-team-yellow text-team-yellow-contrast",
}

function asTeam(value?: string | null): Team | undefined {
  return TEAMS.find((team) => team === value)
}

function offered(count?: number): readonly Team[] {
  return count === 2 || count === 3 ? TEAMS.slice(0, count) : TEAMS
}

interface Props {
  data: PlayerStatusDataMap["WAIT"]
  waitAnswer?: "game:sending" | "game:hud.answerSaved"
  late?: boolean
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PhoneHead />
      {children}
    </div>
  )
}

/** The others, without this player. */
type Roster = Pick<LeaderboardPlayer, "username" | "teamId">[]

const matesOf = (roster: Roster, team: Team) =>
  roster.filter((player) => player.teamId === team && player.username).map((player) => player.username)

/** Where all the names push a team out of view, each team names two and counts the rest. */
function useShortNames(choosing: boolean) {
  const list = useRef<HTMLDivElement>(null)
  const measure = () => {
    const [board, fields, below] = ["[data-phone-board]", ".phone-board-fields", ".phone-board-below"]
      .map((part) => list.current?.closest(part))
    if (!board || !fields || !below) return
    const { scrollTop } = fields
    // Always with all the names. React does not know the attribute and leaves it alone.
    board.removeAttribute("data-short")
    // The list rolls in the lower field, in a low window together with the whole board.
    const over = [fields, below].some((part) => part.scrollHeight > part.clientHeight + 1)
    if (over) board.setAttribute("data-short", "")
    fields.scrollTop = scrollTop
  }

  // After every render: someone has joined or changed the team.
  useLayoutEffect(measure)
  useLayoutEffect(() => {
    const fields = list.current?.closest(".phone-board-fields")
    if (!choosing || !fields) return
    const observer = new ResizeObserver(measure)
    for (const part of [fields, ...fields.children]) observer.observe(part)
    void document.fonts.ready.then(measure)
    return () => observer.disconnect()
  }, [choosing])

  return list
}

/** Waiting room, team choice and the quiet board after an answer. */
export function PhoneWait({ data, waitAnswer, late }: Props): JSX.Element {
  const { t, i18n } = useTranslation()
  const { socket } = useSocket()
  const player = usePlayerStore((s) => s.player)
  const totalPlayers = usePlayerStore((s) => s.totalPlayers)
  const answered = usePhoneGame((s) => s.answered)
  const questionNow = useQuestionStore((s) => s.questionStates?.current)
  const [update, setUpdate] = useState<{ after: unknown; roster: Roster }>()
  // The state of the server brings the teams along, every later roster replaces them.
  const roster: Roster = update?.after === data ? update.roster : data.teamRoster ?? []
  const [showPicker, setShowPicker] = useState(false)
  // A low window has no room for a large word below the head and the team band.
  const { height } = useKeyboard()
  const low = height < 480
  const { heads, moves } = useTeamArt("lobby")
  // Closing the faces gives the focus back to the button that opened them.
  const leftPicker = useRef(false)
  // A team already known at join (reconnect, automatic) skips the choice.
  // A team that arrives while the choice is open stays marked until the tap.
  const [openChoice, setOpenChoice] = useState(() => !asTeam(usePlayerStore.getState().player?.teamId))
  // The team this player asked for. Only the server can give it.
  const [tapped, setTapped] = useState<{ team: Team; refused?: boolean } | null>(null)

  const reconcile = useCallback(({ leaderboard, refusedTeam }: {
    leaderboard: LeaderboardPlayer[]
    refusedTeam?: string
  }) => {
    const store = usePlayerStore.getState()
    const own = leaderboard.find((entry) => entry.id === socket.id)
    setUpdate({
      // The store can already hold a newer state than the one on the screen.
      after: store.status?.data ?? data,
      roster: leaderboard.filter((entry) => own ? entry !== own : entry.username !== store.player?.username),
    })
    if (refusedTeam) setTapped((tap) => tap?.team === refusedTeam ? { ...tap, refused: true } : tap)
    if (!own) return
    if (own.avatar && own.avatar !== store.player?.avatar) store.setAvatar(own.avatar)
    const teamId = own.teamId ?? null
    if (teamId !== (store.player?.teamId ?? null)) store.setPlayer({ teamId })
  }, [socket, data])
  useEvent(EVENTS.PLAYER.UPDATE_LEADERBOARD, reconcile)

  const isLobby = data.text === LOBBY
  const auto = data.teamAssignment === "auto"
  // Flower Battle and Pyramid give teams without `teamMode`. A team left in the
  // store from another game does not count without teams.
  const ownTeam = data.teamMode || auto
    ? asTeam(player?.teamId) ?? (auto ? asTeam(data.teamId) : undefined)
    : undefined
  const asked = tapped?.refused ? undefined : tapped?.team
  const accepted = asked !== undefined && asked === ownTeam
  useEffect(() => { if (accepted) setOpenChoice(false) }, [accepted])
  // After a break the server says again what it knows. A tap it never got can be repeated.
  useEffect(() => setTapped(null), [data])
  const choosing = !late && !showPicker && isLobby && Boolean(data.teamMode) && !auto && openChoice
  const teamList = useShortNames(choosing)

  if (late) return <PhoneNotice id="late" />

  const name = player?.username ?? ""

  if (!isLobby) {
    const saved = waitAnswer === "game:hud.answerSaved"
    const pending = waitAnswer === "game:sending"
    const showCount = Boolean(
      saved && answered && totalPlayers && answered.count > 0
      && (questionNow === undefined || questionNow === answered.question),
    )
    return (
      <Shell>
        <Board
          tone="scene"
          landscape
          // The same for everyone, whatever was answered: both look ahead.
          figure={<PhoneFigure name="ahead" />}
          above={
            <>
              {saved && (
                <p data-testid="answer-submitted" className="phone-word flex items-center gap-2">
                  <span data-testid="answer-check"><Check aria-hidden className="size-8 shrink-0" strokeWidth={3} /></span>
                  <FitText text={t("game:phone.lobby.saved")} max={40} min={20} />
                </p>
              )}
              {pending && <p className="phone-word">{t("game:sending")}</p>}
              <FitText as="h1" text={t("game:phone.lobby.look")} max={104} min={32} className="font-extrabold leading-none" />
            </>
          }
          below={showCount ? (
            <p className="phone-text">
              {t("game:phone.question.answeredCount", { current: answered!.count, total: totalPlayers })}
              {" "}
              {t("game:phone.question.answered", { count: answered!.count })}
            </p>
          ) : undefined}
        />
      </Shell>
    )
  }

  if (showPicker) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <AvatarPicker
          board
          onDone={() => {
            leftPicker.current = true
            setShowPicker(false)
          }}
        />
      </div>
    )
  }

  if (choosing) {
    const you = t("game:phone.lobby.you")
    return (
      <Board
        testId="waiting-room"
        tone="main"
        edge={33}
        landscape={false}
        above={
          <>
            <h1 className="phone-word">{t("game:teams.chooseTeam")}</h1>
            {tapped?.refused && <p role="alert" className="phone-text">{t("game:phone.lobby.teamRefused")}</p>}
          </>
        }
        below={
          <div ref={teamList} className="phone-bleed grid auto-rows-fr grid-cols-1 gap-1" role="group" aria-label={t("game:teams.chooseTeam")}>
            {offered(data.teamCount).map((team) => {
              const selected = (asked ?? ownTeam) === team
              const names = [...(selected ? [you] : []), ...matesOf(roster, team)]
              const more = names.length - 2
              return (
                <button
                  key={team}
                  type="button"
                  data-team={team}
                  aria-pressed={selected}
                  // One request at a time: the server does not keep the order of two.
                  aria-disabled={asked !== undefined}
                  onClick={() => {
                    if (asked) return
                    setTapped({ team })
                    socket.emit(EVENTS.PLAYER.SELECT_TEAM, { teamId: team })
                  }}
                  className={`relative flex min-h-12 w-full flex-col justify-center gap-1 py-1.5 pl-6 pr-16 text-left ${TEAM_FACE[team]}`}
                >
                  <span className="relative">
                    <FitText text={t(`game:teams.${team}`)} max={height < 700 ? 44 : 58} min={28} className="font-extrabold leading-none" />
                    {/* Beside the place of the check mark. */}
                    {heads && (
                      <TeamEmblem className="inset-y-0 right-0 my-auto size-14">
                        <TeamHead team={team} className="size-full" />
                      </TeamEmblem>
                    )}
                  </span>
                  {names.length > 0 && (
                    <span className={`phone-text min-w-0 wrap-anywhere ${more > 0 ? "in-data-short:hidden" : ""}`}>
                      {names.join(", ")}
                    </span>
                  )}
                  {more > 0 && (
                    <span className="phone-text hidden min-w-0 wrap-anywhere in-data-short:block">
                      {`${names.slice(0, 2).join(", ")} ${t("game:leaderboard.andMore", { count: more })}`}
                    </span>
                  )}
                  {selected && (
                    <span data-testid="team-check" className="absolute top-1/2 right-4 -translate-y-1/2">
                      <Check aria-hidden className="size-10" strokeWidth={3} />
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        }
      />
    )
  }

  const mates = ownTeam ? matesOf(roster, ownTeam) : []
  const withTeam = mates.length === 0 ? null
    : mates.length <= 2
      ? t("game:phone.lobby.withTeam", { names: new Intl.ListFormat(i18n.language).format(mates) })
      : t("game:phone.lobby.withTeamMore", { names: mates.slice(0, 2).join(", "), count: mates.length - 2 })

  if (ownTeam) {
    return (
      <Shell>
        <Board
          testId="waiting-room"
          tone="scene"
          band={ownTeam}
          // Only a team the player has just chosen is greeted, none that was known or evened out.
          bandHead={heads ? accepted && moves ? "grows" : "still" : undefined}
          landscape
          above={
            <>
              <p className="phone-word">{t("game:phone.lobby.startsLead", { name })}</p>
              <FitText as="h1" text={t("game:phone.lobby.startsWord")} max={low ? 56 : 104} min={32} className="font-extrabold leading-none" />
            </>
          }
          below={withTeam ? <p className="phone-text">{withTeam}</p> : undefined}
        />
      </Shell>
    )
  }

  return (
    <Shell>
      <Board
        testId="waiting-room"
        tone="scene"
        landscape
        above={
          <>
            <Avatar src={player?.avatar} name={name} size={72} />
            <p className="phone-word">{t("game:phone.lobby.joinedLead", { name })}</p>
            <FitText as="h1" text={t("game:phone.lobby.joinedWord")} max={104} min={32} className="font-extrabold leading-none" />
          </>
        }
        below={
          <>
            <p className="phone-text">{t("game:phone.lobby.soon")}</p>
            <Button
              ref={(button) => {
                if (!button || !leftPicker.current) return
                leftPicker.current = false
                button.focus()
              }}
              type="button"
              variant="stage"
              className="phone-button mt-4"
              onClick={() => setShowPicker(true)}
            >
              {t("game:avatar.change")}
            </Button>
          </>
        }
      />
    </Shell>
  )
}
