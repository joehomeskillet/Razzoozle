import { EVENTS } from "@razzoozle/common/constants"
import type { GameSummary } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import { titleCoverUrl } from "@razzoozle/web/features/characters/art/cover"
import { duoBuzz } from "@razzoozle/web/features/characters/art/duo"
import { storyWaiting } from "@razzoozle/web/features/characters/art/story"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useHostCommand } from "@razzoozle/web/features/game/hooks/useHostCommand"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  CoverImage,
  EmptyState,
  StatusMark,
  WorkspaceDetail,
  WorkspaceList,
  WorkspacePage,
  WorkspaceRow,
  WorkspaceSplit,
  WorkspaceTabs,
} from "./workspace"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useActiveConsoleTab } from "@razzoozle/web/features/manager/contexts/active-console-tab"
import { useSelectConsoleTab } from "@razzoozle/web/features/manager/contexts/select-console-tab"
import { useNavigate } from "@tanstack/react-router"
import { CircleStop, Play, RefreshCw } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const formatSince = (createdAt: unknown, locale: string): string | null => {
  if (typeof createdAt !== "number" || !Number.isFinite(createdAt) || createdAt <= 0) {
    return null
  }
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date)
}

type Scope = "all" | "running" | "lobby"
const matches = (game: GameSummary, scope: Scope) =>
  scope === "all" || game.started === (scope === "running")

const pin = (code: string) => code.replace(/^(\d{3})(\d{3})$/, "$1 $2")

