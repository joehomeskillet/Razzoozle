import * as AlertDialog from "@radix-ui/react-alert-dialog"
import { EVENTS, TEAMS } from "@razzoozle/common/constants"
import type { Player } from "@razzoozle/common/types/game"
import type { DisplayLobbyPlayer, ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import { Brand } from "@razzoozle/web/components/Background"
import Avatar from "@razzoozle/web/components/Avatar"
import Button from "@razzoozle/web/components/Button"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useHostCommand } from "@razzoozle/web/features/game/hooks/useHostCommand"
import { useMedia } from "@razzoozle/web/features/game/hooks/useMedia"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { buildJoinUrl, resolveJoinBase } from "@razzoozle/web/features/game/utils/joinUrl"
import { isTeamsUnbalanced } from "@razzoozle/web/features/game/utils/teamBalance"
import { useCharacters } from "@razzoozle/web/features/characters/useCharacters"
import { teamColor, teamDot, TeamHead } from "@razzoozle/web/features/game/utils/teams"
import { useLandscapeFit } from "@razzoozle/web/components/landscapeFit"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { useOnClickOutside } from "@razzoozle/web/hooks/useOnClickOutside"
import clsx from "clsx"
import { Maximize2, X } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import QRCode from "@razzoozle/web/components/QRCode"
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

// Low stages leave too little space for four rows of cards.
const SHORT_STAGE_QUERY = "(max-height: 719px)"
// Tailwind's `lg`, negated.
const NARROW_STAGE_QUERY = "not all and (min-width: 1024px)"
// Smaller stages have no room for team animals of 3 rem between the PIN and the QR code.
const ANIMAL_STAGE_QUERY = "(min-width: 1280px) and (min-height: 768px)"

// From the 21st player: two side columns of three cards per row. Six rows leave room for
// a slightly smaller Raz and Zoo, the seventh takes it.
const SIDE_COLS = 3
const SIDE_ROWS = 6
const FULL_SIDE_ROWS = 7

// Used from lg when the stage leaves room for floating cards: five rows, two cards on each side.
// The room fills from the QR code outwards. --slot is the width of a place.
const LOBBY_SLOTS = [
  [70, 1.5], [50, 1.5], [90, 1.5], [70, 0.5], [50, 0.5], [90, 0.5], [30, 0.5], [10, 0.5], [30, 1.5], [10, 1.5],
].flatMap(([top, slots]) => [
  { top: `${top}%`, left: `calc(var(--slot) * ${slots})` },
  { top: `${top}%`, left: `calc(100% - var(--slot) * ${slots})` },
])

/**
 * A word that does not fit in a line breaks with a hyphen, three letters from either end at
 * least. Behind another word only one that fills a line by itself may break, from 13 letters
 * on a floating card and from 10 in the narrower columns. The others move to the next line.
 */
const LETTER = "[\\p{sc=Latin}\\p{sc=Greek}\\p{sc=Cyrillic}]"
const FLOATING_WORDS = new RegExp(`^${LETTER}{6,}|${LETTER}{13,}`, "gu")
const COLUMN_WORDS = new RegExp(`^${LETTER}{6,}|${LETTER}{10,}`, "gu")
const hyphenated = (name: string, words: RegExp) => name.normalize("NFC").replace(words, (word) =>
  Array.from(word, (letter, i) => i > 2 && i < word.length - 2 ? `\u00AD${letter}` : letter).join(""),
)

function fitShortName(label: HTMLSpanElement | null) {
  const card = label?.parentElement
  if (!label || !card || typeof ResizeObserver === "undefined") return
  const line = document.createRange()
  line.selectNodeContents(label)
  const measure = () => {
    label.style.removeProperty("font-size")
    label.style.removeProperty("min-height")
    const { fontSize, minHeight } = getComputedStyle(label)
    const size = parseFloat(fontSize)
    label.style.whiteSpace = "nowrap"
    const width = line.getBoundingClientRect().width
    label.style.removeProperty("white-space")
    if (width > card.clientWidth) {
      const minimum = Math.max(size * .8, Math.min(size, 20 * innerWidth / 1366))
      label.style.fontSize = `${Math.max(minimum, Math.floor(size * card.clientWidth / width))}px`
      label.style.minHeight = minHeight
    }
  }
  const observer = new ResizeObserver(measure)
  observer.observe(card)
  document.fonts?.addEventListener("loadingdone", measure)
  measure()
  return () => {
    observer.disconnect()
    document.fonts?.removeEventListener("loadingdone", measure)
    label.style.removeProperty("font-size")
    label.style.removeProperty("min-height")
  }
}

