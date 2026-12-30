import { EVENTS } from "@razzoozle/common/constants"
import { STATUS, type CommonStatusDataMap, type ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { PyramidPlayerStatus } from "@razzoozle/web/experiences/pyramid/PyramidPlayerStatus"
import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper/GameWrapper"
import Answers from "@razzoozle/web/features/game/components/states/Answers"
import Responses from "@razzoozle/web/features/game/components/states/Responses"
import Result from "@razzoozle/web/features/game/components/states/Result"
import { socketClient, SocketContext } from "@razzoozle/web/features/game/contexts/socket-context"
import { PyramidItemButtons } from "@razzoozle/web/features/game/items/PyramidItemButtons"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { applyTheme } from "@razzoozle/web/features/theme/apply"
import { loadRouteTranslations } from "@razzoozle/web/i18n"
import "@razzoozle/web/index.css"
import { createRoot } from "react-dom/client"

type Answer = CommonStatusDataMap["SELECT_ANSWER"]
type PlayerResult = CommonStatusDataMap["SHOW_RESULT"]
type PresenterResult = ManagerStatusDataMap["SHOW_RESPONSES"]

applyTheme(DEFAULT_THEME)
usePlayerStore.setState({ gameId: "test", player: { username: "Player", points: 42 } })

const submitted: unknown[] = []
Object.assign(socketClient, {
  connected: true,
  emit(event: string, payload: unknown) {
    if (event === EVENTS.PLAYER.SELECTED_ANSWER) submitted.push(payload)
    return socketClient
  },
})

const noop = () => {}
const connection = { socket: socketClient, isConnected: true, clientId: "test", connect: noop, disconnect: noop, reconnect: noop }
const root = createRoot(document.getElementById("root")!)
const pyramidStatus = {
  gameId: "test", teamId: "blue", stepCount: 10, step: 2, rank: 1, score: 42,
  delta: 0, answeredCount: 1, memberCount: 3, itemCounts: { skip: 1, pushDown: 1 }, targetTeamIds: [],
}

// The router loads the texts of a route before it shows the game.
const routes: Record<string, string> = { player: "/party/test", presenter: "/party/manager/test", display: "/display/play" }

Object.assign(window, {
  submitted,
  async showLiveStatus(name: "SELECT_ANSWER" | "SHOW_RESULT" | "SHOW_RESPONSES", data: unknown, audience = "player", pyramid = false) {
    const manager = audience !== "player"
    await loadRouteTranslations(routes[audience]!)
    usePlayerStore.setState({ pyramidPlayerStatus: pyramid ? pyramidStatus : null })
    root.render(
      <SocketContext.Provider value={connection}>
        <GameWrapper statusName={name} manager={manager} managerKioskFullBleed={audience === "display"} controls={audience !== "display"}>
          {pyramid && <>
            <PyramidPlayerStatus playerStatus={pyramidStatus} />
            <PyramidItemButtons phase={STATUS.SELECT_ANSWER} />
          </>}
          {name === STATUS.SELECT_ANSWER && <Answers data={data as Answer} />}
          {name === STATUS.SHOW_RESULT && <Result audience="player" data={data as PlayerResult} />}
          {name === STATUS.SHOW_RESPONSES && <Responses data={data as PresenterResult} />}
        </GameWrapper>
      </SocketContext.Provider>,
    )
  },
})
