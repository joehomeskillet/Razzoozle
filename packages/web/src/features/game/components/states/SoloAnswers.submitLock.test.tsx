import type { SoloQuestion } from "@razzoozle/common/types/game"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  createDomDocument,
  flushAct,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import SoloAnswers from "./SoloAnswers"
import englishGame from "@razzoozle/web/locales/en/game.json"
import englishQuizz from "@razzoozle/web/locales/en/quizz.json"

const submitAnswer = vi.hoisted(() => vi.fn())
const stopMusic = vi.hoisted(() => vi.fn())
const pauseRing = vi.fn()
const animateRing = vi.fn((_frames: { strokeDashoffset: number }[], _options: { duration: number }) => ({
  cancel() {},
  pause: pauseRing,
}))
const solo = vi.hoisted(() => ({
  phase: "answering",
  lastResult: null as null | { correct: boolean; correctAnswer?: string },
  mode: "ranked",
}))
const fireCenterSalvo = vi.hoisted(() => vi.fn())

vi.mock("@razzoozle/web/features/game/stores/solo", () => ({
  useSoloStore: () => ({ submitAnswer, answers: [], ...solo }),
}))
vi.mock("@razzoozle/web/features/game/utils/confetti", () => ({ fireCenterSalvo }))

vi.mock("use-sound", () => ({
  default: () => [vi.fn(), { stop: stopMusic }],
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string | { defaultValue?: string }) => {
      const labels: Record<string, string> = {
        "game:reveal.correctAnswer": englishGame.reveal.correctAnswer,
        "quizz:wortarten.pos.Artikel": englishQuizz.wortarten.pos.Artikel,
        "quizz:wortarten.pos.Nomen": englishQuizz.wortarten.pos.Nomen,
      }
      return labels[key] ?? (typeof fallback === "string" ? fallback : fallback?.defaultValue) ?? key
    },
  }),
}))

vi.mock("../answers/imageContain", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../answers/imageContain")>()
  return {
    ...actual,
    useObjectContainBox: () => ({
      content: { x: 0, y: 0, width: 200, height: 100 },
      frame: { width: 200, height: 100 },
      ready: true,
      measure: () => {},
    }),
  }
})

const fillBlank = {
  question: "The sky is blue.",
  type: "fill-blank",
  time: 5,
  cooldown: 0,
  slots: [{ options: ["blue", "green"] }],
  segments: ["The sky is ", "."],
} as SoloQuestion

const dropPin = {
  question: "Pin the city.",
  type: "drop-pin",
  time: 5,
  cooldown: 0,
  media: { url: "/map.png" },
} as SoloQuestion

let container: DomElement
let root: Root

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

