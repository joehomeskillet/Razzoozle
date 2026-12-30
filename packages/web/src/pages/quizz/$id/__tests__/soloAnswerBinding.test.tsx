import type { SoloQuestion } from "@razzoozle/common/types/game"
import SoloAnswers from "@razzoozle/web/features/game/components/states/SoloAnswers"
import { SoloAutoAdvance } from "@razzoozle/web/features/game/components/solo/SoloAutoAdvance"
import { useSoloStore } from "@razzoozle/web/features/game/stores/solo"
import {
  createDomDocument,
  flushAct,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import type { ComponentType } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Route } from "../solo"

// Real store, real answer view, real page. Only the network and the browser
// shell are stubbed.
vi.mock("use-sound", () => ({
  default: () => [vi.fn(), { stop: vi.fn() }],
}))

// Draws on a canvas the DOM shim does not have.
vi.mock("@razzoozle/web/features/game/utils/confetti", () => ({ fireCenterSalvo: vi.fn() }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

let preview = false
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: { component: ComponentType }) => opts,
  useNavigate: () => vi.fn(),
  useParams: () => ({ id: "quiz" }),
  useSearch: () => ({ preview }),
}))

// The DOM shim cannot host Radix's focus and scroll guards. Keep the mobile
// picker and its handlers real, and mount its dialog content inline.
vi.mock("@radix-ui/react-dialog", async () => {
  const { createContext, cloneElement, useContext } = await import("react")
  const CloseContext = createContext<() => void>(() => {})
  return {
    Root: ({ open, onOpenChange, children }: {
      open: boolean
      onOpenChange: (open: boolean) => void
      children: React.ReactNode
    }) => open && (
      <CloseContext.Provider value={() => onOpenChange(false)}>{children}</CloseContext.Provider>
    ),
    Portal: ({ children }: { children: React.ReactNode }) => children,
    Overlay: () => null,
    Content: ({ children, "data-testid": testId }: {
      children: React.ReactNode
      "data-testid": string
    }) => <div role="dialog" data-testid={testId}>{children}</div>,
    Title: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
    Close: ({ children }: { children: React.ReactElement<{ onClick?: () => void }> }) =>
      cloneElement(children, { onClick: useContext(CloseContext) }),
  }
})

const SoloPlayPage = (Route as unknown as { component: ComponentType }).component

const choice = (question: string) =>
  ({ question, type: "choice", time: 20, cooldown: 0, answers: ["Bern", "Basel"] }) as SoloQuestion

const typed = { question: "Hauptstadt", type: "type-answer", time: 5, cooldown: 0 } as SoloQuestion
const wortarten = {
  question: "Wortart bestimmen",
  type: "wortarten",
  time: 5,
  cooldown: 0,
  tokens: ["Baum"],
  posSet: ["noun"],
} as SoloQuestion

let container: DomElement
let root: Root
let storage: Map<string, string>
const fetchMock = vi.fn()

function reactProps(element: DomElement): Record<string, unknown> | undefined {
  const key = Object.keys(element).find((name) => name.startsWith("__reactProps$"))
  return key ? (Reflect.get(element, key) as Record<string, unknown>) : undefined
}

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

function queryTestId(testId: string) {
  return findElement(container, (node) => node.getAttribute("data-testid") === testId)
}

function props(testId: string) {
  const element = queryTestId(testId)
  expect(element, testId).toBeDefined()
  return reactProps(element!)!
}

// The shim has no hit testing, so honour `disabled` like a browser does.
async function click(testId: string) {
  const { disabled, onClick } = props(testId)
  if (disabled) return
  await flushAct(async () => {
    ;(onClick as (() => void) | undefined)?.()
    await Promise.resolve()
  })
}

async function type(testId: string, value: string) {
  await flushAct(() => {
    ;(props(testId).onChange as (event: { target: { value: string } }) => void)({ target: { value } })
  })
}

async function submitForm(testId: string) {
  await flushAct(async () => {
    ;(props(testId).onSubmit as (event: { preventDefault: () => void }) => void)({ preventDefault() {} })
    await Promise.resolve()
  })
}

function sentBodies() {
  return (fetchMock.mock.calls as [string, RequestInit][]).map(
    ([, init]) => JSON.parse(init.body as string) as Record<string, unknown>,
  )
}

async function showQuestion(question: SoloQuestion) {
  useSoloStore.setState({
    quizzId: "quiz",
    submissionId: "run-1",
    phase: "answering",
    currentIndex: 0,
    questions: [question],
    answers: [],
  })
  await flushAct(() => {
    root.render(<SoloAnswers quizzId="quiz" question={question} />)
  })
}

