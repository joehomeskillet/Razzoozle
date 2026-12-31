import examples from "@razzoozle/common/contracts/assignment-examples.json"
import i18next from "i18next"
import { ok } from "node:assert/strict"
import type { ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import {
  createDomDocument,
  flushAct,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { useSoloStore } from "@razzoozle/web/features/game/stores/solo"
import common from "@razzoozle/web/locales/en/common.json"
import errors from "@razzoozle/web/locales/en/errors.json"
import game from "@razzoozle/web/locales/en/game.json"
import quizz from "@razzoozle/web/locales/en/quizz.json"
import { Route as AssignmentRoute } from "../assignment.$assignmentId"
import { Route as StudyRoute } from "../study"

const AssignmentPage = AssignmentRoute.options.component!
const StudyPage = StudyRoute.options.component!
const i18n = i18next.createInstance()
const fetchMock = vi.fn<typeof fetch>()
const navigate = vi.fn()
const holdReload = vi.hoisted(() => vi.fn())
const assignment = { ...examples.get.success[0].body, quizzId: "quiz-a" }
let focused: DomElement | null
let params: { id: string; assignmentId: string }
let container: DomElement
let root: Root

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => navigate,
  useParams: () => params,
}))
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: i18n.t, i18n }) }))
vi.mock("motion/react", async (importOriginal) => ({
  ...await importOriginal<typeof import("motion/react")>(),
  motion: { div: ({ children }: { children: ReactNode }) => <div>{children}</div> },
}))
vi.mock("@razzoozle/web/features/game/utils/swAutoReload", () => ({ holdReloadForAttempt: holdReload }))
// The real dialog and the real answer boards run in soloPagesBounds.spec.ts.
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({ confirmLabel, onConfirm }: { confirmLabel: string; onConfirm: () => void }) => (
    <button type="button" onClick={onConfirm}>{confirmLabel}</button>
  ),
}))
vi.mock("@razzoozle/web/features/game/phone/solo/PhoneSoloQuestion", () => ({
  PhoneSoloQuestion: ({ question, footer }: { question: { question: string }; footer: ReactNode }) => <><p>{question.question}</p>{footer}</>,
  PhoneSoloReading: ({ question }: { question: { question: string } }) => <p>{question.question}</p>,
}))
vi.mock("@razzoozle/web/features/game/components/join/EmojiPinInput", () => ({ default: () => null }))

function readText(element: DomElement, separator = " "): string {
  // Text beside elements is its own node.
  if (!element.children) return (element as unknown as { nodeValue?: string }).nodeValue ?? ""
  return [
    (element as DomElement & { textContent?: string }).textContent ?? "",
    ...element.children.map((child) => readText(child as DomElement, separator)),
  ].join(separator)
}

beforeAll(async () => {
  await i18n.init({ lng: "en", resources: { en: { common, errors, game, quizz } } })
})

