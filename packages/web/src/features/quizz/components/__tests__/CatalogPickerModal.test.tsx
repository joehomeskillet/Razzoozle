import { EVENTS, QUESTION_TYPES } from "@razzoozle/common/constants"
import {
  useAckQueue,
  ACK_TIMEOUT_MS,
} from "@razzoozle/web/features/manager/components/configurations/useAckQueue"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { act, useState, type ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import CatalogPickerModal from "../CatalogPickerModal"
import {
  button,
  cleanup,
  click,
  emit,
  find,
  findAll,
  fire,
  focused,
  hasText,
  perform,
  render,
  setupDom,
} from "./editorHarness"

vi.mock("react-i18next", async () => (await import("./editorHarness")).i18nMock)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () => (await import("./editorHarness")).socketContextMock,
)
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children, footer }: { open: boolean; children: ReactNode; footer: ReactNode }) =>
    open ? <div>{children}{footer}</div> : null,
}))

beforeEach(setupDom)
afterEach(cleanup)

it("says that the catalog could not be read instead of calling it empty", () => {
  render(<CatalogPickerModal open existing={[]} onClose={() => {}} onPick={() => {}} />)

  fire(EVENTS.CATALOG.ERROR, "errors:catalog.loadFailed")
  expect(hasText("errors:catalog.loadFailed")).toBe(true)
  expect(hasText("manager:catalog.empty")).toBe(false)

  fire(EVENTS.CATALOG.DATA, [])
  expect(hasText("manager:catalog.empty")).toBe(true)
})

it("reports a load failure while keeping the last loaded entries usable", () => {
  const question = { question: "Last loaded question" }
  render(<CatalogPickerModal open existing={[]} onClose={() => {}} onPick={() => {}} />)

  fire(EVENTS.CATALOG.DATA, [{ id: "1", question }])
  fire(EVENTS.CATALOG.ERROR, "errors:catalog.loadFailed")
  expect(hasText("errors:catalog.loadFailed")).toBe(true)
  expect(hasText("quizz:picker.lastLoaded")).toBe(true)
  expect(hasText(question.question)).toBe(true)

  click(button("common:offlinePage.retry"))
  expect(emit.mock.calls.filter(([event]) => event === EVENTS.CATALOG.LIST)).toHaveLength(2)
  expect(find((p) => p.role === "status")["aria-label"]).toBe("common:loading")
  expect(hasText(question.question)).toBe(true)

  fire(EVENTS.CATALOG.DATA, [])
  expect(hasText("errors:catalog.loadFailed")).toBe(false)
  expect(hasText("quizz:picker.lastLoaded")).toBe(false)
})

const checkboxes = () => findAll((p) => p.type === "checkbox")
const tick = (index: number) => perform(() => checkboxes()[index].onChange())
const insertButton = () => find((p) => !!p.onClick && p["data-testid"] === "picker-insert")
const quizList = () => useManagerStore.setState({ config: { quizz: [
  { id: "quiz-1", subject: "Open quiz" },
  { id: "quiz-2", subject: "Animals" },
] } as never })
const asked = () => emit.mock.calls.filter(([event]) => event === EVENTS.QUIZZ.GET).map(([, id]) => id)

it("three_from_catalog_and_one_from_a_quiz", () => {
  quizList()
  const onPick = vi.fn()
  const onClose = vi.fn()
  const Host = () => {
    const [open, setOpen] = useState(true)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>reopen</button>
        <CatalogPickerModal open={open} existing={[]} openQuizId="quiz-1" onPick={onPick}
          onClose={() => { onClose(); setOpen(false) }} />
      </>
    )
  }
  render(<Host />)
  fire(EVENTS.CATALOG.DATA, ["A", "B", "C"].map((question) => ({ id: question, question: { id: "old", question } })))
  expect(insertButton().disabled).toBe(true)
  tick(2)
  tick(0)

  click(button("quizz:source.quizzes"))
  click(button("Animals"))
  expect(asked()).toEqual(["quiz-2"])
  fire(EVENTS.QUIZZ.DATA, { id: "quiz-2", subject: "Animals", questions: [{ question: "D" }] })
  tick(0)
  click(button("quizz:source.catalog"))
  expect(checkboxes().map((p) => p.checked)).toEqual([true, false, true])
  tick(1)

  click(button("quizz:source.insert 4"))
  expect(onPick).toHaveBeenCalledExactlyOnceWith(["C", "A", "D", "B"].map((question) => ({ question })))
  expect(onClose).toHaveBeenCalledOnce()
  expect(checkboxes()).toHaveLength(0)

  // The next opening starts without a selection.
  click(button("reopen"))
  fire(EVENTS.CATALOG.DATA, ["A", "B", "C"].map((question) => ({ id: question, question: { question } })))
  expect(checkboxes().map((p) => p.checked)).toEqual([false, false, false])
  expect(insertButton().disabled).toBe(true)
})

