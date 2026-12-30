// The two ends of «Ansehen»: the frames only talk to the editor around them, and the
// editor only takes the answer that belongs to the question on show.
import type { Question, SoloCheckAnswerResponse } from "@razzoozle/common/types/game"
import { cleanup, click, find, findAll, perform, setConnected } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { loadAnswerField } from "@razzoozle/web/features/game/phone/answers/PhoneAnswers"
import { allById, byId, labelled, settle, setupSolo, show, text } from "@razzoozle/web/features/game/phone/solo/__tests__/soloHarness"
import { useSoloStore } from "@razzoozle/web/features/game/stores/solo"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { Route as PhoneRoute } from "@razzoozle/web/pages/party/editor"
import type { ComponentType } from "react"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { EditorPreview } from "../EditorPreview"
import { PhonePreview } from "../PhonePreview"
import type { PreviewPayload } from "../protocol"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock)
vi.mock("@razzoozle/web/features/game/phone/FitText", () => ({ FitText: ({ text }: { text: string }) => <span>{text}</span> }))

const ORIGIN = "https://quiz.example"
const NO_SOLUTION = "Bei dieser Frage fehlt die Lösung noch."
const PhoneFrame = PhoneRoute.options.component as ComponentType

const question = (fields: Partial<Question> = {}): Question => ({
  type: "choice", question: "Wie heisst die Bundesstadt?", answers: ["Zürich", "Bern"], solutions: [1], cooldown: 5, time: 5, ...fields,
})
const select = (fields: Partial<PreviewPayload["select"]> = {}): PreviewPayload["select"] => ({
  type: "choice", question: "Wie heisst die Bundesstadt?", answers: ["Zürich", "Bern"], time: 5, totalPlayer: 1, ...fields,
})
const payload = (fields: Partial<PreviewPayload> = {}): PreviewPayload =>
  ({ select: select(), index: 3, total: 8, run: 1, playable: true, ...fields })

type Listener = (event: object) => void
/** A message as the browser hands it to the listeners that are still there. */
const receive = (event: { origin?: string; source: object; data: unknown }) => {
  const calls = (of: "addEventListener" | "removeEventListener") =>
    vi.mocked(window[of]).mock.calls.flatMap(([name, run]) => name === "message" ? [run as unknown as Listener] : [])
  const gone = calls("removeEventListener")
  perform(() => {
    for (const listen of calls("addEventListener")) if (!gone.includes(listen)) listen({ origin: ORIGIN, ...event })
  })
}

let storage: Map<string, string>
beforeAll(async () => { await loadAnswerField("choice") })
beforeEach(() => {
  setupSolo()
  storage = new Map([["razzoozle_solo_progress", "a run in progress"]])
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  Object.assign(window, { location: { origin: ORIGIN, pathname: "/party/editor" }, sessionStorage })
  Object.assign(document, { querySelectorAll: () => [] })
  vi.stubGlobal("fetch", vi.fn())
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  useSoundStore.setState({ muted: false, localMuted: false })
})

