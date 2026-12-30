import { EVENTS } from "@razzoozle/common/constants"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import type { QuizzMeta } from "@razzoozle/common/types/game"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { renderToStaticMarkup } from "react-dom/server"
import * as React from "react"
import toast from "react-hot-toast"
import { describe, expect, it, vi } from "vitest"

import errorsDe from "@razzoozle/web/locales/de/errors.json"
import joinDe from "@razzoozle/web/locales/de/join.json"
import ConfigSelectQuizz, {
  EndScreenModeField,
  ExperienceModeField,
  getPlayActionDisabledReasons,
} from "./ConfigSelectQuizz"
import { mount, resetHarness } from "./testHarness"

vi.mock("@razzoozle/web/experiences/shared/test-utils/dom-shim", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@razzoozle/web/experiences/shared/test-utils/dom-shim")>()
  return {
    ...actual,
    createDomDocument: () => {
      const document = actual.createDomDocument()
      const createElement = document.createElement
      return Object.assign(document, {
        createElementNS: (_namespace: string, tag: string) => createElement(tag),
        createElement: (tag: string) => {
          const element = createElement(tag)
          return tag === "select"
            ? Object.assign(element, { options: element.children })
            : element
        },
      })
    },
  }
})

// Node-env SSR render (no jsdom — see vitest.config.ts). Same convention as
// ParticipantCapSetting.test.tsx: i18next mocked to return the raw key (or
// `defaultValue` when given). Server errors and search feedback use German texts.
vi.mock("react-i18next", async () => {
  const { createInstance } = await import("i18next")
  const { default: errors } = await import("@razzoozle/web/locales/de/errors.json")
  const { default: join } = await import("@razzoozle/web/locales/de/join.json")
  const { default: manager } = await import("@razzoozle/web/locales/de/manager.json")
  const i18n = createInstance()
  await i18n.init({ lng: "de", ns: ["errors", "manager", "join"], fallbackNS: "join", resources: { de: { errors, manager, join } } })
  return {
    useTranslation: () => ({
      t: (key: string, options?: { count?: number; defaultValue?: string }) =>
        key.startsWith("errors:") || key.startsWith("manager:quizz.noResults") ||
        key === "manager:selectQuizz.meta.questions"
          ? i18n.t(key, options)
          : (options?.defaultValue ?? key),
    }),
  }
})

// Render the compact footer inline so SSR can verify its accessibility contract.
vi.mock("motion/react", () => ({
  useReducedMotion: () => false,
  motion: {
    div: ({
      children,
      className,
    }: {
      children: React.ReactNode
      className?: string
    }) => <div className={className}>{children}</div>,
  },
}))

vi.mock("react-hot-toast", () => ({
  default: { error: vi.fn(), success: vi.fn() },
}))

let lastDialogContentProps: Record<string, unknown> | null = null

const DialogMockContext = React.createContext<{
  open?: boolean
  onOpenChange?: (open: boolean) => void
} | null>(null)

vi.mock("@radix-ui/react-dialog", () => {
  const Root = ({
    open,
    onOpenChange,
    children,
  }: {
    open?: boolean
    onOpenChange?: (open: boolean) => void
    children: React.ReactNode
  }) => (
    <DialogMockContext.Provider value={{ open, onOpenChange }}>
      {children}
    </DialogMockContext.Provider>
  )
  const Portal = ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  )
  const Overlay = ({
    className,
    children,
    ...props
  }: {
    className?: string
    children?: React.ReactNode
    [key: string]: unknown
  }) => (
    <div className={className} {...props}>
      {children}
    </div>
  )
  const Content = ({
    children,
    className,
    onKeyDown,
    ...props
  }: {
    children: React.ReactNode
    className?: string
    onKeyDown?: (event: { key?: string; stopPropagation?: () => void }) => void
    [key: string]: unknown
  }) => {
    const ctx = React.useContext(DialogMockContext)
    // Track the Spieloptionen panel only — the discard-changes DialogPanel
    // (mgr-1) also mounts a Content and would otherwise steal this slot.
    if (
      props.id === "play-options-panel" ||
      props["data-testid"] === "play-options-panel"
    ) {
      lastDialogContentProps = props
    }
    return (
      <div
        className={className}
        data-state={ctx?.open ? "open" : "closed"}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (event.key === "Escape" && ctx?.open) {
            event.stopPropagation?.()
            ctx.onOpenChange?.(false)
          }
        }}
        {...props}
      >
        {children}
      </div>
    )
  }
  const Title = ({
    children,
    ...props
  }: {
    children: React.ReactNode
    [key: string]: unknown
  }) => <h2 {...props}>{children}</h2>
  const Close = ({
    asChild,
    children,
    ...props
  }: {
    asChild?: boolean
    children: React.ReactNode
    [key: string]: unknown
  }) => {
    const ctx = React.useContext(DialogMockContext)
    if (asChild && React.isValidElement(children)) {
      const childProps = children.props as {
        onClick?: (event: unknown) => void
      }
      return React.cloneElement(
        children as React.ReactElement,
        {
          ...props,
          onClick: (event: unknown) => {
            childProps.onClick?.(event)
            ctx?.onOpenChange?.(false)
          },
        } as React.ComponentProps<"button">,
      )
    }

    return (
      <button
        {...props}
        onClick={() => {
          ctx?.onOpenChange?.(false)
        }}
      >
        {children}
      </button>
    )
  }

  return {
    Root,
    Portal,
    Overlay,
    Content,
    Title,
    Close,
  }
})

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
}))

const mockedEmit = vi.fn()
const socketListeners = new Map<string, (...payload: unknown[]) => void>()
let setConnected: (isConnected: boolean) => void
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => {
    const [isConnected, setIsConnected] = React.useState(true)
    setConnected = setIsConnected
    return { socket: { emit: mockedEmit }, isConnected }
  },
  useEvent: (event: string, listener: (payload: unknown) => void) => {
    socketListeners.set(event, listener)
  },
}))

const currentUseConfig = vi.fn()
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => currentUseConfig(),
}))

vi.mock(
  "@razzoozle/web/features/manager/components/configurations/klassen/useClassManager",
  () => ({
    useClassManager: () => ({
      classes: [{ id: 7, name: "Klasse 7a", active: true }],
    }),
  }),
)

vi.mock(
  "@razzoozle/web/features/manager/contexts/action-footer-host-context",
  () => ({
    useActionFooterHostOptional: () => ({
      target: {} as HTMLElement,
      register: vi.fn(() => () => undefined),
      registrationCount: 1,
      setTarget: vi.fn(),
      variant: "compact",
    }),
  }),
)

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom")
  return {
    ...actual,
    createPortal: (children: React.ReactNode) => children,
  }
})

