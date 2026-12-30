import { EVENTS } from "@razzoozle/common/constants"
import { STATUS, type CommonStatusDataMap, type ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper/GameWrapper"
import Answers from "@razzoozle/web/features/game/components/states/Answers"
import Responses from "@razzoozle/web/features/game/components/states/Responses"
import { socketClient, SocketContext } from "@razzoozle/web/features/game/contexts/socket-context"
import { PyramidItemButtons } from "@razzoozle/web/features/game/items/PyramidItemButtons"
import { PhoneFrame } from "@razzoozle/web/features/game/phone/PhoneFrame"
import { usePhoneGame } from "@razzoozle/web/features/game/phone/phoneGame"
import { PhoneQuestion } from "@razzoozle/web/features/game/phone/states/PhoneQuestion"
import { PhoneResult } from "@razzoozle/web/features/game/phone/states/PhoneResult"
import { useAnswerStore } from "@razzoozle/web/features/game/stores/answer"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { applyTheme } from "@razzoozle/web/features/theme/apply"
import { loadRouteTranslations } from "@razzoozle/web/i18n"
import "@razzoozle/web/index.css"
import { createRoot } from "react-dom/client"

type Answer = CommonStatusDataMap["SELECT_ANSWER"]
type PlayerResult = CommonStatusDataMap["SHOW_RESULT"]
type PresenterResult = ManagerStatusDataMap["SHOW_RESPONSES"]

applyTheme(DEFAULT_THEME)
usePlayerStore.setState({ gameId: "test", player: { username: "Player", points: 42 } })
useQuestionStore.getState().setQuestionStates({ current: 1, total: 3 })
usePhoneGame.setState({ synced: true })

const submitted: unknown[] = []
let view = 0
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
    await loadRouteTranslations(routes[audience]!)
    usePlayerStore.setState({ pyramidPlayerStatus: pyramid ? pyramidStatus : null })
    useAnswerStore.getState().reset()
    view += 1
    root.render(
      <SocketContext.Provider value={connection}>
        {audience === "player" ? (
          <PhoneFrame statusName={name} announcement="">
            {name === STATUS.SELECT_ANSWER && (
              <PhoneQuestion
                key={view}
                data={data as Answer}
                withItems={pyramid
                  ? question => <PyramidItemButtons board phase={STATUS.SELECT_ANSWER} renderQuestion={question} />
                  : undefined}
              />
            )}
            {name === STATUS.SHOW_RESULT && <PhoneResult key={view} questionNumber={1} data={data as PlayerResult} />}
          </PhoneFrame>
        ) : (
          <GameWrapper statusName={name} manager managerKioskFullBleed={audience === "display"} controls={audience !== "display"}>
            {name === STATUS.SELECT_ANSWER && <Answers data={data as Answer} />}
            {name === STATUS.SHOW_RESPONSES && <Responses data={data as PresenterResult} />}
          </GameWrapper>
        )}
      </SocketContext.Provider>,
    )
  },
})
