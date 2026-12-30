import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  createDomDocument,
  flushAct,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import type { SoloPhase, SubmitError } from "@razzoozle/web/features/game/stores/solo"
import { getSoloSubmitErrorContent } from "@razzoozle/web/features/game/components/solo/soloSubmitError"

let currentRouteId = "quiz-a"

interface MockSoloStoreState {
  quizzId: string | null
  phase: SoloPhase
  questions: unknown[]
  currentIndex: number
  subject: string
  playerName: string
  totalPoints: number
  leaderboard: unknown[]
  lastResult: null
  lastAchievements: string[]
  answers: unknown[]
  error: string | null
  submitError: SubmitError | null
  submissionId: string | undefined
  isSubmittingScore: boolean
  scoreSent: boolean
  autoAdvance: boolean
  loadQuiz: ReturnType<typeof vi.fn>
  resumePendingScore: ReturnType<typeof vi.fn>
  setPlayerName: ReturnType<typeof vi.fn>
  startGame: ReturnType<typeof vi.fn>
  nextQuestion: ReturnType<typeof vi.fn>
  toggleAutoAdvance: ReturnType<typeof vi.fn>
  finishGame: ReturnType<typeof vi.fn>
  reset: ReturnType<typeof vi.fn>
  discardPendingScore: ReturnType<typeof vi.fn>
}

const mockStore: MockSoloStoreState = {
  quizzId: "quiz-a",
  phase: "finished",
  questions: [],
  currentIndex: 0,
  subject: "Demo Quiz",
  playerName: "Alex",
  totalPoints: 250,
  leaderboard: [],
  lastResult: null,
  lastAchievements: [],
  answers: [],
  error: null,
  submitError: null,
  submissionId: "sub-a",
  isSubmittingScore: false,
  scoreSent: false,
  autoAdvance: false,
  loadQuiz: vi.fn(),
  resumePendingScore: vi.fn(),
  setPlayerName: vi.fn(),
  startGame: vi.fn(),
  nextQuestion: vi.fn(),
  toggleAutoAdvance: vi.fn(),
  finishGame: vi.fn(),
  reset: vi.fn(),
  discardPendingScore: vi.fn(),
}

vi.mock("@razzoozle/web/features/game/stores/solo", async (importOriginal) => ({
  ...await importOriginal<typeof import("@razzoozle/web/features/game/stores/solo")>(),
  useSoloStore: () => mockStore,
}))

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: () => ({ updatePoints: vi.fn() }),
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: { component: React.ComponentType }) => opts,
  useNavigate: () => vi.fn(),
  useParams: () => ({ id: currentRouteId }),
  useSearch: () => ({}),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

vi.mock("@razzoozle/web/features/game/components/solo/SoloFinishedScreen", () => ({
  default: ({ subject, totalPoints, replayDisabled, leaderboardStatus, onReplay }: {
    subject: string
    totalPoints: number
    replayDisabled?: boolean
    leaderboardStatus?: string
    onReplay?: () => void
  }) => (
    <div
      data-testid="finished-screen"
      data-subject={subject}
      data-points={totalPoints}
      data-replay={replayDisabled ? "locked" : "open"}
      data-leaderboard={leaderboardStatus ?? "landed"}
    >
      {onReplay && (
        <button type="button" data-testid="solo-finished-restart" onClick={onReplay}>
          replay
        </button>
      )}
    </div>
  ),
}))

vi.mock("@razzoozle/web/features/game/components/solo/SoloShell", () => ({
  default: ({ phaseKey }: { phaseKey: string }) => <main data-phase-key={phaseKey} />,
}))

vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({
    open,
    title,
    description,
    confirmLabel,
    onConfirm,
    onOpenChange,
    onCloseAutoFocus,
  }: {
    open?: boolean
    title: string
    description: string
    confirmLabel?: string
    onConfirm: () => void
    onOpenChange?: (open: boolean) => void
    onCloseAutoFocus?: (event: Event) => void
  }) => {
    discardCloseFocus = onCloseAutoFocus
    discardConfirm = onConfirm
    return open ? (
      <div role="alertdialog" data-testid="solo-discard-confirm">
        <h2>{title}</h2>
        <p>{description}</p>
        <button type="button" data-testid="solo-discard-cancel" onClick={() => onOpenChange?.(false)}>
          cancel
        </button>
        <button type="button" data-testid="solo-discard-confirm-action" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    ) : null
  },
}))