const QUIZZ: QuizzMeta = {
  id: "q-1",
  subject: "Geography Bee",
  questionCount: 12,
}

const fullConfig: ManagerConfig = {
  quizz: [QUIZZ],
  results: [],
  submissions: [],
  scoringMode: "speed",
  teamMode: true,
  klassenEnabled: true,
  endScreenModes: "full,top3,private",
  experienceModesEnabled: "classic,pyramidclimb,deepseaescape,flowerbattle",
}

const renderPlay = (config: ManagerConfig = fullConfig) => {
  mockedEmit.mockClear()
  currentUseConfig.mockReset()
  currentUseConfig.mockReturnValue(config)
  lastDialogContentProps = null
  return renderToStaticMarkup(<ConfigSelectQuizz />)
}

const findElement = (
  node: DomElement,
  matches: (element: DomElement) => boolean,
): DomElement | undefined => {
  if (matches(node)) return node
  for (const child of node.children) {
    const match = (child as DomElement).nodeType === 1
      ? findElement(child as DomElement, matches)
      : undefined
    if (match) return match
  }
}

const reactProps = (element: DomElement) => {
  const key = Object.keys(element).find((name) => name.startsWith("__reactProps$"))
  return key && Reflect.get(element, key)
}

const clickOn = async (container: DomElement, id: string) => {
  const button = findElement(container, (node) => node.getAttribute("data-testid") === id)
  const props = button && reactProps(button)
  if (!props?.onClick) throw new Error(`No click handler for ${id}`)
  if (props.disabled || props["aria-disabled"]) throw new Error(`${id} is disabled`)
  await React.act(async () => props.onClick({}))
}

it("offers assignment creation only with class management and preserves the footer order", () => {
  const assignment = 'data-testid="play-assignment-btn"'
  expect(renderPlay({ ...fullConfig, klassenEnabled: false })).not.toContain(assignment)
  const html = renderPlay()
  const actions = ["play-copy-btn", "play-copy-study-btn", "play-assignment-btn", "play-options-btn", "quizz-start-btn"]
  expect([...html.matchAll(/data-testid="(play-copy-btn|play-copy-study-btn|play-assignment-btn|play-options-btn|quizz-start-btn)"/g)].map(([, id]) => id)).toEqual(actions)
  expect(/<button[^>]+data-testid="play-assignment-btn"[^>]*>/.exec(html)?.[0]).toContain('aria-disabled="true"')
  expect(renderPlay({ ...fullConfig, quizz: [] })).toContain(assignment)
})

it("shows the search hint and clears the selection when no quiz matches", async () => {
  currentUseConfig.mockReturnValue(fullConfig)
  const container = await mount(<ConfigSelectQuizz />)
  const search = findElement(container, (node) => node.getAttribute("id") === "play-quizz-search")
  const start = () => findElement(container, (node) => node.getAttribute("data-testid") === "quizz-start-btn")
  const hasText = (value: string) =>
    findElement(container, (node) => Reflect.get(node, "textContent") === value)

  try {
    if (!search) throw new Error("Missing quiz search input")
    const typeSearch = (value: string) =>
      React.act(async () => reactProps(search).onChange({ target: { value } }))

    await clickOn(container, "quizz-row-q-1")
    expect(start()?.getAttribute("aria-disabled")).not.toBe("true")

    await typeSearch("astronomy")
    expect(hasText("Keine Treffer")).toBeDefined()
    expect(hasText("Passe deinen Suchbegriff an.")).toBeDefined()
    expect(start()?.getAttribute("aria-disabled")).toBe("true")

    await typeSearch("")
    expect(hasText("Keine Treffer")).toBeUndefined()
    expect(hasText(QUIZZ.subject)).toBeDefined()
    expect(start()?.getAttribute("aria-disabled")).toBe("true")
  } finally {
    await resetHarness()
  }
})

it("clears a selected quiz when search only shows a different quiz", async () => {
  currentUseConfig.mockReturnValue({
    ...fullConfig,
    quizz: [{ ...QUIZZ, id: "q-2", subject: "Astronomy Bee" }, QUIZZ],
  })
  const container = await mount(<ConfigSelectQuizz />)
  const search = findElement(container, (node) => node.getAttribute("id") === "play-quizz-search")
  const start = () => findElement(container, (node) => node.getAttribute("data-testid") === "quizz-start-btn")
  const row = (id: string) => findElement(container, (node) => node.getAttribute("data-testid") === `quizz-row-${id}`)

  try {
    if (!search) throw new Error("Missing quiz search input")
    const typeSearch = (value: string) =>
      React.act(async () => reactProps(search).onChange({ target: { value } }))

    await clickOn(container, "quizz-row-q-1")
    await typeSearch("astronomy")
    expect(row("q-1")).toBeUndefined()
    expect(row("q-2")).toBeDefined()
    expect(start()?.getAttribute("aria-disabled")).toBe("true")

    await typeSearch("")
    expect(start()?.getAttribute("aria-disabled")).toBe("true")
    await clickOn(container, "quizz-row-q-2")
    expect(start()?.getAttribute("aria-disabled")).not.toBe("true")
  } finally {
    await resetHarness()
  }
})

it("copies separate solo and study links and tells teachers when study is blocked", async () => {
  currentUseConfig.mockReturnValue(fullConfig)
  const container = await mount(<ConfigSelectQuizz />)
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal("navigator", { clipboard: { writeText } })
  Object.assign(window, { location: { origin: "https://quiz.test" } })
  try {
    await clickOn(container, "quizz-row-q-1")
    const study = findElement(container, (node) => node.getAttribute("data-testid") === "play-copy-study-btn")
    expect(study?.getAttribute("aria-label")).toBe("manager:selectQuizz.copyStudyLink")
    const hint = findElement(container, (node) => Reflect.get(node, "textContent") === "manager:selectQuizz.studyLinkHint")
    expect(hint).toBeUndefined()
    await clickOn(container, "play-copy-btn")
    expect(toast.success).toHaveBeenLastCalledWith("common:copied")
    await clickOn(container, "play-copy-study-btn")
    expect(writeText.mock.calls).toEqual([
      ["https://quiz.test/quizz/q-1/solo"],
      ["https://quiz.test/quizz/q-1/study"],
    ])
    // Two lines, not one run-on sentence.
    const lines = renderToStaticMarkup(vi.mocked(toast.success).mock.lastCall![0] as React.ReactElement)
      .split(/<[^>]+>/).filter(Boolean)
    expect(lines).toEqual(["common:copied", "manager:selectQuizz.studyLinkHint"])
  } finally {
    await resetHarness()
  }
})

