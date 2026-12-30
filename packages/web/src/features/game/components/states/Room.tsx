import * as AlertDialog from "@radix-ui/react-alert-dialog"
import { EVENTS, TEAMS } from "@razzoozle/common/constants"
import type { Player } from "@razzoozle/common/types/game"
import type { DisplayLobbyPlayer, ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import { Brand } from "@razzoozle/web/components/Background"
import Avatar from "@razzoozle/web/components/Avatar"
import Button from "@razzoozle/web/components/Button"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useHostCommand } from "@razzoozle/web/features/game/hooks/useHostCommand"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { buildJoinUrl, resolveJoinBase } from "@razzoozle/web/features/game/utils/joinUrl"
import { isTeamsUnbalanced } from "@razzoozle/web/features/game/utils/teamBalance"
import { teamColor, teamDot } from "@razzoozle/web/features/game/utils/teams"
import { useLandscapeFit } from "@razzoozle/web/components/landscapeFit"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { useOnClickOutside } from "@razzoozle/web/hooks/useOnClickOutside"
import clsx from "clsx"
import { Maximize2, X } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import QRCode from "@razzoozle/web/components/QRCode"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

// Low stages leave too little space for four rows of cards.
const SHORT_STAGE_QUERY = "(max-height: 719px)"
// Tailwind's `lg`, negated.
const NARROW_STAGE_QUERY = "not all and (min-width: 1024px)"

// From the 21st player: two side columns of three cards per row. Six rows leave room for a
// low landscape, the seventh takes it.
const SIDE_COLS = 3
const SIDE_ROWS = 6
const FULL_SIDE_ROWS = 7

// Used from lg when the stage leaves room for floating cards: five rows, two cards on each side.
// The room fills from the QR code outwards. The first places clear the wide PIN card, the last
// four stand beside the narrow one. --slot is the width of a place, see below.
const LOBBY_SLOTS = [
  [70, 1.5], [50, 1.5], [90, 1.5], [70, 0.5], [50, 0.5], [90, 0.5], [30, 0.5], [10, 0.5], [30, 1.5], [10, 1.5],
].flatMap(([top, slots]) => [
  { top: `${top}%`, left: `calc(var(--slot) * ${slots})` },
  { top: `${top}%`, left: `calc(100% - var(--slot) * ${slots})` },
])
const WIDE_CARD_PLACES = 16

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