beforeEach(() => {
  submitAnswer.mockReset()
  stopMusic.mockReset()
  pauseRing.mockReset()
  animateRing.mockClear()
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
  const document = createDomDocument()
  const createElement = document.createElement.bind(document)
  document.createElement = (tag: string) => {
    const element = createElement(tag)
    if (tag === "select") Object.assign(element, { options: [] })
    // Only the timer ring runs a Web Animation here.
    if (tag === "circle") {
      Object.assign(element, { animate: animateRing })
    }
    Object.assign(element, {
      insertBefore(this: DomElement, child: DomElement, sibling: DomElement) {
        child.parentNode?.removeChild(child)
        child.parentNode = this
        this.children.splice(this.children.indexOf(sibling), 0, child)
      },
      querySelector: () => null,
      // Without a layout everything counts as on screen.
      contains: () => true,
      getBoundingClientRect: () => ({
        width: 0,
        height: 0,
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        x: 0,
        y: 0,
        toJSON() {},
      }),
      focus() {},
    })
    return element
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
    localStorage: { getItem: () => null, setItem: () => {} },
  })
  vi.stubGlobal("document", document)
  vi.stubGlobal("window", document.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
  container = document.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(async () => {
  await flushAct(() => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Object.assign(solo, { phase: "answering", lastResult: null, mode: "ranked", answers: [] })
})

async function lockAnswer(prepare: () => void, submitTestId: string) {
  await flushAct(prepare)
  await flushAct(() => {
    const onClick = reactProps(byTestId(submitTestId))?.onClick as (() => void) | undefined
    onClick?.()
  })
}

it.each([
  ["wortarten", { tokens: ["Heute"], posSet: ["Adverb"], disabledTokens: [0] }, "game:submitAnswer"],
  ["slider", { min: 0, max: 10 }, "game:slider.submit"],
])("does not call a %s answer submitted while the request is still open", async (type, fields, submitLabel) => {
  let fail = (_outcome: string) => {}
  submitAnswer.mockReturnValue(new Promise((resolve) => (fail = resolve)))
  const question = { question: "Q", type, time: 5, cooldown: 0, ...fields } as SoloQuestion
  await flushAct(() => root.render(<SoloAnswers quizzId="quiz" question={question} />))
  const label = () => reactProps(byTestId(`solo-${type}-submit`))?.children
  expect(label()).toBe(submitLabel)

  await lockAnswer(() => {}, `solo-${type}-submit`)
  expect(submitAnswer).toHaveBeenCalledOnce()
  expect(label()).toBe("game:sending")

  // No network: the request fails and the child can send again.
  await flushAct(() => fail("retryable"))
  expect(label()).toBe(submitLabel)
})

it.each([
  ["retryable", "errors:assignments.answerNotSent", true],
  ["failed", "errors:assignments.internal", true],
  ["refused", "errors:assignments.internal", false],
])("sends an assignment answer again after %s", async (outcome, message, frozen) => {
  solo.mode = "assignment"
  submitAnswer.mockResolvedValue(outcome)
  const question = { question: "Q", type: "choice", answers: ["A", "B"], time: 5, cooldown: 0 } as SoloQuestion
  await flushAct(() => root.render(<SoloAnswers quizzId="quiz" question={question} />))
  const tile = (index: number) => reactProps(findElement(byTestId(`solo-choice-tile-${index}`), (el) => el.tagName === "BUTTON")!)!
  await flushAct(() => (tile(0).onClick as () => void)())

  expect(findElement(container, (el) => reactProps(el)?.children === message)).toBeDefined()
  // The server may have stored the first answer. Another one would show a verdict it did not get.
  expect([tile(0).disabled, tile(1).disabled]).toEqual([frozen, frozen])

  await flushAct(() => (reactProps(byTestId("solo-check-retry"))!.onClick as () => void)())
  expect(submitAnswer.mock.calls.map(([, payload]) => payload)).toEqual([{ answerId: 0 }, { answerId: 0 }])
})

it("lets the child correct a text that the server refused", async () => {
  solo.mode = "assignment"
  submitAnswer.mockResolvedValue("refused")
  const question = { question: "Q", type: "type-answer", time: 60, cooldown: 0 } as SoloQuestion
  await flushAct(() => root.render(<SoloAnswers quizzId="quiz" question={question} />))
  const field = () => reactProps(findElement(container, (el) => el.tagName === "INPUT")!)!
  const type = (value: string) => flushAct(() => (field().onChange as (event: object) => void)({ target: { value } }))
  await type("Bern\0")
  await lockAnswer(() => {}, "solo-type-answer-submit")
  expect(field()).toMatchObject({ value: "Bern\0", disabled: false })

  await type("Bern")
  expect(field().value).toBe("Bern")
  await flushAct(() => (reactProps(byTestId("solo-check-retry"))!.onClick as () => void)())
  expect(submitAnswer.mock.calls.map(([, payload]) => payload)).toEqual([{ answerText: "Bern\0" }, { answerText: "Bern" }])
})

it("hands the question in without a refused text once the time is up", async () => {
  solo.mode = "assignment"
  submitAnswer.mockResolvedValue("refused")
  const question = { question: "Q", type: "type-answer", time: 60, cooldown: 0 } as SoloQuestion
  await flushAct(() => root.render(<SoloAnswers quizzId="quiz" question={question} />))
  const field = reactProps(findElement(container, (el) => el.tagName === "INPUT")!)!
  await flushAct(() => (field.onChange as (event: object) => void)({ target: { value: "Bern\0" } }))
  submitAnswer.mockImplementation(async () => {
    vi.setSystemTime(Date.now() + 61_000)
    return "refused"
  })
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })
  await lockAnswer(() => {}, "solo-type-answer-submit")
  await flushAct(() => (reactProps(byTestId("solo-check-retry"))!.onClick as () => void)())
  expect(submitAnswer.mock.calls.map(([, payload]) => payload)).toEqual([{ answerText: "Bern\0" }, { missed: true }])
})

it.each([
  ["choice", { answers: ["A", "B"] }, () => findElement(byTestId("solo-choice-tile-0"), (el) => el.tagName === "BUTTON")!],
  ["type-answer", {}, () => findElement(container, (el) => el.tagName === "INPUT")!],
])("gives no verdict on a %s question that the server does not score", async (type, fields, entry) => {
  const question = { question: "Q", type, time: 5, cooldown: 0, ...fields } as SoloQuestion
  const classes = async (lastResult: object) => {
    Object.assign(solo, { mode: "assignment", phase: "result", lastResult, answers: [{ questionIndex: 0, answerId: 0, answerText: "A" }], currentIndex: 0 })
    await flushAct(() => root.render(<SoloAnswers key={JSON.stringify(lastResult)} quizzId="quiz" question={question} />))
    const all = (element: DomElement): string => [element.getAttribute("class") ?? "", ...element.children.map((child) =>
      child && typeof child === "object" && "tagName" in child ? all(child as DomElement) : "")].join(" ")
    return all(entry().parentNode as unknown as DomElement)
  }
  expect(await classes({ correct: false, points: 0 })).toContain("state-wrong")
  expect(await classes({ correct: false, points: 0, poll: true })).not.toContain("state-wrong")
})

it("clears the confetti when the next question comes", async () => {
  const show = () => root.render(<SoloAnswers quizzId="quiz" question={fillBlank} />)
  await flushAct(show)
  Object.assign(solo, { phase: "result", lastResult: { correct: true } })
  await flushAct(show)
  const signal = fireCenterSalvo.mock.lastCall?.[2] as AbortSignal
  expect(signal.aborted).toBe(false)

  await flushAct(() => root.render(null))
  expect(fireCenterSalvo).toHaveBeenCalledOnce()
  expect(signal.aborted).toBe(true)
})

it("shows the solution after a wrong solo answer, but not in an assignment", async () => {
  const solution = async (state: Partial<typeof solo>) => {
    Object.assign(solo, { phase: "result", mode: "ranked" }, state)
    await flushAct(() => root.render(<SoloAnswers quizzId="quiz" question={fillBlank} />))
    return findElement(container, (node) => node.getAttribute("data-testid") === "solo-solution")
  }
  const wrong = { correct: false, correctAnswer: "blue" }

  expect(await solution({ lastResult: wrong })).toBeDefined()
  expect(await solution({ lastResult: wrong, mode: "assignment" })).toBeUndefined()
  expect(await solution({ lastResult: { correct: false } })).toBeUndefined()
  expect(await solution({ lastResult: { correct: true } })).toBeUndefined()
})

it("marks the right zones after a missed pin, but not in an assignment", async () => {
  const zones = async (state: object) => {
    Object.assign(solo, { phase: "result", mode: "ranked" }, state)
    await flushAct(() => root.render(<SoloAnswers quizzId="quiz" question={dropPin} />))
    return findElement(container, (node) => node.getAttribute("data-testid") === "hotspot-zone-0")
  }
  const missed = { correct: false, dropPin: { imageUrl: "/map.png", hotspots: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }] } }

  expect(await zones({ lastResult: { correct: false } })).toBeUndefined()
  expect(await zones({ lastResult: missed })).toBeDefined()
  expect(await zones({ lastResult: missed, mode: "assignment" })).toBeUndefined()
})