it("sends the only allowed end screen when opening the lobby", async () => {
  currentUseConfig.mockReturnValue({
    quizz: [QUIZZ],
    results: [],
    submissions: [],
    endScreenModes: "private",
  } satisfies ManagerConfig)
  mockedEmit.mockClear()
  const container = await mount(<ConfigSelectQuizz />)

  try {
    await clickOn(container, "quizz-row-q-1")
    await clickOn(container, "quizz-start-btn")
    expect(mockedEmit).toHaveBeenCalledWith(EVENTS.GAME.CREATE, {
      quizzId: QUIZZ.id,
      selectedModes: { endScreen: "private", leaderboard: "top5" },
    })
  } finally {
    await resetHarness()
  }
})

it("drops a previous team choice when switching to Deep Sea", async () => {
  currentUseConfig.mockReturnValue(fullConfig)
  mockedEmit.mockClear()
  const container = await mount(<ConfigSelectQuizz />)
  const byId = (id: string) =>
    findElement(container, (node) => node.getAttribute("data-testid") === id)
  try {
    await clickOn(container, "quizz-row-q-1")
    await clickOn(container, "play-options-btn")
    const self = findElement(byId("play-team-mode")!, (node) => reactProps(node)?.value === "self")
    await React.act(async () => reactProps(self!).onChange())
    await React.act(async () =>
      reactProps(byId("experience-mode-select")!).onChange({ target: { value: "deep_sea_escape" } }),
    )
    expect(byId("play-team-mode")).toBeUndefined()
    await clickOn(container, "play-options-apply-btn")
    await clickOn(container, "quizz-start-btn")
    const modes = mockedEmit.mock.calls.find(([event]) => event === EVENTS.GAME.CREATE)?.[1].selectedModes
    expect(modes).toMatchObject({ experienceMode: "deepSeaEscape", teamMode: false })
    expect(modes).not.toHaveProperty("teamAssignment")
  } finally {
    await resetHarness()
  }
})

it.each(["", "0", "201", "2.5"])("requires a valid custom cap before applying (%j)", async (invalid) => {
  currentUseConfig.mockReturnValue(fullConfig)
  mockedEmit.mockClear()
  const container = await mount(<ConfigSelectQuizz />)
  const byId = (id: string) =>
    reactProps(findElement(container, (node) => node.getAttribute("data-testid") === id)!)
  const change = (id: string, value: string) =>
    React.act(async () => byId(id).onChange({ target: { value } }))
  try {
    await clickOn(container, "quizz-row-q-1")
    await clickOn(container, "play-options-btn")
    await change("select-quizz-participant-cap-select", "custom")
    await change("select-quizz-participant-cap-input", invalid)
    expect(String(byId("select-quizz-participant-cap-input").value)).toBe(invalid)
    expect(byId("select-quizz-participant-cap-input")["aria-invalid"]).toBe(true)
    expect(byId("play-options-apply-btn").disabled).toBe(true)
    await clickOn(container, "play-options-cancel-btn")
    expect(byId("play-options-discard-apply-btn").disabled).toBe(true)

    await change("select-quizz-participant-cap-input", "73")
    await clickOn(container, "play-options-discard-apply-btn")
    await clickOn(container, "quizz-start-btn")
    const modes = mockedEmit.mock.calls.find(([event]) => event === EVENTS.GAME.CREATE)?.[1].selectedModes
    expect(modes.participantCap).toBe(73)
  } finally {
    await resetHarness()
  }
})

it("moves the single quiz tab stop and selection with the arrow keys", async () => {
  currentUseConfig.mockReturnValue({
    ...fullConfig,
    quizz: [{ ...QUIZZ, id: "q-2", subject: "Astronomy Bee" }, QUIZZ],
  })
  const container = await mount(<ConfigSelectQuizz />)
  const row = (id: string) =>
    findElement(container, (node) => node.getAttribute("data-testid") === `quizz-row-${id}`)!
  const radios = [row("q-1"), row("q-2")]
  const group = findElement(container, (node) => node.getAttribute("role") === "radiogroup")!
  const focus = vi.fn()
  const preventDefault = vi.fn()
  Object.assign(group, { querySelectorAll: () => radios })
  Object.assign(radios[1], { focus, click: () => reactProps(radios[1]).onClick() })
  try {
    await clickOn(container, "quizz-row-q-1")
    expect(radios.map((node) => reactProps(node).tabIndex)).toEqual([0, -1])
    await React.act(async () => reactProps(group).onKeyDown({
      key: "ArrowDown", target: radios[0], currentTarget: group, preventDefault,
    }))
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(focus).toHaveBeenCalledOnce()
    expect(radios.map((node) => reactProps(node).tabIndex)).toEqual([-1, 0])
    expect(reactProps(radios[1])["aria-checked"]).toBe(true)
  } finally {
    await resetHarness()
  }
})

it("keeps the selected radio checked on repeated activation", async () => {
  currentUseConfig.mockReturnValue(fullConfig)
  const container = await mount(<ConfigSelectQuizz />)
  const row = () =>
    findElement(container, (node) => node.getAttribute("data-testid") === "quizz-row-q-1")!
  const start = () =>
    findElement(container, (node) => node.getAttribute("data-testid") === "quizz-start-btn")!

  try {
    await clickOn(container, "quizz-row-q-1")
    expect(reactProps(row())["aria-checked"]).toBe(true)
    expect(start().getAttribute("aria-disabled")).not.toBe("true")

    await clickOn(container, "quizz-row-q-1")
    expect(reactProps(row())["aria-checked"]).toBe(true)
    expect(start().getAttribute("aria-disabled")).not.toBe("true")
  } finally {
    await resetHarness()
  }
})