beforeEach(() => {
  params = { id: "quiz-a", assignmentId: assignment.id }
  fetchMock.mockReset()
  navigate.mockClear()
  holdReload.mockClear()
  const document = createDomDocument()
  focused = null
  const allowInsert = (element: DomElement) => {
    Object.assign(element, {
      focus: () => { focused = element },
      getBoundingClientRect: () => ({ bottom: 844 }),
      // Enough for the test selectors for tags, roles and board sections.
      querySelector: (selector: string) => findElement(element, (el) => selector.split(", ").some((part) =>
        part === el.tagName.toLowerCase() || part === `[role=${el.getAttribute("role")}]` ||
        part === `.${el.getAttribute("class")}`)) ?? null,
      insertBefore(node: unknown, before: unknown) {
        const index = before == null ? -1 : element.children.indexOf(before)
        if (node && typeof node === "object" && "parentNode" in node) {
          ;(node as DomElement).parentNode = element
        }
        if (index >= 0) element.children.splice(index, 0, node)
        else element.children.push(node)
        return node
      },
    })
    return element
  }
  allowInsert(document.body)
  const createElement = document.createElement.bind(document)
  document.createElement = (tag: string) => allowInsert(createElement(tag))
  Object.assign(document, {
    createElementNS: (_namespace: string, tag: string) => document.createElement(tag),
    documentElement: document.createElement("html"),
    fonts: { ready: Promise.resolve() },
  })
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  vi.stubGlobal("getComputedStyle", () => ({ width: "300", fontSize: "16", paddingLeft: "0", paddingRight: "0" }))
  vi.stubGlobal("document", document)
  vi.stubGlobal("window", Object.assign(document.defaultView, { innerWidth: 390, innerHeight: 844, scrollY: 0 }))
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("fetch", fetchMock)
  container = document.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(async () => {
  await flushAct(() => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it.each([
  [() => Promise.resolve(new Response(null, { status: 503 })), "Failed to load the quiz."],
  [() => Promise.reject(new Error("socket hang up")), "Network error while loading the quiz."],
] as const)("shows a localized study load error (%#)", async (response, message) => {
  fetchMock.mockImplementation(response)

  await flushAct(() => root.render(<StudyPage />))

  expect(readText(container)).toContain(message)
})

it.each(["unavailable", "empty"])("offers a way home for %s quizzes", async (state) => {
  fetchMock.mockResolvedValueOnce(state === "empty"
    ? Response.json({ subject: "Demo", questions: [] })
    : new Response(null, { status: 503 }))
  await flushAct(() => root.render(<StudyPage />))
  const home = findElement(container, (el) => el.tagName === "BUTTON" && readText(el).includes(common.home))
  ok(home)
  await flushAct(() => reactClick(home))
  expect(navigate).toHaveBeenCalledWith({ to: "/" })
})

const button = (label: string) => findElement(container, (el) => el.tagName === "BUTTON" && readText(el).includes(label))

it("loads the study page again after an error", async () => {
  fetchMock.mockRejectedValueOnce(new Error("offline"))
  await flushAct(() => root.render(<StudyPage />))
  const retry = button(common.offlinePage.retry)
  ok(retry)
  fetchMock.mockResolvedValueOnce(Response.json({ subject: "Demo", questions: [{ question: "Why?" }] }))
  await flushAct(() => reactClick(retry))
  expect(readText(container)).toContain("Why?")
})

it("hides the answers when a live game starts and returns to the same question", async () => {
  const quiz = { subject: "Demo", questions: ["First?", "Second?", "Third?"].map((question) => ({ question })) }
  const listeners = new Map<string, () => void>()
  const document = container.ownerDocument
  document.addEventListener = (type, listener) => void listeners.set(type, listener)
  fetchMock.mockImplementation(async () => Response.json(quiz))
  await flushAct(() => root.render(<StudyPage />))
  const next = button(game.study.next)
  ok(next)
  await flushAct(() => reactClick(next))
  expect(readText(container)).toContain("Second?")
  expect(fetchMock).toHaveBeenCalledTimes(2)

  // No connection is not a refusal.
  fetchMock.mockRejectedValueOnce(new Error("offline"))
  await flushAct(() => listeners.get("visibilitychange")!())
  expect(fetchMock).toHaveBeenCalledTimes(3)
  expect(readText(container)).toContain("Second?")

  // The server also answers so when its database is slow.
  fetchMock.mockResolvedValueOnce(new Response("study_denied", { status: 403 }))
  await flushAct(() => listeners.get("visibilitychange")!())
  expect(readText(container)).toContain("Second?")

  fetchMock.mockImplementation(async () => new Response("game_live", { status: 403 }))
  await flushAct(() => listeners.get("visibilitychange")!())
  expect(readText(findElement(container, (el) => el.getAttribute("role") === "alert")!).trim())
    .toBe("A group is playing this quiz right now.")
  expect(readText(container)).not.toContain("Second?")

  const check = button(game.study.checkAgain)
  ok(check)
  await flushAct(() => reactClick(check))
  expect(readText(container)).toContain(game.study.gameLive)

  fetchMock.mockImplementation(async () => Response.json(quiz))
  await flushAct(() => reactClick(button(game.study.checkAgain)!))
  expect(readText(container)).toContain("Second?")
})

it("rechecks a continuously visible study tab without overlapping requests", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
  let finishCheck!: (response: Response) => void
  fetchMock.mockResolvedValueOnce(Response.json({ subject: "Demo", questions: [{ question: "Solution?" }] }))
    .mockImplementationOnce(() => new Promise((resolve) => { finishCheck = resolve }))
  await flushAct(() => root.render(<StudyPage />))
  await flushAct(() => { vi.advanceTimersByTime(30_000) })
  expect(fetchMock).toHaveBeenCalledTimes(2)
  await flushAct(() => { vi.advanceTimersByTime(30_000) })
  expect(fetchMock).toHaveBeenCalledTimes(2)
  await flushAct(() => finishCheck(new Response("assignment_open", { status: 403 })))
  expect(readText(container)).toContain(errors.assignments.assignment_open)
  expect(readText(container)).not.toContain("Solution?")
})

it.each([
  { response: null, title: "offline" },
  { response: "study_denied", title: "temporarily denied" },
])("keeps Next pressed during a $title background check", async ({ response }) => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
  const quiz = { subject: "Demo", questions: [{ question: "First?" }, { question: "Second?", correct: 42 }] }
  let finishCheck!: () => void
  fetchMock.mockResolvedValueOnce(Response.json(quiz))
    .mockImplementationOnce(() => new Promise((resolve, reject) => {
      finishCheck = () => response
        ? resolve(new Response(response, { status: 403 }))
        : reject(new Error("offline"))
    }))
    .mockResolvedValueOnce(Response.json(quiz))
  await flushAct(() => root.render(<StudyPage />))
  await flushAct(() => { vi.advanceTimersByTime(5_000) })
  await flushAct(() => reactClick(button(game.study.next)!))
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(readText(container)).not.toContain("Second?")
  await flushAct(finishCheck)
  expect(fetchMock).toHaveBeenCalledTimes(3)
  expect(readText(container)).toContain("Second?")
})

it("waits for fresh study permission before revealing the next solution", async () => {
  const quiz = { subject: "Demo", questions: [{ question: "First?" }, { question: "Second?", correct: 42 }] }
  let finishCheck!: (response: Response) => void
  fetchMock.mockResolvedValueOnce(Response.json(quiz))
    .mockImplementationOnce(() => new Promise((resolve) => { finishCheck = resolve }))
  await flushAct(() => root.render(<StudyPage />))
  await flushAct(() => reactClick(button(game.study.next)!))
  expect(readText(container)).toContain("First?")
  expect(readText(container)).not.toContain("Second?")
  await flushAct(() => finishCheck(new Response("game_live", { status: 403 })))
  expect(readText(container)).toContain(game.study.gameLive)
  expect(readText(container)).not.toContain("42")
  fetchMock.mockResolvedValueOnce(Response.json(quiz))
  await flushAct(() => reactClick(button(game.study.checkAgain)!))
  expect(readText(container)).toContain("Second?")
})

it.each(["Next", "Try again"])("n306: reports a failed Next and reaches its destination with %s", async (again) => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
  const quiz = { subject: "Demo", questions: [{ question: "First?" }, { question: "Second?" }] }
  fetchMock.mockResolvedValueOnce(Response.json(quiz)).mockRejectedValueOnce(new Error("offline"))
  await flushAct(() => root.render(<StudyPage />))
  await flushAct(() => reactClick(button(game.study.next)!))
  const alert = () => findElement(container, (el) => el.getAttribute("role") === "alert")
  expect(readText(alert()!)).toContain(errors.game.networkError)
  expect(readText(container)).toContain("First?")

  // The check behind the page stays silent and takes nobody further.
  fetchMock.mockResolvedValueOnce(Response.json(quiz))
  await flushAct(() => { vi.advanceTimersByTime(5_000) })
  expect(fetchMock).toHaveBeenCalledTimes(3)
  expect(readText(container)).toContain("First?")

  fetchMock.mockResolvedValueOnce(Response.json(quiz))
  await flushAct(() => reactClick(button(again === "Next" ? game.study.next : common.offlinePage.retry)!))
  expect(readText(container)).toContain("Second?")
  expect(alert()).toBeUndefined()
})

it("scrolls the new study question to the top and keeps focus on Next", async () => {
  const quiz = { subject: "Demo", questions: [{ question: "First?" }, { question: "Second?" }] }
  fetchMock.mockImplementation(async () => Response.json(quiz))
  await flushAct(() => root.render(<StudyPage />))
  const panel = findElement(container, (el) => el.getAttribute("class") === "phone-board-fields")!
  const next = button(game.study.next)!
  Object.assign(panel, { scrollTop: 500 })
  ;(next as unknown as HTMLButtonElement).focus()
  await flushAct(() => reactClick(next))
  expect(readText(container)).toContain("Second?")
  expect(panel).toHaveProperty("scrollTop", 0)
  expect(readText(focused!).trim()).toBe("Done")
  await flushAct(() => reactClick(focused!))
  expect(navigate).toHaveBeenCalledWith({ to: "/quizz/$id/solo", params: { id: "quiz-a" } })
})

async function study(question: object) {
  fetchMock.mockResolvedValue(Response.json({ subject: "Demo", questions: [{ question: "Test", ...question }] }))
  await flushAct(() => root.render(<StudyPage />))
  expect(fetchMock).toHaveBeenCalledWith("/api/quizz/quiz-a/study", expect.objectContaining({ headers: expect.any(Headers) }))
  return findElement(container, (el) => el.getAttribute("data-testid") === "study-correct")
}

it.each([
  [{ type: "matching", leftItems: [{ label: "Frankreich", options: ["Rom", "Paris"], correctIndex: 1 }] }, ["Frankreich", "Paris"]],
  [{ type: "fill-blank", slots: [{ options: ["grün", "blau"], correctIndex: 1 }] }, ["blau"]],
  [{ type: "sequencing", items: [{ id: "b", label: "Ende" }, { id: "a", label: "Anfang" }], correctOrder: ["a", "b"] }, ["Anfang", "Ende"]],
  [{ type: "wortarten", tokens: ["Der", "Ball"], posSet: ["Nomen", "Artikel"], disabledTokens: [0], solutions: [1, 0] }, ["Ball", "Noun"]],
  [{ type: "slider", correct: 0, unit: "m" }, ["0 m"]],
  [{ type: "mathematik", correct: 1848, unit: "kg" }, ["1848 kg"]],
  [{ type: "slider", correct: 9999.5 }, ["9999.5"]],
  [{ type: "slider", correct: 10000 }, ["10,000"]],
] as const)("shows the study solution for %o", async (question, labels) => {
  const solution = await study(question)
  ok(solution)
  const text = readText(solution)
  for (const label of labels) expect(text).toContain(label)
  if (labels.length === 2) expect(text.indexOf(labels[0])).toBeLessThan(text.indexOf(labels[1]))
  if (question.type === "wortarten") expect(text).not.toContain("Der")
  expect(readText(container)).not.toContain("Keine Erklärung")
})

it.each([
  ["exact", "9 m"],
  ["rough", "10 m"],
])("shows the value an %s estimate asks for", async (precision, label) => {
  // The slider ends at 9: steps of 3 from 0.
  const solution = await study({ type: "slider", min: 0, max: 10, step: 3, precision, correct: 10, unit: "m" })
  ok(solution)
  expect(readText(solution)).toContain(label)
})

const visibleText = () => readText(container).replace(/\s+/g, " ")

it.each([
  [["Der Himmel ist", "und die Wiese", "im Mai."], "Der Himmel ist blau und die Wiese grün im Mai."],
  [["Der Himmel ist ", " und die Wiese ", " im Mai."], "Der Himmel ist blau und die Wiese grün im Mai."],
  [["Der Himmel (", ") und die Wiese", "."], "Der Himmel (blau) und die Wiese grün."],
  [["", "", "!"], "blau grün!"],
  [["Das Wort „", "“ und l'", '"Gras"'], "Das Wort „blau“ und l'grün \"Gras\""],
])("puts the solutions into the sentence with the blanks %j", async (segments, sentence) => {
  const solution = await study({
    type: "fill-blank",
    segments,
    slots: [{ options: ["rot", "blau"], correctIndex: 1 }, { options: ["grün", "lila"], correctIndex: 0 }],
  })
  ok(solution)
  // Joined without a separator: missing spaces between the text nodes must show.
  const text = readText(solution, "").replace(/\s+/g, " ").replace(game.study.correctAnswer, "").trim()
  expect(text).toBe(sentence)
})

it("shows the whole sentence for word classes", async () => {
  await study({
    type: "wortarten", sentence: "Der Ball rollt.", tokens: ["Der", "Ball"],
    posSet: ["Nomen", "Artikel"], disabledTokens: [0], solutions: [1, 0],
  })
  expect(visibleText()).toContain("Der Ball rollt.")
})

it.each(["poll", "word-cloud", "brainstorm", "confidence"])("shows the question, verdict note and explanation for %s", async (type) => {
  await study({ type, answers: ["Schnee"], explanation: "Explain your choice." })
  expect(visibleText()).toContain("There is no right or wrong answer here.")
  expect(visibleText()).toContain("Explain your choice.")
  expect(visibleText()).not.toContain("Schnee")
})

it("shows the study note sections in order without a verdict note", async () => {
  const solution = await study({
    type: "micro-lesson", question: "Swiss cantons",
    answers: ["**First:** Uri.", "**Second:** Vaud."],
  })
  expect(solution).toBeUndefined()
  expect(visibleText()).toMatch(/Swiss cantons.*First: Uri\..*Second: Vaud\./)
  expect(visibleText()).not.toContain("There is no right or wrong answer here.")
})

it("formats question, answers and solution instead of showing Markdown signs", async () => {
  await study({ question: "Was ist **richtig**?", type: "choice", answers: ["*Bern*", "2*3", "4*5"], solutions: [0, 1, 2] })
  expect(visibleText()).toContain("richtig")
  expect(visibleText()).not.toContain("**")
  expect(visibleText()).not.toContain("*Bern*")
  // Each solution is formatted on its own, so two factors never pair up.
  expect(visibleText().split("2*3")).toHaveLength(2)
  expect(visibleText().split("4*5")).toHaveLength(2)
})

it.each([
  { type: "poll", answers: ["A", "B"], solutions: [0] },
  { type: "choice", answers: ["A", "B"], solutions: [] },
  { type: "drop-pin", hotspots: [] },
])("omits missing or unscored solutions for $type", async (question) => {
  expect(!!(await study(question))).toBe(false)
  expect(readText(container)).not.toContain(game.study.correctAnswer)
  expect(readText(container)).not.toContain("Keine Erklärung")
})

it("study_board_per_type shows the question, its coloured solution and an optional formatted explanation", async () => {
  const correct = await study({
    type: "choice", question: "What is the capital of Switzerland?",
    answers: ["Zurich", "*Bern*", "Geneva"], solutions: [1], explanation: "Since **1848**.",
  })
  const board = findElement(container, (el) => el.getAttribute("data-phone-board") !== null)
  ok(board)
  const above = findElement(board, (el) => el.getAttribute("class") === "phone-board-above")!
  const below = findElement(board, (el) => el.getAttribute("class") === "phone-board-below")!
  expect(readText(above)).toContain("Study, question 1 of 1")
  expect(readText(above)).toContain("What is the capital of Switzerland?")
  expect(readText(above)).toContain("The correct answer is")
  expect(correct).toBe(findElement(below, (el) => el.getAttribute("data-testid") === "study-correct"))
  const answer = findElement(correct!, (el) => el.getAttribute("data-testid") === "study-answer-1")!
  expect(readText(answer).trim()).toBe("Bern")
  expect(findElement(answer, (el) => el.getAttribute("class")?.split(" ").includes("bg-answer-2") === true)).toBeDefined()
  expect(readText(below)).not.toContain("Zurich")
  expect(readText(below)).not.toContain("Geneva")
  const explanation = findElement(below, (el) => el.tagName === "STRONG" && readText(el).includes("1848"))
  ok(explanation)
  expect(readText(below).split("1848")).toHaveLength(2)
})

describe("assignment page", () => {
  const text = game.assignments
  const [fresh, , closed] = examples.login.success.map(({ body }) => body)
  const storageAccess = vi.fn()
  const store = () => useSoloStore.getState()
  const hanging = Symbol("a request without a reply")
  let replies: Record<string, (Response | Error | typeof hanging)[]>
  let windowListeners: Map<string, (event: object) => void>
  let documentListeners: Map<string, () => void>
  const reload = vi.fn()

  /** Queues the next replies of a route. A list means one of the contract errors. */
  const on = (route: "get" | "login" | "session" | "attempt" | "answer" | "submit", ...next: (object | string | Error | typeof hanging)[]) => {
    for (const reply of next) {
      const refusal = (examples[route].errors as { code: string; status: number; body: object }[])
        .find(({ code }) => code === reply)
      ;(replies[route] ??= []).push(reply instanceof Error || typeof reply === "symbol" ? reply as Error | typeof hanging
        : refusal ? Response.json(refusal.body, { status: refusal.status }) : Response.json(reply))
    }
  }
  const requests = () => fetchMock.mock.calls.map(([path]) => (path as string).replace(`/api/assignment/${assignment.id}`, "") || "/")

  beforeEach(() => {
    replies = {}
    const html = document.createElement("html")
    html.setAttribute("data-scene", "work")
    Object.assign(document, { documentElement: html })
    storageAccess.mockClear()
    const storage = { getItem: storageAccess, setItem: storageAccess, removeItem: storageAccess }
    Object.assign(window, { sessionStorage: storage, localStorage: storage })
    windowListeners = new Map()
    documentListeners = new Map()
    Object.assign(document, {
      addEventListener: (type: string, listener: () => void) => documentListeners.set(type, listener),
      removeEventListener: (type: string) => documentListeners.delete(type),
    })
    reload.mockClear()
    Object.assign(window, {
      addEventListener: (type: string, listener: (event: object) => void) => windowListeners.set(type, listener),
      removeEventListener: (type: string) => windowListeners.delete(type),
      location: { reload },
    })
    fetchMock.mockImplementation(async (path, init) => {
      const route = (path as string).split("/")[4] ?? "get"
      if (route === "logout") return new Response(null, { status: 204 })
      const reply = replies[route]?.shift()
      if (!reply) throw new Error(`Unexpected request to ${path as string}`)
      if (reply instanceof Error) throw reply
      if (typeof reply !== "symbol") return reply
      // Like a real request: only its signal ends it.
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))
      })
    })
  })

  afterEach(() => expect(storageAccess).not.toHaveBeenCalled())

  async function open(session?: object) {
    on("get", assignment)
    await flushAct(() => root.render(<AssignmentPage />))
    if (!session) return
    on("login", session)
    await flushAct(() => store().loginAssignment(assignment.id, "quiz-a", 7, "🐱🐶🐭🐹"))
  }
  const click = async (label: string) => {
    const target = button(label)
    ok(target, label)
    await flushAct(() => reactClick(target))
  }
  const answer = (answerId: number) => flushAct(async () => {
    useSoloStore.setState({ phase: "answering" })
    await store().submitAnswer("quiz-a", { answerId })
  })
  const visibility = (state: DocumentVisibilityState = "visible") => {
    Object.assign(document, { visibilityState: state })
    return flushAct(() => documentListeners.get("visibilitychange")?.())
  }

  it.each([
    ["not_found", errors.assignments.not_found, false],
    ["rate_limited", errors.assignments.rate_limited, true],
    ["internal", errors.assignment.networkLoad, true],
    [new Error("offline"), errors.assignment.networkLoad, true],
    [{ ...assignment, quizzId: "quiz-b" }, errors.assignment.quizMismatch, false],
    [{ ...assignment, state: "unavailable", roster: [] }, errors.assignments.unavailable, true],
    [{ ...assignment, roster: [] }, errors.assignments.emptyRoster, true],
  ])("explains why nobody can sign in (%#)", async (reply, message, retry) => {
    on("get", reply)
    await flushAct(() => root.render(<AssignmentPage />))
    expect(visibleText()).toContain(message)
    ok(button(common.home))
    expect(!!button(common.offlinePage.retry)).toBe(retry)
    if (!retry) return
    on("get", assignment)
    await click(common.offlinePage.retry)
    expect(visibleText()).toContain("Bruchrechnen 1 · Klasse 4b")
  })

  it("leads from the login over the questions to the result, and then forgets the child", async () => {
    const html = document.documentElement
    const scene = () => html.getAttribute("data-scene")
    await open()
    expect(scene()).toBe("start")
    expect(html.getAttribute("data-surface")).toBe("phone")
    on("login", fresh)
    await flushAct(() => store().loginAssignment(assignment.id, "quiz-a", 7, "🐱🐶🐭🐹"))
    expect(visibleText()).toContain("Hi Mia Keller")
    expect(holdReload).toHaveBeenLastCalledWith(false)
    expect(scene()).toBe("lobby")

    on("attempt", examples.attempt.success[0].body)
    await click(text.start)
    expect(visibleText()).toContain("Was ist ½ + ¼?")
    expect(visibleText()).toContain("Mia Keller")
    expect(holdReload).toHaveBeenLastCalledWith(true)
    expect(scene()).toBe("question")
    await flushAct(() => store().beginAnswering())
    expect(scene()).toBe("question")

    on("answer", examples.answer.success[0].body, examples.answer.success[2].body)
    await answer(0)
    expect(scene()).toBe("reveal")
    await flushAct(() => store().nextQuestion())
    expect(visibleText()).toContain("Wie sicher fühlst du dich?")
    await answer(1)
    on("submit", examples.submit.success[0].body)
    await flushAct(() => store().nextQuestion())
    expect(visibleText()).toContain(text.submitted)
    expect(visibleText()).toContain("1 out of 1 correct 100% 1 attempt left")
    expect(scene()).toBe("lobby")
    // The result would be lost with a reload.
    expect(holdReload).toHaveBeenLastCalledWith(true)
    for (const absent of [game.solo.trophies, game.solo.soloLeaderboard]) expect(visibleText()).not.toContain(absent)

    await click(text.done)
    expect(visibleText()).toContain(text.loggedOut)
    expect(scene()).toBe("work")
    expect(holdReload).toHaveBeenLastCalledWith(false)
    expect(requests()).toEqual(["/", "/login", "/attempt", "/answer", "/answer", "/submit", "/logout"])

    on("get", assignment)
    await click(text.login)
    on("login", { ...fresh, student: { studentId: 8, displayName: "Ben Kunz" } })
    await flushAct(() => store().loginAssignment(assignment.id, "quiz-a", 8, "🐱🐶🐭🐹"))
    expect(visibleText()).toContain("Hi Ben Kunz")
    expect(visibleText()).toContain("Attempt 1 of 2")
    for (const trace of ["Mia", "correct"]) expect(visibleText()).not.toContain(trace)
  })

  it("silently updates the overview on return, including a changed deadline and an expired login", async () => {
    await open(fresh)
    const state = examples.session.success[0].body
    const deadline = new Date(2028, 10, 5, 12).getTime()
    on("session", { ...state, deadline }, new Error("offline"), "login_required")
    await visibility("hidden")
    expect(requests()).toEqual(["/", "/login"])
    await visibility()
    expect(store().assignment?.deadline).toBe(deadline)
    const updated = visibleText()
    await visibility()
    expect(visibleText()).toBe(updated)
    expect(store().error).toBeNull()
    await visibility()
    expect(visibleText()).toContain(errors.assignments.login_required)
    ok(button(text.login))
  })

  it("defers refresh throughout an open attempt and keeps its result when solutions arrive", async () => {
    await open(examples.login.success[1].body)
    await visibility()
    expect(requests()).toEqual(["/", "/login"])
    on("attempt", examples.attempt.success[1].body)
    await click(text.resume)
    await visibility()
    expect(requests().at(-1)).toBe("/attempt")
    on("answer", examples.answer.success[2].body)
    await answer(1)
    on("submit", examples.submit.success[0].body)
    await flushAct(() => store().nextQuestion())
    on("session", examples.session.success[2].body)
    await visibility()
    expect(visibleText()).toContain(text.submitted)
    expect(visibleText()).toContain("1 out of 1 correct")
    ok(button(text.done))
    ok(button(text.showReview))
  })

  it("hands the focus on to each new view, but does not take it on arrival", async () => {
    const heard = () => focused && readText(focused).trim()
    await open()
    expect(heard()).toBeNull()
    on("login", fresh)
    await flushAct(() => store().loginAssignment(assignment.id, "quiz-a", 7, "🐱🐶🐭🐹"))
    expect(heard()).toBe("Hi Mia Keller")
    on("session", examples.session.success[2].body)
    on("attempt", "closed")
    await click(text.start)
    // Same view, new state: the focus stays with the child.
    expect(heard()).toBe("Hi Mia Keller")
    on("session", examples.session.success[2].body)
    await click(text.showReview)
    expect(heard()).toBe("Was ist ½ + ¼?")
    await click(text.back)
    expect(heard()).toBe("Hi Mia Keller")
    await click(text.logout)
    expect(heard()).toBe(text.loggedOut)
    on("get", assignment)
    await click(text.login)
    expect(heard()).toBe("Bruchrechnen 1 · Klasse 4b")
  })

  it("asks for a new login and goes on with the open question", async () => {
    await open(fresh)
    on("attempt", examples.attempt.success[0].body)
    await click(text.start)
    on("answer", "login_required")
    await answer(0)
    // The last answer never arrived, so the text must not claim that everything is saved.
    expect(visibleText()).toContain("Please sign in again. Confirmed answers are saved.")
    ok(button(text.login))

    on("login", examples.login.success[1].body)
    await flushAct(() => store().loginAssignment(assignment.id, "quiz-a", 7, "🐱🐶🐭🐹"))
    expect(visibleText()).toContain("Wie sicher fühlst du dich?")
  })

  it("updates the overview when the attempt was handed in elsewhere", async () => {
    await open(fresh)
    on("attempt", examples.attempt.success[0].body)
    await click(text.start)
    on("answer", "attempt_submitted")
    on("session", { ...examples.session.success[3].body, attempts: { used: 1, max: 2 }, canStart: true, blockedReason: null })
    await answer(0)
    expect(visibleText()).toContain("Your best result: 1 of 1 correct")
    expect(visibleText()).toContain("Attempt 2 of 2")
    ok(button(text.tryAgain))
  })

  it("explains the deadline and shows the solutions afterwards", async () => {
    await open(fresh)
    on("attempt", examples.attempt.success[1].body)
    await click(text.start)
    on("answer", "assignment_closed")
    await answer(1)
    expect(visibleText()).toContain(errors.assignments.assignment_closed)

    const ended = examples.session.success[2].body
    on("session", ended)
    await click(text.overview)
    expect(visibleText()).toContain(`${text.pastDeadline} ${text.deadlineAnswersCount}`)
    expect(button(text.start)).toBeUndefined()

    on("session", ended)
    await click(text.showReview)
    expect(visibleText()).toContain("Your answer: ¾")
    expect(document.documentElement.getAttribute("data-scene")).toBe("reveal")
    await click(text.back)
    expect(visibleText()).toContain("Hi Mia Keller")
    expect(document.documentElement.getAttribute("data-scene")).toBe("lobby")
    expect(requests()).not.toContain("/submit")
  })

  it("shows no solutions that the teacher has locked again", async () => {
    await open(closed)
    // Without an answer from the server nothing is shown either.
    on("session", new Error("offline"))
    await click(text.showReview)
    expect(visibleText()).toContain(errors.assignments.answerNotSent)
    expect(visibleText()).not.toContain("¾")

    on("session", examples.session.success[1].body)
    await click(text.showReview)
    expect(visibleText()).not.toContain("¾")
    expect(button(text.showReview)).toBeUndefined()
    expect(JSON.stringify(store().assignment)).not.toContain("solutions")
    ok(button(text.resume))
  })

  it("keeps no child in the page that the browser brings back", async () => {
    await open(fresh)
    on("attempt", examples.attempt.success[1].body)
    await click(text.start)
    await flushAct(() => windowListeners.get("pagehide")!({ persisted: true }))
    expect(visibleText()).not.toContain("Wie sicher fühlst du dich?")
    ok(button(text.login))
    expect(store()).toMatchObject({ assignment: null, questions: [], answers: [] })
    expect(requests().at(-1)).toBe("/logout")

    await flushAct(() => windowListeners.get("pageshow")!({ persisted: false }))
    expect(reload).not.toHaveBeenCalled()
    await flushAct(() => windowListeners.get("pageshow")!({ persisted: true }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it("gives up on a hanging start and offers another try", async () => {
    // Seconds pass at once. React and flushAct keep their short timers.
    const realTimeout = setTimeout
    vi.stubGlobal("setTimeout", (callback: () => void, ms = 0) => realTimeout(callback, ms >= 1000 ? 0 : ms))
    on("get", hanging)
    await flushAct(() => root.render(<AssignmentPage />))
    await flushAct(() => {})
    expect(visibleText()).toContain(errors.assignment.networkLoad)
    ok(button(common.offlinePage.retry))
  })

  it("rejects a link to another quiz and opens the corrected one", async () => {
    params.id = "wrong-quiz"
    on("get", assignment, assignment)
    await flushAct(() => root.render(<AssignmentPage />))
    expect(visibleText()).toContain(errors.assignment.quizMismatch)
    expect(button(text.login)).toBeUndefined()

    params = { ...params, id: "quiz-a" }
    await flushAct(() => root.render(<AssignmentPage />))
    ok(button(text.login))
    expect(visibleText()).not.toContain(errors.assignment.quizMismatch)
  })

  it("names the last step by what is still open", async () => {
    await open(fresh)
    const { questions } = examples.attempt.success[0].body
    on("attempt", { ...examples.attempt.success[0].body, questions, answers: [{ questionIndex: 1, correct: null, points: null }] })
    await click(text.start)
    on("answer", examples.answer.success[0].body)
    await answer(0)
    ok(button(game.solo.finishAssignment))
    expect(button(game.solo.next)).toBeUndefined()
  })

  it("does not promise anything for answers when there are none at the deadline", async () => {
    await open(fresh)
    on("attempt", examples.attempt.success[0].body)
    await click(text.start)
    on("answer", "assignment_closed")
    await answer(0)
    expect(visibleText()).toContain(text.pastDeadline)
    expect(visibleText()).not.toContain(errors.assignments.assignment_closed)
  })

  it("keeps the finished attempt until it is handed in", async () => {
    await open(fresh)
    on("attempt", examples.attempt.success[1].body)
    await click(text.start)
    on("answer", examples.answer.success[2].body)
    await answer(1)
    on("submit", new Error("offline"))
    await flushAct(() => store().nextQuestion())
    expect(visibleText()).toContain(`${errors.assignments.notSubmitted} ${errors.assignments.submitConnection}`)
    expect(document.documentElement.getAttribute("data-scene")).toBe("work")

    on("submit", examples.submit.success[0].body)
    await click(text.retrySending)
    expect(visibleText()).toContain("1 out of 1 correct 100%")
    expect(document.documentElement.getAttribute("data-scene")).toBe("lobby")
  })

  it("names the time from ten minutes before the deadline", async () => {
    const start = async (minutes: number) => {
      await open({ ...fresh, deadline: Date.now() + minutes * 60_000 })
      on("attempt", examples.attempt.success[0].body)
      await click(text.start)
      const shown = visibleText().includes("Due by")
      await click(text.logout)
      return shown
    }
    expect(await start(11)).toBe(false)
    on("get", assignment)
    await click(text.login)
    expect(await start(9)).toBe(true)
  })

  it("logs the child out when the page is left", async () => {
    await open(closed)
    await flushAct(() => root.render(null))
    expect(requests().at(-1)).toBe("/logout")
    expect(store().assignment).toBeNull()
  })
})

function findElement(
  element: DomElement,
  matches: (element: DomElement) => boolean,
): DomElement | undefined {
  if (matches(element)) return element
  for (const child of element.children) {
    if (!child || typeof child !== "object" || !("tagName" in child)) continue
    const found = findElement(child as DomElement, matches)
    if (found) return found
  }
  return undefined
}

function reactProps(element: DomElement): Record<string, unknown> | undefined {
  const key = Object.keys(element).find((name) => name.startsWith("__reactProps$"))
  return key ? (Reflect.get(element, key) as Record<string, unknown>) : undefined
}

function reactClick(element: DomElement) {
  const props = reactProps(element) as { onClick?: () => void } | undefined
  props?.onClick?.()
}
