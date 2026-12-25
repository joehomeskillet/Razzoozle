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
import { useCallback, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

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
  const { t } = useTranslation()
  const activeTab = useActiveConsoleTab()
  const [games, setGames] = useState<GameSummary[]>([])
  // The game pending an End confirmation; drives the AlertDialog.
  const [pendingEnd, setPendingEnd] = useState<GameSummary | null>(null)
  const wasActiveBefore = useRef(false)

  const refresh = useCallback(() => {
    socket.emit(EVENTS.MANAGER.LIST_GAMES)
  }, [socket])

  // Request the list on mount / reconnect. Re-running on `isConnected` covers a
  // server restart (deploy) that would otherwise leave the panel stale.
  useEffect(() => {
    if (isConnected) {
      refresh()
    }
  }, [isConnected, refresh])

  // Refresh the list when navigating to the Running Games section to prevent
  // staleness until manual refresh (F2 observation).
  useEffect(() => {
    const isNowActive = activeTab === "running"
    if (isNowActive && !wasActiveBefore.current) {
      refresh()
    }
    wasActiveBefore.current = isNowActive
  }, [activeTab, refresh])

  useEvent(
    EVENTS.MANAGER.GAMES_DATA,
    useCallback((data: GameSummary[]) => setGames(data), []),
  )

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
      <div className="mb-4 flex shrink-0 flex-col gap-3">
        <PageHeader
          title={t("manager:tabs.running")}
          subtitle={t("manager:runningGames.description")}
          action={
            <Button
              variant="ghost"
              size="icon"
              type="button"
              onClick={refresh}
              aria-label={t("manager:runningGames.refresh")}
              title={t("manager:runningGames.refresh")}
            >
              <RefreshCw className="size-5" aria-hidden />
            </Button>
          }
        />
      </div>

      {games.length === 0 ? (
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
        <div className="space-y-3 p-0.5">
          {games.map((game) => (
            <ListRow
              key={game.gameId}
              leading={<Radio className="size-5 shrink-0 text-[var(--ink-muted)]" aria-hidden />}
              title={game.subject}
              meta={
                // Scannable state: PIN + player count stay text, the game
                // phase and host presence become semantic status chips
                // (shared StatusBadge, WCAG-AA token pairs) instead of
                // blending into the gray meta line.
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>
                    {t("manager:runningGames.pin", { pin: game.inviteCode })}
                    {" · "}
                    <span className="tabular-nums">
                      {t("manager:runningGames.playerCount", {
                        count: game.playerCount,
                      })}
                    </span>
                  </span>
                  <StatusBadge status={game.started ? "online" : "pending"}>
                    {game.started
                      ? t("manager:runningGames.phase.running")
                      : t("manager:runningGames.phase.lobby")}
                  </StatusBadge>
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
                  destructive: true,
                  onClick: () => setPendingEnd(game),
                },
              ]}
            />
          ))}
        </div>
      )}

      <AlertDialog
        open={pendingEnd !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingEnd(null)
          }
        }}
        title={t("manager:runningGames.end")}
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