it("keeps search input and selected quiz intact when refreshed config updates a quiz", async () => {
  const Wrapper = ({ subject, count }: { subject: string; count: number }) => {
    currentUseConfig.mockReturnValue({
      ...fullConfig,
      quizz: [{ ...QUIZZ, subject, questionCount: count }],
    })
    return <ConfigSelectQuizz />
  }
  await resetHarness()

  const { createDomDocument } = await import("@razzoozle/web/experiences/shared/test-utils/dom-shim")
  const { createRoot } = await import("react-dom/client")
  const doc = createDomDocument()
  const createElement = doc.createElement
  Object.assign(doc, {
    createElementNS: (_namespace: string, tag: string) => createElement(tag),
    createElement: (tag: string) => {
      const element = createElement(tag)
      return tag === "select" ? Object.assign(element, { options: element.children }) : element
    },
  })
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("document", doc)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = doc.createElement("div")
  const root = createRoot(container as unknown as HTMLElement)
  await React.act(async () => root.render(<Wrapper subject="Geography Bee" count={12} />))
  try {
    const search = findElement(container, (node) => node.getAttribute("id") === "play-quizz-search")!
    await React.act(async () => reactProps(search).onChange({ target: { value: "Bee" } }))
    await clickOn(container, "quizz-row-q-1")

    await React.act(async () => root.render(<Wrapper subject="Geography Bee Neu" count={13} />))

    const row = findElement(container, (node) => node.getAttribute("data-testid") === "quizz-row-q-1")!
    const start = findElement(container, (node) => node.getAttribute("data-testid") === "quizz-start-btn")!
    const searchAfter = findElement(container, (node) => node.getAttribute("id") === "play-quizz-search")!
    const updatedTitle = findElement(row, (node) => Reflect.get(node, "textContent") === "Geography Bee Neu")
    const updatedCount = findElement(row, (node) => Reflect.get(node, "textContent") === "13 Fragen")
    expect(reactProps(searchAfter).value).toBe("Bee")
    expect(reactProps(row)["aria-checked"]).toBe(true)
    expect(start.getAttribute("aria-disabled")).not.toBe("true")
    expect(updatedTitle).toBeDefined()
    expect(updatedCount).toBeDefined()
  } finally {
    await React.act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})

it("reports why the server refused to open the game and allows another try", async () => {
  currentUseConfig.mockReturnValue(fullConfig)
  mockedEmit.mockClear()
  const container = await mount(<ConfigSelectQuizz />)
  const creates = () =>
    mockedEmit.mock.calls.filter(([event]) => event === EVENTS.GAME.CREATE)

  try {
    await clickOn(container, "quizz-row-q-1")
    await clickOn(container, "quizz-start-btn")
    // A second click before the answer would open a second lobby.
    await expect(clickOn(container, "quizz-start-btn")).rejects.toThrow("is disabled")
    expect(creates()).toHaveLength(1)
    expect(toast.error).not.toHaveBeenCalled()

    await React.act(async () =>
      socketListeners.get(EVENTS.GAME.ERROR_MESSAGE)?.("errors:game.serverBusy"),
    )
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(joinDe.game.serverBusy)

    await clickOn(container, "quizz-start-btn")
    expect(creates()).toHaveLength(2)
    expect(creates()[1]).toEqual(creates()[0])

    await React.act(async () =>
      socketListeners.get(EVENTS.GAME.ERROR_MESSAGE)?.(
        "errors:game.createLimit",
        { minutes: 7 },
      ),
    )
    expect(toast.error).toHaveBeenLastCalledWith(
      errorsDe.game.createLimit.replace("{{minutes}}", "7"),
    )
    await clickOn(container, "quizz-start-btn")
    expect(creates()).toHaveLength(3)

    // The answer to a request is lost together with the connection.
    await React.act(async () => setConnected(false))
    await React.act(async () => setConnected(true))
    await clickOn(container, "quizz-start-btn")
    expect(creates()).toHaveLength(4)
  } finally {
    await resetHarness()
  }
})

describe("ConfigSelectQuizz — compact footer migration (WP wp-ea1a389d5d03)", () => {
  it("keeps start options in a single column inside the options panel", () => {
    const html = renderPlay()
    const panelMarker = /<div[^>]*data-testid="play-options-panel"[^>]*>/.exec(
      html,
    )?.[0]

    expect(panelMarker).toBeTruthy()
    expect(panelMarker).toContain('id="play-options-panel"')
    expect(panelMarker).toContain('class="')
    const classMatch = /class="([^"]+)"/.exec(panelMarker ?? "")

    expect(classMatch).toBeTruthy()
    expect(classMatch?.[1]).toContain("max-h-dvh")
    expect(classMatch?.[1]).toContain("overflow-y-auto")
    expect(panelMarker).toContain('data-testid="play-options-panel"')

    const panelStart = html.indexOf('data-testid="play-options-panel"')
    expect(panelStart).toBeGreaterThan(-1)
    const panelHtml = html.slice(panelStart)
    expect(panelHtml).toContain('class="mt-4 grid grid-cols-1 gap-3"')
    expect(panelHtml).not.toContain("xl:grid-cols-2")
    expect(panelHtml).not.toContain("xl:gap-4")
  })

  it("does not render the six start-option control families in always-visible page content", () => {
    const html = renderPlay()
    const panelIndex = html.indexOf('data-testid="play-options-panel"')
    const outsidePanelHtml = html.slice(0, Math.max(panelIndex, 0))
    const panelMarker = /<div[^>]*data-testid="play-options-panel"[^>]*>/.exec(
      html,
    )?.[0]

    expect(panelIndex).toBeGreaterThan(-1)
    expect(panelMarker).toBeTruthy()
    expect(panelMarker).toContain('id="play-options-panel"')
    expect(panelMarker).toContain("max-h-dvh")
    expect(panelMarker).toContain("overflow-y-auto")

    // Scoring, experience, team mode, class mode, endscreen, participant cap.
    const controlMarkers = [
      'data-testid="play-scoring-mode"',
      'data-testid="experience-mode-select"',
      'data-testid="play-team-mode"',
      'data-testid="play-klassen-mode"',
      'id="endscreen-select"',
      'data-testid="select-quizz-participant-cap-setting"',
    ]

    for (const marker of controlMarkers) {
      expect(outsidePanelHtml).not.toContain(marker)
      expect(html.indexOf(marker)).toBeGreaterThan(panelIndex)
    }

    expect(html).toContain('data-testid="play-options-panel"')
  })

  it("registers the solo and study links alongside options and start", () => {
    const html = renderPlay()

    expect(html).toContain('data-testid="action-footer-compact"')
    expect(html).not.toContain('role="toolbar"')
    expect(html).toMatch(/<div[^>]*role="group"[^>]*aria-label="Page actions"/)

    expect(html).toContain('data-testid="play-copy-btn"')
    expect(html).toContain('data-testid="play-copy-study-btn"')
    expect(html).toContain("manager:selectQuizz.copyStudyLink")
    expect(html).toContain('data-testid="play-options-btn"')
    expect(html).toContain('data-testid="quizz-start-btn"')
    expect(html).toContain('data-action-key="play-copy"')
    expect(html).toContain('data-action-key="play-options"')
    expect(html).toContain('data-action-key="play-start"')

    const optionsButton =
      /<button[^>]*data-testid="play-options-btn"[^>]*>/.exec(html)?.[0]
    expect(optionsButton).toBeTruthy()
    expect(optionsButton).toContain('id="play-options-panel-trigger"')
    expect(optionsButton).toContain('data-action-key="play-options"')
    expect(optionsButton).toContain('aria-haspopup="dialog"')
    expect(optionsButton).toContain('aria-controls="play-options-panel"')
    expect(optionsButton).toContain('aria-expanded="false"')
    expect(optionsButton).toContain("h-11")
    expect(optionsButton).toContain("w-11")

    const optionsSection = html.slice(
      html.indexOf('data-testid="play-options-btn"'),
    )
    const optionsAria = /aria-label="([^"]+)"/.exec(optionsButton ?? "")?.[1]
    const optionsTooltip = /<span aria-hidden="true"[^>]*>([^<]+)<\/span>/.exec(
      optionsSection,
    )?.[1]
    expect(optionsAria).toBeTruthy()
    expect(optionsTooltip).toBe(optionsAria)

    expect(html.indexOf("play-copy-btn")).toBeGreaterThan(-1)
    expect(html.indexOf("play-options-btn")).toBeGreaterThan(-1)
    expect(html.indexOf("quizz-start-btn")).toBeGreaterThan(-1)
    expect(html.indexOf("play-copy-btn")).toBeLessThan(
      html.indexOf("play-options-btn"),
    )
    expect(html.indexOf("play-options-btn")).toBeLessThan(
      html.indexOf("quizz-start-btn"),
    )
  })

  it("passes aria-describedby={undefined} to DialogPanel content", () => {
    renderPlay()

    expect(lastDialogContentProps).not.toBeNull()
    expect(lastDialogContentProps?.["aria-describedby"]).toBeUndefined()
  })

  it("restores focus to the deterministic popup trigger on dialog close", () => {
    const originalDocument = (globalThis as Record<string, unknown>).document
    const focusTarget = { focus: vi.fn() }
    const getElementById = vi.fn().mockReturnValue(focusTarget)
    ;(globalThis as Record<string, unknown>).document = { getElementById }

    renderPlay()

    const onCloseAutoFocus = lastDialogContentProps?.onCloseAutoFocus as
      | ((event: { preventDefault: () => void }) => void)
      | undefined

    expect(onCloseAutoFocus).toBeTypeOf("function")

    const preventDefault = vi.fn()
    onCloseAutoFocus?.({ preventDefault })

    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(getElementById).toHaveBeenCalledWith("play-options-panel-trigger")
    expect(focusTarget.focus).toHaveBeenCalledTimes(1)

    ;(globalThis as Record<string, unknown>).document = originalDocument
  })

  it("keeps quizz-start-btn test id and the canonical copy/start action keys", () => {
    const html = renderPlay()

    expect(html).toContain('data-testid="quizz-start-btn"')
    expect(html).toContain('data-action-key="play-copy"')
    expect(html).toContain('data-action-key="play-start"')
    expect(html).toContain('data-testid="play-copy-btn"')
    expect(html).toContain('data-testid="quizz-start-btn"')
    expect(html).toContain('data-testid="play-options-btn"')
    expect(html).toContain('data-action-key="play-options"')
  })

  it("keeps copy/start disabled before quiz selection while keeping options action enabled", () => {
    currentUseConfig.mockReset()
    currentUseConfig.mockReturnValue(fullConfig)
    mockedEmit.mockClear()

    const html = renderToStaticMarkup(<ConfigSelectQuizz key="empty" />)

    const copyMatch = /<button[^>]*data-action-key="play-copy"[^>]*>/.exec(html)
    const startMatch = /<button[^>]*data-action-key="play-start"[^>]*>/.exec(
      html,
    )
    expect(copyMatch).toBeTruthy()
    expect(startMatch).toBeTruthy()
    expect(copyMatch?.[0]).toContain('aria-disabled="true"')
    expect(startMatch?.[0]).toContain('aria-disabled="true"')
    expect(copyMatch?.[0]).not.toMatch(/\sdisabled(?:=|\s|>)/)
    expect(startMatch?.[0]).not.toMatch(/\sdisabled(?:=|\s|>)/)

    const copyDescriptionId = /aria-describedby="([^"]+)"/.exec(
      copyMatch?.[0] ?? "",
    )?.[1]
    const startDescriptionId = /aria-describedby="([^"]+)"/.exec(
      startMatch?.[0] ?? "",
    )?.[1]
    expect(copyDescriptionId).toBeTruthy()
    expect(startDescriptionId).toBeTruthy()
    expect(html).toContain(`id="${copyDescriptionId}"`)
    expect(html).toContain(`id="${startDescriptionId}"`)
    expect(html).toContain("manager:quizz.pleaseSelect")

    expect(copyMatch?.[0]).toMatch(/aria-label="[^"]+"/)
    expect(startMatch?.[0]).toMatch(/aria-label="[^"]+"/)

    const optionsMatch =
      /<button[^>]*data-action-key="play-options"[^>]*>/.exec(html)?.[0]
    expect(optionsMatch).toBeTruthy()
    expect(optionsMatch).not.toContain('aria-disabled="true"')
    expect(optionsMatch).toContain('aria-expanded="false"')
    expect(optionsMatch).toContain('aria-haspopup="dialog"')
    expect(optionsMatch).toContain('aria-controls="play-options-panel"')
    expect(optionsMatch).toMatch(/aria-label="[^"]+"/)
  })

  it("uses the class-required reason only when a selected quiz lacks a class", () => {
    const reasons = {
      selectQuiz: "select a quiz",
      selectClass: "select a class",
    }

    expect(getPlayActionDisabledReasons(null, true, "", reasons)).toEqual({
      copy: "select a quiz",
      start: "select a quiz",
    })
    expect(getPlayActionDisabledReasons(QUIZZ.id, true, "", reasons)).toEqual({
      copy: undefined,
      start: "select a class",
    })
    expect(getPlayActionDisabledReasons(QUIZZ.id, true, "7", reasons)).toEqual({
      copy: undefined,
      start: undefined,
    })
  })
})