describe("the phone in its frame", () => {
  const editor = { postMessage: vi.fn() }
  const answers = () => editor.postMessage.mock.calls.flatMap(([message]) => message.type === "editor-preview-answer" ? [message] : [])
  const send = (data: unknown) => receive({ source: editor, data })
  beforeEach(() => {
    editor.postMessage.mockClear()
    Object.assign(window, { parent: editor })
  })

  it("foreign_message_is_dropped: shows nothing but what the editor around it sends", () => {
    show(<PhoneFrame />)
    expect(editor.postMessage.mock.calls).toEqual([[{ type: "editor-preview-ready", surface: "phone" }, ORIGIN]])
    const data = { type: "editor-preview", payload: payload() }
    receive({ origin: "https://fremd.example", source: editor, data })
    receive({ source: { postMessage: () => {} }, data })
    send("editor-preview")
    send(null)
    expect(text().trim()).toBe("")
    send(data)
    expect(text()).toContain("Wie heisst die Bundesstadt?")
    expect(text()).toContain("Frage 4 von 8")
  })

  it("stays empty and silent when it is opened on its own", () => {
    Object.assign(window, { parent: window })
    show(<PhoneFrame />)
    receive({ source: window, data: { type: "editor-preview", payload: payload() } })
    expect(text().trim()).toBe("")
  })

  it("solo_run_stays_untouched: sends one answer to the editor and takes only its verdict", async () => {
    const before = useSoloStore.getState()
    show(<PhoneFrame />)
    send({ type: "editor-preview", payload: payload({ run: 2 }) })
    click(byId("solo-choice-tile-1"))
    click(byId("solo-choice-tile-0"))
    expect(answers()).toEqual([{ type: "editor-preview-answer", run: 2, answer: { answerKey: 1 } }])
    expect(byId("solo-choice-tile-0").disabled).toBe(true)

    const verdict: SoloCheckAnswerResponse = { correct: true, points: 1000 }
    send({ type: "editor-preview-verdict", run: 1, verdict })
    expect(allById("solo-note")).toEqual([])
    send({ type: "editor-preview-verdict", run: 2, verdict })
    expect(text()).toContain("Richtig")

    // Between two questions there is nothing to see.
    send({ type: "editor-preview", payload: null })
    expect(text().trim()).toBe("")
    // Another go starts over.
    send({ type: "editor-preview", payload: payload({ run: 3 }) })
    expect(allById("solo-note")).toEqual([])
    expect(byId("solo-choice-tile-1")).toMatchObject({ disabled: false, "aria-pressed": false })

    await settle()
    expect([...storage]).toEqual([["razzoozle_solo_progress", "a run in progress"]])
    expect(useSoloStore.getState()).toBe(before)
    expect(fetch).not.toHaveBeenCalled()
  })

  it("unfinished_question_can_be_previewed: says that the solution is missing", () => {
    show(<PhoneFrame />)
    send({ type: "editor-preview", payload: payload() })
    click(byId("solo-choice-tile-0"))
    send({ type: "editor-preview-verdict", run: 1, verdict: { correct: false, points: 0 } })
    expect(text()).toContain(NO_SOLUTION)
    expect(text()).not.toMatch(/Falsch|Richtig/)
  })

  it("only looks: the fields are locked and the solution has its mark", () => {
    show(<PhoneFrame />)
    send({ type: "editor-preview", payload: payload({ playable: false, right: [1] }) })
    const tiles = allById(/^solo-choice-tile-/)
    expect(tiles.map(tile => [tile.disabled, tile["data-mark"]])).toEqual([[true, undefined], [true, "right"]])
  })

  it("keeps the sound off and does not store that", () => {
    const setItem = vi.fn()
    vi.stubGlobal("localStorage", { getItem: () => null, setItem })
    show(<PhoneFrame />)
    expect(useSoundStore.getState().muted).toBe(true)
    // The switch was turned in another tab.
    perform(() => { useSoundStore.getState().restoreLocalMuted() })
    expect(useSoundStore.getState().muted).toBe(true)
    expect(setItem).not.toHaveBeenCalled()
  })
})

/** The windows of the frames, by their address. */
const frames = new Map<string, { postMessage: ReturnType<typeof vi.fn>; addEventListener: ReturnType<typeof vi.fn> }>()
const giveFramesWindows = () => {
  frames.clear()
  const create = document.createElement.bind(document)
  Object.assign(document, {
    createElement: (tag: string) => {
      const element = create(tag)
      if (tag !== "iframe") return element
      const contentWindow = { postMessage: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() }
      const setAttribute = element.setAttribute.bind(element)
      element.setAttribute = (name, value) => {
        if (name === "src") frames.set(value, contentWindow)
        setAttribute(name, value)
      }
      return Object.assign(element, { contentWindow })
    },
  })
}
const PHONE = "/party/editor"
const STAGE = "/display/editor"
const posted = (path: string) => frames.get(path)!.postMessage.mock.calls.map(([message]) => message)
const ready = (path: string) =>
  receive({ source: frames.get(path)!, data: { type: "editor-preview-ready", surface: path === PHONE ? "phone" : "stage" } })
const answer = (run: number, given: object, source: object = frames.get(PHONE)!) =>
  receive({ source, data: { type: "editor-preview-answer", run, answer: given } })