/** A surname that fits in a line of its own moves there instead of breaking behind the first name. */
function keepWordsWhole(label: HTMLSpanElement | null) {
  const card = label?.parentElement
  if (!label || !card || typeof ResizeObserver === "undefined") return
  const word = document.createRange()
  const setHyphens = (value: string) => {
    for (const property of ["hyphens", "-webkit-hyphens"]) label.style.setProperty(property, value)
  }
  const measure = () => {
    setHyphens("none")
    const text = label.firstChild as Text
    const whole = [...text.data.matchAll(/[^\s-]*\u00AD[^\s-]*/g)].every(({ index, 0: letters }) => {
      word.setStart(text, index)
      word.setEnd(text, index + letters.length)
      const lines = [...word.getClientRects()].filter(({ width }) => width > 0)
      return new Set(lines.map(({ top }) => Math.round(top))).size === 1
    })
    // A word wider than the card keeps its hyphen, and so does a name that would need a third line.
    if (!whole || label.scrollHeight > label.clientHeight + 1) setHyphens("")
  }
  const observer = new ResizeObserver(measure)
  observer.observe(card)
  document.fonts?.addEventListener("loadingdone", measure)
  measure()
  return () => {
    observer.disconnect()
    document.fonts?.removeEventListener("loadingdone", measure)
    setHyphens("")
  }
}

/**
 * Lobby place per player id. A place stays with its player when others leave. A
 * freed one goes to the first player beyond the capacity, else to the next who joins.
 */
function assignPlaces(
  places: Map<string, number>,
  ids: string[],
  capacity: number,
) {
  const present = new Set(ids)
  for (const id of places.keys()) {
    if (!present.has(id)) places.delete(id)
  }

  const taken = new Set(places.values())
  let next = 0
  for (const id of ids) {
    const place = places.get(id)
    if (place !== undefined && place < capacity) continue
    while (taken.has(next)) next += 1
    // Still full: a player beyond the capacity stays where they are.
    if (place !== undefined && next >= capacity) continue
    places.set(id, next)
    taken.add(next)
  }
}

function lobbyCapacity(count: number) {
  if (count > 2 * SIDE_COLS * SIDE_ROWS) return 2 * SIDE_COLS * FULL_SIDE_ROWS
  if (count > LOBBY_SLOTS.length) return 2 * SIDE_COLS * SIDE_ROWS
  return LOBBY_SLOTS.length
}

interface Props {
  data: ManagerStatusDataMap["SHOW_ROOM"]
  // False on a pure display: no team balancing, no removing players.
  controls?: boolean
}