describe("ConfigSelectQuizz — Spieloptionen dialog draft pattern (star-brand.md, WP-1159)", () => {
  it("fixes the label-shows-its-own-option-value bug: the row label is the scoring title, not the speed option text", () => {
    const html = renderPlay()
    const panelIndex = html.indexOf('data-testid="play-options-panel"')
    const panelHtml = html.slice(panelIndex)

    const rowStart = panelHtml.indexOf('id="play-scoring-mode-label"')
    const controlStart = panelHtml.indexOf('data-testid="play-scoring-mode"')
    expect(rowStart).toBeGreaterThan(-1)
    expect(controlStart).toBeGreaterThan(rowStart)

    const rowLabelHtml = panelHtml.slice(rowStart, controlStart)
    // The row's own label text must be the scoring title, never the raw
    // speed-option key (that was the bug: the field showed its own label
    // as its value).
    expect(rowLabelHtml).toContain("manager:gameMode.scoringTitle")
    expect(rowLabelHtml).not.toContain("manager:gameMode.speedMode")

    // The "speed" RADIO OPTION itself still legitimately carries the
    // speedMode key as its option label (design.md: no new i18n key needed).
    const controlHtml = panelHtml.slice(controlStart)
    expect(controlHtml).toContain("manager:gameMode.speedMode")
    expect(controlHtml).toContain("manager:gameMode.accuracyMode")
  })

  it("renders Gauge/Sparkles/Users icons on the scoring, experience and team rows", () => {
    const html = renderPlay()
    const panelHtml = html.slice(html.indexOf('data-testid="play-options-panel"'))

    expect(panelHtml).toContain("lucide-gauge")
    expect(panelHtml).toContain("lucide-sparkles")
    expect(panelHtml).toContain("lucide-users")
  })

  it("converts the <=3-option scoring/team/klassen/endscreen selects into segmented radiogroups", () => {
    const html = renderPlay()
    const panelHtml = html.slice(html.indexOf('data-testid="play-options-panel"'))

    for (const testid of [
      "play-scoring-mode",
      "play-team-mode",
      "play-klassen-mode",
      "endscreen-select",
    ]) {
      const tagMatch = new RegExp(
        `<div[^>]*data-testid="${testid}"[^>]*>`,
      ).exec(panelHtml)
      expect(tagMatch?.[0]).toContain('role="radiogroup"')
    }

    // experienceMode has 4 catalog options — stays a native <select>.
    expect(panelHtml).toMatch(
      /<select[^>]*data-testid="experience-mode-select"/,
    )
  })

  it("renders the dialog header icon and the 'settings apply on start' subtitle before the body", () => {
    const html = renderPlay()
    const panelStart = html.indexOf('data-testid="play-options-panel"')
    const bodyStart = html.indexOf('class="grid grid-cols-1 gap-3"', panelStart)
    const headerHtml = html.slice(panelStart, bodyStart)

    expect(headerHtml).toContain("lucide-sliders-horizontal")
    expect(headerHtml).toContain("manager:selectQuizz.optionsActivateHint")
  })

  it("renders Abbrechen and Optionen übernehmen in the shared dialog footer", () => {
    const html = renderPlay()

    expect(html).toContain('data-testid="play-options-cancel-btn"')
    expect(html).toContain('data-testid="play-options-apply-btn"')
    expect(html).toContain("manager:selectQuizz.applyOptions")

    const cancelIndex = html.indexOf('data-testid="play-options-cancel-btn"')
    const applyIndex = html.indexOf('data-testid="play-options-apply-btn"')
    expect(cancelIndex).toBeLessThan(applyIndex)

    const wrapperOpen = html.lastIndexOf("<div", cancelIndex)
    expect(html.slice(wrapperOpen, cancelIndex)).toContain(
      "mt-6 flex flex-wrap items-center justify-end gap-2",
    )
  })

  it("keeps the options trigger addressable and collapsed before it is clicked open", () => {
    const html = renderPlay()
    const optionsButton =
      /<button[^>]*data-testid="play-options-btn"[^>]*>/.exec(html)?.[0]

    expect(optionsButton).toContain('aria-controls="play-options-panel"')
    expect(optionsButton).toContain('aria-expanded="false"')
  })

  // crit-1 (c): an empty experienceModesEnabled allow-list must NOT hide the
  // experience-mode picker outright — that reads as "the feature doesn't
  // exist". It stays visible, disabled, with a hint pointing at the switch
  // (Mode tab -> Experience modes) that unlocks it.
  it("shows the experience-mode picker disabled with a hint when the allow-list toggle is off, instead of hiding it", () => {
    const lockedConfig: ManagerConfig = {
      ...fullConfig,
      experienceModesEnabled: "",
    }
    const html = renderPlay(lockedConfig)
    const panelHtml = html.slice(html.indexOf('data-testid="play-options-panel"'))

    expect(panelHtml).toContain('data-testid="experience-mode-select"')
    const selectTag = /<select[^>]*data-testid="experience-mode-select"[^>]*>/.exec(
      panelHtml,
    )?.[0]
    expect(selectTag).toContain("disabled")
    expect(panelHtml).toContain("manager:selectQuizz.experienceMode.lockedHint")
  })
})

