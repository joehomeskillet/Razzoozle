import { cleanup, findAll } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { loadAnswerField } from "../../phone/answers/PhoneAnswers"
import { PhoneSoloQuestion } from "../../phone/solo/PhoneSoloQuestion"
import { ask, byId, cities, open, replies, settle, setupSolo, showQuestion as show, tap, text, visibility } from "../../phone/solo/__tests__/soloHarness"
import { useSoloStore } from "../../stores/solo"

beforeEach(setupSolo)
afterEach(() => {
  cleanup()
  useSoloStore.getState().reset()
  vi.useRealTimers()
})

const mount = async (question: typeof cities) => {
  await loadAnswerField(question.type)
  open(question)
  await settle(() => show(<PhoneSoloQuestion quizzId="quiz" question={question} footer={null} />))
}
const clock = () => findAll(p => p.role === "timer")[0]["aria-label"]

it("catches the clock up when the screen becomes visible", async () => {
  await mount(cities)
  await settle(() => vi.advanceTimersByTimeAsync(1000))
  expect(clock()).toContain("19")
  vi.setSystemTime(Date.now() + 8000)
  await settle(() => visibility.forEach(run => run()))
  expect(clock()).toContain("11")
})

it("keeps the typed entry and offers another try", async () => {
  const sent = replies(503, 503)
  await mount(ask("type-answer"))
  await settle(() => byId("solo-type-answer-input").onChange({ target: { value: "Bern" } }))
  await tap("solo-type-answer-submit")
  expect(byId("solo-type-answer-input").value).toBe("Bern")
  expect(text()).toContain("Die Antwort konnte nicht geprüft werden.")
  await tap("solo-check-retry")
  expect(sent().map(({ answerText }) => answerText)).toEqual(["Bern", "Bern"])
})