describe("the frame in the editor", () => {
  beforeEach(giveFramesWindows)

  it("foreign_message_is_dropped: talks to its own frame only", () => {
    const onAnswer = vi.fn()
    show(<PhonePreview payload={payload()} title="Handy" onAnswer={onAnswer} />)
    const frame = frames.get(PHONE)!
    const hello = { type: "editor-preview-ready", surface: "phone" }
    receive({ origin: "https://fremd.example", source: frame, data: hello })
    receive({ source: {}, data: hello })
    expect(posted(PHONE)).toEqual([])
    ready(PHONE)
    expect(frame.postMessage.mock.calls).toEqual([[{ type: "editor-preview", payload: payload() }, ORIGIN]])

    receive({ origin: "https://fremd.example", source: frame, data: { type: "editor-preview-answer", run: 1, answer: { answerKey: 1 } } })
    answer(1, { answerKey: 1 }, {})
    answer(0, { answerKey: 1 })
    expect(onAnswer).not.toHaveBeenCalled()
    answer(1, { answerKey: 1 })
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith(1, { answerKey: 1 })
  })

  it("sends question and verdict again to a frame that has loaded anew", () => {
    const verdict = { run: 1, verdict: { correct: true, points: 1000 } }
    show(<PhonePreview payload={payload()} verdict={verdict} title="Handy" />)
    ready(PHONE)
    ready(PHONE)
    expect(posted(PHONE).map(({ type }) => type)).toEqual(["editor-preview", "editor-preview-verdict", "editor-preview", "editor-preview-verdict"])
  })

  it("takes no answer to a question that is only shown", () => {
    const onAnswer = vi.fn()
    show(<PhonePreview payload={payload({ playable: false })} title="Handy" onAnswer={onAnswer} />)
    ready(PHONE)
    answer(1, { answerKey: 1 })
    expect(onAnswer).not.toHaveBeenCalled()
  })
})

