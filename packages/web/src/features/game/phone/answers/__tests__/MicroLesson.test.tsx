import { EVENTS } from "@razzoozle/common/constants"
import {
  cleanup,
  emit,
  emitted,
  find,
  findAll,
  fire,
  hasText,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import deGame from "@razzoozle/web/locales/de/game.json"
import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useAnswerStore } from "../../../stores/answer"
import { usePlayerStore } from "../../../stores/player"
import { useQuestionStore } from "../../../stores/question"
import { usePhoneGame } from "../../phoneGame"
import { useLiveAnswer } from "../../useLiveAnswer"
import type { PhoneQuestion } from "../types"
import { MicroLesson } from "../MicroLesson"
import { PhoneQuestionBoard } from "../../PhoneQuestionBoard"

vi.mock("../../../contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock,
)

const i18n = createInstance()
void i18n.init({
  lng: "de",
  initAsync: false,
  interpolation: { escapeValue: false },
  resources: { de: { game: deGame } },
})

const submit = vi.fn()
const byTestId = (id: string) => find((p) => p["data-testid"] === id)
const maybeTestId = (id: string) => findAll((p) => p["data-testid"] === id)

function renderLesson(
  slides: string[] | undefined = ["Abschnitt eins.", "Abschnitt zwei.", "Abschnitt drei."],
  {
    locked = false,
    prefix = "" as "" | "solo-",
    noSlides = false,
    questionText = "Die Bundesstadt",
    questionStartAtServerMs = undefined as number | undefined,
    withContext = false,
  } = {},
) {
  const question: PhoneQuestion = {
    question: questionText,
    type: "micro-lesson",
    answers: noSlides ? undefined : [...slides!],
    questionStartAtServerMs,
  }
  const lesson = (
    <MicroLesson
      question={question}
      value={null}
      onChange={() => {}}
      onSubmit={submit}
      locked={locked}
      prefix={prefix}
    />
  )
  render(
    <I18nextProvider i18n={i18n}>
      {withContext ? (
        <PhoneQuestionBoard question={question} clock={null}>{lesson}</PhoneQuestionBoard>
      ) : (
        lesson
      )}
    </I18nextProvider>,
  )
}

beforeEach(() => {
  setupDom()
  // The board asks the root for its scene to size the landscape.
  Object.assign(document, { documentElement: document.createElement("html") })
  submit.mockClear()
  emit.mockClear()
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "player_token:game" ? "fixture" : null) })
  usePlayerStore.setState({ gameId: "game", player: { username: "Ada" } })
  useQuestionStore.getState().setQuestionStates({ current: 2, total: 4 })
  usePhoneGame.setState({ synced: true })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAnswerStore.getState().reset()
  usePlayerStore.getState().reset()
  useQuestionStore.getState().setQuestionStates(null)
  usePhoneGame.getState().reset()
})

function LiveLesson({
  slides = ["Abschnitt eins.", "Abschnitt zwei.", "Abschnitt drei."],
  questionText = "Die Bundesstadt",
  questionStartAtServerMs = 12345,
  questionKey = "q-2",
}: {
  slides?: string[]
  questionText?: string
  questionStartAtServerMs?: number
  questionKey?: string
}) {
  const question: PhoneQuestion = {
    question: questionText,
    type: "micro-lesson",
    answers: [...slides],
    questionStartAtServerMs,
  }
  const live = useLiveAnswer(question, questionKey)
  return (
    <I18nextProvider i18n={i18n}>
      <MicroLesson
        question={question}
        value={null}
        onChange={() => {}}
        onSubmit={(v) => live.send(v)}
        locked={live.locked}
        prefix=""
      />
    </I18nextProvider>
  )
}