function useMedia(query: string) {
  const [matches, setMatches] = useState(
    () => typeof window !== "undefined" && !!window.matchMedia?.(query).matches,
  )

  useEffect(() => {
    const media = window.matchMedia?.(query)
    if (!media) return
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [query])

  return matches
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
  // The most players the lobby of this game has held.
  const [peak, setPeak] = useState({ gameId, count: 0 })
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
  const peakCount = gameId !== null && peak.gameId === gameId ? Math.max(peak.count, playerList.length) : playerList.length
  if (peak.gameId !== gameId || peak.count < peakCount) setPeak({ gameId, count: peakCount })
  const classLobby = peakCount > LOBBY_SLOTS.length
  const rows = peakCount > 2 * SIDE_COLS * SIDE_ROWS ? FULL_SIDE_ROWS : SIDE_ROWS
  const sidePlaces = 2 * SIDE_COLS * rows
  const sideColumnsFit = classLobby && !shortStage && !narrowStage
  // A class that fits again must not spring open with the next child.
  if (showAllPlayers && playerList.length <= sidePlaces) setShowAllPlayers(false)
  const expanded = sideColumnsFit && showAllPlayers && playerList.length > sidePlaces
  const sideColumns = sideColumnsFit && !expanded
  const useRosterGrid = shortStage || expanded
  const floating = !sideColumns && !useRosterGrid
  // The PIN below the address leaves room for names on both sides.
  const narrowCentre = sideColumns || (floating && peakCount > WIDE_CARD_PLACES)
  useLandscapeFit(hasTeams || expanded || rows === FULL_SIDE_ROWS ? "none" : classLobby ? "side" : "full")

  // The last side place turns into the "+ n" tile when it cannot hold everyone.
  const capacity = !classLobby
    ? LOBBY_SLOTS.length
    : playerList.length > sidePlaces
      ? sidePlaces - 1
      : sidePlaces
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
    <span className="flex h-[min(4.7vh,2.64vw)] items-center justify-center rounded-full bg-surface px-[0.5em] text-stage-label font-bold text-field-ink tabular-nums">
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
            <span className={`absolute -right-0.5 -bottom-0.5 size-4 rounded-full ${teamDot(player.teamId)} ring-2 ring-surface`} aria-hidden />
          )}
        </span>
        <span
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
        className={clsx("min-w-0", floating && "max-lg:transform-none! lg:absolute lg:w-max lg:max-w-[calc(var(--slot)-0.25rem)] xl:max-w-[calc(var(--slot)-1rem)]")}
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
  const qrWidth = useRosterGrid
    ? "lg:w-[clamp(10.5rem,40vh_-_8rem,26rem)]"
    : clsx(
        "lg:w-[clamp(10.5rem,min(100vh_-_34.6rem,22vw),28rem)]",
        // A display has no toolbar.
        controls ? "xl:w-[clamp(10.5rem,min(53vh_-_9.4rem,22vw),28rem)]" : "xl:w-[clamp(10.5rem,min(56vh_-_9.4rem,22vw),28rem)]",
      )

  const centerLobby = (
    <>
      <h1
        className={clsx(
          "mb-2 flex w-full max-w-lg shrink-0 items-center justify-center text-3xl font-extrabold text-game-fg select-none max-sm:h-10 sm:h-[max(2rem,5vh)]",
          // An uploaded logo may be dark. Its plate reaches into the margins around the heading.
          "[&>img]:max-h-[calc(100%+0.5rem)] [&>img]:relative [&>img]:bottom-0.5 [&>img]:rounded-lg [&>img]:bg-surface [&>img]:px-2 [&>img]:py-1",
          narrowCentre && "lg:max-w-[17rem] xl:max-w-xs",
        )}
      >
        <Brand theme={theme} />
      </h1>
      <div
        className={clsx(
          "flex shrink-0 flex-col items-center",
          narrowCentre ? "gap-3 lg:gap-1 xl:gap-1.5" : "gap-3 lg:gap-2",
          !sideColumns && (useRosterGrid ? "mb-4" : "max-lg:mb-4"),
        )}
      >
        <div className="flex flex-col gap-3 md:flex-row">
          <div
            className={clsx(
              "flex flex-col items-center justify-center rounded-xl bg-surface text-field-ink",
              "px-6 py-4 leading-tight max-sm:py-3 md:flex-row",
              narrowCentre ? "lg:flex-col lg:px-2 lg:py-1 lg:leading-[1.1] xl:px-4" : "lg:py-3",
              floating && !narrowCentre && "lg:max-xl:flex-col lg:max-xl:py-2",
            )}
          >
            <div className={clsx(narrowCentre && "lg:text-center", floating && "lg:max-xl:text-center")}>
              <p className="text-2xl/[inherit] font-bold lg:text-stage-label">
                {t("game:joinInstruction")}
              </p>
              <p className="max-w-64 text-lg/[inherit] font-extrabold break-words lg:max-w-[12em] lg:text-stage-label">
                {webUrl.replace(/^https:\/\//, "")}
              </p>
            </div>

            <div className={clsx("my-4 h-0.5 w-full max-sm:my-2 bg-hairline md:mx-4 md:h-full md:w-0.5", floating && "lg:max-xl:hidden", narrowCentre && "lg:hidden")} />

            <div className={clsx(narrowCentre && "lg:text-center", floating && "lg:max-xl:text-center")}>
              <p className="text-2xl/[inherit] font-bold lg:text-stage-label">
                {t("game:gamePinLabel")}
              </p>
              <p
                data-testid="game-pin"
                data-invite-code={inviteCode}
                data-join-url={buildJoinUrl(inviteCode, webUrl)}
                className={clsx(
                  "text-5xl font-extrabold tabular-nums slashed-zero lg:text-[clamp(3rem,min(8.4vh,5.9vw),7rem)]",
                  floating && narrowCentre ? "xl:text-[clamp(3rem,min(9vh,5.3vw),7rem)]" : "xl:text-[clamp(3rem,9vh,7rem)]",
                )}
              >
                {formattedPin}
              </p>
            </div>
          </div>
        </div>

        <div className={clsx("flex flex-col items-center gap-2", narrowCentre && "lg:gap-1 xl:gap-1.5")}>
          <p data-testid="player-count" className="text-2xl font-bold text-game-fg max-sm:text-xl lg:text-stage-label lg:leading-tight">
            {t("game:playersJoined")}
            {displayedTotalPlayers}
          </p>

          {hasTeams && (
            <div
              data-testid="team-roster-counts"
              className={clsx("flex flex-wrap items-center justify-center gap-2", !useRosterGrid && "lg:grid lg:grid-cols-2 lg:gap-y-1")}
            >
              {TEAMS.slice(0, data.teamCount ?? 4).map((teamId) => {
                const colors = teamColor(teamId)
                const count = playerList.filter((p) => p.teamId === teamId).length
                return (
                  <span
                    key={teamId}
                    className={clsx(
                      "rounded-full px-3 text-center text-stage-label leading-tight font-bold tabular-nums",
                      colors.bar,
                      colors.badgeText,
                    )}
                  >
                    {t(`game:teams.${teamId}`)}: {count}
                  </span>
                )
              })}
            </div>
          )}

          {(teamsUnbalanced || showTeamControls) && (
            <div className="flex items-center justify-center gap-3">
              {teamsUnbalanced && (
                <p
                  role="status"
                  data-testid="teams-unbalanced-badge"
                  className="text-stage-label leading-tight font-semibold text-game-fg"
                >
                  {t("game:teams.unbalanced")}
                </p>
              )}
              {showTeamControls && (
                <Button
                  type="button"
                  variant="stage"
                  size="sm"
                  data-testid="balance-teams-btn"
                  onClick={balanceTeams}
                  className="shrink-0 border-[var(--entry-line)] font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-scene-fg"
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
              type="button"
              data-testid="join-qr"
              aria-label={t("game:enlargeQr")}
              className={clsx(
                "flex w-50 shrink-0 cursor-pointer flex-col items-center rounded-xl bg-surface p-3 text-field-ink transition-colors max-sm:gap-1 max-sm:p-2 lg:p-2 duration-150 hover:bg-field-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-scene-fg",
                qrWidth,
              )}
            >
              {/* The button sets the width, `size` is only its upper bound. On phones
                  the label below must fit on the first screen. */}
              <QRCode
                className="max-sm:w-40!"
                size={448}
                value={buildJoinUrl(inviteCode, webUrl)}
              />
              <span className="flex items-center gap-2 text-sm font-semibold lg:text-base">
                <Maximize2 className="size-4" aria-hidden />
                {t("game:enlargeQr")}
              </span>
            </button>
          </AlertDialog.Trigger>

          <AlertDialog.Portal>
            <AlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-overlay" />
            <AlertDialog.Content
              ref={qrContentRef}
              className="data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out data-[state=closed]:pointer-events-none! dialog-center fixed z-50 flex w-[min(92vw,44rem)] flex-col items-center gap-2 rounded-theme border border-hairline bg-surface p-6 text-field-ink shadow-flat"
            >
              <AlertDialog.Title className="sr-only">
                {t("game:joinInstruction")}
              </AlertDialog.Title>
              {/* Cancel (not a bare button) so Radix moves focus here on open. */}
              <AlertDialog.Cancel asChild>
                <button
                  type="button"
                  aria-label={t("common:close")}
                  className="-mt-3 -mr-3 flex size-11 shrink-0 items-center justify-center self-end rounded-full bg-surface transition-colors duration-150 hover:bg-field-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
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
          <div data-testid="join-qr" className={clsx(
            "w-50 shrink-0 rounded-xl bg-surface p-3 lg:p-2",
            qrWidth,
          )}>
            <QRCode size={448} value={buildJoinUrl(inviteCode, webUrl)} />
          </div>
        )}
      </div>
    </>
  )

  const sideGrid = (side: 0 | 1) => (
    <div
      className="pointer-events-none grid w-full min-w-0 grid-cols-3 items-center gap-x-1 2xl:gap-x-2"
      // The same equal rows on both sides keep the cards level. Few rows do not drift apart.
      style={{ gridTemplateRows: `repeat(${sideRows}, 1fr)`, height: `min(100%, ${sideRows * 20}vh)` }}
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
      "console-scroll relative mx-auto flex min-h-0 w-full flex-1 flex-col items-center before:mt-auto after:mb-auto",
      !sideColumns && "max-w-7xl px-2",
      !controls && (useRosterGrid ? "overflow-y-auto" : "max-lg:overflow-y-auto"),
    )}>
      {/* The centre keeps its place in the tree: an open QR dialog survives the
          change to side columns. */}
      <div className={sideColumns ? "grid w-full grow grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-1.5 2xl:gap-x-6" : "contents"}>
        {sideColumns && sideGrid(0)}
        <div className={sideColumns ? "flex min-w-0 flex-col items-center" : "contents"}>
          {centerLobby}
        </div>
        {sideColumns && sideGrid(1)}
      </div>

      {displayedTotalPlayers === 0 && (
        <h2 className="my-4 text-4xl font-bold text-game-fg lg:mt-2 lg:mb-0 lg:text-stage-label lg:leading-tight">
          {t(text)}
        </h2>
      )}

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
          useRosterGrid ? "lg:grid-cols-10" : "lg:absolute lg:inset-y-0 lg:left-[calc(50%_-_50vw)] lg:z-0 lg:block lg:w-screen lg:pb-0",
          // Half the stage without the half centre, for two places. The host's row about uneven
          // teams is wider than the PIN card.
          showTeamControls ? "[--slot:14.9vw] xl:[--slot:16vw]" : "[--slot:17.25vw] xl:[--slot:18.375vw]",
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
            className="data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out data-[state=closed]:pointer-events-none! dialog-center fixed z-50 w-[min(90vw,28rem)] rounded-theme border border-hairline bg-surface p-6 text-field-ink shadow-flat"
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