const Room = ({ data, controls = true }: Props) => {
  const { text, inviteCode, totalPlayers: snapshotTotal } = data
  const { gameId } = useManagerStore()
  const { sendCommand } = useHostCommand()
  // Host override aware (desktop/relay) — falls back to window.location.origin.
  const webUrl = resolveJoinBase()
  const { players, totalPlayers } = useManagerStore()
  const [hostPlayers, setPlayerList] = useState<Player[]>(players)
  const playerList = !controls && data.lobbyPlayers ? data.lobbyPlayers : hostPlayers
  const [qrOpen, setQrOpen] = useState(false)
  const shortStage = useMedia(SHORT_STAGE_QUERY)
  const narrowStage = useMedia(NARROW_STAGE_QUERY)
  const animalStage = useMedia(ANIMAL_STAGE_QUERY)
  const needed = lobbyCapacity(playerList.length)
  const [peak, setPeak] = useState({ gameId, capacity: needed })
  const [showAllPlayers, setShowAllPlayers] = useState(false)
  // Single shared kick dialog — the targeted player. Mounting one
  // dialog subtree instead of one per roster card keeps a ~200-player lobby light.
  const [kickTarget, setKickTarget] = useState<Pick<Player, "id" | "username"> | null>(null)
  // Separate from the target: the dialog still names the player while it fades out.
  const [kickOpen, setKickOpen] = useState(false)
  const kickTriggerRef = useRef<HTMLButtonElement | null>(null)
  const showAllRef = useRef<HTMLButtonElement>(null)
  const showCompactRef = useRef<HTMLButtonElement>(null)
  const qrTriggerRef = useRef<HTMLButtonElement>(null)
  const qrTriggerId = useId()
  const qrContentRef = useRef<HTMLDivElement>(null)
  const { t } = useTranslation()
  const { theme } = useThemeStore()
  const reveal = useReveal()

  // Re-seed the local roster from the store snapshot. NEW_PLAYER mutates
  // `playerList` directly (so single joins still animate in one-by-one), but on a
  // HOST RECONNECT the store is repopulated with the full roster snapshot
  // (carrying each player's avatar) and the local list would otherwise stay
  // stale — rendering avatar-less rows. The store is the source of truth, so we
  // overwrite from it. AnimatePresence keys by player.id, so already-present rows
  // keep their mounted DOM (no enter-animation re-trigger, no flicker, no
  // double-add — this is a replace, not an append); only genuinely new ids get
  // the join animation and removed ids exit.
  // Subscribed directly instead of via an effect on `players`: that effect would
  // run after a socket event that arrived later and undo it.
  useEffect(() => {
    setPlayerList(useManagerStore.getState().players)

    return useManagerStore.subscribe((state, previous) => {
      if (state.players !== previous.players) {
        setPlayerList(state.players)
      }
    })
  }, [])

  useOnClickOutside({ ref: qrContentRef, handler: () => setQrOpen(false) })

  useEvent(EVENTS.MANAGER.NEW_PLAYER, (player) => {
    setPlayerList((prev) => {
      const i = prev.findIndex((p) => p.id === player.id)
      if (i === -1) return [...prev, player]
      const next = [...prev]
      next[i] = player
      return next
    })
  })

  useEvent(EVENTS.MANAGER.REMOVE_PLAYER, (playerId) => {
    setPlayerList((prev) => prev.filter((p) => p.id !== playerId))
  })

  useEvent(EVENTS.MANAGER.PLAYER_KICKED, (playerId) => {
    setPlayerList((prev) => prev.filter((p) => p.id !== playerId))
  })

  const teamsUnbalanced = (controls || !data.lobbyPlayers) && isTeamsUnbalanced(hostPlayers)
  const hasTeams = playerList.some((p) => Boolean(p.teamId))
  const showTeamControls =
    controls && (hasTeams || teamsUnbalanced)

  // The peak holds until the room closes, so a lost connection does not flip the layout.
  const sidePlaces = gameId !== null && peak.gameId === gameId ? Math.max(peak.capacity, needed) : needed
  if (peak.gameId !== gameId || peak.capacity !== sidePlaces) setPeak({ gameId, capacity: sidePlaces })
  const classLobby = sidePlaces > LOBBY_SLOTS.length
  const rows = sidePlaces > 2 * SIDE_COLS * SIDE_ROWS ? FULL_SIDE_ROWS : SIDE_ROWS
  const sideColumnsFit = classLobby && !shortStage && !narrowStage
  // A class that fits again must not spring open with the next child.
  if (showAllPlayers && playerList.length <= sidePlaces) setShowAllPlayers(false)
  const expanded = sideColumnsFit && showAllPlayers && playerList.length > sidePlaces
  const sideColumns = sideColumnsFit && !expanded
  const useRosterGrid = shortStage || expanded
  const floating = !sideColumns && !useRosterGrid
  const board = !narrowStage && !useRosterGrid
  const slim = classLobby || (hasTeams && (data.teamCount ?? 4) === 4)
  const animals = useCharacters("lobby") !== "off" && animalStage && board
  const countsRef = useRef<HTMLDivElement>(null)
  // Keep all heads or none, without squeezing translated names or the QR code.
  useLayoutEffect(() => {
    const counts = countsRef.current
    const stage = counts?.closest("section")
    if (!animals || !counts || !stage) return
    const measure = () => {
      counts.dataset.animals = ""
      const tight = [...counts.children].some(cell => cell.scrollWidth > cell.clientWidth)
      if (tight || stage.scrollHeight > stage.clientHeight) delete counts.dataset.animals
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    let active = true
    void document.fonts.ready.then(() => { if (active) measure() })
    return () => {
      active = false
      observer.disconnect()
      delete counts.dataset.animals
    }
  })
  useLandscapeFit(hasTeams || expanded || rows === FULL_SIDE_ROWS ? "none" : classLobby ? "side" : "full")

  // The last side place turns into the "+ n" tile when it cannot hold everyone.
  const capacity = playerList.length > sidePlaces ? sidePlaces - 1 : sidePlaces
  const placesRef = useRef(new Map<string, number>())
  // React key of the card, for players whose id has changed since it appeared.
  const cardKeysRef = useRef(new Map<string, string>())
  assignPlaces(
    placesRef.current,
    playerList.map((p) => p.id),
    capacity,
  )

  useEvent(EVENTS.MANAGER.PLAYER_RECONNECTED, ({ id, oldId }) => {
    const place = placesRef.current.get(oldId)
    if (place !== undefined) {
      placesRef.current.delete(oldId)
      placesRef.current.set(id, place)
      // Same card on a new connection. A new key would animate it out and in again.
      cardKeysRef.current.set(id, cardKeysRef.current.get(oldId) ?? oldId)
      cardKeysRef.current.delete(oldId)
    }
    setPlayerList((prev) => prev.map((p) => p.id === oldId ? { ...p, id } : p))
    setKickTarget((target) => target?.id === oldId ? { ...target, id } : target)
  })

  const kickPlayer = (playerId: string) => {
    if (!gameId) {
      return
    }

    void sendCommand(EVENTS.MANAGER.KICK_PLAYER, {
      gameId,
      playerId,
    })
  }

  const balanceTeams = () => {
    if (!gameId) {
      return
    }
    void sendCommand(EVENTS.MANAGER.BALANCE_TEAMS, { gameId })
  }

  const displayedTotalPlayers = (!controls ? data.lobbyPlayers?.length : undefined)
    ?? totalPlayers ?? snapshotTotal ?? playerList.length
  const formattedPin =
    inviteCode?.length === 6 ? (
      <>
        <span>{inviteCode.slice(0, 3)}</span>
        <span className="ml-[0.22em]">{inviteCode.slice(3)}</span>
      </>
    ) : (
      inviteCode
    )

  const sidePlayers = sideColumns
    ? playerList.flatMap((player) => {
        const place = placesRef.current.get(player.id) ?? 0
        return place < capacity ? [{ player, place }] : []
      })
    : []
  const hiddenCount = playerList.length - sidePlayers.length
  const sideRows = hiddenCount
    ? rows
    : 1 + Math.floor(Math.max(0, ...sidePlayers.map(({ place }) => place)) / (2 * SIDE_COLS))

  // Places alternate between the sides and fill each one row by row.
  const sideCell = (place: number) => ({
    gridColumnStart: (Math.floor(place / 2) % SIDE_COLS) + 1,
    gridRowStart: Math.floor(place / (2 * SIDE_COLS)) + 1,
  })
  const overflowCount = (
    <span className="flex h-[min(4.7vh,2.64vw)] items-center justify-center rounded-sm bg-surface px-2 text-stage-label font-semibold text-field-ink tabular-nums">
      + {hiddenCount}
    </span>
  )

  const toggleAllPlayers = (show: boolean) => {
    setShowAllPlayers(show)
    // The pressed button is gone after the change; focus its counterpart.
    requestAnimationFrame(() => {
      const target = show ? showCompactRef.current : showAllRef.current
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: "center" })
    })
  }

  const playerCard = (player: Player | DisplayLobbyPlayer, place: number) => {
    const pos = LOBBY_SLOTS[place % LOBBY_SLOTS.length]
    const card = (
      <>
        <span className="relative">
          <Avatar
            src={player.avatar ?? undefined}
            name={player.username}
            size={72}
            className={
              sideColumns
                ? "size-[min(4.7vh,2.64vw)]! text-[min(2.1vh,1.18vw)]!"
                : useRosterGrid
                  ? undefined
                  : "lg:size-[min(6.2vh,3.48vw)]! lg:text-[min(2.5vh,1.4vw)]!"
            }
          />
          {player.teamId && teamDot(player.teamId) && (
            <span className={`absolute -right-0.5 -bottom-0.5 size-4 ${teamDot(player.teamId)} ring-2 ring-surface`} aria-hidden />
          )}
        </span>
        <span
          ref={floating ? undefined : /^[^\s]{1,12}$/u.test(player.username.normalize("NFC")) ? fitShortName : keepWordsWhole}
          className={clsx(
            "max-w-full text-center font-bold line-clamp-2 wrap-anywhere",
            sideColumns
              ? "min-h-[2.2em] text-stage-label leading-[1.1]"
              : "text-lg leading-tight lg:text-stage-label lg:leading-[1.1]",
            // One line or two: the pictures of a row stay level.
            floating && "lg:min-h-[2.2em]",
          )}
        >
          {hyphenated(player.username, floating && !narrowStage ? FLOATING_WORDS : COLUMN_WORDS)}
        </span>
      </>
    )
    return (
      <motion.div
        key={cardKeysRef.current.get(player.id) ?? player.id}
        className={clsx("min-w-0", floating && "max-lg:transform-none! lg:absolute lg:w-max lg:max-w-[calc(var(--slot)-0.25rem)]")}
        style={
          sideColumns
            ? sideCell(place)
            : useRosterGrid
              ? undefined
              : { top: pos.top, left: pos.left, x: "-50%", y: "-50%" }
        }
        initial={{ opacity: 0, scale: 0.6 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.6 }}
        transition={reveal.tween()}
      >
        <div
          data-testid={`roster-card-${player.id}`}
          data-username={player.username}
          data-side={sideColumns ? (place % 2 === 0 ? "left" : "right") : undefined}
        >
          {controls ? (
            <button
              type="button"
              data-testid={`kick-btn-${player.id}`}
              onClick={(e) => {
                kickTriggerRef.current = e.currentTarget
                setKickTarget(player)
                setKickOpen(true)
              }}
              aria-label={t("manager:kickPlayer.aria", { name: player.username })}
              className={clsx(
                "pointer-events-auto flex w-full cursor-pointer flex-col items-center rounded-lg text-game-fg transition-colors duration-150 hover:bg-status-offline-bg hover:text-field-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent",
                !sideColumns && "gap-1.5",
                floating && "lg:gap-0.5",
              )}
            >
              {card}
            </button>
          ) : (
            <div className={clsx("flex flex-col items-center text-game-fg", !sideColumns && "gap-1.5", floating && "lg:gap-0.5")}>
              {card}
            </div>
          )}
        </div>
      </motion.div>
    )
  }

  // As large as the rest of the lobby leaves room for, and never wider than the names need.
  const qrWidth = board
    ? "flex min-h-[min(31.4vh,17.6vw)] w-full flex-1 flex-col items-center justify-center"
    : "w-50 shrink-0 rounded-xl bg-surface p-3 lg:w-[clamp(10.5rem,40vh_-_8rem,26rem)] lg:p-2"
  const code = (
    <QRCode
      className={board ? clsx("h-full! w-auto! min-h-0 [&>div]:absolute [&>div]:inset-0", slim ? "max-h-[22.7vw]" : "max-h-[26.8vw]") : controls ? "max-sm:w-40!" : undefined}
      size={448}
      value={buildJoinUrl(inviteCode, webUrl)}
    />
  )
  const waiting = displayedTotalPlayers === 0 && (
    <h2 className={board ? "order-last text-stage-label font-bold" : "my-4 text-4xl font-bold text-game-fg lg:mt-2 lg:mb-0 lg:text-stage-label lg:leading-tight"}>
      {t(text)}
    </h2>
  )

  const centerLobby = (
    <>
      <h1
        className={clsx(
          "flex w-full shrink-0 items-center text-3xl font-extrabold select-none",
          board ? "h-[min(5.5vh,3.5vw)] [&>.brand-word]:w-[min(35vh,22.2vw)]! [&_.wort]:fill-field-ink!" : "mb-2 max-w-lg justify-center text-game-fg max-sm:h-10 sm:h-[max(2rem,5vh)]",
          // An uploaded logo may be dark. Its plate reaches into the margins around the heading.
          !board && "[&>img]:max-h-[calc(100%+0.5rem)] [&>img]:relative [&>img]:bottom-0.5 [&>img]:rounded-lg [&>img]:bg-surface [&>img]:px-2 [&>img]:py-1",
        )}
      >
        <Brand theme={theme} />
      </h1>
      <div
        className={board ? "contents" : "mb-4 flex shrink-0 flex-col items-center gap-3 lg:gap-2"}
      >
        <div className={board ? "contents" : "flex flex-col gap-3 md:flex-row"}>
          <div
            className={board ? "shrink-0" : "flex flex-col items-center justify-center rounded-xl bg-surface text-field-ink px-6 py-4 leading-tight max-sm:py-3 md:flex-row lg:py-3"}
          >
            <div>
              <p className="text-2xl/[inherit] font-bold lg:text-stage-label">
                {t("game:joinInstruction")}
              </p>
              <p className={board ? "text-stage-label font-extrabold wrap-anywhere" : "max-w-64 text-lg/[inherit] font-extrabold break-words lg:max-w-[12em] lg:text-stage-label"}>
                {webUrl.replace(/^https:\/\//, "")}
              </p>
            </div>

            {!board && <div className="my-4 h-0.5 w-full max-sm:my-2 bg-hairline md:mx-4 md:h-full md:w-0.5" />}

            <div className={board && !hasTeams ? "mt-[1vh]" : undefined}>
              <p className="text-2xl/[inherit] font-bold lg:text-stage-label">
                {t("game:gamePinLabel")}
              </p>
              <p
                data-testid="game-pin"
                data-invite-code={inviteCode}
                data-join-url={buildJoinUrl(inviteCode, webUrl)}
                className={clsx(
                  "font-extrabold tabular-nums slashed-zero",
                  board ? clsx("leading-none tracking-tight", slim ? "text-[min(9.4vh,5.35vw)] max-xl:text-[min(9.4vh,5.8vw,4.25rem)]" : "text-[min(11.4vh,6.4vw)]")
                    : "text-5xl lg:text-[clamp(3rem,min(8.4vh,5.9vw),7rem)] xl:text-[clamp(3rem,9vh,7rem)]",
                )}
              >
                {formattedPin}
              </p>
            </div>
          </div>
        </div>

        <div className={board ? "contents" : "flex flex-col items-center gap-2"}>
          <p data-testid="player-count" className={board ? "order-1 shrink-0 text-stage-label font-bold" : "text-2xl font-bold text-game-fg max-sm:text-xl lg:text-stage-label lg:leading-tight"}>
            {t("game:playersJoined")}
            {displayedTotalPlayers}
          </p>

          {hasTeams && (
            <div
              ref={countsRef}
              data-testid="team-roster-counts"
              className={clsx(
                "group/counts text-stage-label",
                board ? "grid shrink-0 grid-cols-2 gap-0.5 -mx-[1.4vw] max-xl:-mx-[0.6vw]" : "flex flex-wrap items-center justify-center gap-2",
              )}
            >
              {TEAMS.slice(0, data.teamCount ?? 4).map((teamId) => {
                const colors = teamColor(teamId)
                const count = playerList.filter((p) => p.teamId === teamId).length
                return (
                  <span
                    key={teamId}
                    className={clsx(
                      "text-stage-label leading-tight font-bold tabular-nums",
                      board ? "flex min-h-[5vh] items-center gap-1 px-3 whitespace-nowrap group-data-[animals]/counts:gap-0.5 group-data-[animals]/counts:px-1" : "rounded-sm px-3 text-center",
                      colors.bar,
                      colors.badgeText,
                    )}
                  >
                    {animals && <TeamHead team={teamId} className="hidden size-[max(3rem,1.5em)] shrink-0 group-data-[animals]/counts:block" />}
                    {t(`game:teams.${teamId}`)}{board ? " " : ": "}{board ? <span className="ml-auto">{count}</span> : count}
                  </span>
                )
              })}
            </div>
          )}

          {(teamsUnbalanced || showTeamControls) && (
            <div className={board ? "order-2 flex shrink-0 items-center justify-between gap-1" : "flex items-center justify-center gap-3"}>
              {teamsUnbalanced && (
                <p
                  role="status"
                  data-testid="teams-unbalanced-badge"
                  className={clsx("text-stage-label font-semibold", board ? "flex-1 leading-[1.1] wrap-anywhere hyphens-auto" : "leading-tight text-game-fg")}
                >
                  {t("game:teams.unbalanced")}
                </p>
              )}
              {board && controls && !teamsUnbalanced && (
                <label htmlFor={qrTriggerId} className="flex min-h-11 cursor-pointer items-center text-sm font-semibold underline decoration-2 underline-offset-4">
                  {t("game:enlargeQr")}
                </label>
              )}
              {showTeamControls && (
                <Button
                  type="button"
                  variant="stage"
                  size="sm"
                  data-testid="balance-teams-btn"
                  onClick={balanceTeams}
                  className={board ? clsx("rounded-sm border-2 px-1 py-0", teamsUnbalanced && "max-w-[7em]") : "shrink-0 border-[var(--entry-line)] font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-scene-fg"}
                >
                  {t("manager:balanceTeams")}
                </Button>
              )}
            </div>
          )}
        </div>

        {controls ? <AlertDialog.Root open={qrOpen} onOpenChange={setQrOpen}>
          <AlertDialog.Trigger asChild>
            <button
              ref={qrTriggerRef}
              id={qrTriggerId}
              type="button"
              data-testid="join-qr"
              aria-label={t("game:enlargeQr")}
              className={clsx(
                "cursor-pointer text-field-ink transition-colors duration-150 hover:bg-field-cream focus-visible:outline-2 focus-visible:outline-offset-2",
                board ? "focus-visible:outline-field-ink" : "flex flex-col items-center max-sm:gap-1 max-sm:p-2 focus-visible:outline-scene-fg",
                board && teamsUnbalanced && "relative px-4",
                qrWidth,
              )}
            >
              {/* The button sets the width, `size` is only its upper bound. On phones
                  the label below must fit on the first screen. */}
              {code}
              {board && teamsUnbalanced && <Maximize2 data-testid="join-qr-enlarge-icon" className="absolute right-0 bottom-0 size-4" strokeWidth={3} aria-hidden />}
              {(!board || !hasTeams) && <span className="flex shrink-0 items-center gap-2 text-sm font-semibold lg:text-base">
                <Maximize2 className="size-4" strokeWidth={3} aria-hidden />
                {t("game:enlargeQr")}
              </span>}
            </button>
          </AlertDialog.Trigger>

          <AlertDialog.Portal>
            <AlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-overlay" />
            <AlertDialog.Content
              ref={qrContentRef}
              className="data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out data-[state=closed]:pointer-events-none! dialog-center fixed z-50 flex w-[min(92vw,44rem)] flex-col items-center gap-2 rounded-theme border-2 border-hairline bg-surface p-5.75 text-field-ink shadow-flat"
            >
              <AlertDialog.Title className="sr-only">
                {t("game:joinInstruction")}
              </AlertDialog.Title>
              {/* Cancel (not a bare button) so Radix moves focus here on open. */}
              <AlertDialog.Cancel asChild>
                <button
                  type="button"
                  aria-label={t("common:close")}
                  className="-mt-3 -mr-3 flex size-11 shrink-0 items-center justify-center self-end rounded-sm bg-surface transition-colors duration-150 hover:bg-field-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
                >
                  <X className="size-6" aria-hidden />
                </button>
              </AlertDialog.Cancel>
              {/* Larger than the lobby code, which grows to 28rem on big screens. */}
              <div className="w-[min(100%,41rem,calc(100vh-13rem))] supports-[height:100dvh]:w-[min(100%,41rem,calc(100dvh-13rem))]">
                <QRCode size={656} value={buildJoinUrl(inviteCode, webUrl)} />
              </div>
              <div className="mt-1 flex flex-wrap items-baseline justify-center gap-x-4 gap-y-1 text-center">
                <span className="text-lg font-bold text-field-ink/80 sm:text-stage-label">
                  {webUrl.replace(/^https?:\/\//, "")}
                </span>
                <span className="text-2xl font-extrabold tabular-nums slashed-zero text-field-ink sm:text-stage-value">
                  {t("game:gamePinLabel")}{" "}
                  {formattedPin}
                </span>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root> : (
          <div data-testid="join-qr" className={qrWidth}>
            {code}
          </div>
        )}
      </div>
    </>
  )

  const sideGrid = (side: 0 | 1) => (
    <div
      className="pointer-events-none grid w-full min-w-0 grid-cols-3 items-center gap-x-1 2xl:gap-x-2"
      // The same equal rows on both sides keep the cards level. Few rows do not drift apart.
      style={{ gridTemplateRows: `repeat(${sideRows}, 1fr)`, height: `min(calc(100% - var(--landscape-h, 0px)), ${sideRows * 20}vh)`, marginBottom: "var(--landscape-h, 0px)" }}
    >
      <AnimatePresence initial={false}>
        {sidePlayers
          .filter(({ place }) => place % 2 === side)
          .map(({ player, place }) => playerCard(player, place))}
      </AnimatePresence>
      {side === 1 && hiddenCount > 0 && (
        <div
          data-testid="roster-overflow-tile"
          className="flex min-w-0 flex-col items-center"
          style={sideCell(sidePlaces - 1)}
        >
          {controls ? (
            <button
              ref={showAllRef}
              type="button"
              data-testid="roster-overflow-btn"
              onClick={() => toggleAllPlayers(true)}
              className="pointer-events-auto flex min-h-11 w-full cursor-pointer flex-col items-center rounded-lg text-game-fg transition-colors duration-150 hover:bg-field-cream hover:text-field-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-scene-fg"
            >
              {overflowCount}
              <span className="min-h-[2.2em] text-stage-label leading-[1.1] font-semibold">
                {t("game:lobby.showAll")}
              </span>
            </button>
          ) : (
            <>
              {overflowCount}
              <span className="min-h-[2.2em] text-stage-label" aria-hidden />
            </>
          )}
        </div>
      )}
    </div>
  )

  return (
    // Auto margins centre a short lobby and keep the top reachable on overflow.
    <section className={clsx(
      "console-scroll flex min-h-0 w-full flex-col items-center",
      board ? "absolute inset-0" : "relative mx-auto max-w-7xl flex-1 px-2 before:mt-auto after:mb-auto",
      !controls && (useRosterGrid ? "overflow-y-auto" : "max-lg:overflow-y-auto"),
    )}>
      {/* The centre keeps its place in the tree: an open QR dialog survives the
          change to side columns. */}
      <div className={sideColumns ? "grid h-full w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] grid-rows-1 items-center" : "contents"}>
        {sideColumns && sideGrid(0)}
        <div data-testid={board ? "join-field" : undefined} className={board ? clsx(
          "flex h-full min-w-0 shrink-0 flex-col border-t-(length:--stage-line) border-ink bg-surface text-left leading-[1.1] text-field-ink",
          hasTeams ? "gap-[0.6vh] pt-[1.8vh] pb-[0.2vh] max-xl:gap-[0.35vh]" : "gap-[1vh] pt-[2.4vh] pb-[0.8vh]",
          slim ? "w-[25.5vw] px-[1.4vw] max-xl:px-[0.6vw]" : "w-[30vw] px-[1.6vw]",
        ) : "contents"}>
          {centerLobby}
          {board && waiting}
        </div>
        {sideColumns && sideGrid(1)}
      </div>

      {!board && waiting}

      {expanded && (
        <Button
          ref={showCompactRef}
          type="button"
          variant="stage"
          size="sm"
          data-testid="roster-collapse-btn"
          className="mb-3 h-auto min-h-11 shrink-0"
          onClick={() => toggleAllPlayers(false)}
        >
          {t("game:lobby.showCompact")}
        </Button>
      )}

      {/* Short stages and the full list need the roster in flow below the QR. */}
      {!sideColumns && (
        <div className={clsx(
          "pointer-events-none grid w-full shrink-0 grid-cols-3 gap-3 pb-4 sm:grid-cols-5",
          useRosterGrid ? "lg:grid-cols-10" : "lg:absolute lg:inset-x-0 lg:inset-y-0 lg:z-0 lg:mb-(--landscape-h) lg:block lg:w-screen lg:pb-0",
          // Two places per side, from the outside edge to the white field.
          slim ? "[--slot:18.625vw]" : "[--slot:17.5vw]",
        )}>
          <AnimatePresence initial={false}>
            {playerList.map((player) => playerCard(player, placesRef.current.get(player.id) ?? 0))}
          </AnimatePresence>
        </div>
      )}

      {/* Single shared kick confirmation — opened by any roster card's X button. */}
      <AlertDialog.Root
        open={kickOpen}
        onOpenChange={setKickOpen}
      >
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-overlay" />
          <AlertDialog.Content
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              // The card of a removed player is gone or about to go: the QR
              // button is the lobby control that always stays.
              const card = kickTriggerRef.current
              kickTriggerRef.current = null
              const target = card?.isConnected ? card : qrTriggerRef.current
              target?.focus({ preventScroll: true })
            }}
            className="data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out data-[state=closed]:pointer-events-none! dialog-center fixed z-50 w-[min(90vw,28rem)] rounded-theme border-2 border-hairline bg-surface p-5.75 text-field-ink shadow-flat"
          >
            <AlertDialog.Title className="text-lg font-semibold">
              {t("manager:kickPlayer.title")}
            </AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-field-ink/70">
              {t("manager:kickPlayer.description", {
                name: kickTarget?.username ?? "",
              })}
            </AlertDialog.Description>
            <div className="mt-6 flex justify-end gap-3">
              <AlertDialog.Cancel asChild>
                <Button type="button" variant="stage">
                  {t("common:cancel")}
                </Button>
              </AlertDialog.Cancel>
              <AlertDialog.Action asChild>
                <Button
                  type="button"
                  variant="danger"
                  data-testid="kick-confirm-btn"
                  // The button keeps the focus during the fade-out: Enter must
                  // not kick after Escape.
                  disabled={!kickOpen}
                  onClick={() => {
                    if (!kickOpen || !kickTarget) return
                    kickTriggerRef.current = null
                    kickPlayer(kickTarget.id)
                  }}
                  className="disabled:bg-button-danger!"
                >
                  {t("manager:kickPlayer.confirm")}
                </Button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </section>
  )
}

export default Room