describe("ConfigSelectQuizz — discard-changes warning (mgr-1)", () => {
  // Radix mock always mounts DialogPanel children regardless of `open`, so
  // we assert structural contract (keys + button order + primary/ghost),
  // not open-state. Dirty-gate logic lives in hasOptionsDraftChanges tests.
  it("renders the discard-changes DialogPanel with Verwerfen (ghost) then Übernehmen (primary)", () => {
    const html = renderPlay()

    expect(html).toContain('data-testid="play-options-discard-panel"')
    expect(html).toContain("id=\"play-options-discard-title\"")
    expect(html).toContain(
      "manager:selectQuizz.discardChangesDialog.title",
    )
    expect(html).toContain(
      "manager:selectQuizz.discardChangesDialog.description",
    )
    expect(html).toContain('data-testid="play-options-discard-btn"')
    expect(html).toContain('data-testid="play-options-discard-apply-btn"')
    expect(html).toContain(
      "manager:selectQuizz.discardChangesDialog.discard",
    )
    expect(html).toContain(
      "manager:selectQuizz.discardChangesDialog.apply",
    )

    const discardIndex = html.indexOf('data-testid="play-options-discard-btn"')
    const applyIndex = html.indexOf(
      'data-testid="play-options-discard-apply-btn"',
    )
    expect(discardIndex).toBeGreaterThan(-1)
    expect(applyIndex).toBeGreaterThan(discardIndex)
  })
})

const descriptionFor = (html: string, controlTag: string) => {
  const describedBy = /aria-describedby="([^"]+)"/.exec(controlTag)?.[1]
  expect(describedBy).toBeTruthy()
  return (
    new RegExp(`<p[^>]*id="${describedBy}"[^>]*>([^<]*)</p>`).exec(html)?.[1] ??
    ""
  )
}