describe("«Ansehen»", () => {
  type Reply = { status?: number; body?: object }
  /** The requests in order. Each is answered by hand. */
  let requests: { url: string; body: Record<string, unknown>; signal: AbortSignal; reply: (reply: Reply) => Promise<void> }[]
  beforeEach(() => {
    giveFramesWindows()
    requests = []
    vi.stubGlobal("fetch", (url: string, { body, signal }: { body: string; signal: AbortSignal }) => new Promise((resolve) => {
      requests.push({
        url, signal, body: JSON.parse(body),
        reply: ({ status = 200, body = {} }) => settle(() => resolve({ ok: status < 400, status, json: async () => body })),
      })
    }))
  })

  const onIndexChange = vi.fn()
  const onClose = vi.fn()
  const preview = (questions: readonly Question[], index = 0) => show(
    <EditorPreview questions={questions} index={index} onIndexChange={onIndexChange} onClose={onClose} backLabel="Zurück zum Editor" />,
  )
  /** The question is on both screens. */
  const open = async (questions: readonly Question[], index = 0) => {
    preview(questions, index)
    await requests.at(-1)!.reply({ body: { select: select() } })
    ready(STAGE)
    ready(PHONE)
  }

  it("needs_a_connection: says so and asks for nothing", async () => {
    const render = () => preview([question()])
    setConnected(false, render)
    expect(text()).toContain("Zum Ansehen braucht es eine Verbindung.")
    expect(requests).toEqual([])
    setConnected(true, render)
    expect(text()).not.toContain("Zum Ansehen braucht es eine Verbindung.")
    expect(requests).toHaveLength(1)
  })

  it("shows the question as it would be saved, and checks the answer of the phone", async () => {
    const edited = { ...question({ answers: ["Zürich", "", "Bern", ""], solutions: [2] }), id: "slide-1", mediaUrlDraft: "" }
    await open([question(), edited], 1)
    const asked = { ...question(), solutions: [1] }
    expect(requests).toMatchObject([{ url: "/api/quizz-preview", body: { question: asked } }])
    const shown = { type: "editor-preview", payload: payload({ index: 1, total: 2 }) }
    expect(posted(STAGE)).toEqual([shown])
    expect(posted(PHONE)).toEqual([shown])

    answer(1, { answerKey: -1, answerKeys: [0, 1] })
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({ url: "/api/quizz-preview/check-answer", body: { question: asked, answerIds: [0, 1] } })
    expect(requests[1]!.body).not.toHaveProperty("answerId")
    await requests[1]!.reply({ body: { correct: true, points: 1000 } })
    expect(posted(PHONE).at(-1)).toEqual({ type: "editor-preview-verdict", run: 1, verdict: { correct: true, points: 1000 } })
    expect(posted(STAGE)).toEqual([shown])
  })

  it.each([
    [{ answerKey: 1 }, { answerId: 1 }],
    [{ answerKey: -1, answerText: "Bern" }, { answerText: "Bern" }],
  ])("hands %o to the server as %o", async (given, body) => {
    await open([question()])
    answer(1, given)
    const { question: _asked, ...rest } = requests[1]!.body
    expect(rest).toEqual(body)
  })

  it("old_verdict_is_dropped: a slow check never reaches the next question", async () => {
    const questions = [question(), question({ question: "Und jetzt?" })]
    await open(questions)
    answer(1, { answerKey: 1 })
    click(labelled("Nächste Frage")[0]!)
    expect(onIndexChange).toHaveBeenCalledWith(1)
    preview(questions, 1)
    expect(requests[1]!.signal.aborted).toBe(true)
    await requests[1]!.reply({ body: { correct: true, points: 1000 } })
    await requests[2]!.reply({ body: { select: select({ question: "Und jetzt?" }) } })
    expect(posted(PHONE).filter(({ type }) => type === "editor-preview-verdict")).toEqual([])
    expect(posted(PHONE).at(-1).payload).toMatchObject({ run: 2, index: 1, select: { question: "Und jetzt?" } })
  })

  it("starts another run with «Nochmals»", async () => {
    await open([question()])
    // A single question has no neighbours.
    expect(labelled("Nächste Frage")).toEqual([])
    click(labelled("Nochmals")[0]!)
    await requests[1]!.reply({ body: { select: select() } })
    expect(posted(PHONE).map(message => message.payload.run)).toEqual([1, 2])
  })

  const words = { type: "wortarten", answers: undefined, sentence: "Der Hund bellt", tokens: ["Der", "Hund", "bellt"], posSet: ["Nomen", "Verb"], disabledTokens: [0] } as const
  const bare = { answers: undefined, solutions: undefined } as const
  const given = { answerKey: -1, answerText: "[0]" }
  // The server compares places, so it would call the empty one right.
  it.each([
    ["choice", { solutions: [] }],
    ["choice marked where nothing stands", { answers: ["Bern", ""], solutions: [1] }],
    ["multiple-select", { type: "multiple-select", solutions: [] }],
    ["fill-blank", { ...bare, type: "fill-blank", segments: ["", ""], slots: [{ options: ["wau", ""], correctIndex: 1 }] }],
    ["one of two gaps", { ...bare, type: "fill-blank", segments: ["", "", ""], slots: [{ options: ["wau"], correctIndex: 0 }, { options: [" "], correctIndex: 0 }] }],
    ["matching", { ...bare, type: "matching", leftItems: [{ label: "Hund", options: ["wau", ""], correctIndex: 1 }] }],
    ["matching without a choice", { ...bare, type: "matching", leftItems: [{ label: "Hund", options: ["wau"], correctIndex: -1 }] }],
    ["wortarten", { ...words, solutions: [-1, 0, -1] }],
    ["sentence-builder", { ...bare, type: "sentence-builder", chunks: ["", ""] }],
    ["sequencing", { ...bare, type: "sequencing", items: [{ id: "a", label: "" }, { id: "b", label: "Mittag" }], correctOrder: ["a", "b"] }],
    ["type-answer", { ...bare, type: "type-answer", acceptedAnswers: [" "], matchMode: "fuzzy" }],
    ["slider", { ...bare, type: "slider", min: 0, max: 10 }],
    ["mathematik", { ...bare, type: "mathematik", tolerance: 0 }],
    ["drop-pin", { ...bare, type: "drop-pin", hotspots: [] }],
  ] as [string, Partial<Question>][])("missing_solution_is_never_right: %s", async (_what, fields) => {
    await open([question(fields)])
    answer(1, given)
    await requests[1]?.reply({ body: { correct: true, points: 1000 } })
    expect(posted(PHONE).at(-1)).toEqual({ type: "editor-preview-verdict", run: 1, verdict: { correct: false, points: 0 } })
  })

  it.each([
    ["wortarten with an unused word", { ...words, solutions: [-1, 0, 1] }],
    ["fill-blank", { ...bare, type: "fill-blank", segments: ["", ""], slots: [{ options: ["wau", ""], correctIndex: 0 }] }],
    ["slider at zero", { ...bare, type: "slider", min: 0, max: 10, correct: 0 }],
    ["poll", { type: "poll", solutions: undefined }],
    ["confidence", { ...bare, type: "confidence" }],
  ] as [string, Partial<Question>][])("leaves the verdict to the server: %s", async (_what, fields) => {
    await open([question(fields)])
    answer(1, given)
    const verdict = { correct: true, points: 1000 }
    await requests[1]!.reply({ body: verdict })
    expect(posted(PHONE).at(-1).verdict).toEqual(verdict)
  })

  it("does not count an empty accepted answer", async () => {
    await open([question({ ...bare, type: "type-answer", acceptedAnswers: ["Bern", ""], matchMode: "fuzzy" })])
    answer(1, { answerKey: -1, answerText: "x" })
    expect(requests[1]!.body.question).toMatchObject({ acceptedAnswers: ["Bern"] })
  })

  describe("while the next question is on its way", () => {
    const questions = [question(), question({ question: "Und jetzt?" })]
    const cleared = { type: "editor-preview", payload: null }
    const shut = () => findAll(p => p.inert === true).length
    const step = async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
      await open(questions)
      expect(shut()).toBe(0)
      preview(questions, 1)
    }

    it("old_question_goes: shuts both screens at once and empties them after a moment", async () => {
      await step()
      expect(shut()).toBe(2)
      answer(1, { answerKey: 1 })
      expect(requests).toHaveLength(2)
      expect(posted(PHONE)).toHaveLength(1)
      perform(() => { vi.advanceTimersByTime(300) })
      expect(posted(PHONE).at(-1)).toEqual(cleared)
      expect(posted(STAGE).at(-1)).toEqual(cleared)
      await requests[1]!.reply({ body: { select: select({ question: "Und jetzt?" }) } })
      expect(posted(PHONE).at(-1).payload).toMatchObject({ run: 2, select: { question: "Und jetzt?" } })
      expect(shut()).toBe(0)
    })

    it("never shows an empty screen when the server is quick", async () => {
      await step()
      perform(() => { vi.advanceTimersByTime(100) })
      await requests[1]!.reply({ body: { select: select({ question: "Und jetzt?" }) } })
      perform(() => { vi.advanceTimersByTime(1000) })
      expect(posted(PHONE)).not.toContainEqual(cleared)
      expect(posted(STAGE)).not.toContainEqual(cleared)
    })
  })

  it("steps over a vocabulary list, which has no screen of its own", async () => {
    const list = question({ type: "vokabelliste" as Question["type"] })
    await open([question(), list, question()])
    click(labelled("Nächste Frage")[0]!)
    expect(onIndexChange).toHaveBeenLastCalledWith(2)
    expect(labelled("Vorherige Frage")[0]!.disabled).toBe(true)
  })

  it("tries again when the server could not show or check the question", async () => {
    preview([question()])
    await requests[0]!.reply({ status: 503 })
    expect(find(p => p.role === "alert")).toBeDefined()
    expect(text()).toContain("Das Quiz konnte nicht geladen werden.")
    click(labelled("Nochmals versuchen")[0]!)
    expect(findAll(p => p.role === "alert")).toEqual([])
    await requests[1]!.reply({ body: { select: select() } })
    ready(PHONE)

    // The answer is not lost: the same one goes out again.
    answer(2, { answerKey: 1 })
    await requests[2]!.reply({ status: 503 })
    expect(text()).toContain("Die Antwort konnte nicht geprüft werden.")
    click(labelled("Nochmals versuchen")[0]!)
    expect(findAll(p => p.role === "alert")).toEqual([])
    expect(requests[3]).toMatchObject({ url: "/api/quizz-preview/check-answer", body: { answerId: 1 } })
    await requests[3]!.reply({ body: { correct: true, points: 1000 } })
    expect(posted(PHONE).at(-1)).toMatchObject({ run: 2, verdict: { correct: true } })
  })

  it("goes back with Escape, also from inside a frame, but leaves a dialog above it alone", async () => {
    await open([question()])
    const press = (key = "Escape") => {
      const event = { key, preventDefault: vi.fn(), stopPropagation: vi.fn() }
      const run = vi.mocked(window.addEventListener).mock.calls.filter(([name]) => name === "keydown").at(-1)![1] as unknown as Listener
      perform(() => run(event))
    }
    Object.assign(document, { querySelectorAll: () => [{ contains: () => false }] })
    press()
    press("Enter")
    expect(onClose).not.toHaveBeenCalled()
    Object.assign(document, { querySelectorAll: () => [] })
    press()
    expect(onClose).toHaveBeenCalledOnce()
    const inside = frames.get(PHONE)!.addEventListener.mock.calls.find(([name]) => name === "keydown")
    expect(inside).toBeDefined()
  })
})