it.each([
  ["fill-blank", fillBlank, { answerText: "[null]", missed: true }],
  ["drop-pin", dropPin, { answerText: "null", missed: true }],
  ["slider", { question: "Q", type: "slider", min: 0, max: 10, time: 5, cooldown: 0 }, { missed: true }],
  ["choice", { question: "Q", type: "choice", answers: ["A", "B"], time: 5, cooldown: 0 }, { missed: true }],
  ["type-answer", { question: "Q", type: "type-answer", time: 5, cooldown: 0 }, { answerText: "", missed: true }],
])("marks a %s question without an entry as missed when the time is up", async (_type, question, payload) => {
  const start = Date.now()
  const clock = vi.spyOn(Date, "now").mockReturnValue(start)
  try {
    await flushAct(() => root.render(<SoloAnswers quizzId="quiz" question={question as SoloQuestion} />))
    clock.mockReturnValue(start + 5_001)
    await flushAct(async () => {
      await vi.advanceTimersByTimeAsync(1_000)
    })
    expect(submitAnswer).toHaveBeenCalledExactlyOnceWith("quiz", payload, expect.anything())
  } finally {
    clock.mockRestore()
  }
})

it("translates the revealed word classes and keeps a custom label", async () => {
  const question: SoloQuestion = {
    question: "Identify the word classes",
    type: "wortarten",
    time: 5,
    cooldown: 0,
    answers: [],
    tokens: ["Der", "Hund", "bellt"],
    posSet: ["Artikel", "Nomen", "Eigene Kategorie"],
  }
  Object.assign(solo, {
    phase: "result",
    lastResult: { correct: false, correctAnswer: "Artikel, Nomen, Eigene Kategorie" },
  })

  await flushAct(() => root.render(<SoloAnswers quizzId="quiz" question={question} />))

  const reveal = byTestId("solo-solution")
  expect(findElement(reveal, (node) => reactProps(node)?.children === "Correct answer")).toBeDefined()
  expect(findElement(reveal, (node) => reactProps(node)?.children === "Article, Noun, Eigene Kategorie")).toBeDefined()
})