describe("ConfigSelectQuizz — start option explanations (GK-06)", () => {
  it("swaps the end-screen description with the selected option", () => {
    const modes = ["full", "top3", "private"]
    const full = renderToStaticMarkup(
      <EndScreenModeField
        modes={modes}
        value="full"
        disabled={false}
        onChange={() => undefined}
      />,
    )
    const privateScreen = renderToStaticMarkup(
      <EndScreenModeField
        modes={modes}
        value="private"
        disabled={false}
        onChange={() => undefined}
      />,
    )
    const fullGroup =
      /<div[^>]*data-testid="endscreen-select"[^>]*>/.exec(full)?.[0] ?? ""
    const privateGroup =
      /<div[^>]*data-testid="endscreen-select"[^>]*>/.exec(privateScreen)?.[0] ??
      ""

    expect(descriptionFor(full, fullGroup)).toBe(
      "manager:gameMode.endScreenModeDescription.full",
    )
    expect(descriptionFor(privateScreen, privateGroup)).toBe(
      "manager:gameMode.endScreenModeDescription.private",
    )
    expect(full).not.toContain("manager:gameMode.endScreenModeDescription.private")
    expect(privateScreen).not.toContain(
      "manager:gameMode.endScreenModeDescription.full",
    )

    const many = renderToStaticMarkup(
      <EndScreenModeField
        modes={["full", "top3", "private", "board"]}
        value="top3"
        disabled={false}
        onChange={() => undefined}
      />,
    )
    const select =
      /<select[^>]*id="endscreen-select"[^>]*>/.exec(many)?.[0] ?? ""
    expect(descriptionFor(many, select)).toBe(
      "manager:gameMode.endScreenModeDescription.top3",
    )
  })

  it("swaps the experience-mode description with the selected option and keeps the mode name", () => {
    const unlocked = new Set([
      "classic",
      "pyramidclimb",
      "deepseaescape",
      "flowerbattle",
    ])
    const classic = renderToStaticMarkup(
      <ExperienceModeField
        unlockedExperienceModes={unlocked}
        active
        value="classic"
        disabled={false}
        onChange={() => undefined}
      />,
    )
    const pyramid = renderToStaticMarkup(
      <ExperienceModeField
        unlockedExperienceModes={unlocked}
        active
        value="pyramid_climb"
        disabled={false}
        onChange={() => undefined}
      />,
    )
    const classicSelect =
      /<select[^>]*data-testid="experience-mode-select"[^>]*>/.exec(classic)?.[0] ??
      ""
    const pyramidSelect =
      /<select[^>]*data-testid="experience-mode-select"[^>]*>/.exec(pyramid)?.[0] ??
      ""

    expect(descriptionFor(classic, classicSelect)).toBe(
      "manager:selectQuizz.experienceMode.options.classic.description",
    )
    expect(descriptionFor(pyramid, pyramidSelect)).toBe(
      "manager:selectQuizz.experienceMode.options.pyramid_climb.description",
    )
    expect(classic).toContain("manager:selectQuizz.experienceMode.label")
    expect(classic).not.toContain(
      "manager:selectQuizz.experienceMode.options.pyramid_climb.description",
    )
    expect(pyramid).not.toContain(
      "manager:selectQuizz.experienceMode.options.classic.description",
    )
  })

  it("explains the class list in the start dialog and names the lobby action", () => {
    const html = renderPlay()
    const panel = html.slice(html.indexOf('data-testid="play-options-panel"'))
    const klassen =
      /<div[^>]*data-testid="play-klassen-mode"[^>]*>/.exec(panel)?.[0] ?? ""
    const endScreen =
      /<div[^>]*data-testid="endscreen-select"[^>]*>/.exec(panel)?.[0] ?? ""
    const experience =
      /<select[^>]*data-testid="experience-mode-select"[^>]*>/.exec(panel)?.[0] ??
      ""
    const classLabel =
      /id="play-klassen-mode-label-title"[^>]*>[\s\S]*?<\/span>/.exec(
        panel,
      )?.[0] ?? ""

    expect(descriptionFor(panel, klassen)).toBe(
      "manager:selectQuizz.playWithClassListDescription",
    )
    expect(classLabel).toContain("manager:selectQuizz.playWithClassList")
    expect(classLabel).not.toContain("manager:gameMode.klassenMode")
    expect(descriptionFor(panel, endScreen)).toBe(
      "manager:gameMode.endScreenModeDescription.full",
    )
    expect(panel).not.toContain("manager:gameMode.endScreenModeDescription.private")
    expect(descriptionFor(panel, experience)).toBe(
      "manager:selectQuizz.experienceMode.options.classic.description",
    )
    expect(panel).toContain("manager:selectQuizz.experienceMode.label")

    const start =
      /<button[^>]*data-action-key="play-start"[^>]*>/.exec(html)?.[0] ?? ""
    expect(start).toContain('aria-label="manager:quizz.openLobby"')
    expect(start).toContain('data-testid="quizz-start-btn"')
    expect(start).toContain("h-11")
    expect(start).toContain("w-11")
    expect(start).not.toContain("manager:quizz.startGame")
    expect(html).toContain('data-action-key="play-start"')
  })

  it("keeps experienceMode.lockedHint role-safe across all six locales without Eszett", async () => {
    const locales = ["de", "en", "es", "fr", "it", "zh"] as const
    for (const locale of locales) {
      const mod = await import(`@razzoozle/web/locales/${locale}/manager.json`)
      const hint: string = mod.default.selectQuizz.experienceMode.lockedHint
      expect(hint.length).toBeGreaterThan(10)
      expect(hint).toMatch(/admin|管理员/i)
    }
    const deMod = await import("@razzoozle/web/locales/de/manager.json")
    expect(deMod.default.selectQuizz.experienceMode.lockedHint).not.toContain("ß")
    expect(deMod.default.selectQuizz.experienceMode.lockedHint).not.toContain("Gesperrt —")
  })
})

