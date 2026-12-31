import examples from "@razzoozle/common/contracts/assignment-examples.json"
import type { ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import {
  createDomDocument,
  flushAct,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { useSoloStore } from "@razzoozle/web/features/game/stores/solo"
import { Route } from "../practice"

const PracticePage = Route.options.component!

const quizId = "quiz-a"
const quizPath = `/api/quizz/${quizId}`
const navigate = vi.hoisted(() => vi.fn())

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => navigate,
  useParams: () => ({ id: quizId }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("@razzoozle/web/features/game/components/solo/SoloNameScreen", () => ({
  default: ({ hint, onStart }: { hint?: string; onStart: (name: string) => void }) => (
    <><p>{hint}</p><button type="button" onClick={() => onStart("Alex")}>Start</button></>
  ),
}))

vi.mock("@razzoozle/web/features/game/phone/solo/PhoneSoloQuestion", () => ({
  PhoneSoloQuestion: ({ quizzId, footer }: { quizzId: string; footer: ReactNode }) => (
    <>
      <button type="button" onClick={() => void useSoloStore.getState().submitAnswer(quizzId, { answerId: 0 })}>
        Answer
      </button>
      <footer>{footer}</footer>
    </>
  ),
}))

function findElement(element: DomElement, matches: (element: DomElement) => boolean): DomElement | undefined {
  if (matches(element)) return element
  for (const child of element.children) {
    if (!child || typeof child !== "object" || !("tagName" in child)) continue
    const found = findElement(child as DomElement, matches)
    if (found) return found
  }
}

function buttonProps(element: DomElement) {
  // Read React's button callbacks through the project's Node DOM shim.
  const key = Object.keys(element).find((key) => key.startsWith("__reactProps$"))
  return key ? Reflect.get(element, key) as { onClick: () => void; children?: unknown } : undefined
}

function setup() {
  const doc = createDomDocument()
  const html = doc.createElement("html")
  Object.assign(doc, {
    documentElement: html,
    createTextNode: (text: string) => ({ nodeType: 3, nodeValue: text, parentNode: null, ownerDocument: doc }),
    createElementNS: (_namespace: string, tag: string) => doc.createElement(tag),
  })
  const storage = new Map<string, string>()
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", Object.assign(doc.defaultView, {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  }))
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = doc.createElement("div")
  doc.body.appendChild(container)
  return { storage, container, html, root: createRoot(container as unknown as HTMLElement) }
}

it.each([
  [() => Promise.resolve(new Response(null, { status: 404 })), "errors:game.statusError"],
  [() => Promise.reject(new Error("offline")), "errors:game.networkError"],
] as const)("shows a practice load error instead of the idle spinner (%#)", async (response, key) => {
  const { root, container } = setup()
  vi.stubGlobal("fetch", vi.fn(response))
  try {
    await flushAct(() => root.render(<PracticePage />))
    const alert = findElement(container, el => el.getAttribute("role") === "alert")
    expect(alert).toBeDefined()
    expect(alert).toHaveProperty("textContent", key)
    expect(findElement(container, el => el.getAttribute("role") === "status")).toBeUndefined()
    for (const label of ["common:offlinePage.retry", "common:home"]) {
      expect(findElement(container, el => el.tagName === "BUTTON" && !!findElement(el, node => buttonProps(node)?.children === label))).toBeDefined()
    }
  } finally {
    await flushAct(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it("loads practice again after an error", async () => {
  const { root, container } = setup()
  vi.stubGlobal("fetch", vi.fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Response.json({ subject: "Quiz", questions: [{ question: "Q", type: "choice", answers: ["A", "B"], time: 20, cooldown: 3 }] })))
  try {
    await flushAct(() => root.render(<PracticePage />))
    const retry = findElement(container, el => el.tagName === "BUTTON" && !!findElement(el, node => buttonProps(node)?.children === "common:offlinePage.retry"))
    expect(retry).toBeDefined()
    await flushAct(() => buttonProps(retry!)!.onClick())
    expect(useSoloStore.getState()).toMatchObject({ phase: "name", mode: "practice", error: null })
  } finally {
    await flushAct(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it("offers a new start when a question was deleted meanwhile", async () => {
  const { root, container, storage } = setup()
  const { status, body } = examples.checkAnswer.errors.find(({ code }) => code === "invalid_question_index")!
  const question = { question: "Q", type: "choice", answers: ["A", "B"], time: 20, cooldown: 3 }
  const quiz = () => Response.json({ subject: "Quiz", questions: [question] })
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(quiz())
    .mockResolvedValueOnce(new Response(body, { status }))
    .mockResolvedValueOnce(quiz()))
  try {
    await flushAct(() => root.render(<PracticePage />))
    await flushAct(() => useSoloStore.getState().startGame())
    await flushAct(async () => void await useSoloStore.getState().submitAnswer(quizId, { answerId: 0 }))
    expect(findElement(container, el => el.getAttribute("role") === "alert")).toHaveProperty("textContent", "errors:game.quizChanged")
    const restart = findElement(container, el => el.tagName === "BUTTON" && !!findElement(el, node => buttonProps(node)?.children === "game:phone.solo.restart"))
    expect(restart).toBeDefined()
    await flushAct(() => buttonProps(restart!)!.onClick())
    expect(useSoloStore.getState()).toMatchObject({ phase: "name", mode: "practice", error: null, answers: [] })
    expect([...storage.keys()]).toEqual([])
  } finally {
    await flushAct(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it("continues the run after leaving the practice page", async () => {
  const { root, container } = setup()
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/solo")
    ? Response.json({ subject: "Quiz", questions: ["Q1", "Q2"].map(question => ({ question, type: "choice", answers: ["A", "B"], time: 20, cooldown: 3 })) })
    : Response.json({ correct: true, points: 40 })))
  let second: ReturnType<typeof createRoot> | undefined
  try {
    await flushAct(() => root.render(<PracticePage />))
    await flushAct(() => {
      useSoloStore.getState().setPlayerName("Alex")
      useSoloStore.getState().startGame()
    })
    await flushAct(async () => void await useSoloStore.getState().submitAnswer(quizId, { answerId: 0 }))
    await flushAct(() => root.unmount())
    expect(useSoloStore.getState().phase).toBe("idle")
    second = createRoot(container as unknown as HTMLElement)
    await flushAct(() => second!.render(<PracticePage />))
    expect(useSoloStore.getState()).toMatchObject({ phase: "result", currentIndex: 0, totalPoints: 40, playerName: "Alex" })
  } finally {
    await flushAct(() => second?.unmount())
    vi.unstubAllGlobals()
  }
})

it("starts anew after the child has ended the practice", async () => {
  const { storage, root, container } = setup()
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("/solo")
    ? Response.json({ subject: "Quiz", questions: ["Q1", "Q2"].map(question => ({ question, type: "choice", answers: ["A", "B"], time: 20, cooldown: 3 })) })
    : Response.json({ correct: true, points: 40 })))
  let second: ReturnType<typeof createRoot> | undefined
  try {
    await flushAct(() => root.render(<PracticePage />))
    await flushAct(() => {
      useSoloStore.getState().setPlayerName("Alex")
      useSoloStore.getState().startGame()
    })
    await flushAct(async () => void await useSoloStore.getState().submitAnswer(quizId, { answerId: 0 }))
    expect(storage.has(`razzoozle_solo_progress:practice:${quizId}`)).toBe(true)
    const end = findElement(container, el => buttonProps(el)?.children === "game:phone.solo.end")
    await flushAct(() => buttonProps(end!)!.onClick())
    expect(navigate).toHaveBeenCalledWith({ to: "/" })
    expect(storage.has(`razzoozle_solo_progress:practice:${quizId}`)).toBe(false)
    await flushAct(() => root.unmount())
    second = createRoot(container as unknown as HTMLElement)
    await flushAct(() => second!.render(<PracticePage />))
    expect(useSoloStore.getState()).toMatchObject({ phase: "name", currentIndex: 0, answers: [], playerName: "" })
  } finally {
    await flushAct(() => second?.unmount())
    vi.unstubAllGlobals()
  }
})

it("labels practice scenes, finishes once per run, saves progress, and can replay", async () => {
  const { storage, root, container, html } = setup()
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    switch (url) {
      case `${quizPath}/solo`:
        return Response.json({
          subject: "Practice quiz",
          questions: [{ question: "Pick A", type: "choice", answers: ["A", "B"], time: 20, cooldown: 3 }],
        })
      case `${quizPath}/check-answer`:
        return Response.json({ correct: true, points: 40 })
      default:
        return Response.json({ leaderboard: [] })
    }
  })
  vi.stubGlobal("fetch", fetchMock)

  const click = (label: string) => flushAct(() => {
    const button = findElement(container, (element) => (
      element.tagName === "BUTTON" && !!findElement(element, el => buttonProps(el)?.children === label)
    ))
    if (!button) throw new Error(`Missing button: ${label}`)
    buttonProps(button)?.onClick()
  })
  const finishedScreen = () => findElement(container, (element) => (
    element.getAttribute("data-testid") === "practice-finished"
  ))
  const scorePosts = () => fetchMock.mock.calls.filter(([url]) => url.endsWith("-score"))
  const practicePost = [
    `${quizPath}/practice-score`,
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        playerName: "Alex",
        score: 40,
        answers: [{ questionIndex: 0, correct: true, answerId: 0 }],
      }),
    }),
  ]
  const progressKey = `razzoozle_solo_progress:practice:${quizId}`

  try {
    await flushAct(() => root.render(<PracticePage />))
    expect(html.getAttribute("data-surface")).toBe("phone")
    expect(html.getAttribute("data-scene")).toBe("start")
    expect(!!findElement(container, el => el.tagName === "SECTION")).toBe(false)
    expect(findElement(container, el => el.tagName === "P")).toHaveProperty("textContent", "game:practice.banner")
    await click("Start")
    expect(html.getAttribute("data-scene")).toBe("question")
    await click("Answer")
    expect(html.getAttribute("data-scene")).toBe("reveal")
    const footer = findElement(container, el => el.tagName === "FOOTER")
    expect(footer && findElement(footer, el => buttonProps(el)?.children === "game:solo.finish")).toBeDefined()
    expect(JSON.parse(storage.get(progressKey) ?? "null")).toMatchObject({
      quizzId: quizId, phase: "result", totalPoints: 40,
    })

    await click("game:solo.finish")
    expect(html.getAttribute("data-scene")).toBe("podium")
    expect(scorePosts()).toEqual([practicePost])
    expect(finishedScreen()).toBeDefined()
    expect(storage.has(progressKey)).toBe(false)

    await click("game:phone.solo.replay")
    expect(html.getAttribute("data-scene")).toBe("start")
    expect(finishedScreen()).toBeUndefined()
    expect(useSoloStore.getState()).toMatchObject({ phase: "name", currentIndex: 0, totalPoints: 0 })
    await click("Start")
    await click("Answer")
    await click("game:solo.finish")

    expect(finishedScreen()).toBeDefined()
    expect(scorePosts()).toEqual([practicePost, practicePost])
  } finally {
    await flushAct(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