import {
  Route,
  returnFocusToSoloReplay,
  shouldAutoSubmitSoloScore,
  soloDiscardTargetMatches,
} from "../solo"

let discardCloseFocus: ((event: Event) => void) | undefined
let discardConfirm: (() => void) | undefined

const SoloPlayPage = (Route as unknown as { component: React.ComponentType }).component

beforeEach(() => {
  currentRouteId = "quiz-a"
  mockStore.quizzId = "quiz-a"
  mockStore.phase = "finished"
  mockStore.playerName = "Alex"
  mockStore.totalPoints = 250
  mockStore.submitError = null
  mockStore.submissionId = "sub-a"
  mockStore.isSubmittingScore = false
  mockStore.scoreSent = false
  mockStore.error = null
  mockStore.loadQuiz.mockReset()
  mockStore.resumePendingScore.mockReset()
  mockStore.finishGame.mockReset()
  mockStore.reset.mockReset()
  mockStore.discardPendingScore.mockReset()
  discardCloseFocus = undefined
  discardConfirm = undefined
})

describe("soloDiscardTargetMatches", () => {
  it("accepts only the quiz and submission the dialog was opened for", () => {
    const opened = { quizzId: "quiz-a", submissionId: "sub-a" as string | undefined }
    expect(soloDiscardTargetMatches(opened, opened)).toBe(true)
    expect(
      soloDiscardTargetMatches(opened, { quizzId: "quiz-b", submissionId: "sub-b" }),
    ).toBe(false)
    expect(
      soloDiscardTargetMatches(opened, { quizzId: "quiz-a", submissionId: "sub-b" }),
    ).toBe(false)
    expect(soloDiscardTargetMatches(null, opened)).toBe(false)
  })
})

describe("SoloPlayPage screen changes", () => {
  afterEach(() => {
    mockStore.questions = []
    mockStore.currentIndex = 0
  })

  it("changes the screen from question to answers, but not from answers to result", () => {
    mockStore.questions = [{ question: "A?" }, { question: "B?" }]
    const screen = (phase: SoloPhase, index = 0) => {
      mockStore.phase = phase
      mockStore.currentIndex = index
      return /data-phase-key="([^"]+)"/.exec(renderToStaticMarkup(<SoloPlayPage />))?.[1]
    }

    expect(screen("answering")).toBeDefined()
    expect(screen("answering")).not.toBe(screen("question"))
    // A new key would restart the countdown and the answer music.
    expect(screen("result")).toBe(screen("answering"))
    expect(screen("question", 1)).not.toBe(screen("question"))
    expect(screen("question", 1)).not.toBe(screen("result"))
  })
})

describe("shouldAutoSubmitSoloScore", () => {
  it("submits once per quiz run and allows submitting again after switching quiz id", () => {
    expect(
      shouldAutoSubmitSoloScore({
        phase: "finished",
        quizzId: "quiz-a",
        routeId: "quiz-a",
        alreadyTriggered: false,
      }),
    ).toBe(true)

    expect(
      shouldAutoSubmitSoloScore({
        phase: "finished",
        quizzId: "quiz-a",
        routeId: "quiz-a",
        alreadyTriggered: true,
      }),
    ).toBe(false)

    // After switching route to quiz-b, finishedRef is reset to false and quizzId matches quiz-b.
    expect(
      shouldAutoSubmitSoloScore({
        phase: "finished",
        quizzId: "quiz-b",
        routeId: "quiz-b",
        alreadyTriggered: false,
      }),
    ).toBe(true)
  })

  it("refuses to submit when store quizzId does not match the active route id", () => {
    expect(
      shouldAutoSubmitSoloScore({
        phase: "finished",
        quizzId: "quiz-a",
        routeId: "quiz-b",
        alreadyTriggered: false,
      }),
    ).toBe(false)

    expect(
      shouldAutoSubmitSoloScore({
        phase: "finished",
        quizzId: null,
        routeId: "quiz-b",
        alreadyTriggered: false,
      }),
    ).toBe(false)
  })
})