function useMobileViewport(width: number, height: number) {
  Object.assign(window, {
    innerWidth: width,
    innerHeight: height,
    matchMedia: (query: string) => ({
      matches: query === "(max-width: 767px), (max-height: 667px)" &&
        (width <= 767 || height <= 667),
      addEventListener() {},
      removeEventListener() {},
    }),
  })
}

beforeEach(() => {
  // Keep setTimeout real so flushAct can settle. The clock reads Date and setInterval.
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
  fetchMock.mockReset()
  preview = false
  storage = new Map()
  const sessionStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  }
  const document = createDomDocument()
  const createElement = document.createElement.bind(document)
  document.createElement = (tag: string) => {
    const element = createElement(tag)
    if (tag === "select") Object.defineProperty(element, "options", { get: () => element.children })
    return Object.assign(element, {
      querySelector: () => null,
      // Without a layout everything counts as on screen.
      contains: () => true,
      getBoundingClientRect: () => ({
        width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON() {},
      }),
      focus() {},
      insertBefore(child: DomElement, before: unknown) {
        child.parentNode?.removeChild?.(child)
        const index = before == null ? -1 : (element.children as unknown[]).indexOf(before)
        if (index < 0) return element.appendChild(child)
        element.children.splice(index, 0, child)
        return child
      },
    })
  }
  Object.assign(document, {
    elementFromPoint: () => null,
    createElementNS: (_namespace: string, tag: string) => document.createElement(tag),
    createTextNode(text: string) {
      return {
        nodeType: 3,
        nodeName: "#text",
        nodeValue: text,
        data: text,
        parentNode: null as { removeChild?: (child: unknown) => void } | null,
        ownerDocument: document,
        remove() {
          this.parentNode?.removeChild?.(this)
        },
      }
    },
    head: document.createElement("head"),
    documentElement: document.createElement("html"),
  })
  Object.assign(document.defaultView, {
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    // Animation frames never run, so the leaving question stays in its exit.
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    localStorage: { getItem: () => null, setItem: () => {} },
    sessionStorage,
  })
  vi.stubGlobal("document", document)
  vi.stubGlobal("window", document.defaultView)
  // Motion checks for it before it starts a tween (the picked tile's jump).
  vi.stubGlobal("HTMLElement", document.defaultView.HTMLIFrameElement)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
  vi.stubGlobal("fetch", fetchMock)
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(async () => {
  await flushAct(() => root.unmount())
  useSoloStore.getState().reset()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it.each([true, false])("only saves a ranked run (preview = %s)", async (isPreview) => {
  preview = isPreview
  fetchMock.mockResolvedValueOnce(Response.json({
    subject: "Quiz", questions: [{ ...choice("Hauptstadt"), cooldown: 5 }],
  }))
    .mockResolvedValueOnce(Response.json({ correct: true, points: 900 }))
    .mockResolvedValueOnce(Response.json({ leaderboard: [] }))
  const close = vi.fn()
  Object.assign(window, { close })
  const store = useSoloStore.getState
  await flushAct(() => root.render(<SoloPlayPage />))

  expect(store().phase).toBe(preview ? "question" : "name")
  await flushAct(() => {
    if (!preview) {
      store().setPlayerName("Anna")
      store().startGame()
    }
    store().beginAnswering()
  })
  await flushAct(async () => {
    await store().submitAnswer("quiz", { answerId: 0 })
  })
  await flushAct(() => store().nextQuestion())

  expect(store().phase).toBe("finished")
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "/api/quizz/quiz/solo", "/api/quizz/quiz/check-answer",
    ...(preview ? [] : ["/api/quizz/quiz/solo-score"]),
  ])
  const returnLink = findElement(container, (node) => node.tagName.toLowerCase() === "a" &&
    node.getAttribute("href") === "/manager/quizz/quiz")
  expect(Boolean(queryTestId("solo-finished-leaderboard"))).toBe(!preview)
  if (preview) {
    expect(store().playerName).toBe("")
    expect(storage.size).toBe(0)
    expect(returnLink).toBeDefined()
    ;(reactProps(returnLink!)!.onClick as () => void)()
    expect(close).toHaveBeenCalledOnce()
  } else {
    expect(store().scoreSent).toBe(true)
    expect(returnLink).toBeUndefined()
  }
})

it.each(["ranked", "practice"] as const)("restores the %s dropdown order and submitted option", async (mode) => {
  const options = ["Bern", "Basel", "Genf", "Luzern"]
  const question: SoloQuestion = {
    question: "Hauptstadt", type: "fill-blank", time: 20, cooldown: 0,
    segments: ["Die Hauptstadt ist", "."],
    slots: [{ options, correctIndex: 0 }],
  }
  useSoloStore.setState({ mode })
  await showQuestion(question)
  const dropdown = () => queryTestId("solo-slot-select-0")!
  const order = () => (dropdown().children as DomElement[]).slice(1)
    .map((option) => reactProps(option)?.children)
  const before = order()
  expect(before).not.toEqual(options)

  fetchMock.mockResolvedValueOnce(Response.json({ correct: true, points: 900 }))
  await type("solo-slot-select-0", "0")
  await click("solo-slot-submit")
  expect(sentBodies()).toEqual([{ questionIndex: 0, answerText: "[0]" }])

  await flushAct(() => root.render(null))
  const store = useSoloStore.getState
  store().reset({ keepProgress: true })
  await store().loadQuiz("quiz", undefined, mode)
  await flushAct(() => root.render(<SoloAnswers quizzId="quiz" question={store().questions[0]!} />))
  expect(order()).toEqual(before)
  expect(props("solo-slot-select-0")).toMatchObject({ value: 0, disabled: true })
})

it.each(["ranked", "practice"] as const)("expires a %s question at its original deadline after a reload", async (mode) => {
  fetchMock.mockResolvedValueOnce(Response.json({ subject: "Quiz", questions: [typed] }))
    .mockResolvedValueOnce(Response.json({ correct: false, points: 0 }))
  const store = () => useSoloStore.getState()
  await store().loadQuiz("quiz", undefined, mode)
  store().startGame()
  if (mode === "ranked") {
    await flushAct(() => root.render(<SoloAutoAdvance cooldown={0} />))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(store().phase).toBe("answering")
  }
  await flushAct(() => root.render(<SoloAnswers quizzId="quiz" question={typed} />))
  await flushAct(() => root.render(null))
  vi.setSystemTime(Date.now() + 5_100)
  store().reset({ keepProgress: true })
  await store().loadQuiz("quiz", undefined, mode)
  await flushAct(() => root.render(<SoloAnswers quizzId="quiz" question={typed} />))

  expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/quizz/quiz/check-answer")
  expect(store()).toMatchObject({ phase: "result", answers: [{ questionIndex: 0, missed: true }] })
})

describe("Solo retry resends what was submitted", () => {
  it.each([
    ["word-cloud", "word-cloud-input", "word-cloud-form"],
    ["brainstorm", "brainstorm-input", "brainstorm-form"],
  ])("keeps the %s text after a failed check", async (questionType, input, form) => {
    fetchMock
      .mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
      .mockResolvedValueOnce(Response.json({ correct: false, points: 0, poll: true }))
    await showQuestion({ question: "Idee", type: questionType, time: 20, cooldown: 0 } as SoloQuestion)

    await type(input, " Sonne ")
    await submitForm(form)
    expect(String(props(input).value).trim()).toBe("Sonne")
    await click("solo-check-retry")

    expect(sentBodies()).toEqual([
      { questionIndex: 0, answerText: "Sonne" },
      { questionIndex: 0, answerText: "Sonne" },
    ])
    expect(useSoloStore.getState().answers).toMatchObject([{ questionIndex: 0, answerText: "Sonne" }])
  })

  it("sends the submitted word again when the time runs out after a failed check", async () => {
    fetchMock.mockImplementation(async () => new Response("unavailable", { status: 503 }))
    await showQuestion({ question: "Idee", type: "word-cloud", time: 5, cooldown: 0 } as SoloQuestion)

    await type("word-cloud-input", "Sonne")
    await submitForm("word-cloud-form")
    await flushAct(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })

    expect(sentBodies()).toEqual([
      { questionIndex: 0, answerText: "Sonne" },
      { questionIndex: 0, answerText: "Sonne" },
    ])
  })

  it("freezes the entry once the time is up", async () => {
    fetchMock.mockImplementation(async () => new Response("unavailable", { status: 503 }))
    await showQuestion(typed)

    await type("solo-type-answer-input", "Bern")
    await flushAct(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(sentBodies()).toEqual([{ questionIndex: 0, answerText: "Bern" }])
    expect(props("solo-type-answer-input").disabled).toBe(true)
    expect(props("solo-type-answer-submit").disabled).toBe(true)

    // Even an edit that slips through must not reach the server.
    await type("solo-type-answer-input", "Basel")
    await click("solo-type-answer-submit")
    await click("solo-check-retry")

    expect(sentBodies()).toEqual([
      { questionIndex: 0, answerText: "Bern" },
      { questionIndex: 0, answerText: "Bern" },
    ])
  })

  it.each(["", "Basel"])("retries the submitted answer while the draft is %j", async (draft) => {
    fetchMock.mockImplementation(async () => new Response("unavailable", { status: 503 }))
    await showQuestion(typed)

    await type("solo-type-answer-input", "Bern")
    await click("solo-type-answer-submit")
    await type("solo-type-answer-input", draft)
    expect(props("solo-check-retry").disabled).toBe(false)
    await click("solo-check-retry")
    expect(sentBodies().map(({ answerText }) => answerText)).toEqual(["Bern", "Bern"])

    // The draft was never submitted, so the deadline keeps the submitted answer.
    await flushAct(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(sentBodies().map(({ answerText }) => answerText)).toEqual(["Bern", "Bern", "Bern"])
  })

  it("keeps the graded text visible when retry succeeds before the deadline", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
      .mockResolvedValueOnce(Response.json({ correct: true, points: 500 }))
    await showQuestion(typed)

    await type("solo-type-answer-input", "Bern")
    await click("solo-type-answer-submit")
    await type("solo-type-answer-input", "Basel")
    const inputAfterFailure = props("solo-type-answer-input")
    await click("solo-check-retry")

    expect(sentBodies().map(({ answerText }) => answerText)).toEqual(["Bern", "Bern"])
    expect(useSoloStore.getState()).toMatchObject({
      phase: "result",
      answers: [{ answerText: "Bern", correct: true }],
    })
    expect(props("solo-type-answer-input").value).toBe("Bern")
    expect(inputAfterFailure).toMatchObject({ value: "Bern", disabled: true })
  })

  // A failed check at 2.4 s restarts the clock interval, so its ticks fall on
  // 3.4, 4.4 and 5.4 s. At 5.1 s the time is up but no tick has said so yet.
  async function failAt2400ThenPassDeadline(submit: () => Promise<void>) {
    await flushAct(async () => {
      await vi.advanceTimersByTimeAsync(2_400)
    })
    await submit()
    await flushAct(async () => {
      await vi.advanceTimersByTimeAsync(2_700)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  }

  it("ignores typing between the deadline and the next clock tick", async () => {
    fetchMock.mockImplementation(async () => new Response("unavailable", { status: 503 }))
    await showQuestion(typed)
    await failAt2400ThenPassDeadline(async () => {
      await type("solo-type-answer-input", "Basel")
      await click("solo-type-answer-submit")
    })

    await type("solo-type-answer-input", "Bern")
    expect(props("solo-type-answer-input")).toMatchObject({ value: "Basel", disabled: true })
    await click("solo-type-answer-submit")

    expect(sentBodies().map(({ answerText }) => answerText)).toEqual(["Basel", "Basel"])
  })

  it("ignores another tile between the deadline and the next clock tick", async () => {
    fetchMock.mockImplementation(async () => new Response("unavailable", { status: 503 }))
    await showQuestion({ ...choice("Hauptstadt"), time: 5 })
    const tap = (key: number) => flushAct(async () => {
      const tile = findElement(
        queryTestId(`solo-choice-tile-${key}`)!,
        (node) => node.tagName.toLowerCase() === "button",
      )
      ;(reactProps(tile!)!.onClick as () => void)()
      await Promise.resolve()
    })
    await failAt2400ThenPassDeadline(() => tap(1))

    await tap(0)

    expect(sentBodies().map(({ answerId }) => answerId)).toEqual([1, 1])
  })
})

describe.each([[375, 667], [390, 844], [440, 956]])(
  "Solo Wortarten sheet at %i × %i",
  (width, height) => {
    beforeEach(() => useMobileViewport(width, height))

    it.each([200, 503])("closes at the deadline and leaves the action reachable after HTTP %i", async (status) => {
      fetchMock.mockResolvedValueOnce(status === 200
        ? Response.json({ correct: false, points: 0 })
        : new Response("unavailable", { status }))
      storage.set("razzoozle_solo_progress", JSON.stringify({
        quizzId: "quiz",
        mode: "ranked",
        submissionId: "run-1",
        subject: "Deutsch",
        questions: [wortarten, choice("Hauptstadt")],
        currentIndex: 0,
        phase: "answering",
        playerName: "Anna",
        totalPoints: 0,
        streak: 0,
        answers: [],
      }))
      await flushAct(() => root.render(<SoloPlayPage />))
      await click("solo-wortarten-token-0")
      expect(queryTestId("solo-wortarten-sheet")).toBeDefined()

      await flushAct(async () => {
        await vi.advanceTimersByTimeAsync(5_000)
      })

      expect(Boolean(queryTestId("solo-wortarten-sheet"))).toBe(false)
      expect(props("solo-wortarten-token-0").disabled).toBe(true)
      if (status === 503) {
        fetchMock.mockResolvedValueOnce(Response.json({ correct: false, points: 0 }))
        await click("solo-check-retry")
        expect(sentBodies()).toHaveLength(2)
      }
      const next = findElement(
        container,
        (node) => reactProps(node)?.onClick === useSoloStore.getState().nextQuestion,
      )
      expect(next).toBeDefined()
      await flushAct(() => (reactProps(next!)!.onClick as () => void)())
      expect(useSoloStore.getState().currentIndex).toBe(1)
    })

    it("allows closing after the deadline even before the clock tick", async () => {
      fetchMock.mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
      await showQuestion(wortarten)
      const started = Date.now()
      await click("solo-wortarten-token-0")
      const sheet = queryTestId("solo-wortarten-sheet")
      expect(sheet).toBeDefined()
      const close = findElement(sheet!, (node) => node.getAttribute("aria-label") === "common:close")
      expect(close).toBeDefined()
      vi.setSystemTime(started + 5_001)
      await flushAct(() => (reactProps(close!)!.onClick as () => void)())

      expect(Boolean(queryTestId("solo-wortarten-sheet"))).toBe(false)
      expect(fetchMock).not.toHaveBeenCalled()
    })
  },
)

describe("Solo answers stay with their question", () => {
  async function resumeInResult() {
    storage.set("razzoozle_solo_progress", JSON.stringify({
      quizzId: "quiz",
      mode: "ranked",
      submissionId: "run-1",
      subject: "Schweiz",
      questions: [choice("Hauptstadt"), choice("Am Rhein")],
      currentIndex: 0,
      phase: "result",
      playerName: "Anna",
      totalPoints: 500,
      streak: 1,
      answers: [{ questionIndex: 0, correct: true, points: 500, achievements: [], answerId: 0 }],
    }))
    await flushAct(() => {
      root.render(<SoloPlayPage />)
    })
    expect(useSoloStore.getState()).toMatchObject({ phase: "result", currentIndex: 0 })
  }

  function tileButton() {
    const tile = findElement(
      queryTestId("solo-choice-tile-1")!,
      (node) => node.tagName.toLowerCase() === "button",
    )
    expect(tile).toBeDefined()
    return reactProps(tile!)!
  }

  it("locks the restored result", async () => {
    await resumeInResult()

    expect(tileButton().disabled).toBe(true)
    await flushAct(async () => {
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("does not count a click on the leaving question for the next one", async () => {
    fetchMock.mockImplementation(async () => Response.json({ correct: false, points: 0 }))
    await resumeInResult()

    const next = findElement(
      container,
      (node) => node.tagName.toLowerCase() === "button" &&
        reactProps(node)?.onClick === useSoloStore.getState().nextQuestion,
    )
    expect(next).toBeDefined()
    await flushAct(() => {
      ;(reactProps(next!)!.onClick as () => void)()
    })
    expect(useSoloStore.getState()).toMatchObject({ phase: "question", currentIndex: 1 })

    // The old tiles are still on screen during the exit.
    await flushAct(async () => {
      ;(tileButton().onClick as (() => void) | undefined)?.()
      await Promise.resolve()
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(useSoloStore.getState()).toMatchObject({ phase: "question", currentIndex: 1 })
    expect(useSoloStore.getState().answers).toHaveLength(1)
    expect(tileButton().disabled).toBe(true)
  })
})

describe("Solo slider expiry", () => {
  const sliderQuestion = {
    question: "Wie viele?",
    type: "slider",
    min: 0,
    max: 50,
    step: 1,
    time: 5,
    cooldown: 0,
  } as SoloQuestion

  it("counts an untouched slider as unanswered when time expires", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ correct: false, points: 0 }))
    await showQuestion(sliderQuestion)

    await flushAct(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })

    expect(sentBodies()).toEqual([{ questionIndex: 0 }])
  })

  it("submits the chosen value when the slider was moved before time expires", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ correct: true, points: 900 }))
    await showQuestion(sliderQuestion)

    await type("solo-slider-input", "30")
    await flushAct(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })

    expect(sentBodies()).toEqual([{ questionIndex: 0, answerId: 30 }])
  })

  it("still allows confirming the midpoint explicitly without moving the slider", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ correct: true, points: 1000 }))
    await showQuestion(sliderQuestion)

    await click("solo-slider-submit")

    expect(sentBodies()).toEqual([{ questionIndex: 0, answerId: 25 }])
  })
})
