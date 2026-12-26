import i18next from "i18next"
import { ok } from "node:assert/strict"
import type { ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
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
const nameScreen = vi.fn<(props: { onStart: (name: string) => void }) => null>()
const answersScreen = vi.fn<(props: { quizzId: string }) => null>()
const updatePoints = vi.fn()
const phaseKeys: string[] = []
let params: { id: string; assignmentId: string }
let container: DomElement
let root: Root

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => navigate,
  useParams: () => params,
}))
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: i18n.t }) }))
vi.mock("motion/react", async (importOriginal) => ({
  ...await importOriginal<typeof import("motion/react")>(),
  motion: { div: ({ children }: { children: ReactNode }) => <div>{children}</div> },
}))
vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: () => ({ updatePoints }),
}))
vi.mock("@razzoozle/web/features/game/components/solo/SoloNameScreen", () => ({
  default: (props: { onStart: (name: string) => void }) => nameScreen(props),
}))
vi.mock("@razzoozle/web/features/game/components/solo/SoloShell", () => ({
  default: ({ children, phaseKey }: { children: ReactNode; phaseKey: string }) => {
    phaseKeys.push(phaseKey)
    return children
  },
}))
vi.mock("@razzoozle/web/features/game/components/states/SoloAnswers", () => ({
  default: (props: { quizzId: string }) => answersScreen(props),
}))
vi.mock("@razzoozle/web/features/game/components/states/Question", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/game/components/solo/SoloFinishedScreen", () => ({
  default: ({ onReplay }: { onReplay?: () => void }) => (
    <div>
      <p>{game.solo.yourScore}</p>
      {onReplay && (
        <button type="button" onClick={onReplay}>
          {game.solo.replay}
        </button>
      )}
    </div>
  ),
}))
vi.mock("@razzoozle/web/features/game/components/ScoreToast", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/game/components/SoloRewardToast", () => ({ default: () => null }))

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
  params = { id: "quiz-a", assignmentId: "assignment-a" }
  fetchMock.mockReset()
  navigate.mockClear()
  nameScreen.mockClear()
  answersScreen.mockClear()
  const document = createDomDocument()
  const allowInsert = (element: DomElement) => {
    Object.assign(element, {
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
  })
  vi.stubGlobal("document", document)
  vi.stubGlobal("window", document.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("fetch", fetchMock)
  container = document.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(async () => {
  await flushAct(() => root.unmount())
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

it("sets the game foreground to the ink token on the study page", async () => {
  fetchMock.mockResolvedValue(Response.json({ subject: "Demo", questions: [{ question: "Why?" }] }))
  const setProperty = vi.fn()
  const document = container.ownerDocument
  const createElement = document.createElement
  document.createElement = (tag) => {
    const element = createElement(tag)
    element.style.setProperty = setProperty
    return element
  }

  await flushAct(() => root.render(<StudyPage />))

  expect(setProperty).toHaveBeenCalledWith("--game-fg", "var(--color-field-ink)")
  const badge = findElement(container, (el) => el.tagName === "P" && readText(el).includes(game.study.badge))
  ok(badge)
  expect(badge.getAttribute("class")).toBe("text-sm font-medium opacity-70")
})

it.each(["unavailable", "empty", "assignment"])("offers a way home for %s quizzes", async (state) => {
  if (state === "assignment") {
    fetchMock.mockResolvedValueOnce(Response.json({ id: "assignment-a", quizzId: "quiz-a" }))
  }
  fetchMock.mockResolvedValueOnce(state === "empty"
    ? Response.json({ subject: "Demo", questions: [] })
    : new Response(null, { status: 503 }))
  await flushAct(() => root.render(state === "assignment" ? <AssignmentPage /> : <StudyPage />))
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
  expect(readText(container)).toContain(game.study.gameLive)
  expect(readText(container)).not.toContain("Second?")

  const check = button(game.study.checkAgain)
  ok(check)
  await flushAct(() => reactClick(check))
  expect(readText(container)).toContain(game.study.gameLive)

  fetchMock.mockImplementation(async () => Response.json(quiz))
  await flushAct(() => reactClick(button(game.study.checkAgain)!))
  expect(readText(container)).toContain("Second?")
})

async function study(question: object) {
  fetchMock.mockResolvedValue(Response.json({ subject: "Demo", questions: [{ question: "Test", ...question }] }))
  await flushAct(() => root.render(<StudyPage />))
  expect(fetchMock).toHaveBeenCalledWith("/api/quizz/quiz-a/study", expect.objectContaining({ headers: expect.any(Headers) }))
  return findElement(container, (el) => el.getAttribute("data-testid") === "study-correct")
}

it.each([
  [{ type: "matching", leftItems: [{ label: "Frankreich", options: ["Rom", "Paris"], correctIndex: 1 }] }, ["Frankreich → Paris"]],
  [{ type: "fill-blank", slots: [{ options: ["grün", "blau"], correctIndex: 1 }] }, ["blau"]],
  [{ type: "sequencing", items: [{ id: "b", label: "Ende" }, { id: "a", label: "Anfang" }], correctOrder: ["a", "b"] }, ["Anfang", "Ende"]],
  [{ type: "wortarten", tokens: ["Der", "Ball"], posSet: ["Nomen", "Artikel"], disabledTokens: [0], solutions: [1, 0] }, ["Ball", "Noun"]],
  [{ type: "slider", correct: 0, unit: "m" }, ["0 m"]],
  [{ type: "mathematik", correct: 12, unit: "kg" }, ["12 kg"]],
] as const)("shows the study solution for %o", async (question, labels) => {
  const solution = await study(question)
  ok(solution)
  const text = readText(solution)
  for (const label of labels) expect(text).toContain(label)
  if (labels.length === 2) expect(text.indexOf(labels[0])).toBeLessThan(text.indexOf(labels[1]))
  if (question.type === "wortarten") expect(text).not.toContain("Der")
  expect(readText(container)).not.toContain(game.study.noExplanation)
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

it.each(["word-cloud", "brainstorm"])("labels the teacher's words as examples for %s", async (type) => {
  await study({ type, answers: ["Schnee"] })
  expect(visibleText()).toContain(`${game.examples} Schnee`)
})

it("formats question, answers and solution instead of showing Markdown signs", async () => {
  await study({ question: "Was ist **richtig**?", type: "choice", answers: ["*Bern*", "2*3", "4*5"], solutions: [0, 1, 2] })
  expect(visibleText()).toContain("richtig")
  expect(visibleText()).not.toContain("**")
  expect(visibleText()).not.toContain("*Bern*")
  // Each answer is formatted on its own, so two factors never pair up.
  expect(visibleText().split("2*3")).toHaveLength(3)
  expect(visibleText().split("4*5")).toHaveLength(3)
})

it.each([
  { type: "poll", answers: ["A", "B"], solutions: [0] },
  { type: "choice", answers: ["A", "B"], solutions: [] },
  { type: "drop-pin", hotspots: [] },
])("omits missing or unscored solutions for $type", async (question) => {
  expect(!!(await study(question))).toBe(false)
  expect(readText(container)).not.toContain(game.study.correctAnswer)
  expect(readText(container)).not.toContain(game.study.noExplanation)
})

it("marks only the correct choices accessibly and shows an explanation once", async () => {
  await study({ type: "multiple-select", answers: ["A", "B", "C"], solutions: [0, 1], explanation: "Because" })
  for (const i of [0, 1, 2]) {
    const answer = findElement(container, (el) => el.getAttribute("data-testid") === `study-answer-${i}`)
    ok(answer)
    expect(readText(answer).includes(game.study.correctAnswer)).toBe(i !== 2)
  }
  expect(readText(container).split("Because")).toHaveLength(2)
})

it("rejects a mismatched assignment link and loads the quiz when the URL is corrected", async () => {
  params.id = "wrong-quiz"
  const assignment = { id: "assignment-a", quizzId: "quiz-a" }
  fetchMock
    .mockResolvedValueOnce(Response.json(assignment))
    .mockResolvedValueOnce(Response.json(assignment))
    .mockResolvedValueOnce(Response.json({ subject: "Demo", questions: [] }))

  await flushAct(() => root.render(<AssignmentPage />))

  expect(readText(container)).toContain("This assignment link points to the wrong quiz.")
  expect(fetchMock.mock.calls).toEqual([["/api/assignment/assignment-a"]])

  params.id = "quiz-a"
  await flushAct(() => root.render(<AssignmentPage />))

  expect(fetchMock).toHaveBeenLastCalledWith("/api/quizz/quiz-a/solo")
  expect(nameScreen).toHaveBeenCalled()
})

it("loads, checks and submits using the assignment quiz ID", async () => {
  fetchMock
    .mockResolvedValueOnce(Response.json({ id: "assignment-a", quizzId: "quiz-a" }))
    .mockResolvedValueOnce(
      Response.json({ subject: "Demo", questions: [{ question: "Why?", cooldown: 60 }] }),
    )
    .mockResolvedValueOnce(Response.json({ correct: true, points: 100 }))
    .mockResolvedValueOnce(Response.json({ leaderboard: [] }))

  await flushAct(() => root.render(<AssignmentPage />))
  await flushAct(() => nameScreen.mock.lastCall![0].onStart("  "))
  const questionKey = phaseKeys.at(-1)
  await flushAct(() => useSoloStore.setState({ phase: "answering" }))
  const answersKey = phaseKeys.at(-1)
  expect(answersKey).not.toBe(questionKey)
  const { quizzId } = answersScreen.mock.lastCall![0]
  await flushAct(async () => {
    await useSoloStore.getState().submitAnswer(quizzId, { answerId: 0 })
  })
  expect(phaseKeys.at(-1)).toBe(answersKey)
  await flushAct(() => useSoloStore.getState().nextQuestion())

  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "/api/assignment/assignment-a",
    "/api/quizz/quiz-a/solo",
    "/api/quizz/quiz-a/check-answer",
    "/api/quizz/quiz-a/solo-score",
  ])
  const body = fetchMock.mock.lastCall?.[1]?.body
  ok(typeof body === "string")
  expect(JSON.parse(body)).toMatchObject({
    assignmentId: "assignment-a",
    playerName: "Anonymous",
    answers: [{ questionIndex: 0, answerId: 0 }],
  })
})

function buttonLabels(element: DomElement): string[] {
  if (element.tagName === "BUTTON") {
    return [readText(element).replace(/\s+/g, " ").trim()]
  }

  return element.children.flatMap((child) => buttonLabels(child as DomElement))
}

async function finishAssignmentWithScoreStatus(status: number) {
  fetchMock.mockReset()
  nameScreen.mockClear()
  fetchMock
    .mockResolvedValueOnce(Response.json({ id: "assignment-a", quizzId: "quiz-a" }))
    .mockResolvedValueOnce(
      Response.json({ subject: "Demo", questions: [{ question: "Why?" }] }),
    )
    .mockResolvedValueOnce(new Response("rejected", { status }))

  await flushAct(() => root.render(<AssignmentPage />))
  await flushAct(() => nameScreen.mock.lastCall![0].onStart("Alex"))
  await flushAct(() => useSoloStore.setState({ phase: "result" }))
  await flushAct(() => useSoloStore.getState().nextQuestion())
}

it("offers retry for a rate limit and explicit discard for a rejected assignment score", async () => {
  await finishAssignmentWithScoreStatus(429)

  expect(readText(container)).toContain(errors.game.submitRejectedOther)
  expect(buttonLabels(container)).toContain(errors.game.submitRetry)

  await flushAct(() => root.unmount())
  root = createRoot(container as unknown as HTMLElement)
  const storage = new Map<string, string>()
  Object.assign(window, {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  })
  await finishAssignmentWithScoreStatus(403)

  expect(readText(container)).toContain(errors.game.submitRejectedOther)
  expect(buttonLabels(container)).not.toContain(errors.game.submitRetry)
  expect(storage.size).toBe(1)
  const discard = findElement(
    container,
    (element) => element.tagName === "BUTTON" && readText(element).includes(errors.game.submitDiscard),
  )
  ok(discard)
  await flushAct(() => reactClick(discard))
  expect(storage.size).toBe(0)
})

it("asks for a new name before resending a stored score with a refused one", async () => {
  const playerName = "\u0085".repeat(4)
  const storage = new Map<string, string>()
  Object.assign(window, {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  })
  await finishAssignmentWithScoreStatus(503)
  await flushAct(() => root.unmount())
  const [[key, runs]] = [...storage]
  storage.set(key, JSON.stringify([{ ...JSON.parse(runs)[0], playerName }]))
  const firstBody = JSON.parse(fetchMock.mock.lastCall?.[1]?.body as string) as object

  fetchMock.mockReset()
  fetchMock
    .mockResolvedValueOnce(Response.json({ id: "assignment-a", quizzId: "quiz-a", deadline: 1 }))
    .mockResolvedValueOnce(Response.json({ leaderboard: [] }))
  nameScreen.mockClear()
  root = createRoot(container as unknown as HTMLElement)
  await flushAct(() => root.render(<AssignmentPage />))
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(nameScreen.mock.lastCall?.[0]).toMatchObject({ invalidName: playerName })

  await flushAct(() => nameScreen.mock.lastCall?.[0].onStart("Anna"))
  expect(JSON.parse(fetchMock.mock.lastCall?.[1]?.body as string)).toEqual({ ...firstBody, playerName: "Anna" })
  expect(readText(container)).toContain(game.solo.yourScore)
  expect([...storage.keys()]).toEqual(["razzoozle_solo_sent_result:quiz-a:assignment-a"])
})

it("resends an unsent assignment score when the page is opened again after the deadline", async () => {
  const storage = new Map<string, string>()
  Object.assign(window, {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  })
  await finishAssignmentWithScoreStatus(503)
  const firstBody = fetchMock.mock.lastCall?.[1]?.body
  ok(typeof firstBody === "string")
  await flushAct(() => root.unmount())

  const closed = { id: "assignment-a", quizzId: "quiz-a", deadline: 1 }
  fetchMock.mockReset()
  fetchMock
    .mockResolvedValueOnce(Response.json(closed))
    .mockResolvedValueOnce(Response.json({ leaderboard: [] }))
  root = createRoot(container as unknown as HTMLElement)
  await flushAct(() => root.render(<AssignmentPage />))

  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "/api/assignment/assignment-a",
    "/api/quizz/quiz-a/solo-score",
  ])
  expect(fetchMock.mock.lastCall?.[1]?.body).toBe(firstBody)
  expect(readText(container)).toContain(game.solo.yourScore)
  expect(buttonLabels(container)).not.toContain(game.solo.replay)

  // The result stays on show in this tab. It is not sent again.
  await flushAct(() => root.unmount())
  fetchMock.mockReset()
  fetchMock.mockResolvedValueOnce(Response.json(closed))
  root = createRoot(container as unknown as HTMLElement)
  await flushAct(() => root.render(<AssignmentPage />))
  expect(readText(container)).toContain(game.solo.yourScore)
  expect(buttonLabels(container)).not.toContain(game.solo.replay)
  expect(fetchMock).toHaveBeenCalledTimes(1)

  // Without it, the closed assignment stays closed.
  storage.clear()
  await flushAct(() => root.unmount())
  fetchMock.mockReset()
  fetchMock.mockResolvedValueOnce(Response.json(closed))
  root = createRoot(container as unknown as HTMLElement)
  await flushAct(() => root.render(<AssignmentPage />))
  expect(readText(container)).toContain(errors.assignment.closed)
  expect(fetchMock).toHaveBeenCalledTimes(1)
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

it("closes the assignment if the deadline passes before replay is pressed", async () => {
  const deadline = Date.now() + 60_000
  fetchMock
    .mockResolvedValueOnce(Response.json({ id: "assignment-a", quizzId: "quiz-a", deadline }))
    .mockResolvedValueOnce(
      Response.json({ subject: "Demo", questions: [{ question: "Why?" }] }),
    )
    .mockResolvedValueOnce(Response.json({ leaderboard: [] }))
  await flushAct(() => root.render(<AssignmentPage />))
  await flushAct(() => nameScreen.mock.lastCall![0].onStart("Alex"))
  await flushAct(() => useSoloStore.setState({ phase: "result" }))
  await flushAct(() => useSoloStore.getState().nextQuestion())
  const replay = findElement(
    container,
    (element) => element.tagName === "BUTTON" && readText(element).includes(game.solo.replay),
  )
  ok(replay)

  const now = vi.spyOn(Date, "now").mockReturnValue(deadline + 1)
  await flushAct(() => reactClick(replay))
  now.mockRestore()

  expect(readText(container)).toContain(errors.assignment.closed)
  expect(fetchMock).toHaveBeenCalledTimes(3)
})

it("shows a sending status and blocks replay while an assignment retry is in flight", async () => {
  await finishAssignmentWithScoreStatus(429)

  let releaseRetry: (response: Response) => void = () => {}
  fetchMock.mockReset()
  fetchMock.mockImplementation(
    () =>
      new Promise((resolve) => {
        releaseRetry = resolve
      }),
  )

  const retry = findElement(
    container,
    (element) =>
      element.tagName === "BUTTON" &&
      readText(element).includes(errors.game.submitRetry),
  )
  expect(retry).toBeDefined()
  // Sending again is the way on, so it carries the one primary button.
  expect(retry!.getAttribute("class")).toContain("button-primary")
  expect(button(common.home)!.getAttribute("class")).toContain("button-stage")
  await flushAct(() => reactClick(retry!))

  expect(readText(container)).toContain(game.sending)
  expect(buttonLabels(container)).not.toContain(game.solo.replay)
  const sending = findElement(
    container,
    (element) => element.tagName === "SECTION" && reactProps(element)?.role === "status",
  )
  ok(sending)
  const sendingProps = reactProps(sending)
  ok(sendingProps)
  expect(sendingProps.className).toContain("text-field-ink")
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "/api/quizz/quiz-a/solo-score",
  ])

  await flushAct(() => {
    releaseRetry(new Response("still limited", { status: 503 }))
  })

  expect(readText(container)).toContain(errors.game.submitRejectedOther)
  expect(buttonLabels(container)).toContain(errors.game.submitRetry)
  expect(buttonLabels(container)).not.toContain(game.solo.replay)
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "/api/quizz/quiz-a/solo-score",
  ])
})

async function retryFailedAssignmentScore(status: number) {
  fetchMock.mockReset()
  fetchMock.mockResolvedValue(new Response("still down", { status }))
  const retry = findElement(
    container,
    (element) =>
      element.tagName === "BUTTON" && readText(element).includes(errors.game.submitRetry),
  )
  ok(retry)
  await flushAct(() => reactClick(retry))
}

it("offers discard after repeated retryable assignment score failures", async () => {
  const storage = new Map<string, string>()
  Object.assign(window, {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  })
  useSoloStore.getState().reset()
  await finishAssignmentWithScoreStatus(500)

  expect(buttonLabels(container)).toContain(errors.game.submitRetry)
  expect(buttonLabels(container)).not.toContain(errors.game.submitDiscard)

  await retryFailedAssignmentScore(500)
  expect(buttonLabels(container)).not.toContain(errors.game.submitDiscard)

  await retryFailedAssignmentScore(500)
  expect(buttonLabels(container)).toContain(errors.game.submitRetry)
  expect(buttonLabels(container)).toContain(errors.game.submitDiscard)
  expect(storage.size).toBeGreaterThan(0)

  const discard = findElement(
    container,
    (element) => element.tagName === "BUTTON" && readText(element).includes(errors.game.submitDiscard),
  )
  ok(discard)
  await flushAct(() => reactClick(discard))
  expect(storage.size).toBe(0)
})
