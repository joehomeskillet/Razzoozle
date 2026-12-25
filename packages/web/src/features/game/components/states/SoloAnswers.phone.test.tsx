import type { SoloQuestion } from "@razzoozle/common/types/game"
import type { ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  createDomDocument,
  flushAct,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import SoloAnswers from "./SoloAnswers"

const submitAnswer = vi.hoisted(() => vi.fn())
const target = vi.hoisted(() => ({ submissionId: "run-1", questionIndex: 2 }))
const renders = vi.hoisted(() => ({ question: 0, tiles: 0 }))

vi.mock("@razzoozle/web/features/game/stores/solo", () => ({
  useSoloStore: () => ({
    submitAnswer,
    answers: [],
    lastResult: null,
    phase: "answering",
    ...target,
    currentIndex: target.questionIndex,
  }),
}))

vi.mock("use-sound", () => ({
  default: () => [vi.fn(), { stop: vi.fn() }],
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

vi.mock("@razzoozle/web/features/game/components/stage/QuestionStage", async () => {
  const actual = await vi.importActual<
    typeof import("@razzoozle/web/features/game/components/stage/QuestionStage")
  >("@razzoozle/web/features/game/components/stage/QuestionStage")
  return {
    ...actual,
    QuestionStage: (props: ComponentProps<typeof actual.QuestionStage>) => {
      renders.question += 1
      return actual.QuestionStage(props)
    },
  }
})

vi.mock("@razzoozle/web/features/game/components/answers/ChoiceGrid", async () => {
  const actual = await vi.importActual<
    typeof import("@razzoozle/web/features/game/components/answers/ChoiceGrid")
  >("@razzoozle/web/features/game/components/answers/ChoiceGrid")
  return {
    default: (props: ComponentProps<typeof actual.default>) => {
      renders.tiles += 1
      return actual.default(props)
    },
  }
})

const choice = {
  question: "Hauptstadt der Schweiz",
  type: "choice",
  time: 20,
  cooldown: 0,
  answers: ["Bern", "Basel"],
} as SoloQuestion

const typed = {
  question: "Hauptstadt",
  type: "type-answer",
  time: 30,
  cooldown: 0,
} as SoloQuestion

let container: DomElement
let root: Root
let visibilityListeners: Array<() => void>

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

function byTestId(testId: string): DomElement {
  const element = findElement(container, (node) => node.getAttribute("data-testid") === testId)
  expect(element, testId).toBeDefined()
  return element!
}

function textOf(element: DomElement): string {
  const value = Reflect.get(element, "textContent")
  return typeof value === "string" ? value : ""
}

beforeEach(() => {
  submitAnswer.mockReset()
  renders.question = 0
  renders.tiles = 0
  visibilityListeners = []
  // Keep setTimeout real so flushAct can settle. The clock reads Date and setInterval.
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
  const document = createDomDocument()
  document.addEventListener = ((type: string, listener: () => void) => {
    if (type === "visibilitychange") visibilityListeners.push(listener)
  }) as typeof document.addEventListener
  document.removeEventListener = ((type: string, listener: () => void) => {
    if (type !== "visibilitychange") return
    visibilityListeners = visibilityListeners.filter((entry) => entry !== listener)
  }) as typeof document.removeEventListener
  const createElement = document.createElement.bind(document)
  document.createElement = (tag: string) => {
    const element = createElement(tag)
    const children = element.children as Array<{ textContent?: string; parentNode?: { removeChild?: (child: unknown) => void } | null }>
    let ownText = ""
    Object.defineProperty(element, "textContent", {
      configurable: true,
      get() {
        return children.length ? children.map((child) => child.textContent ?? "").join("") : ownText
      },
      set(value: string) {
        ownText = String(value)
        children.splice(0, children.length)
      },
    })
    Object.assign(element, {
      querySelector: () => null,
      getBoundingClientRect: () => ({
        width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON() {},
      }),
      focus() {},
      insertBefore(child: { parentNode?: { removeChild?: (node: unknown) => void } | null }, before: unknown) {
        child.parentNode?.removeChild?.(child)
        const index = before == null ? -1 : (element.children as unknown[]).indexOf(before)
        if (index < 0) element.appendChild(child)
        else element.children.splice(index, 0, child)
        return child
      },
    })
    return element
  }
  Object.assign(document, {
    createElementNS: (_namespace: string, tag: string) => document.createElement(tag),
    createTextNode(text: string) {
      return { nodeType: 3, nodeName: "#text", textContent: text, data: text, parentNode: null }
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
    // A real rAF loop plus fake timers never lets the clock advance.
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    localStorage: { getItem: () => null, setItem: () => {} },
  })
  vi.stubGlobal("document", document)
  vi.stubGlobal("window", document.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(async () => {
  await flushAct(() => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("SoloAnswers clock", () => {
  it("ticks the clock without redrawing the question or the tiles", async () => {
    await flushAct(() => {
      root.render(<SoloAnswers quizzId="quiz" question={choice} />)
    })
    const questionRenders = renders.question
    const tileRenders = renders.tiles
    expect(questionRenders).toBeGreaterThan(0)
    expect(tileRenders).toBeGreaterThan(0)
    expect(textOf(container)).toContain("20")

    await flushAct(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })

    expect(renders.question).toBe(questionRenders)
    expect(renders.tiles).toBe(tileRenders)
    expect(textOf(container)).toContain("17")
    expect(textOf(container)).not.toContain("20")
  })

  it("catches the clock up when the screen becomes visible", async () => {
    await flushAct(() => {
      root.render(<SoloAnswers quizzId="quiz" question={choice} />)
    })
    const started = Date.now()
    await flushAct(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(textOf(container)).toContain("19")

    vi.setSystemTime(started + 9000)
    const document = container.ownerDocument
    document.visibilityState = "visible"
    await flushAct(() => {
      for (const listener of visibilityListeners) listener()
    })

    expect(textOf(container)).toContain("11")
    expect(renders.question).toBeGreaterThan(0)
  })
})

describe("SoloAnswers check-answer retry", () => {
  it("keeps the typed entry and offers another try", async () => {
    submitAnswer.mockResolvedValue("retryable")
    await flushAct(() => {
      root.render(<SoloAnswers quizzId="quiz" question={typed} />)
    })
    await flushAct(() => {
      const onChange = reactProps(byTestId("solo-type-answer-input"))?.onChange as
        | ((event: { target: { value: string } }) => void)
        | undefined
      onChange?.({ target: { value: "Bern" } })
    })
    await flushAct(() => {
      const onClick = reactProps(byTestId("solo-type-answer-submit"))?.onClick as (() => void) | undefined
      onClick?.()
    })
    await flushAct(async () => {
      await Promise.resolve()
    })

    expect(submitAnswer).toHaveBeenCalledWith("quiz", { answerText: "Bern" }, target)
    expect(reactProps(byTestId("solo-type-answer-input"))?.value).toBe("Bern")
    expect(reactProps(byTestId("solo-type-answer-input"))?.disabled).toBe(true)
    expect(textOf(byTestId("solo-check-retry"))).toContain("errors:game.checkAnswerRetry")

    await flushAct(() => {
      const onClick = reactProps(byTestId("solo-check-retry"))?.onClick as (() => void) | undefined
      onClick?.()
    })
    expect(submitAnswer).toHaveBeenCalledTimes(2)
    expect(submitAnswer).toHaveBeenLastCalledWith("quiz", { answerText: "Bern" }, target)
  })
})