describe("MicroLesson", () => {
  it("micro_lesson_has_no_clock", () => {
    renderLesson()

    expect(findAll((p) => p.role === "timer")).toHaveLength(0)
    expect(hasText("haben geantwortet")).toBe(false)
    // Outside PhoneQuestionBoard context, only the lesson's own content renders.
    expect(hasText("Die Bundesstadt")).toBe(false)
    expect(hasText("Merktext, 1 von 3")).toBe(true)
    expect(hasText("Abschnitt eins.")).toBe(true)
    expect(maybeTestId("microlesson-prev")).toHaveLength(0)
    expect(hasText("Weiter")).toBe(true)

    perform(() => byTestId("microlesson-next").onClick({ timeStamp: 100 }))
    expect(hasText("Merktext, 2 von 3")).toBe(true)
    expect(hasText("Abschnitt zwei.")).toBe(true)
    expect(hasText("Zurück")).toBe(true)
    expect(hasText("Weiter")).toBe(true)
    expect(submit).not.toHaveBeenCalled()

    perform(() => byTestId("microlesson-prev").onClick())
    expect(hasText("Merktext, 1 von 3")).toBe(true)

    perform(() => byTestId("microlesson-next").onClick({ timeStamp: 600 }))
    perform(() => byTestId("microlesson-next").onClick({ timeStamp: 1100 }))
    expect(hasText("Merktext, 3 von 3")).toBe(true)
    expect(hasText("Abschnitt drei.")).toBe(true)
    expect(hasText("Fertig")).toBe(true)
    expect(submit).not.toHaveBeenCalled()

    // A double tap on Finish submit exactly once.
    perform(() => {
      byTestId("microlesson-next").onClick({ timeStamp: 1600 })
      byTestId("microlesson-next").onClick({ timeStamp: 1600 })
    })
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenCalledWith(0)
  })

  it("reopens_after_rejection_and_resends_with_useLiveAnswer", () => {
    render(<LiveLesson />)

    perform(() => byTestId("microlesson-next").onClick({ timeStamp: 100 }))
    perform(() => byTestId("microlesson-next").onClick({ timeStamp: 600 }))
    expect(hasText("Merktext, 3 von 3")).toBe(true)
    expect(byTestId("microlesson-next").disabled).toBe(false)

    // Same-event double-tap emits once and locks from pending answer state.
    perform(() => {
      byTestId("microlesson-next").onClick({ timeStamp: 1100 })
      byTestId("microlesson-next").onClick({ timeStamp: 1100 })
    })
    expect(emitted(EVENTS.PLAYER.SELECTED_ANSWER)).toEqual([
      {
        gameId: "game",
        data: { answerKey: 0, questionIndex: 1, playerToken: "fixture", clientMessageId: expect.any(String) },
      },
    ])
    expect(byTestId("microlesson-next").disabled).toBe(true)

    // Reconnect redelivers the same question while pending: stays on section 3 and stays locked.
    render(<LiveLesson />)
    expect(hasText("Merktext, 3 von 3")).toBe(true)
    expect(byTestId("microlesson-next").disabled).toBe(true)

    // Server rejects with invalidAnswer: useLiveAnswer reopens and Finish unlocks immediately.
    fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.invalidAnswer")
    expect(byTestId("microlesson-next").disabled).toBe(false)

    // Resend works with a fresh clientMessageId and locks again.
    perform(() => byTestId("microlesson-next").onClick({ timeStamp: 1600 }))
    const sent = emitted(EVENTS.PLAYER.SELECTED_ANSWER)
    expect(sent).toHaveLength(2)
    expect(sent[1].data.answerKey).toBe(0)
    expect(sent[1].data.clientMessageId).not.toBe(sent[0].data.clientMessageId)
    expect(byTestId("microlesson-next").disabled).toBe(true)

    // A genuinely new question resets to section 1 and unlocks.
    perform(() => {
      useQuestionStore.getState().setQuestionStates({ current: 3, total: 4 })
      useAnswerStore.getState().setAlreadyAnswered("game", false)
    })
    render(<LiveLesson slides={["Neu eins.", "Neu zwei."]} questionText="Neues Thema" questionStartAtServerMs={99999} questionKey="q-3" />)
    expect(hasText("Merktext, 1 von 2")).toBe(true)
    expect(hasText("Neu eins.")).toBe(true)
    expect(byTestId("microlesson-next").disabled).toBe(false)
  })

  it("blocks_fast_double_tap_across_last_transition", () => {
    renderLesson()

    // Slide 1 -> Slide 2
    perform(() => byTestId("microlesson-next").onClick({ timeStamp: 100 }))
    expect(hasText("Merktext, 2 von 3")).toBe(true)

    // Penultimate slide "Weiter" -> Slide 3 "Fertig" at t=1000, followed by a fast second tap at t=1150 (<400ms).
    perform(() => byTestId("microlesson-next").onClick({ timeStamp: 1000 }))
    expect(hasText("Merktext, 3 von 3")).toBe(true)
    perform(() => byTestId("microlesson-next").onClick({ timeStamp: 1150 }))
    expect(submit).not.toHaveBeenCalled()

    // After 400ms has elapsed (t=1400), "Fertig" submits once.
    perform(() => byTestId("microlesson-next").onClick({ timeStamp: 1400 }))
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenCalledWith(0)

    // Going back clears the spacing timer so advancing again is never blocked.
    submit.mockClear()
    renderLesson(["Eins.", "Zwei."], { questionText: "Zurück-Test", questionStartAtServerMs: 55555 })
    perform(() => byTestId("microlesson-next").onClick({ timeStamp: 2000 }))
    expect(hasText("Merktext, 2 von 2")).toBe(true)
    perform(() => byTestId("microlesson-prev").onClick())
    expect(hasText("Merktext, 1 von 2")).toBe(true)
    perform(() => byTestId("microlesson-next").onClick({ timeStamp: 2050 }))
    expect(hasText("Merktext, 2 von 2")).toBe(true)
    expect(submit).not.toHaveBeenCalled()
  })

  it("shows_the_lesson_picture_once_inside_the_question_board", () => {
    const question: PhoneQuestion = {
      question: "Die Bundesstadt",
      type: "micro-lesson",
      answers: ["Abschnitt eins."],
      media: { type: "image", url: "/media/bern.webp" },
    }
    render(
      <I18nextProvider i18n={i18n}>
        <PhoneQuestionBoard question={question} clock={null}>
          <MicroLesson question={question} value={null} onChange={() => {}} onSubmit={submit} locked={false} prefix="" />
        </PhoneQuestionBoard>
      </I18nextProvider>,
    )
    expect(findAll((p) => p.src === "/media/bern.webp")).toHaveLength(1)
  })

  it("handles single or missing slides without counter or back button", () => {
    renderLesson(["Nur ein Abschnitt."], { prefix: "solo-" })
    expect(hasText("Merktext")).toBe(true)
    expect(hasText("1 von 1")).toBe(false)
    expect(maybeTestId("solo-microlesson-prev")).toHaveLength(0)
    expect(hasText("Fertig")).toBe(true)

    perform(() => byTestId("solo-microlesson-next").onClick({}))
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenCalledWith(0)

    submit.mockClear()
    renderLesson([], { noSlides: true })
    expect(hasText("Fertig")).toBe(true)
    perform(() => byTestId("microlesson-next").onClick({}))
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenCalledWith(0)
  })

  it("respects locked state", () => {
    renderLesson(["Ein Abschnitt."], { locked: true })
    expect(byTestId("microlesson-next").disabled).toBe(true)
  })
})