describe("ConfigSelectQuizz — Zwischenrangliste option (A9)", () => {
  it("renders the leaderboard radiogroup directly above endscreen without a description", () => {
    const html = renderPlay()
    const panel = html.slice(html.indexOf('data-testid="play-options-panel"'))

    const labelIndex = panel.indexOf('id="leaderboard-select-label"')
    const groupIndex = panel.indexOf('data-testid="leaderboard-select"')
    const endScreenIndex = panel.indexOf('id="endscreen-select-label"')
    expect(labelIndex).toBeGreaterThan(-1)
    expect(groupIndex).toBeGreaterThan(labelIndex)
    expect(endScreenIndex).toBeGreaterThan(groupIndex)

    expect(panel.slice(labelIndex, groupIndex)).toContain(
      "manager:gameMode.leaderboardTitle",
    )
    expect(panel).not.toContain('id="leaderboard-select-label-desc"')

    const groupTag =
      /<div[^>]*data-testid="leaderboard-select"[^>]*>/.exec(panel)?.[0] ?? ""
    expect(groupTag).toContain('role="radiogroup"')
    expect(groupTag).toContain('aria-labelledby="leaderboard-select-label-title"')
    expect(groupTag).not.toContain("aria-describedby=")

    const groupHtml = panel.slice(groupIndex, endScreenIndex)
    expect(groupHtml).toContain('value="top5"')
    expect(groupHtml).toContain('value="all"')
    expect(groupHtml).toContain("manager:gameMode.leaderboard.top5")
    expect(groupHtml).toContain("manager:gameMode.leaderboard.all")
  })

  it("sends top5 without opening options and hides the field for the three experience worlds", async () => {
    currentUseConfig.mockReturnValue(fullConfig)
    mockedEmit.mockClear()
    const container = await mount(<ConfigSelectQuizz />)
    const byId = (id: string) =>
      findElement(container, (node) => node.getAttribute("data-testid") === id)

    try {
      await clickOn(container, "quizz-row-q-1")
      await clickOn(container, "quizz-start-btn")
      expect(mockedEmit).toHaveBeenCalledWith(EVENTS.GAME.CREATE, {
        quizzId: QUIZZ.id,
        selectedModes: expect.objectContaining({ leaderboard: "top5" }),
      })

      await React.act(async () => setConnected(false))
      await React.act(async () => setConnected(true))
      await clickOn(container, "play-options-btn")
      expect(byId("leaderboard-select")).toBeDefined()

      for (const mode of ["pyramid_climb", "deep_sea_escape", "flower_battle"]) {
        await React.act(async () =>
          reactProps(byId("experience-mode-select")!).onChange({
            target: { value: mode },
          }),
        )
        expect(byId("leaderboard-select")).toBeUndefined()
      }

      mockedEmit.mockClear()
      await clickOn(container, "play-options-apply-btn")
      await clickOn(container, "quizz-start-btn")
      const worldModes = mockedEmit.mock.calls.find(
        ([event]) => event === EVENTS.GAME.CREATE,
      )?.[1].selectedModes
      expect(worldModes).toMatchObject({ experienceMode: "flowerBattle" })
      expect(worldModes).not.toHaveProperty("leaderboard")

      await React.act(async () => setConnected(false))
      await React.act(async () => setConnected(true))
      await clickOn(container, "play-options-btn")
      await React.act(async () =>
        reactProps(byId("experience-mode-select")!).onChange({
          target: { value: "classic" },
        }),
      )
      expect(byId("leaderboard-select")).toBeDefined()
    } finally {
      await resetHarness()
    }
  })

  it("nur die Zwischenrangliste geändert", async () => {
    currentUseConfig.mockReturnValue(fullConfig)
    mockedEmit.mockClear()
    const container = await mount(<ConfigSelectQuizz />)
    const byId = (id: string) =>
      findElement(container, (node) => node.getAttribute("data-testid") === id)
    const radio = (value: "top5" | "all") =>
      findElement(
        byId("leaderboard-select")!,
        (node) => reactProps(node)?.value === value,
      )!
    const latestCreateModes = () =>
      mockedEmit.mock.calls
        .filter(([event]) => event === EVENTS.GAME.CREATE)
        .at(-1)?.[1].selectedModes

    try {
      await clickOn(container, "quizz-row-q-1")
      await clickOn(container, "play-options-btn")
      expect(reactProps(radio("top5")).checked).toBe(true)
      expect(reactProps(radio("all")).checked).toBe(false)

      // Only change leaderboard to "all", nothing else.
      await React.act(async () => reactProps(radio("all")).onChange())
      expect(reactProps(radio("all")).checked).toBe(true)

      // Closing via × opens the discard confirmation.
      const closeBtn = findElement(
        byId("play-options-panel")!,
        (node) => node.hasAttribute("data-dialog-close-button"),
      )!
      await React.act(async () => reactProps(closeBtn).onClick({}))
      expect(byId("play-options-discard-panel")?.getAttribute("data-state")).toBe("open")
      expect(byId("play-options-panel")?.getAttribute("data-state")).toBe("open")

      // Dismissing the discard dialog keeps options open with the draft intact.
      await React.act(async () =>
        reactProps(byId("play-options-discard-panel")!).onKeyDown({
          key: "Escape",
          stopPropagation: vi.fn(),
        }),
      )
      expect(byId("play-options-discard-panel")?.getAttribute("data-state")).toBe("closed")
      expect(reactProps(radio("all")).checked).toBe(true)

      // Closing via Esc also opens the discard confirmation.
      await React.act(async () =>
        reactProps(byId("play-options-panel")!).onKeyDown({
          key: "Escape",
          stopPropagation: vi.fn(),
        }),
      )
      expect(byId("play-options-discard-panel")?.getAttribute("data-state")).toBe("open")

      // Discard ("Verwerfen") keeps committed state at "top5".
      await clickOn(container, "play-options-discard-btn")
      expect(byId("play-options-discard-panel")?.getAttribute("data-state")).toBe("closed")
      expect(byId("play-options-panel")?.getAttribute("data-state")).toBe("closed")

      await clickOn(container, "quizz-start-btn")
      expect(latestCreateModes()).toMatchObject({ leaderboard: "top5" })

      await React.act(async () => setConnected(false))
      await React.act(async () => setConnected(true))

      // Reopen, switch only leaderboard to "all", and apply ("Übernehmen").
      await clickOn(container, "play-options-btn")
      expect(reactProps(radio("top5")).checked).toBe(true)
      await React.act(async () => reactProps(radio("all")).onChange())
      await clickOn(container, "play-options-apply-btn")
      expect(byId("play-options-panel")?.getAttribute("data-state")).toBe("closed")

      await clickOn(container, "quizz-start-btn")
      expect(latestCreateModes()).toMatchObject({ leaderboard: "all" })

      // Reopening the dialog shows "all" selected.
      await clickOn(container, "play-options-btn")
      expect(reactProps(radio("all")).checked).toBe(true)
      expect(reactProps(radio("top5")).checked).toBe(false)
    } finally {
      await resetHarness()
    }
  })
})