describe("SoloAnswers locks drop-pin and slot answers", () => {
  it("stops the timer, the music and a second slot submit", async () => {
    await flushAct(() => {
      root.render(<SoloAnswers quizzId="quiz" question={fillBlank} />)
    })
    expect(pauseRing).not.toHaveBeenCalled()
    await lockAnswer(() => {
      const onChange = reactProps(byTestId("solo-slot-select-0"))?.onChange as
        | ((event: { target: { value: string } }) => void)
        | undefined
      onChange?.({ target: { value: "0" } })
    }, "solo-slot-submit")

    expect(submitAnswer).toHaveBeenCalledTimes(1)
    expect(reactProps(byTestId("solo-slot-submit"))?.disabled).toBe(true)
    expect(stopMusic).toHaveBeenCalled()
    expect(pauseRing).toHaveBeenCalled()

    await flushAct(() => {
      const onClick = reactProps(byTestId("solo-slot-submit"))?.onClick as (() => void) | undefined
      onClick?.()
    })
    await flushAct(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })

    expect(submitAnswer).toHaveBeenCalledTimes(1)
  })

  it("runs the ring on from the deadline after a failed submit between two ticks", async () => {
    const start = Date.now()
    const clock = vi.spyOn(Date, "now").mockReturnValue(start)
    let fail: (outcome: "retryable") => void = () => {}
    submitAnswer.mockReturnValue(new Promise((resolve) => (fail = resolve)))
    try {
      await flushAct(() => root.render(<SoloAnswers quizzId="quiz" question={dropPin} />))
      expect(animateRing.mock.lastCall?.[1].duration).toBe(5000)

      clock.mockReturnValue(start + 300)
      await lockAnswer(() => {
        const onClick = reactProps(byTestId("solo-hotspot-moveUp"))?.onClick as (() => void) | undefined
        onClick?.()
      }, "solo-hotspot-submit")
      expect(pauseRing).toHaveBeenCalled()

      // Still the same displayed second.
      clock.mockReturnValue(start + 700)
      await flushAct(async () => fail("retryable"))
      expect(animateRing).toHaveBeenCalledTimes(2)
      const [frames, options] = animateRing.mock.lastCall!
      expect(options.duration).toBe(4300)
      expect(frames[0].strokeDashoffset / frames[1].strokeDashoffset).toBeCloseTo(0.14)
    } finally {
      clock.mockRestore()
    }
  })

  it("stops the timer, the music and a second pin submit", async () => {
    await flushAct(() => {
      root.render(<SoloAnswers quizzId="quiz" question={dropPin} />)
    })
    await lockAnswer(() => {
      const onClick = reactProps(byTestId("solo-hotspot-moveUp"))?.onClick as (() => void) | undefined
      onClick?.()
    }, "solo-hotspot-submit")

    expect(submitAnswer).toHaveBeenCalledTimes(1)
    expect(reactProps(byTestId("solo-hotspot-submit"))?.disabled).toBe(true)
    expect(stopMusic).toHaveBeenCalled()

    await flushAct(() => {
      const onClick = reactProps(byTestId("solo-hotspot-submit"))?.onClick as (() => void) | undefined
      onClick?.()
    })
    await flushAct(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })

    expect(submitAnswer).toHaveBeenCalledTimes(1)
  })
})