// Running-Games console section: a read-only list of every live game, with an
// End action (MANAGER.END_GAME — server verifies ownership) and a Take-over
// action that routes the host into the existing /party/manager reconnect flow.
// Consumes the already-shipped MANAGER.LIST_GAMES / GAMES_DATA contract; adds
// neither a new event nor a new store.
const RunningGamesSection = () => {
  const { socket, isConnected } = useSocket()
  const { sendNow } = useHostCommand()
  const { quizz } = useConfig()
  const { role, setGameId, setInviteCode } = useManagerStore()
  const selectConsoleTab = useSelectConsoleTab()
  const navigate = useNavigate()
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage ?? i18n?.language ?? "de"
  const active = useActiveConsoleTab() === "running" && role === "admin"
  const [games, setGames] = useState<GameSummary[] | null>(null)
  const [scope, setScope] = useState<Scope>("all")
  const [selectedId, setSelectedId] = useState<string>()
  // The game pending an End confirmation; drives the AlertDialog.
  const [confirmation, setConfirmation] = useState<{ gameId: string; fromSheet: boolean }>()
  const [ending, setEnding] = useState<{ fromSheet: boolean }>()
  const opener = useRef<HTMLElement | null>(null)
  const sheetOpener = useRef<HTMLElement | null>(null)
  const refresh = useCallback(() => {
    if (active && socket.connected) socket.emit(EVENTS.MANAGER.LIST_GAMES)
  }, [active, socket])

  useEvent(EVENTS.MANAGER.GAMES_DATA, useCallback((data: GameSummary[]) => {
    if (!active || !isConnected) return
    setGames(data)
    const visible = data.filter(game => matches(game, scope))
    // A vanished selection closes the sheet instead of replacing the game under a finger.
    setSelectedId(id => visible.find(game => game.gameId === id)?.gameId)
    setConfirmation(target => data.some(game => game.gameId === target?.gameId) ? target : undefined)
  }, [active, isConnected, scope]))

  useEffect(() => {
    if (isConnected && active) refresh()
    else {
      setGames(null)
      setConfirmation(undefined)
    }
  }, [active, isConnected, refresh])

  useEffect(() => {
    // Refill the desktop column after WorkspaceSplit has closed the old sheet.
    if (selectedId === undefined) setSelectedId(games?.find(game => matches(game, scope))?.gameId)
  }, [games, scope, selectedId])

  if (!active) return null

  const visible = games?.filter(game => matches(game, scope)) ?? []
  const selected = visible.find(game => game.gameId === selectedId)
  const since = formatSince(selected?.createdAt, locale)
  const pendingEnd = games?.find(game => game.gameId === confirmation?.gameId)
  const running = games?.filter(game => game.started).length ?? 0
  const phase = (game: GameSummary) => game.started
    ? t("manager:runningGames.phase.running")
    : t("manager:runningGames.phase.lobby")

  const selectScope = (next: Scope) => {
    setScope(next)
    if (!selected || !matches(selected, next)) {
      setSelectedId(games?.find(game => matches(game, next))?.gameId)
    }
  }

  const handleEnd = async () => {
    if (!confirmation || !pendingEnd || ending) return
    if (confirmation.fromSheet) opener.current = sheetOpener.current
    setConfirmation(undefined)
    setEnding({ fromSheet: confirmation.fromSheet })
    const confirmed = await sendNow(EVENTS.MANAGER.END_GAME, { gameId: pendingEnd.gameId })
    setEnding(undefined)
    if (!confirmed) return

    toast.success(t("manager:runningGames.ended"))
    refresh()
  }

  const handleTakeOver = (game: GameSummary) => () => {
    // Prime the store the same way GAME_CREATED does, then route into the host
    // presentation view — useManagerGameSession reconnects to the game on mount.
    setGameId(game.gameId)
    setInviteCode(game.inviteCode)
    navigate({ to: "/party/manager/$gameId", params: { gameId: game.gameId } })
  }

  const detail = selected && !ending?.fromSheet ? (
    <WorkspaceDetail
      key={selected.gameId}
      title={selected.subject}
      figure={duoBuzz}
      eyebrow={selected.own === true && t("manager:runningGames.own")}
      meta={phase(selected)}
      facts={[
        { label: t("manager:runningGames.participants"), value: selected.playerCount.toLocaleString(locale) },
        ...(since ? [{ label: t("manager:runningGames.startedAt"), value: since }] : []),
        {
          label: t("manager:runningGames.host"),
          value: <StatusMark>{selected.managerConnected
            ? t("manager:runningGames.hostOnline")
            : t("manager:runningGames.hostOffline")}</StatusMark>,
        },
      ]}
      primary={{
        label: t("manager:runningGames.takeOver"), tone: "yellow", icon: Play,
        disabled: !!ending, onClick: handleTakeOver(selected),
      }}
      danger={{
        label: t("manager:runningGames.end"), icon: CircleStop, disabled: !!ending,
        onClick: trigger => {
          const fromSheet = !!trigger.closest('[role="dialog"]')
          opener.current = trigger
          setConfirmation({ gameId: selected.gameId, fromSheet })
        },
      }}
    >
      <div className="rounded-sm bg-surface-2 p-3 text-center font-semibold text-ink-subtle">
        {t("manager:runningGames.gamePin")}
        <div className="text-3xl font-bold tracking-widest text-ink tabular-nums">{pin(selected.inviteCode)}</div>
      </div>
    </WorkspaceDetail>
  ) : null

  return (
    <WorkspacePage
      id="running-games"
      title={t("manager:tabs.running")}
      action={{ label: t("manager:runningGames.refresh"), icon: RefreshCw, secondary: true, disabled: !isConnected, onClick: refresh }}
    >
      {games === null ? (
        <p role="status" className="text-sm text-ink-medium">{t(isConnected ? "common:loading" : "errors:connection.offline")}</p>
      ) : games.length === 0 ? (
        <EmptyState
          figure={storyWaiting}
          headline={t("manager:runningGames.emptyHeadline")}
          action={{
            label: t("manager:runningGames.chooseQuiz"),
            onClick: () => selectConsoleTab("play"),
            primary: true,
          }}
        />
      ) : (
        <WorkspaceSplit detailKey={selected?.gameId} detail={detail} sheetTitle={t("manager:runningGames.details")}
          overlayOpen={!!pendingEnd && confirmation?.fromSheet}>
          {openDetail => (
            <WorkspaceTabs<Scope>
              label={t("manager:tabs.running")}
              value={scope}
              onChange={selectScope}
              tabs={[
                { key: "all", label: t("manager:runningGames.all"), count: games.length },
                { key: "running", label: t("manager:runningGames.phase.running"), count: running },
                { key: "lobby", label: t("manager:runningGames.phase.lobby"), count: games.length - running },
              ]}
            >
              {visible.length ? (
                <WorkspaceList label={t("manager:tabs.running")}>
                  {visible.map(game => {
                    const time = formatSince(game.createdAt, locale)
                    return (
                      <WorkspaceRow
                        key={game.gameId}
                        title={game.subject}
                        cover={<CoverImage src={titleCoverUrl(game.subject, quizz)} motif="classic" />}
                        selected={game.gameId === selectedId}
                        onSelect={trigger => {
                          setSelectedId(game.gameId)
                          sheetOpener.current = trigger
                          openDetail(trigger)
                        }}
                        meta={
                          <span className="tabular-nums">
                            {t("manager:runningGames.pin", { pin: pin(game.inviteCode) })}
                            {" · "}
                            {t("manager:runningGames.playerCount", { count: game.playerCount })}
                            {/* The details have the time as well, so the line fits a phone. */}
                            {time && <span className="max-sm:hidden"> · {t("manager:runningGames.since", { time })}</span>}
                          </span>
                        }
                        mark={<StatusMark>{phase(game)}</StatusMark>}
                      />
                    )
                  })}
                </WorkspaceList>
              ) : (
                <EmptyState headline={t("manager:runningGames.noMatches")} action={{
                  label: t("manager:runningGames.resetFilters"), onClick: () => selectScope("all"),
                }} />
              )}
            </WorkspaceTabs>
          )}
        </WorkspaceSplit>
      )}

      <AlertDialog
        open={!!pendingEnd}
        onOpenChange={open => { if (!open) setConfirmation(undefined) }}
        onKeyDown={event => {
          // The alert can receive focus before Radix registers it above the sheet.
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return
          event.preventDefault()
          event.stopPropagation()
          setConfirmation(undefined)
        }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          const target = opener.current
          if (target?.isConnected && !target.matches(":disabled")) target.focus({ preventScroll: true })
          else document.getElementById("running-games")?.focus()
        }}
        title={t("manager:runningGames.endTitle")}
        description={pendingEnd && t("manager:runningGames.endConfirm", {
          name: pendingEnd.subject,
          pin: pin(pendingEnd.inviteCode),
        })}
        confirmLabel={t("manager:runningGames.end")}
        confirmDisabled={!!ending || !isConnected}
        onConfirm={() => void handleEnd()}
      />
    </WorkspacePage>
  )
}

export default RunningGamesSection