it("does not offer archived quizzes", () => {
  useManagerStore.setState({ config: { quizz: [
    { id: "quiz-2", subject: "Animals" },
    { id: "quiz-3", subject: "Old stock", archived: true },
  ] } as never })
  render(<CatalogPickerModal open existing={[]} onClose={() => {}} onPick={() => {}} />)
  click(button("quizz:source.quizzes"))
  expect(hasText("Animals")).toBe(true)
  expect(hasText("Old stock")).toBe(false)
})

it.each([
  ["while it is loading", 0],
  ["after it timed out", 15_000],
])("a quiz read closed %s does not hold back saving", (_, waited) => {
  vi.useFakeTimers()
  try {
    quizList()
    let queue: ReturnType<typeof useAckQueue> | undefined
    const Saver = () => {
      queue = useAckQueue(EVENTS.QUIZZ.ERROR)
      return null
    }
    render(<><Saver /><CatalogPickerModal open existing={[]} onClose={() => {}} onPick={() => {}} /></>)
    click(button("quizz:source.quizzes"))
    click(button("Animals"))
    perform(() => vi.advanceTimersByTime(waited))
    click(button("common:cancel"))

    const send = vi.fn()
    const settled = vi.fn()
    perform(() => queue?.enqueue([{
      requestId: "save-0001",
      send,
      replies: {
        [EVENTS.QUIZZ.UPDATE_SUCCESS]: () => true,
        [EVENTS.QUIZZ.ERROR]: (message) => message,
      },
    }], settled))
    expect(send).toHaveBeenCalledOnce()

    // The late refusal of the read is not the answer to the save.
    fire(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")
    expect(settled).not.toHaveBeenCalled()
    fire(EVENTS.QUIZZ.UPDATE_SUCCESS, { id: "quiz-1", requestId: "save-0001" })
    expect(settled).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ ok: 1, failed: 0 }))
  } finally {
    cleanup()
    vi.useRealTimers()
  }
})

const probeQueue = () => {
  let queue: ReturnType<typeof useAckQueue> | undefined
  const Probe = () => {
    queue = useAckQueue(EVENTS.QUIZZ.ERROR)
    return null
  }
  return { Probe, queue: () => queue }
}

it("reports the next refusal at once when the abandoned read was answered late", () => {
  quizList()
  const { Probe, queue } = probeQueue()
  render(<><Probe /><CatalogPickerModal open existing={[]} onClose={() => {}} onPick={() => {}} /></>)
  click(button("quizz:source.quizzes"))
  click(button("Animals"))
  click(button("common:cancel"))
  fire(EVENTS.QUIZZ.DATA, { id: "quiz-2", subject: "Animals", questions: [] })

  const send = vi.fn()
  const settled = vi.fn()
  perform(() => queue()?.enqueue([{ send, replies: { [EVENTS.QUIZZ.DATA]: () => true } }], settled))
  // Nothing is left to wait for, so no new connection either.
  expect(send).toHaveBeenCalledOnce()
  fire(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")
  expect(settled).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ failed: 1, error: "errors:quizz.notFound" }),
  )
})

it("shows the newer version of a quiz asked for again after closing", () => {
  quizList()
  const version = (question: string) => ({ id: "quiz-2", subject: "Animals", questions: [{ question }] })
  render(<CatalogPickerModal open existing={[]} onClose={() => {}} onPick={() => {}} />)
  click(button("quizz:source.quizzes"))
  click(button("Animals"))
  click(button("common:cancel"))
  click(button("quizz:source.quizzes"))
  click(button("Animals"))
  // Asked at once, on the same connection. The first answer is still on its way.
  expect(asked()).toEqual(["quiz-2", "quiz-2"])
  fire(EVENTS.QUIZZ.DATA, version("Old version"))
  expect(hasText("Old version")).toBe(false)
  fire(EVENTS.QUIZZ.DATA, version("New version"))
  expect(hasText("New version")).toBe(true)
  expect(hasText("Old version")).toBe(false)
})

it("own_quiz_is_not_offered", () => {
  quizList()
  render(<CatalogPickerModal open existing={[]} openQuizId="quiz-1" onClose={() => {}} onPick={() => {}} />)
  click(button("quizz:source.quizzes"))
  expect(hasText("Animals")).toBe(true)
  expect(hasText("Open quiz")).toBe(false)
})

it("offers a retry when a quiz never loads and keeps the selection", async () => {
  vi.useFakeTimers()
  try {
    quizList()
    render(<CatalogPickerModal open existing={[]} openQuizId="quiz-1" onClose={() => {}} onPick={() => {}} />)
    fire(EVENTS.CATALOG.DATA, [{ id: "1", question: { question: "A" } }])
    tick(0)
    click(button("quizz:source.quizzes"))
    click(button("Animals"))
    perform(() => vi.advanceTimersByTime(15_000))
    expect(hasText("quizz:editor.loadError")).toBe(true)
    expect(insertButton().disabled).toBe(false)

    click(button("common:offlinePage.retry"))
    // The queue first opens a new connection.
    await act(async () => {})
    expect(asked()).toEqual(["quiz-2", "quiz-2"])
    fire(EVENTS.QUIZZ.DATA, { id: "quiz-2", subject: "Animals", questions: [{ question: "D" }] })
    expect(hasText("D")).toBe(true)
    expect(hasText("quizz:source.insert 1")).toBe(true)
  } finally {
    cleanup()
    vi.useRealTimers()
  }
})

