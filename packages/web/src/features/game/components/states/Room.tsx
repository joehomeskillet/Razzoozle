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
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { useOnClickOutside } from "@razzoozle/web/hooks/useOnClickOutside"
import clsx from "clsx"
import { Maximize2, Scale, X } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import QRCode from "@razzoozle/web/components/QRCode"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

// Low stages leave too little space below the bottom row's 92% centres.
const SHORT_STAGE_QUERY = "(max-height: 719px)"
// Tailwind's `lg`, negated.
const NARROW_STAGE_QUERY = "not all and (min-width: 1024px)"
// Tailwind's `xl`, negated: XGA projectors and tablets held sideways.
const TIGHT_STAGE_QUERY = "not all and (min-width: 1280px)"

// From the 21st player: two side columns of three cards per row, six rows each.
const SIDE_COLS = 3
const SIDE_ROWS = 6
const SIDE_PLACES = 2 * SIDE_COLS * SIDE_ROWS

// Used from lg when the stage and join area leave room for floating cards.
const LOBBY_SLOTS = [
  { top: "16%", left: "8%" }, { top: "34.5%", left: "9%" }, { top: "53%", left: "7.5%" }, { top: "71.5%", left: "9%" }, { top: "90%", left: "8%" },
  { top: "16%", left: "92%" }, { top: "34.5%", left: "91%" }, { top: "53%", left: "92.5%" }, { top: "71.5%", left: "91%" }, { top: "90%", left: "92%" },
  // Bottom row leaves the centre free: an avatar over the QR code breaks scanning.
  { top: "90%", left: "20%" }, { top: "92%", left: "32%" }, { top: "92%", left: "68%" }, { top: "90%", left: "80%" },
  // The top row keeps clear of the logo.
  { top: "51%", left: "21%" }, { top: "51%", left: "79%" }, { top: "12%", left: "19%" }, { top: "12%", left: "81%" }, { top: "70%", left: "21%" }, { top: "70%", left: "79%" },
] as const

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
  const tightStage = useMedia(TIGHT_STAGE_QUERY)
  // The game whose lobby has once held more players than there are floating places.
  const [classGameId, setClassGameId] = useState<string | null>(null)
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

  // Stays on until the room closes, so a lost connection does not flip the layout.
  const crowded = playerList.length > LOBBY_SLOTS.length
  if (crowded && classGameId !== gameId) setClassGameId(gameId)
  const classLobby = crowded || (gameId !== null && classGameId === gameId)
  const sideColumnsFit =
    classLobby && !shortStage && !narrowStage && !(controls && teamsUnbalanced)
  // A class that fits again must not spring open with the next child.
  if (showAllPlayers && playerList.length <= SIDE_PLACES) setShowAllPlayers(false)
  const expanded = sideColumnsFit && showAllPlayers && playerList.length > SIDE_PLACES
  const sideColumns = sideColumnsFit && !expanded
  // A narrower centre with the PIN below the address leaves room for whole names.
  const tightCentre = sideColumns && tightStage
  const useRosterGrid =
    !sideColumns && (shortStage || teamsUnbalanced || showTeamControls || expanded)
  const floating = !sideColumns && !useRosterGrid

  // The last side place turns into the "+ n" tile when it cannot hold everyone.
  const capacity = !classLobby
    ? LOBBY_SLOTS.length
    : playerList.length > SIDE_PLACES
      ? SIDE_PLACES - 1
      : SIDE_PLACES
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
    ? SIDE_ROWS
    : 1 + Math.floor(Math.max(0, ...sidePlayers.map(({ place }) => place)) / (2 * SIDE_COLS))

  // Places alternate between the sides and fill each one row by row.
  const sideCell = (place: number) => ({
    gridColumnStart: (Math.floor(place / 2) % SIDE_COLS) + 1,
    gridRowStart: Math.floor(place / (2 * SIDE_COLS)) + 1,
  })
  const overflowCount = (
    <span className="flex h-[clamp(2.5rem,5.5vh,3rem)] min-w-[clamp(2.5rem,5.5vh,3rem)] items-center justify-center rounded-full border border-hairline bg-surface px-3 text-[clamp(1rem,2.2vh,1.25rem)] font-bold text-field-ink tabular-nums">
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
            size={sideColumns ? 48 : 72}
            className={
              sideColumns
                ? "size-[clamp(2.5rem,5.5vh,3rem)]! text-[clamp(1rem,2.2vh,1.25rem)]!"
                : useRosterGrid
                  ? undefined
                  : "lg:size-13! lg:text-xl!"
            }
          />
          {player.teamId && teamDot(player.teamId) && (
            <span className={`absolute -right-0.5 -bottom-0.5 size-4 rounded-full ${teamDot(player.teamId)} ring-2 ring-white`} aria-hidden />
          )}
        </span>
        <span
          className={clsx(
            "max-w-full text-center font-bold text-field-ink line-clamp-2 wrap-anywhere",
            sideColumns
              ? "min-h-[2.5em] text-[clamp(0.875rem,min(1.95vh,1.1vw),1.125rem)] leading-tight"
              : "text-lg leading-tight lg:max-w-36",
          )}
        >
          {player.username}
        </span>
      </>
    )
    return (
      <motion.div
        key={cardKeysRef.current.get(player.id) ?? player.id}
        className={clsx("min-w-0", floating && "max-lg:transform-none! lg:absolute lg:w-max lg:max-w-36")}
        // The top inset clears half a card.
        style={
          sideColumns
            ? sideCell(place)
            : useRosterGrid
              ? undefined
              : { top: `max(4rem, ${pos.top})`, left: pos.left, x: "-50%", y: "-50%" }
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
                "pointer-events-auto flex w-full cursor-pointer flex-col items-center rounded-lg transition-colors duration-150 hover:bg-status-offline-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent",
                sideColumns ? "gap-1 py-1" : "gap-1.5",
              )}
            >
              {card}
            </button>
          ) : (
            <div className={clsx("flex flex-col items-center", sideColumns ? "gap-1 py-1" : "gap-1.5")}>
              {card}
            </div>
          )}
        </div>
      </motion.div>
    )
  }

  const centerLobby = (
    <>
      <h1
        className={clsx(
          "flex w-full shrink-0 items-center justify-center text-3xl font-extrabold text-field-ink select-none max-sm:mb-2 max-sm:h-10",
          tightCentre ? "h-16 max-w-xs" : "h-20 max-w-lg md:h-24",
          sideColumns && showTeamControls ? "mb-2" : "mb-3",
        )}
      >
        <Brand theme={theme} />
      </h1>
      <div
        className={clsx(
          "flex shrink-0 flex-col items-center",
          sideColumns ? (showTeamControls ? "mb-0 gap-2" : "mb-0 gap-3") : "mb-4 gap-3",
        )}
      >
        <div className="flex flex-col gap-3 md:flex-row">
          <div
            className={clsx(
              "flex flex-col items-center justify-center rounded-xl bg-white shadow-sm",
              tightCentre
                ? clsx("px-4", showTeamControls ? "py-2" : "gap-1 py-3")
                : "px-6 py-4 max-sm:py-3 md:flex-row",
            )}
          >
            <div className={tightCentre ? "text-center" : undefined}>
              <p
                className={clsx(
                  "font-bold",
                  tightCentre ? "text-xl" : "text-2xl lg:text-[clamp(1.5rem,min(3.5vh,2.2vw),2.75rem)]",
                )}
              >
                {t("game:joinInstruction")}
              </p>
              <p
                className={clsx(
                  "text-lg font-extrabold break-words lg:text-[clamp(1.5rem,min(3.5vh,2.2vw),2.75rem)] lg:leading-tight",
                  tightCentre ? "max-w-96" : "max-w-64 lg:max-w-[11em]",
                )}
              >
                {webUrl.replace(/^https:\/\//, "")}
              </p>
            </div>

            {!tightCentre && (
              <div className="my-4 h-0.5 w-full max-sm:my-2 bg-hairline md:mx-4 md:h-full md:w-0.5" />
            )}

            <div className={tightCentre ? "flex items-center gap-3" : undefined}>
              <p className={tightCentre ? "max-w-26 text-lg leading-tight font-bold" : "text-2xl font-bold"}>
                {t("game:gamePinLabel")}
              </p>
              <p
                data-testid="game-pin"
                data-invite-code={inviteCode}
                data-join-url={buildJoinUrl(inviteCode, webUrl)}
                className={clsx(
                  "text-5xl font-extrabold tabular-nums slashed-zero lg:text-[clamp(3rem,min(8.4vh,6.5vw),7rem)] xl:text-[clamp(3rem,9vh,7rem)]",
                  tightCentre && "leading-none",
                )}
              >
                {formattedPin}
              </p>
            </div>
          </div>
        </div>

        <div className={clsx("flex flex-col items-center", sideColumns && showTeamControls ? "gap-1.5" : "gap-2")}>
          <div
            className={clsx(
              "flex items-center justify-center gap-2.5 rounded-lg bg-white px-6 shadow-sm",
              tightCentre && showTeamControls ? "py-2" : "py-3",
            )}
          >
            <span className="text-2xl font-bold text-field-ink max-sm:text-xl">
              {t("game:playersJoined")}
              {displayedTotalPlayers}
            </span>
          </div>

          {hasTeams && (
            <div
              data-testid="team-roster-counts"
              className="flex flex-wrap items-center justify-center gap-2"
            >
              {TEAMS.map((teamId) => {
                const colors = teamColor(teamId)
                const count = playerList.filter((p) => p.teamId === teamId).length
                return (
                  <span
                    key={teamId}
                    className={clsx(
                      "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold tabular-nums",
                      colors.bg,
                      colors.text,
                    )}
                  >
                    <span
                      className={clsx("size-2.5 shrink-0 rounded-full", colors.bar)}
                      aria-hidden
                    />
                    <span>
                      {t(`game:teams.${teamId}`)}: {count}
                    </span>
                  </span>
                )
              })}
            </div>
          )}

          {teamsUnbalanced && (
            <div
              role="status"
              data-testid="teams-unbalanced-badge"
              className="flex items-center gap-2 rounded-lg border border-hairline bg-surface px-3 py-1.5 shadow-sm"
            >
              <span
                className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-3 text-ink-muted"
                aria-hidden
              >
                <Scale className="size-3.5" strokeWidth={2.25} />
              </span>
              <span className="text-sm font-semibold text-ink">
                {t("game:teams.unbalanced")}
              </span>
              <span className="flex h-4 items-end gap-0.5" aria-hidden>
                <span className="h-full w-1 rounded-sm bg-team-red" />
                <span className="h-1.5 w-1 rounded-sm bg-team-blue" />
                <span className="h-3 w-1 rounded-sm bg-team-green" />
                <span className="h-2 w-1 rounded-sm bg-team-yellow" />
              </span>
            </div>
          )}

          {showTeamControls && (
            <button
              type="button"
              data-testid="balance-teams-btn"
              onClick={balanceTeams}
              className="button-primary bg-brand-primary text-primary-contrast-text min-h-11 rounded-md px-4 py-2 text-sm font-bold shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
            >
              {t("manager:balanceTeams")}
            </button>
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
                "flex w-50 shrink-0 cursor-pointer flex-col items-center gap-1 rounded-xl bg-surface p-3 text-field-ink shadow-sm transition-colors max-sm:p-2 duration-150 hover:bg-field-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary",
                useRosterGrid || showTeamControls || teamsUnbalanced
                  ? "lg:w-[clamp(10.5rem,40vh_-_8rem,26rem)]"
                  : "lg:w-[clamp(12.5rem,46vh_-_8rem,28rem)]",
              )}
            >
              {/* The button sets the width, `size` is only its upper bound. On phones
                  the label below must fit on the first screen. */}
              <QRCode
                className="max-sm:w-40!"
                size={448}
                value={buildJoinUrl(inviteCode, webUrl)}
              />
              <span className="flex items-center gap-2 text-sm font-semibold">
                <Maximize2 className="size-4" aria-hidden />
                {t("game:enlargeQr")}
              </span>
            </button>
          </AlertDialog.Trigger>

          <AlertDialog.Portal>
            <AlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-black/40" />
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
              <div className="w-[min(100%,41rem,calc(100vh-12rem))] supports-[height:100dvh]:w-[min(100%,41rem,calc(100dvh-12rem))]">
                <QRCode size={656} value={buildJoinUrl(inviteCode, webUrl)} />
              </div>
              <div className="mt-1 flex flex-wrap items-baseline justify-center gap-x-4 gap-y-1 text-center">
                <span className="text-lg font-bold text-field-ink/80">
                  {webUrl.replace(/^https?:\/\//, "")}
                </span>
                <span className="text-2xl font-extrabold tabular-nums slashed-zero text-field-ink sm:text-3xl">
                  {t("game:gamePinLabel")}{" "}
                  {formattedPin}
                </span>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root> : (
          <div data-testid="join-qr" className={clsx(
            "w-50 shrink-0 rounded-theme border border-hairline bg-surface p-3",
            useRosterGrid ? "lg:w-[clamp(10.5rem,40vh_-_8rem,26rem)]" : "lg:w-[clamp(12.5rem,46vh_-_8rem,28rem)]",
          )}>
            <QRCode size={448} value={buildJoinUrl(inviteCode, webUrl)} />
          </div>
        )}
      </div>
    </>
  )

  const sideGrid = (side: 0 | 1) => (
    <div
      className="pointer-events-none grid w-full min-w-0 grid-cols-3 gap-x-1 gap-y-[clamp(0.375rem,1vh,0.75rem)] 2xl:gap-x-2"
      // The same equal rows on both sides keep the cards level.
      style={{ gridTemplateRows: `repeat(${sideRows}, 1fr)` }}
    >
      <AnimatePresence initial={false}>
        {sidePlayers
          .filter(({ place }) => place % 2 === side)
          .map(({ player, place }) => playerCard(player, place))}
      </AnimatePresence>
      {side === 1 && hiddenCount > 0 && (
        <div
          data-testid="roster-overflow-tile"
          className="flex min-w-0 flex-col items-center py-1"
          style={sideCell(SIDE_PLACES - 1)}
        >
          {controls ? (
            <button
              ref={showAllRef}
              type="button"
              data-testid="roster-overflow-btn"
              onClick={() => toggleAllPlayers(true)}
              className="pointer-events-auto flex min-h-11 w-full cursor-pointer flex-col items-center gap-1 rounded-lg transition-colors duration-150 hover:bg-field-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
            >
              {overflowCount}
              <span className="text-sm leading-tight font-semibold text-field-ink/70">
                {t("game:lobby.showAll")}
              </span>
            </button>
          ) : (
            overflowCount
          )}
        </div>
      )}
    </div>
  )

  return (
    // Auto margins centre a short lobby and keep the top reachable on overflow.
    <section className={clsx(
      "console-scroll relative mx-auto flex min-h-0 w-full flex-1 flex-col items-center before:mt-auto after:mb-auto",
      sideColumns ? !controls && "px-3" : "max-w-7xl px-2",
      !controls && (useRosterGrid ? "overflow-y-auto" : "max-lg:overflow-y-auto"),
    )}>
      {/* The centre keeps its place in the tree: an open QR dialog survives the
          change to side columns. */}
      <div className={sideColumns ? "grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-1.5 2xl:gap-x-6" : "contents"}>
        {sideColumns && sideGrid(0)}
        <div className={sideColumns ? clsx("flex min-w-0 flex-col items-center", tightCentre && "max-w-md") : "contents"}>
          {centerLobby}
        </div>
        {sideColumns && sideGrid(1)}
      </div>

      {/* The presenter lobby always sits on the cream body backdrop, so the
          waiting headline reads in field ink — the previous --game-fg white
          was near-invisible on cream. */}
      {displayedTotalPlayers === 0 && (
        <h2 className="mb-4 text-4xl font-bold text-field-ink">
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

      {/* Short stages and extra team rows need the roster in flow below the QR. */}
      {!sideColumns && (
        <div className={clsx(
          "pointer-events-none grid w-full shrink-0 grid-cols-3 gap-3 pb-4 sm:grid-cols-5",
          useRosterGrid ? "lg:grid-cols-10" : "lg:absolute lg:inset-y-0 lg:left-[calc(50%_-_50vw)] lg:z-0 lg:block lg:w-screen lg:pb-0",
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
          <AlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-black/40" />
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