describe("getSoloSubmitErrorContent & SoloPlayPage error banner", () => {
  it("renders a clear error alert with retry button on network error", () => {
    mockStore.submitError = { kind: "network" }
    const html = renderToStaticMarkup(<SoloPlayPage />)

    expect(html).toContain('data-testid="solo-score-submit-error"')
    expect(html).toContain('role="alert"')
    expect(html).toContain("errors:game.submitNetworkTitle")
    expect(html).toContain("errors:game.submitNetworkMessage")
    expect(html).toContain('data-testid="solo-score-retry"')
    expect(html).toContain("errors:game.submitRetry")
    expect(html).toContain('data-testid="finished-screen"')
  })

  it("locks replay during submission and offers replay alongside retry after a failure", () => {
    const replay = () => /data-replay="(\w+)"/.exec(renderToStaticMarkup(<SoloPlayPage />))?.[1]

    expect(replay()).toBe("open")
    mockStore.isSubmittingScore = true
    expect(replay()).toBe("locked")
    mockStore.isSubmittingScore = false
    mockStore.submitError = { kind: "network" }
    expect(replay()).toBe("open")
    mockStore.submitError = { kind: "rejected", reason: "other", status: 500 }
    expect(replay()).toBe("open")
    expect(renderToStaticMarkup(<SoloPlayPage />)).toContain('data-testid="solo-score-retry"')
    mockStore.submitError = { kind: "rejected", reason: "attemptLimit", status: 403 }
    expect(replay()).toBe("open")
  })

  it("allows retry on 408, 429 and 5xx rejections and blocks it on other 4xx, deadline, or missing status", () => {
    for (const status of [408, 429, 500, 502, 503, 504]) {
      expect(
        getSoloSubmitErrorContent({ kind: "rejected", reason: "other", status }),
      ).toEqual({
        titleKey: "errors:game.submitRejectedTitle",
        messageKey: "errors:game.submitRejectedOther",
        canRetry: true,
      })
    }

    for (const status of [400, 403, 404]) {
      expect(
        getSoloSubmitErrorContent({ kind: "rejected", reason: "other", status }),
      ).toEqual({
        titleKey: "errors:game.submitRejectedTitle",
        messageKey: "errors:game.submitRejectedOther",
        canRetry: false,
      })
    }

    expect(getSoloSubmitErrorContent({ kind: "rejected", reason: "other" })).toEqual({
      titleKey: "errors:game.submitRejectedTitle",
      messageKey: "errors:game.submitRejectedOther",
      canRetry: false,
    })

    mockStore.submitError = { kind: "rejected", reason: "other", status: 429 }
    const html429 = renderToStaticMarkup(<SoloPlayPage />)
    expect(html429).toContain('data-testid="solo-score-retry"')

    mockStore.submitError = { kind: "rejected", reason: "other", status: 404 }
    const html404 = renderToStaticMarkup(<SoloPlayPage />)
    expect(html404).toContain("errors:game.submitRejectedTitle")
    expect(html404).toContain("errors:game.submitRejectedOther")
    expect(html404).not.toContain('data-testid="solo-score-retry"')

    mockStore.submitError = { kind: "rejected", reason: "deadline", status: 403 }
    const htmlDeadline = renderToStaticMarkup(<SoloPlayPage />)

    expect(htmlDeadline).toContain("errors:game.submitRejectedTitle")
    expect(htmlDeadline).toContain("errors:game.submitDeadlinePassed")
    expect(htmlDeadline).not.toContain('data-testid="solo-score-retry"')

    for (const status of [408, 429, 500, 502, 503, 504]) {
      expect(
        getSoloSubmitErrorContent({ kind: "rejected", reason: "deadline", status }),
      ).toMatchObject({ canRetry: true, messageKey: "errors:game.submitRejectedOther" })
    }
  })

  it("renders FinishedScreen without error banner when submitError is null", () => {
    mockStore.submitError = null
    const html = renderToStaticMarkup(<SoloPlayPage />)

    expect(html).not.toContain('data-testid="solo-score-submit-error"')
    expect(html).toContain('data-testid="finished-screen"')
  })
})