it("marks a question the quiz already has and still lets it be picked", () => {
  const existing = [{ question: "Same", type: "choice" }, { question: "Other type" }] as never
  render(<CatalogPickerModal open existing={existing} onClose={() => {}} onPick={() => {}} />)
  fire(EVENTS.CATALOG.DATA, [
    { id: "1", question: { question: "Same" } },
    { id: "2", question: { question: "Other type", type: "poll" } },
  ])
  expect(findAll((p) => p["data-testid"] === "picker-already")).toHaveLength(1)
  tick(0)
  expect(insertButton().disabled).toBe(false)
})

it.each(QUESTION_TYPES)("names the question type %s", (type) => {
  render(<CatalogPickerModal open existing={[]} onClose={() => {}} onPick={() => {}} />)

  fire(EVENTS.CATALOG.DATA, [{ id: "1", question: { question: "Q", type } }])

  expect(hasText(TYPE_META_BY_ID[type].labelKey)).toBe(true)
})

it.each([
  [{ type: "fill-blank", segments: ["", ""], slots: [{ options: ["der", "die"], correctIndex: 1 }] }, "die"],
  [{ type: "mathematik", correct: 56, tolerance: 0 }, "56"],
  // The tiles are not in view here, so their letter would say nothing.
  [{ answers: ["Bern", "Genf"], solutions: [0] }, "Bern"],
])("tells questions with the same text apart by their solution (%#)", (fields, solution) => {
  render(<CatalogPickerModal open existing={[]} onClose={() => {}} onPick={() => {}} />)
  fire(EVENTS.CATALOG.DATA, [{ id: "1", question: { question: "Setze das richtige Wort ein.", ...fields } }])
  expect(find((p) => p["data-testid"] === "catalog-solution").children).toBe(`quizz:source.solution ${solution}`)
})

it("finds a question by the solution shown with it", () => {
  render(<CatalogPickerModal open existing={[]} onClose={() => {}} onPick={() => {}} />)
  fire(EVENTS.CATALOG.DATA, ["Bern", "Rom"].map((city) => ({
    id: city, question: { question: "Wie heisst die Hauptstadt?", answers: [city, "Genf"], solutions: [0] },
  })))
  perform(() => find((p) => p.id === "catalog-picker-search").onChange({ target: { value: "bern" } }))
  expect(findAll((p) => p["data-testid"] === "catalog-solution").map((p) => p.children)).toEqual(["quizz:source.solution Bern"])
})

it("shows a loading state until the first reply, not an empty catalog", () => {
  render(<CatalogPickerModal open existing={[]} onClose={() => {}} onPick={() => {}} />)

  expect(find((p) => p.role === "status")["aria-label"]).toBe("common:loading")
  expect(hasText("manager:catalog.empty")).toBe(false)

  fire(EVENTS.CATALOG.DATA, [])
  expect(hasText("manager:catalog.empty")).toBe(true)
})

it("offers a retry when the catalog never replies", () => {
  vi.useFakeTimers()
  try {
    render(<CatalogPickerModal open existing={[]} onClose={() => {}} onPick={() => {}} />)
    perform(() => vi.advanceTimersByTime(ACK_TIMEOUT_MS))
    expect(hasText("errors:catalog.loadFailed")).toBe(true)
    click(button("common:offlinePage.retry"))
    expect(find((p) => p.role === "status")["aria-label"]).toBe("common:loading")
  } finally {
    cleanup()
    vi.useRealTimers()
  }
})

it.each([false, true])("clears a search without hits (load failure: %s)", (loadFailed) => {
  const question = { question: "Capital of France" }
  const search = () => find((p) => p.id === "catalog-picker-search")
  render(<CatalogPickerModal open existing={[]} onClose={() => {}} onPick={() => {}} />)
  fire(EVENTS.CATALOG.DATA, [{ id: "1", question }])
  if (loadFailed) fire(EVENTS.CATALOG.ERROR, "errors:catalog.loadFailed")
  perform(() => search().onChange({ target: { value: "zzz" } }))
  expect(hasText(question.question)).toBe(false)
  expect(hasText("errors:catalog.loadFailed")).toBe(loadFailed)

  click(button("quizz:picker.clearSearch"))

  expect(search().value).toBe("")
  expect(focused).toEqual(["catalog-picker-search"])
  expect(hasText(question.question)).toBe(true)
})
