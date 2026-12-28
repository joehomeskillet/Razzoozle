import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { GameAudienceContext } from "@razzoozle/web/features/game/audience"
import { useManagerGameSession } from "@razzoozle/web/features/game/hooks/useManagerGameSession"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import {
  cleanup,
  findAll,
  fire,
  hasText,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, expect, it, vi } from "vitest"

import AnswersHud from "./AnswersHud"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock,
)

vi.mock("motion/react", () => ({ useReducedMotion: () => true }))

vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock,
)

vi.mock("@razzoozle/web/features/game/utils/monoNow", () => ({
  monoNow: () => 0,
}))

vi.mock("@razzoozle/web/features/game/utils/useSfx", () => ({
  useSfx: () => () => {},
}))

vi.mock("@razzoozle/web/features/game/utils/sfx", () => ({
  useSoundUrl: () => "answers.mp3",
}))

afterEach(() => {
  cleanup()
  useLowLatencyStore.getState().reset()
  useManagerStore.getState().reset()
  usePlayerStore.getState().reset()
})

it.each([20, 26])("caps the stalled countdown at the current %d s question length", (seconds) => {
  setupDom()
  useLowLatencyStore.getState().setActive(true)
  useLowLatencyStore.getState().setOffset(-8_000, 1)
  render(
    <AnswersHud
      submitted={false}
      sending={false}
      data={{
        question: "One?",
        time: 20,
        totalPlayer: 30,
        serverSeq: 1,
        serverNowMs: 0,
        questionStartAtServerMs: 0,
        answerDeadlineAtServerMs: seconds * 1000,
      }}
    />,
  )

  const [timer] = findAll((props) => props.role === "timer")
  expect(timer["aria-label"]).toBe(`game:timer.remaining ${seconds}`)
})

it("counts a child who joins while the question is still open", () => {
  setupDom()
  render(
    <AnswersHud
      submitted={false}
      sending={false}
      data={{ question: "One?", time: 20, totalPlayer: 4, answeredCount: 4 }}
    />,
  )
  expect(hasText("4/4")).toBe(true)

  // The player page stores the broadcast, see Answers.test.tsx.
  perform(() => usePlayerStore.setState({ totalPlayers: 5 }))

  expect(hasText("4/5")).toBe(true)
  expect(hasText("4/4")).toBe(false)
})

it.each(["join", "reconnect"])("keeps the host total from a %s before the HUD mounts", (source) => {
  setupDom()
  const data = { question: "One?", time: 20, totalPlayer: 4, answeredCount: 4 }
  const status = { name: STATUS.SELECT_ANSWER, data }
  const Stage = ({ show }: { show: boolean }) => {
    useManagerGameSession("game-a")
    return show && (
      <GameAudienceContext.Provider value="presenter">
        <AnswersHud data={data} submitted={false} sending={false} />
      </GameAudienceContext.Provider>
    )
  }

  render(<Stage show={false} />)
  if (source === "reconnect") {
    fire(EVENTS.MANAGER.SUCCESS_RECONNECT, {
      gameId: "game-a", hasControl: true, status, players: [], currentQuestion: { current: 1, total: 2 },
    })
  } else {
    fire(EVENTS.GAME.STATUS, status)
  }
  fire(EVENTS.GAME.TOTAL_PLAYERS, 5)
  if (source === "reconnect") fire(EVENTS.GAME.STATUS, status)
  render(<Stage show />)
  expect(hasText("4/5")).toBe(true)

  fire(EVENTS.GAME.TOTAL_PLAYERS, 6)
  expect(hasText("4/6")).toBe(true)
})
