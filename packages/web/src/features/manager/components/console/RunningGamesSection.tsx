import { rowListClass } from "./rowStyles"
import { EVENTS } from "@razzoozle/common/constants"
import type { GameSummary } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import StatusBadge from "@razzoozle/web/components/StatusBadge"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useHostCommand } from "@razzoozle/web/features/game/hooks/useHostCommand"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  EmptyState,
  ListRow,
} from "@razzoozle/web/features/manager/components/console"
import { useActiveConsoleTab } from "@razzoozle/web/features/manager/contexts/active-console-tab"
import { useSelectConsoleTab } from "@razzoozle/web/features/manager/contexts/select-console-tab"
import { useNavigate } from "@tanstack/react-router"
import { CircleStop, LogIn, RefreshCw, Radio } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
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

// Running-Games console section: a read-only list of every live game, with an
// End action (MANAGER.END_GAME — server verifies ownership) and a Take-over
// action that routes the host into the existing /party/manager reconnect flow.
// Consumes the already-shipped MANAGER.LIST_GAMES / GAMES_DATA contract; adds
// neither a new event nor a new store.
const RunningGamesSection = () => {
  const { socket, isConnected } = useSocket()
  const { sendNow } = useHostCommand()
  const { setGameId, setInviteCode } = useManagerStore()
  const selectConsoleTab = useSelectConsoleTab()
  const navigate = useNavigate()
  const { t, i18n } = useTranslation()
  const locale = i18n?.resolvedLanguage ?? i18n?.language ?? "de"
  const activeTab = useActiveConsoleTab()
  const [games, setGames] = useState<GameSummary[] | null>(null)
  // The game pending an End confirmation; drives the AlertDialog.
  const [pendingEnd, setPendingEnd] = useState<GameSummary | null>(null)
  const refresh = useCallback(() => {
    socket.emit(EVENTS.MANAGER.LIST_GAMES)
  }, [socket])

  useEvent(
    EVENTS.MANAGER.GAMES_DATA,
    useCallback((data: GameSummary[]) => setGames(data), []),
  )

  useEffect(() => {
    if (isConnected && activeTab === "running") refresh()
  }, [activeTab, isConnected, refresh])

  const handleEnd = async () => {
    if (!pendingEnd) {
      return
    }

    setPendingEnd(null)

    if (
      !(await sendNow(EVENTS.MANAGER.END_GAME, { gameId: pendingEnd.gameId }))
    ) {
      return
    }

    toast.success(t("manager:runningGames.ended"))
    // The server pushes a fresh GAMES_DATA after the kill; nudge it in case the
    // broadcast is debounced so the row disappears promptly.
    refresh()
  }

  const handleTakeOver = (game: GameSummary) => () => {
    // Prime the store the same way GAME_CREATED does, then route into the host
    // presentation view — useManagerGameSession reconnects to the game on mount.
    setGameId(game.gameId)
    setInviteCode(game.inviteCode)
    navigate({ to: "/party/manager/$gameId", params: { gameId: game.gameId } })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="shrink-0">
        <PageHeader
          title={t("manager:tabs.running")}
          action={
            <Button
              variant="ghost"
              size="icon"
              type="button"
              onClick={refresh}
              aria-label={t("manager:runningGames.refresh")}
              title={t("manager:runningGames.refresh")}
            >
              <RefreshCw aria-hidden />
            </Button>
          }
        />
      </div>

      {games === null ? (
        <p role="status" className="text-sm text-ink-medium">{t("common:loading")}</p>
      ) : games.length === 0 ? (
        <EmptyState
          icon={Radio}
          headline={t("manager:runningGames.emptyHeadline")}
          hint={t("manager:runningGames.emptyHint")}
          action={{
            label: t("manager:runningGames.goToPlayTab"),
            onClick: () => selectConsoleTab("play"),
          }}
        />
      ) : (
        <div className={rowListClass}>
          {games.map((game) => {
            const since = formatSince(game.createdAt, locale)
            return (
              <ListRow
                key={game.gameId}
                title={game.subject}
                meta={
                  // Scannable state: PIN + player count stay text, the game
                  // phase and host presence become semantic status chips
                  // (shared StatusBadge, WCAG-AA token pairs) instead of
                  // blending into the gray meta line.
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="tabular-nums">
                      {t("manager:runningGames.pin", { pin: game.inviteCode })}
                      {" · "}
                      {t("manager:runningGames.playerCount", {
                        count: game.playerCount,
                      })}
                    </span>
                    <StatusBadge status={game.started ? "online" : "pending"}>
                      {game.started
                        ? t("manager:runningGames.phase.running")
                        : t("manager:runningGames.phase.lobby")}
                    </StatusBadge>
                    {since && (
                      <span className="tabular-nums">
                        {t("manager:runningGames.since", { time: since })}
                      </span>
                    )}
                    {!game.managerConnected && (
                      <StatusBadge status="offline">
                        {t("manager:runningGames.hostOffline")}
                      </StatusBadge>
                    )}
                  </span>
                }
                actions={[
                  {
                    key: "takeover",
                    icon: LogIn,
                    label: t("manager:runningGames.takeOver"),
                    showLabel: true,
                    onClick: handleTakeOver(game),
                  },
                  {
                    key: "end",
                    icon: CircleStop,
                    label: t("manager:runningGames.end"),
                    showLabel: true,
                    destructive: true,
                    onClick: () => setPendingEnd(game),
                  },
                ]}
              />
            )
          })}
        </div>
      )}

      <AlertDialog
        open={pendingEnd !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingEnd(null)
          }
        }}
        title={t("manager:runningGames.endTitle")}
        description={t("manager:runningGames.endConfirm", {
          name: pendingEnd?.subject ?? "",
        })}
        confirmLabel={t("manager:runningGames.end")}
        onConfirm={() => void handleEnd()}
      />
    </div>
  )
}

export default RunningGamesSection