describe("SoloPlayPage route switch score submission (mounted)", () => {
  beforeEach(() => {
    const domDocument = Object.assign(createDomDocument(), {
      createElementNS(_ns: string, tag: string) {
        return domDocument.createElement(tag)
      },
      createTextNode(text: string) {
        return {
          nodeType: 3,
          nodeName: "#text",
          nodeValue: text,
          data: text,
          parentNode: null as { removeChild?: (child: unknown) => void } | null,
          ownerDocument: domDocument,
          remove() {
            this.parentNode?.removeChild?.(this)
          },
        }
      },
    })
    vi.stubGlobal("document", domDocument)
    vi.stubGlobal("window", domDocument.defaultView)
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("sends a pending score instead of loading the quiz again", async () => {
    const domDocument = (globalThis as unknown as { document: ReturnType<typeof createDomDocument> })
      .document
    const container = domDocument.createElement("div")
    const root = createRoot(container as unknown as HTMLElement)
    mockStore.resumePendingScore.mockReturnValue(true)

    await flushAct(() => {
      root.render(<SoloPlayPage />)
    })

    expect(mockStore.resumePendingScore).toHaveBeenCalledWith("quiz-a")
    expect(mockStore.loadQuiz).not.toHaveBeenCalled()
    expect(mockStore.finishGame).toHaveBeenCalledExactlyOnceWith("quiz-a")
    await flushAct(() => {
      root.unmount()
    })
  })

  it("keeps the saved run when the player leaves the page", async () => {
    const domDocument = (globalThis as unknown as { document: ReturnType<typeof createDomDocument> })
      .document
    const root = createRoot(domDocument.createElement("div") as unknown as HTMLElement)
    await flushAct(() => root.render(<SoloPlayPage />))
    await flushAct(() => root.unmount())
    expect(mockStore.reset).toHaveBeenCalledExactlyOnceWith({ keepProgress: true })
  })

  it("does not wait for the leaderboard of a score that was sent before", () => {
    mockStore.scoreSent = true
    expect(renderToStaticMarkup(<SoloPlayPage />)).toContain('data-leaderboard="landed"')
  })

  it("loads the quiz again after an error", async () => {
    const domDocument = (globalThis as unknown as { document: ReturnType<typeof createDomDocument> })
      .document
    const container = domDocument.createElement("div")
    const root = createRoot(container as unknown as HTMLElement)
    mockStore.error = "errors:game.networkError"
    await flushAct(() => root.render(<SoloPlayPage />))
    const retry = findElement(container, (node) =>
      node.tagName === "BUTTON" && renderToStaticMarkup(
        <>{reactProps(node as Record<string, unknown>)?.children as React.ReactNode}</>,
      ).includes("common:offlinePage.retry"))
    expect(retry).toBeDefined()
    await flushAct(() => (reactProps(retry as Record<string, unknown>)!.onClick as () => void)())
    expect(mockStore.loadQuiz).toHaveBeenCalledTimes(2)
    expect(mockStore.loadQuiz.mock.calls[0]![1].aborted).toBe(true)
    await flushAct(() => root.unmount())
  })

  it("tells a leaderboard on its way from a failed and from a landed one", async () => {
    type El = ReturnType<ReturnType<typeof createDomDocument>["createElement"]>
    const domDocument = (globalThis as unknown as { document: ReturnType<typeof createDomDocument> })
      .document
    const container = domDocument.createElement("div")
    const root = createRoot(container as unknown as HTMLElement)
    const status = (node: El): string | null =>
      node.getAttribute?.("data-leaderboard") ??
      ((node.children ?? []) as El[]).reduce<string | null>((found, child) => found ?? status(child), null)
    const shown: (string | null)[] = []
    const show = async () => {
      await flushAct(() => root.render(<SoloPlayPage />))
      shown.push(status(container))
    }
    mockStore.resumePendingScore.mockReturnValue(true)
    // The score is not sent before the first paint.
    expect(renderToStaticMarkup(<SoloPlayPage />)).toContain('data-leaderboard="loading"')
    mockStore.isSubmittingScore = true
    await show()
    mockStore.isSubmittingScore = false
    mockStore.submitError = { kind: "network" }
    await show()
    mockStore.submitError = null
    await show()
    expect(shown).toEqual(["loading", "failed", "landed"])
    await flushAct(() => root.unmount())
  })

  it("asks for a new name before it sends a score with a refused one", async () => {
    const domDocument = (globalThis as unknown as { document: ReturnType<typeof createDomDocument> })
      .document
    // The name field takes the focus when it mounts.
    const createElement = domDocument.createElement.bind(domDocument)
    domDocument.createElement = (tag) => Object.assign(createElement(tag), { focus() {} })
    const htmlRoot = domDocument.createElement("html")
    Object.assign(domDocument, { documentElement: htmlRoot })
    const root = createRoot(domDocument.createElement("div") as unknown as HTMLElement)
    mockStore.resumePendingScore.mockReturnValue(true)
    mockStore.playerName = "\u0085".repeat(4)
    const html = renderToStaticMarkup(<SoloPlayPage />)
    expect(html).toContain("game:usernameRequired")
    expect(html).toContain("common:submit")
    expect(html).not.toContain('data-testid="finished-screen"')

    await flushAct(() => {
      root.render(<SoloPlayPage />)
    })
    expect(htmlRoot.getAttribute("data-surface")).toBe("phone")
    expect(htmlRoot.getAttribute("data-scene")).toBe("start")
    expect(mockStore.finishGame).not.toHaveBeenCalled()

    mockStore.playerName = "Anna"
    await flushAct(() => {
      root.render(<SoloPlayPage />)
    })
    expect(htmlRoot.getAttribute("data-scene")).toBe("podium")
    expect(mockStore.finishGame).toHaveBeenCalledExactlyOnceWith("quiz-a")
    await flushAct(() => {
      root.unmount()
    })
  })

  it("resets finishedRef on route id change so finishGame runs once per quiz with the matching id", async () => {
    const domDocument = (globalThis as unknown as { document: ReturnType<typeof createDomDocument> })
      .document
    const container = domDocument.createElement("div")
    domDocument.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)

    // 1. Mount on quiz-a in finished phase -> finishGame("quiz-a") fires once.
    currentRouteId = "quiz-a"
    mockStore.quizzId = "quiz-a"
    mockStore.phase = "finished"

    await flushAct(() => {
      root.render(<SoloPlayPage />)
    })

    expect(mockStore.loadQuiz).toHaveBeenCalledTimes(1)
    const firstSignal = mockStore.loadQuiz.mock.calls[0]?.[1] as AbortSignal
    expect(mockStore.loadQuiz).toHaveBeenNthCalledWith(1, "quiz-a", firstSignal, undefined)
    expect(firstSignal.aborted).toBe(false)
    expect(mockStore.finishGame).toHaveBeenCalledTimes(1)
    expect(mockStore.finishGame).toHaveBeenNthCalledWith(1, "quiz-a")

    // 2. Re-render on quiz-a while still finished -> must not double-submit.
    mockStore.totalPoints = 300
    await flushAct(() => {
      root.render(<SoloPlayPage />)
    })
    expect(mockStore.finishGame).toHaveBeenCalledTimes(1)

    // 3. Switch route to quiz-b while staying mounted (store still briefly holds quiz-a finished).
    currentRouteId = "quiz-b"
    await flushAct(() => {
      root.render(<SoloPlayPage />)
    })

    expect(firstSignal.aborted).toBe(true)
    expect(mockStore.reset).toHaveBeenCalledTimes(1)
    expect(mockStore.loadQuiz).toHaveBeenCalledTimes(2)
    const secondSignal = mockStore.loadQuiz.mock.calls[1]?.[1] as AbortSignal
    expect(mockStore.loadQuiz).toHaveBeenNthCalledWith(2, "quiz-b", secondSignal, undefined)
    expect(secondSignal.aborted).toBe(false)
    // Must not submit quiz-b while store still holds quiz-a's finished state.
    expect(mockStore.finishGame).toHaveBeenCalledTimes(1)

    // 4. quiz-b loads and transitions to finished -> finishGame("quiz-b") fires once.
    mockStore.quizzId = "quiz-b"
    mockStore.phase = "loading"
    await flushAct(() => {
      root.render(<SoloPlayPage />)
    })
    expect(mockStore.finishGame).toHaveBeenCalledTimes(1)

    mockStore.phase = "finished"
    await flushAct(() => {
      root.render(<SoloPlayPage />)
    })

    expect(mockStore.finishGame).toHaveBeenCalledTimes(2)
    expect(mockStore.finishGame).toHaveBeenNthCalledWith(2, "quiz-b")

    // 5. Additional re-render of quiz-b while finished -> must not double-submit.
    await flushAct(() => {
      root.render(<SoloPlayPage />)
    })
    expect(mockStore.finishGame).toHaveBeenCalledTimes(2)

    await flushAct(() => {
      root.unmount()
    })
    expect(secondSignal.aborted).toBe(true)
    expect(mockStore.reset).toHaveBeenCalledTimes(2)
  })
})

function reactProps(element: Record<string, unknown>): Record<string, unknown> | undefined {
  const key = Object.keys(element).find((name) => name.startsWith("__reactProps$"))
  return key ? (element[key] as Record<string, unknown>) : undefined
}

function findElement(
  element: { children?: unknown[]; getAttribute?: (name: string) => string | null; tagName?: string },
  matches: (element: { getAttribute?: (name: string) => string | null; tagName?: string }) => boolean,
): { children?: unknown[] } | undefined {
  if (matches(element)) return element
  for (const child of element.children ?? []) {
    if (!child || typeof child !== "object" || !("tagName" in child)) continue
    const found = findElement(child as { children?: unknown[]; getAttribute?: (name: string) => string | null; tagName?: string }, matches)
    if (found) return found
  }
  return undefined
}

describe("SoloPlayPage replay keeps a sendable score", () => {
  beforeEach(() => {
    const domDocument = Object.assign(createDomDocument(), {
      createElementNS(_ns: string, tag: string) {
        return domDocument.createElement(tag)
      },
      createTextNode(text: string) {
        return {
          nodeType: 3,
          nodeName: "#text",
          nodeValue: text,
          data: text,
          parentNode: null as { removeChild?: (child: unknown) => void } | null,
          ownerDocument: domDocument,
          remove() {
            this.parentNode?.removeChild?.(this)
          },
        }
      },
    })
    vi.stubGlobal("document", domDocument)
    vi.stubGlobal("window", domDocument.defaultView)
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  async function mountFinished() {
    const domDocument = (globalThis as unknown as { document: ReturnType<typeof createDomDocument> }).document
    const container = domDocument.createElement("div")
    const root = createRoot(container as unknown as HTMLElement)
    await flushAct(() => {
      root.render(<SoloPlayPage />)
    })
    return { container, root }
  }

  function clickTestId(container: { children?: unknown[] }, testId: string) {
    const element = findElement(container, (node) => node.getAttribute?.("data-testid") === testId)
    expect(element, testId).toBeDefined()
    const onClick = reactProps(element as Record<string, unknown>)?.onClick as (() => void) | undefined
    onClick?.()
  }

  it.each([
    { kind: "network" } as const,
    { kind: "rejected", reason: "other", status: 408 } as const,
    { kind: "rejected", reason: "other", status: 429 } as const,
    { kind: "rejected", reason: "other", status: 500 } as const,
    { kind: "rejected", reason: "other", status: 503 } as const,
  ])("asks before discarding a retryable submission (%j)", async (submitError) => {
    mockStore.submitError = submitError
    const { container, root } = await mountFinished()
    const loadsBeforeReplay = mockStore.loadQuiz.mock.calls.length

    await flushAct(() => {
      clickTestId(container, "solo-finished-restart")
    })

    expect(mockStore.discardPendingScore).not.toHaveBeenCalled()
    expect(mockStore.reset).not.toHaveBeenCalled()
    expect(mockStore.loadQuiz).toHaveBeenCalledTimes(loadsBeforeReplay)
    expect(findElement(container, (node) => node.getAttribute?.("data-testid") === "solo-discard-confirm")).toBeDefined()

    await flushAct(() => {
      clickTestId(container, "solo-discard-cancel")
    })
    expect(mockStore.discardPendingScore).not.toHaveBeenCalled()
    expect(mockStore.reset).not.toHaveBeenCalled()

    await flushAct(() => {
      clickTestId(container, "solo-finished-restart")
    })
    await flushAct(() => {
      clickTestId(container, "solo-discard-confirm-action")
    })
    expect(mockStore.discardPendingScore).toHaveBeenCalledTimes(1)
    expect(mockStore.reset).toHaveBeenCalledTimes(1)
    expect(mockStore.loadQuiz).toHaveBeenCalledTimes(loadsBeforeReplay + 1)

    await flushAct(() => root.unmount())
  })

  it("discards a final rejection immediately", async () => {
    mockStore.submitError = { kind: "rejected", reason: "attemptLimit", status: 403 }
    const { container, root } = await mountFinished()

    await flushAct(() => {
      clickTestId(container, "solo-finished-restart")
    })

    expect(mockStore.discardPendingScore).toHaveBeenCalledTimes(1)
    expect(mockStore.reset).toHaveBeenCalledTimes(1)
    expect(findElement(container, (node) => node.getAttribute?.("data-testid") === "solo-discard-confirm")).toBeUndefined()

    await flushAct(() => root.unmount())
  })

  it("returns focus to replay after cancel or escape closes the discard dialog", async () => {
    mockStore.submitError = { kind: "network" }
    const { root } = await mountFinished()
    expect(discardCloseFocus).toBe(returnFocusToSoloReplay)

    const focus = vi.fn()
    const doc = (globalThis as { document: { querySelector?: (selector: string) => unknown } }).document
    doc.querySelector = (selector: string) =>
      selector === '[data-testid="solo-finished-restart"]' ? { focus } : null
    const preventDefault = vi.fn()
    const event = { preventDefault } as unknown as Event
    discardCloseFocus?.(event)

    expect(preventDefault).toHaveBeenCalledOnce()
    expect(focus).toHaveBeenCalledOnce()
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
    await flushAct(() => root.unmount())
  })

  it("closes the discard dialog when the route quiz changes and does not drop the new run", async () => {
    mockStore.submissionId = "sub-a"
    mockStore.submitError = { kind: "network" }
    const { container, root } = await mountFinished()

    await flushAct(() => {
      clickTestId(container, "solo-finished-restart")
    })
    expect(
      findElement(container, (node) => node.getAttribute?.("data-testid") === "solo-discard-confirm"),
    ).toBeDefined()

    currentRouteId = "quiz-b"
    mockStore.quizzId = "quiz-b"
    mockStore.submissionId = "sub-b"
    mockStore.submitError = { kind: "rejected", reason: "attemptLimit", status: 403 }
    await flushAct(() => {
      root.render(<SoloPlayPage />)
    })

    const resetsAfterSwitch = mockStore.reset.mock.calls.length
    expect(
      findElement(container, (node) => node.getAttribute?.("data-testid") === "solo-discard-confirm"),
    ).toBeUndefined()
    expect(mockStore.discardPendingScore).not.toHaveBeenCalled()

    await flushAct(() => {
      discardConfirm?.()
    })
    expect(mockStore.discardPendingScore).not.toHaveBeenCalled()
    expect(mockStore.reset).toHaveBeenCalledTimes(resetsAfterSwitch)

    await flushAct(() => root.unmount())
  })

  it("closes the discard dialog when the submission id changes", async () => {
    mockStore.submissionId = "sub-a"
    mockStore.submitError = { kind: "network" }
    const { container, root } = await mountFinished()

    await flushAct(() => {
      clickTestId(container, "solo-finished-restart")
    })

    mockStore.submissionId = "sub-b"
    mockStore.submitError = { kind: "rejected", reason: "attemptLimit", status: 403 }
    await flushAct(() => {
      root.render(<SoloPlayPage />)
    })

    expect(
      findElement(container, (node) => node.getAttribute?.("data-testid") === "solo-discard-confirm"),
    ).toBeUndefined()
    expect(mockStore.discardPendingScore).not.toHaveBeenCalled()
    expect(mockStore.reset).not.toHaveBeenCalled()

    await flushAct(() => {
      discardConfirm?.()
    })
    expect(mockStore.discardPendingScore).not.toHaveBeenCalled()
    expect(mockStore.reset).not.toHaveBeenCalled()

    await flushAct(() => root.unmount())
  })
})
