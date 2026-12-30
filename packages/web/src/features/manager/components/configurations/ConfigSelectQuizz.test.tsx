import { EVENTS } from "@razzoozle/common/constants"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import type { QuizzMeta } from "@razzoozle/common/types/game"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { renderToStaticMarkup } from "react-dom/server"
import * as React from "react"
import toast from "react-hot-toast"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import errorsDe from "@razzoozle/web/locales/de/errors.json"
import joinDe from "@razzoozle/web/locales/de/join.json"
import type { ConsoleSearch } from "@razzoozle/web/pages/manager/-configSearch"
import ConfigSelectQuizz from "./ConfigSelectQuizz"
import { savePlayOptions } from "./play/playOptions"
import { mount, resetHarness, unmount } from "./testHarness"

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
        key.startsWith("errors:") || key === "manager:play.nothing" || key === "manager:play.running" ||
        key === "manager:selectQuizz.meta.questions" || key === "manager:quizList.edited"
          ? i18n.t(key, { ...options, interpolation: { escapeValue: false } })
          : (options?.defaultValue ?? key),
      i18n: { language: "de" },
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

// The confirmation is only there while it is open, unlike the options above.
vi.mock("@radix-ui/react-alert-dialog", () => {
  const closing = ({ children }: { asChild?: boolean; children: React.ReactElement<{ onClick?: (event: unknown) => void }> }) => {
    const ctx = React.useContext(AlertMockContext)
    return React.cloneElement(children, {
      onClick: (event: unknown) => {
        children.props.onClick?.(event)
        ctx?.onOpenChange?.(false)
      },
    })
  }
  const inert = ({ children }: { children?: React.ReactNode }) => <>{children}</>
  return {
    Root: ({ children, ...ctx }: { open?: boolean; onOpenChange?: (open: boolean) => void; children: React.ReactNode }) => (
      <AlertMockContext.Provider value={ctx}>{children}</AlertMockContext.Provider>
    ),
    Trigger: inert,
    Portal: inert,
    Overlay: () => null,
    Content: ({ children }: { children: React.ReactNode }) =>
      React.useContext(AlertMockContext)?.open ? <div role="alertdialog">{children}</div> : null,
    Title: inert,
    Description: inert,
    Cancel: closing,
    Action: closing,
  }
})
const AlertMockContext = React.createContext<{ open?: boolean; onOpenChange?: (open: boolean) => void } | null>(null)

let search: ConsoleSearch = {}
const navigate = vi.fn()
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  useSearch: () => search,
}))

// The browser storage outlives a reload, here a second mount.
const stored = new Map<string, string>()
const stubStorage = () =>
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  })
let connections = 0
/** A refusal ends what an earlier page has left open. React looks for `window`. */
const forgetStart = () => {
  vi.stubGlobal("window", {})
  socketListeners.get(EVENTS.GAME.ERROR_MESSAGE)?.("")
  vi.unstubAllGlobals()
}
beforeEach(() => {
  forgetStart()
  mockedSocket.id = `socket-${++connections}`
  search = {}
  stored.clear()
  stubStorage()
  useManagerStore.setState({ username: "ada" })
})

const mockedEmit = vi.fn()
const mockedSocket = { emit: mockedEmit, id: "" }
const socketListeners = new Map<string, (...payload: unknown[]) => void>()
let setConnected: (isConnected: boolean) => void
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => {
    const [isConnected, setIsConnected] = React.useState(true)
    setConnected = setIsConnected
    return { socket: mockedSocket, isConnected }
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

type Container = Awaited<ReturnType<typeof mount>>
const byId = (container: DomElement, id: string) =>
  findElement(container, (node) => node.getAttribute("data-testid") === id)
const texts = (node: DomElement): string[] => {
  const own: unknown = Reflect.get(node, "textContent")
  return [
    ...(typeof own === "string" && own ? [own] : []),
    ...(node.children as DomElement[]).flatMap((child) =>
      child.nodeType === 1 ? texts(child) : [String(Reflect.get(child, "nodeValue"))]),
  ]
}
const all = (node: DomElement, matches: (element: DomElement) => boolean): DomElement[] => [
  ...(matches(node) ? [node] : []),
  ...(node.children as DomElement[]).flatMap((child) => child.nodeType === 1 ? all(child, matches) : []),
]
const buttonNamed = (container: DomElement, name: string) =>
  findElement(container, (node) => node.tagName === "BUTTON" && texts(node).includes(name))
const press = async (container: DomElement, name: string) => {
  const props = reactProps(buttonNamed(container, name)!)
  if (props.disabled) throw new Error(`${name} is disabled`)
  await React.act(async () => props.onClick({}))
}
const radios = (container: DomElement, group: string) =>
  all(byId(container, group)!, (node) => reactProps(node)?.type === "radio").map(reactProps)
const choose = (container: DomElement, group: string, value: string | number) =>
  React.act(async () => radios(container, group).find((radio) => radio.value === value).onChange())
const chosen = (container: DomElement, group: string) =>
  radios(container, group).find((radio) => radio.checked)?.value
const switchOf = (container: DomElement, id: string) =>
  reactProps(findElement(container, (node) => node.getAttribute("id") === `${id}-switch`)!)
const flip = (container: DomElement, id: string) =>
  React.act(async () => switchOf(container, id).onClick())
const pickWorld = (container: DomElement, value: string) =>
  React.act(async () => reactProps(byId(container, "experience-mode-select")!).onChange({ target: { value } }))
const escape = (container: DomElement) =>
  React.act(async () => reactProps(byId(container, "play-options-panel")!).onKeyDown({ key: "Escape" }))
const creates = () => mockedEmit.mock.calls.filter(([event]) => event === EVENTS.GAME.CREATE).map(([, payload]) => payload)
const alerts = (container: DomElement) => all(container, (node) => node.getAttribute("role") === "alert").flatMap(texts)
const receive = (event: string, ...payload: unknown[]) =>
  React.act(async () => socketListeners.get(event)?.(...payload))

/** Mounts the page and always takes it down again. */
const onPage = async (config: ManagerConfig, run: (container: Container) => Promise<void>, node = <ConfigSelectQuizz />) => {
  currentUseConfig.mockReturnValue(config)
  mockedEmit.mockClear()
  navigate.mockClear()
  const container = await mount(node)
  try {
    await run(container)
  } finally {
    await resetHarness()
  }
}
// As on the live instance: no classes, no game worlds.
const plainConfig: ManagerConfig = {
  quizz: [QUIZZ],
  results: [],
  submissions: [],
  scoringMode: "speed",
  teamMode: true,
  klassenEnabled: false,
  endScreenModes: "full,top3,private",
  experienceModesEnabled: "",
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

it("says that nothing matches and clears the selection", async () => {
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
    expect(hasText("Nichts gefunden zu «astronomy».")).toBeDefined()
    expect(start()?.getAttribute("aria-disabled")).toBe("true")

    await typeSearch("")
    expect(hasText("Nichts gefunden zu «astronomy».")).toBeUndefined()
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
      requestId: expect.any(Number),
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
    const apply = "manager:selectQuizz.discardChangesDialog.apply"
    expect(reactProps(buttonNamed(container, apply)!).disabled).toBe(true)

    await change("select-quizz-participant-cap-input", "73")
    await press(container, apply)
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
    const updatedCount = texts(row).includes("13 Fragen") || undefined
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
  await onPage(fullConfig, async (container) => {
    await clickOn(container, "quizz-row-q-1")
    await clickOn(container, "quizz-start-btn")
    // A second click before the answer would open a second lobby.
    await expect(clickOn(container, "quizz-start-btn")).rejects.toThrow("is disabled")
    expect(creates()).toHaveLength(1)
    expect(alerts(container)).toEqual([])

    await receive(EVENTS.GAME.ERROR_MESSAGE, "errors:game.serverBusy")
    expect(alerts(container)).toEqual([joinDe.game.serverBusy])

    await clickOn(container, "quizz-start-btn")
    expect(creates()).toHaveLength(2)
    expect(creates()[1]).toEqual({ ...creates()[0], requestId: expect.any(Number) })
    // The first start is over. Its number would find that game instead of a new one.
    expect(creates()[1].requestId).not.toBe(creates()[0].requestId)
    expect(alerts(container)).toEqual([])

    await receive(EVENTS.GAME.ERROR_MESSAGE, "errors:game.createLimit", { minutes: 7 })
    expect(alerts(container)).toEqual([errorsDe.game.createLimit.replace("{{minutes}}", "7")])
    await clickOn(container, "quizz-start-btn")
    expect(creates()).toHaveLength(3)

    // The answer to a request is lost together with the connection.
    await React.act(async () => setConnected(false))
    expect(alerts(container)).toEqual([errorsDe.connection.interrupted])
    // Without a connection the request would wait and open a lobby later on.
    await clickOn(container, "quizz-start-btn")
    expect(alerts(container)).toEqual([errorsDe.connection.offline])
    await React.act(async () => setConnected(true))
    expect(creates()).toHaveLength(3)
    await clickOn(container, "quizz-start-btn")
    await receive(EVENTS.MANAGER.GAMES_DATA, [])
    expect(creates()).toHaveLength(4)
  })
})

describe("ConfigSelectQuizz — compact footer migration (WP wp-ea1a389d5d03)", () => {
  it("shows the options in two columns of a wide dialog", () => {
    const html = renderPlay()
    const panelHtml = html.slice(html.indexOf('id="play-options-panel"'))
    expect(lastDialogContentProps?.id).toBe("play-options-panel")
    expect(html).toMatch(/<div class="[^"]*dialog-sized dialog-l[ "][^>]*id="play-options-panel"/)
    expect(panelHtml).toMatch(/<div class="grid [^"]*sm:grid-cols-2/)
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

  it("Leiste: gleiche vier testIds in gleicher Reihenfolge", () => {
    const html = renderPlay(plainConfig)
    const footer = html.slice(html.indexOf('data-testid="action-footer-compact"'))
    expect([...footer.matchAll(/<button[^>]*data-testid="([^"]+)"/g)].map(([, id]) => id))
      .toEqual(["play-copy-btn", "play-copy-study-btn", "play-options-btn", "quizz-start-btn"])
  })
})

describe("ConfigSelectQuizz — Spieloptionen dialog draft pattern (star-brand.md, WP-1159)", () => {
  it("lists the options in today's order, new ones beside their relatives, without icons", async () => {
    // Teams, their number and the class are only there once they apply.
    stored.set("razzoozle_play_options_v1:ada", JSON.stringify({ teams: "self", classId: "7" }))
    await onPage(fullConfig, async (container) => {
      const order = [
        "play-scoring-mode", "play-time-limit", "experience-mode-select", "play-team-mode", "play-team-count",
        "play-klassen-mode", "class-select", "play-round-recap", "leaderboard-select", "endscreen-select",
        "select-quizz-participant-cap-setting", "play-sound",
      ]
      const panel = byId(container, "play-options-panel")!
      const shown = all(panel, () => true)
        .map((node) => node.getAttribute("data-testid") ?? node.getAttribute("id") ?? "")
        .filter((id) => order.includes(id))
      expect(shown).toEqual(order)
      // The cross that closes the dialog is the only icon.
      expect(all(panel, (node) => node.tagName === "SVG")).toHaveLength(1)
    })
  })

  it("renders Abbrechen and Optionen übernehmen in the shared dialog footer", () => {
    const html = renderPlay()

    expect(html).toContain('data-testid="play-options-cancel-btn"')
    expect(html).toContain('data-testid="play-options-apply-btn"')
    expect(html).toContain("manager:selectQuizz.applyOptions")

    const cancelIndex = html.indexOf('data-testid="play-options-cancel-btn"')
    const applyIndex = html.indexOf('data-testid="play-options-apply-btn"')
    expect(cancelIndex).toBeLessThan(applyIndex)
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

describe("ConfigSelectQuizz — Rückfrage beim Verwerfen", () => {
  it("fragt nach einer Änderung in der Reihenfolge Abbrechen, Verwerfen, Übernehmen", async () => {
    await onPage(plainConfig, async (container) => {
      const question = () => findElement(container, (node) => node.getAttribute("role") === "alertdialog")
      await clickOn(container, "play-options-btn")
      await escape(container)
      expect(question()).toBeUndefined()

      await clickOn(container, "play-options-btn")
      await flip(container, "play-time-limit")
      await escape(container)
      const labels = all(question()!, (node) => node.tagName === "BUTTON").flatMap(texts)
      expect(labels).toEqual([
        "common:cancel",
        "manager:selectQuizz.discardChangesDialog.discard",
        "manager:selectQuizz.discardChangesDialog.apply",
      ])

      // Cancel goes back to the options with the change still there.
      await React.act(async () => reactProps(all(question()!, (node) => node.tagName === "BUTTON")[0]).onClick({}))
      expect(question()).toBeUndefined()
      expect(byId(container, "play-options-panel")?.getAttribute("data-state")).toBe("open")
      expect(switchOf(container, "play-time-limit")["aria-checked"]).toBe(false)
    })
  })

  it("nur Zeitlimit geändert, Esc, Verwerfen → Start sendet kein timeLimit: false, Speicher unverändert", async () => {
    await onPage(plainConfig, async (container) => {
      await clickOn(container, "quizz-row-q-1")
      await clickOn(container, "play-options-btn")
      await flip(container, "play-time-limit")
      await escape(container)
      await press(container, "manager:selectQuizz.discardChangesDialog.discard")
      expect(stored.size).toBe(0)
      expect(byId(container, "play-options-panel")?.getAttribute("data-state")).toBe("closed")

      await clickOn(container, "quizz-start-btn")
      expect(creates()).toHaveLength(1)
      expect(creates()[0].selectedModes).not.toHaveProperty("timeLimit")
      expect(creates()[0].selectedModes.scoringMode).toBe("speed")

      // The next time the dialog opens it starts from what is in force.
      await clickOn(container, "play-options-btn")
      expect(switchOf(container, "play-time-limit")["aria-checked"]).toBe(true)
    })
  })

  it("ohne Zeitlimit steht Punkte fest auf der Richtigkeit, mit dem Grund darunter", async () => {
    await onPage(plainConfig, async (container) => {
      await clickOn(container, "play-options-btn")
      expect(chosen(container, "play-scoring-mode")).toBe("speed")
      expect(texts(container)).not.toContain("manager:play.timeLimitOff")
      await flip(container, "play-time-limit")
      expect(chosen(container, "play-scoring-mode")).toBe("accuracy")
      expect(reactProps(byId(container, "play-scoring-mode")!).disabled).toBe(true)
      expect(texts(container)).toContain("manager:play.timeLimitOff")
      // Back on, the earlier choice counts again.
      await flip(container, "play-time-limit")
      expect(chosen(container, "play-scoring-mode")).toBe("speed")
      await escape(container)
      expect(byId(container, "play-options-panel")?.getAttribute("data-state")).toBe("closed")
    })
  })

  it("lässt den Klassen-Modus nur mit einer Klasse übernehmen", async () => {
    await onPage(fullConfig, async (container) => {
      const apply = () => reactProps(byId(container, "play-options-apply-btn")!).disabled
      await clickOn(container, "quizz-row-q-1")
      await clickOn(container, "play-options-btn")
      await receive(EVENTS.CLASS.DATA, [])
      await choose(container, "play-klassen-mode", "on")
      expect(apply()).toBe(true)
      expect(texts(container)).toContain("manager:selectQuizz.klassenModeNeedsClass")
      await React.act(async () => reactProps(byId(container, "class-select")!).onChange({ target: { value: "7" } }))
      expect(apply()).toBe(false)
      await clickOn(container, "play-options-apply-btn")
      await clickOn(container, "quizz-start-btn")
      expect(creates()[0]).toMatchObject({ classId: 7, selectedModes: { klassen: true } })
    })
  })
})

describe("ConfigSelectQuizz — start option explanations (GK-06)", () => {
  /** The text a control of the dialog refers to. */
  const explanation = (container: DomElement, id: string) => {
    const described = byId(container, id)!.getAttribute("aria-describedby")
    return texts(findElement(container, (node) => node.getAttribute("id") === described)!)
  }

  it("explains a choice only where its name does not say it all", async () => {
    await onPage(fullConfig, async (container) => {
      for (const id of ["endscreen-select", "experience-mode-select", "play-scoring-mode", "play-team-mode"]) {
        expect(byId(container, id)!.getAttribute("aria-describedby"), id).toBeNull()
      }
      expect(texts(container).filter((text) => /[dD]escription|ActivateHint|recapClassicOnly/.test(text)))
        .toEqual(["manager:selectQuizz.playWithClassListDescription"])

      await choose(container, "endscreen-select", "private")
      await pickWorld(container, "pyramid_climb")
      expect(explanation(container, "endscreen-select")).toEqual(["manager:gameMode.endScreenModeDescription.private"])
      expect(explanation(container, "experience-mode-select"))
        .toEqual(["manager:selectQuizz.experienceMode.options.pyramid_climb.description"])
      expect(texts(container)).toContain("manager:play.recapClassicOnly")
      expect(switchOf(container, "play-round-recap").disabled).toBe(true)
    })
  })

  it("explains the class list in the start dialog and names the lobby action", async () => {
    await onPage(fullConfig, async (container) => {
      expect(explanation(container, "play-klassen-mode")).toEqual(["manager:selectQuizz.playWithClassListDescription"])
      expect(byId(container, "quizz-start-btn")?.getAttribute("aria-label")).toBe("manager:quizz.openLobby")
    })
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
        requestId: expect.any(Number),
      })

      await receive(EVENTS.GAME.ERROR_MESSAGE, "errors:game.serverBusy")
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

      await receive(EVENTS.GAME.ERROR_MESSAGE, "errors:game.serverBusy")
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
      const asked = () => findElement(container, (node) => node.getAttribute("role") === "alertdialog") !== undefined
      expect(asked()).toBe(true)
      expect(byId("play-options-panel")?.getAttribute("data-state")).toBe("open")

      // Dismissing the question keeps options open with the draft intact.
      const cancel = findElement(
        findElement(container, (node) => node.getAttribute("role") === "alertdialog")!,
        (node) => node.tagName === "BUTTON",
      )!
      await React.act(async () => reactProps(cancel).onClick({}))
      expect(asked()).toBe(false)
      expect(reactProps(radio("all")).checked).toBe(true)

      // Closing via Esc also asks.
      await escape(container)
      expect(asked()).toBe(true)

      // Discard ("Verwerfen") keeps committed state at "top5".
      await press(container, "manager:selectQuizz.discardChangesDialog.discard")
      expect(asked()).toBe(false)
      expect(byId("play-options-panel")?.getAttribute("data-state")).toBe("closed")

      await clickOn(container, "quizz-start-btn")
      expect(latestCreateModes()).toMatchObject({ leaderboard: "top5" })

      await receive(EVENTS.GAME.ERROR_MESSAGE, "errors:game.serverBusy")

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

describe("Optionen offen und gemerkt", () => {
  it("create trägt leaderboard, teamCount, timeLimit genau so", async () => {
    await onPage(plainConfig, async (container) => {
      await clickOn(container, "quizz-row-q-1")
      await choose(container, "start-sheet-teams", "auto")
      await choose(container, "start-sheet-team-count", 2)
      await clickOn(container, "play-options-btn")
      await flip(container, "play-time-limit")
      await clickOn(container, "play-options-apply-btn")
      await clickOn(container, "quizz-start-btn")
      expect(creates()).toStrictEqual([{
        quizzId: "q-1",
        selectedModes: {
          scoringMode: "accuracy", timeLimit: false, teamMode: true, teamAssignment: "auto", teamCount: 2,
          leaderboard: "top5", endScreen: "full",
        },
        classId: undefined,
        requestId: expect.any(Number),
      }])
    })
  })

  it("Änderung rechts gilt ohne Übernehmen, steht nach Neuladen noch da und erscheint im Fenster", async () => {
    await onPage(plainConfig, async (container) => {
      // Also without a chosen quiz.
      await choose(container, "start-sheet-end-screen", "top3")
      await unmount()

      const reloaded = await mount(<ConfigSelectQuizz />)
      expect(chosen(reloaded, "start-sheet-end-screen")).toBe("top3")
      await clickOn(reloaded, "play-options-btn")
      expect(chosen(reloaded, "endscreen-select")).toBe("top3")
      await escape(reloaded)
      await clickOn(reloaded, "quizz-row-q-1")
      await clickOn(reloaded, "quizz-start-btn")
      expect(creates()[0].selectedModes.endScreen).toBe("top3")
      await unmount()

      // Another account in the same browser starts from the defaults.
      useManagerStore.setState({ username: "bea" })
      expect(chosen(await mount(<ConfigSelectQuizz />), "start-sheet-end-screen")).toBe("full")
    })
  })

  it("rechts «Beste drei» gewählt, dann Fenster geöffnet, geändert, verworfen → «Beste drei» gilt weiter", async () => {
    await onPage(plainConfig, async (container) => {
      await choose(container, "start-sheet-end-screen", "top3")
      await clickOn(container, "play-options-btn")
      await choose(container, "endscreen-select", "private")
      expect(chosen(container, "start-sheet-end-screen")).toBe("top3")
      await escape(container)
      await press(container, "manager:selectQuizz.discardChangesDialog.discard")
      expect(chosen(container, "start-sheet-end-screen")).toBe("top3")
      expect(JSON.parse(stored.get("razzoozle_play_options_v1:ada")!).endScreen).toBe("top3")
    })
  })

  it("«Privat» steht in der Startnachricht, auch wenn der Server keine Schlussbilder nennt", async () => {
    await onPage({ ...plainConfig, endScreenModes: undefined }, async (container) => {
      await clickOn(container, "quizz-row-q-1")
      await choose(container, "start-sheet-end-screen", "private")
      await clickOn(container, "quizz-start-btn")
      expect(creates()[0].selectedModes.endScreen).toBe("private")
    })
  })

  it("gemerkte Klasse: der Start wartet auf die Klassenliste, eine Änderung rechts bewahrt sie", async () => {
    stored.set("razzoozle_play_options_v1:ada", JSON.stringify({ classId: "7" }))
    await onPage({ ...plainConfig, klassenEnabled: true }, async (container) => {
      await clickOn(container, "quizz-row-q-1")
      await expect(clickOn(container, "quizz-start-btn")).rejects.toThrow("is disabled")
      await choose(container, "start-sheet-leaderboard", "all")
      expect(JSON.parse(stored.get("razzoozle_play_options_v1:ada")!)).toMatchObject({ classId: "7", leaderboard: "all" })

      await receive(EVENTS.CLASS.DATA, [])
      await clickOn(container, "quizz-start-btn")
      expect(creates()).toMatchObject([{ classId: 7, selectedModes: { klassen: true, leaderboard: "all" } }])
    })
  })

  it("eine Klasse, die es nicht mehr gibt, lässt sich im Fenster nicht übernehmen", async () => {
    stored.set("razzoozle_play_options_v1:ada", JSON.stringify({ classId: "99" }))
    await onPage({ ...plainConfig, klassenEnabled: true }, async (container) => {
      await clickOn(container, "play-options-btn")
      await flip(container, "play-time-limit")
      await receive(EVENTS.CLASS.DATA, [])
      expect(reactProps(byId(container, "play-options-apply-btn")!).disabled).toBe(true)
      expect(texts(container)).toContain("manager:selectQuizz.klassenModeNeedsClass")
      await choose(container, "play-klassen-mode", "off")
      await clickOn(container, "play-options-apply-btn")
      expect(JSON.parse(stored.get("razzoozle_play_options_v1:ada")!)).toMatchObject({ classId: null, timeLimit: false })
    })
  })

  it("Übernehmen im Fenster ändert die rechte Seite", async () => {
    await onPage(plainConfig, async (container) => {
      await press(container, "manager:play.allOptions")
      expect(byId(container, "play-options-panel")?.getAttribute("data-state")).toBe("open")
      await choose(container, "leaderboard-select", "all")
      await choose(container, "play-team-mode", "self")
      await clickOn(container, "play-options-apply-btn")
      expect(chosen(container, "start-sheet-leaderboard")).toBe("all")
      expect(chosen(container, "start-sheet-teams")).toBe("self")
      expect(chosen(container, "start-sheet-team-count")).toBe(4)
    })
  })

  it("Pyramide im Fenster gewählt: Teams rechts steht fest auf Automatisch, mit worldTeams", async () => {
    await onPage({ ...plainConfig, experienceModesEnabled: fullConfig.experienceModesEnabled }, async (container) => {
      await clickOn(container, "play-options-btn")
      await pickWorld(container, "pyramid_climb")
      expect(chosen(container, "play-team-mode")).toBe("auto")
      // Not before «Optionen übernehmen».
      expect(chosen(container, "start-sheet-teams")).toBe("none")
      await clickOn(container, "play-options-apply-btn")
      expect(chosen(container, "start-sheet-teams")).toBe("auto")
      expect(reactProps(byId(container, "start-sheet-teams")!).disabled).toBe(true)
      expect(texts(byId(container, "start-sheet")!)).toContain("manager:play.worldTeams")
      expect(byId(container, "start-sheet-leaderboard")).toBeUndefined()
    })
  })

  it("eine im Fenster nur ausprobierte Spielwelt ändert die Teams nicht", async () => {
    await onPage({ ...plainConfig, experienceModesEnabled: fullConfig.experienceModesEnabled }, async (container) => {
      await clickOn(container, "play-options-btn")
      await pickWorld(container, "pyramid_climb")
      await pickWorld(container, "classic")
      expect(chosen(container, "play-team-mode")).toBe("none")
      await escape(container)
      expect(byId(container, "play-options-panel")?.getAttribute("data-state")).toBe("closed")
    })
  })

  it("genau ein Startknopf auf der Seite", async () => {
    await onPage(plainConfig, async (container) => {
      await clickOn(container, "quizz-row-q-1")
      const starts = all(container, (node) =>
        node.tagName === "BUTTON" &&
        [node.getAttribute("aria-label"), ...texts(node)].some((text) => /openLobby|startGame/.test(text ?? "")))
      expect(starts.map((node) => node.getAttribute("data-testid"))).toEqual(["quizz-start-btn"])
      expect(all(byId(container, "start-sheet")!, (node) => /\bbutton-primary\b/.test(node.getAttribute("class") ?? ""))).toEqual([])
    })
  })

  it("Schulmodus aus: weder Klasse noch Auftrag im DOM", () => {
    const html = renderPlay(plainConfig)
    expect(html).not.toMatch(/klass|class-select|assignment|Klasse/i)
    expect(renderPlay({ ...plainConfig, klassenEnabled: true })).toMatch(/play-klassen-mode[\s\S]*play-assignment-btn/)
  })
})

describe("Quizliste auf Spielen", () => {
  it("zeigt Fragenzahl und Tag und sortiert wie auf Quiz, mit derselben gemerkten Wahl", async () => {
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    const quizz: QuizzMeta[] = [
      { id: "a", subject: "Alpen", questionCount: 20, updatedAt: "2025-01-05T10:00:00Z" },
      { id: "b", subject: "Brüche", questionCount: 12, updatedAt: yesterday.toISOString() },
    ]
    await onPage({ ...plainConfig, quizz }, async (container) => {
      const rows = (page = container) => all(page, (node) => (node.getAttribute("data-testid") ?? "").startsWith("quizz-row-"))
        .map((node) => node.getAttribute("data-testid"))
      expect(rows()).toEqual(["quizz-row-b", "quizz-row-a"])
      expect(texts(byId(container, "quizz-row-b")!).join("")).toBe("Brüche12 Fragen · bearbeitet gestern")

      const sort = findElement(container, (node) => node.getAttribute("id") === "quizz-sort")!
      await React.act(async () => reactProps(sort).onChange({ target: { value: "name-asc" } }))
      expect(stored.get("razzoozle_quiz_sort_v1:ada")).toBe("name-asc")
      // Mounted anew: the DOM of these tests cannot move a row.
      await unmount()
      const reloaded = await mount(<ConfigSelectQuizz />)
      expect(rows(reloaded)).toEqual(["quizz-row-a", "quizz-row-b"])
    })
  })

  it("findet jedes gesuchte Wort in beliebiger Reihenfolge", async () => {
    await onPage(plainConfig, async (container) => {
      const field = findElement(container, (node) => node.getAttribute("id") === "play-quizz-search")!
      await React.act(async () => reactProps(field).onChange({ target: { value: "bee geo" } }))
      expect(byId(container, "quizz-row-q-1")).toBeDefined()
    })
  })

  it("drei leere Zustände: je ein Satz, ein Knopf, richtiges Ziel", async () => {
    /** Sentences and buttons between the page title and the action bar. */
    const body = (container: DomElement) => {
      const page = byId(container, "play-page")!
      return {
        buttons: all(page, (node) => node.tagName === "BUTTON").flatMap(texts),
        sentences: all(page, (node) => node.tagName === "P").flatMap(texts),
        sheet: byId(container, "start-sheet"),
      }
    }

    await onPage({ ...plainConfig, quizz: [] }, async (container) => {
      expect(body(container)).toEqual({ buttons: ["manager:play.create"], sentences: ["manager:play.empty"], sheet: undefined })
      await press(container, "manager:play.create")
      expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/manager/quizz" })
    })
    await onPage({ ...plainConfig, quizz: [{ ...QUIZZ, archived: true }] }, async (container) => {
      expect(body(container)).toEqual({ buttons: ["manager:play.openArchive"], sentences: ["manager:play.onlyArchived"], sheet: undefined })
      await press(container, "manager:play.openArchive")
      expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/manager/config/$tab", params: { tab: "quiz" } })
    })
    await onPage(plainConfig, async (container) => {
      const focus = vi.fn()
      Object.assign(document, { getElementById: (id: string) => id === "play-quizz-search" ? { focus } : null })
      const field = findElement(container, (node) => node.getAttribute("id") === "play-quizz-search")!
      await React.act(async () => reactProps(field).onChange({ target: { value: "Vulkane" } }))
      expect(body(container)).toEqual({
        buttons: ["manager:play.clearSearch"], sentences: ["Nichts gefunden zu «Vulkane»."], sheet: undefined,
      })
      await press(container, "manager:play.clearSearch")
      expect(reactProps(field).value).toBe("")
      expect(byId(container, "quizz-row-q-1")).toBeDefined()
      expect(focus).toHaveBeenCalledOnce()
    })
  })
})

describe("Weiterspielen und nochmals spielen", () => {
  const game = { gameId: "g-1", inviteCode: "123456", subject: "Brüche", playerCount: 3, started: true, managerConnected: true, createdAt: 1, own: true }
  const foreign = { ...game, gameId: "g-9", subject: "Fremdes Quiz", createdAt: 9, own: false }
  const listRequests = () => mockedEmit.mock.calls.filter(([event]) => event === EVENTS.MANAGER.LIST_GAMES).length
  const running = "Dein Spiel «Brüche» läuft noch."

  it("bietet das eigene laufende Spiel über der Liste an", async () => {
    await onPage(plainConfig, async (container) => {
      expect(mockedEmit).toHaveBeenCalledWith(EVENTS.MANAGER.LIST_GAMES)
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      expect(buttonNamed(container, "manager:play.resume")).toBeUndefined()

      // An admin gets every game. Without the mark nothing says whose it is.
      await receive(EVENTS.MANAGER.GAMES_DATA, [foreign, { ...foreign, own: undefined }])
      expect(buttonNamed(container, "manager:play.resume")).toBeUndefined()

      await receive(EVENTS.MANAGER.GAMES_DATA, [game, { ...game, gameId: "g-2", inviteCode: "654321", subject: "Vulkane", createdAt: 2 }, foreign])
      expect(texts(container)).toContain("Dein Spiel «Vulkane» läuft noch.")
      await press(container, "manager:play.resume")
      expect(useManagerStore.getState()).toMatchObject({ gameId: "g-2", inviteCode: "654321" })
      expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/party/manager/$gameId", params: { gameId: "g-2" } })
    })
  })

  it("ended mit Kennung führt zum Ergebnis, ohne Kennung sagt es, wo es steht", async () => {
    search = { ended: "r-1" }
    await onPage(plainConfig, async (container) => {
      expect(texts(container)).toContain("manager:after.ended")
      await press(container, "manager:after.result")
      expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/manager/config/$tab", params: { tab: "results" }, search: { result: "r-1" } })
    })
    search = { ended: "" }
    stubStorage()
    await onPage(plainConfig, async (container) => {
      expect(texts(container)).toContain("manager:after.endedNoResult")
      expect(texts(container)).not.toContain("manager:after.ended")
      expect(buttonNamed(container, "manager:after.result")).toBeUndefined()
    })
  })

  const twice = <React.StrictMode><ConfigSelectQuizz /></React.StrictMode>
  const removesAgain = () => {
    const calls = navigate.mock.calls.map(([target]) => target)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ to: "/manager/config/$tab", params: { tab: "play" }, replace: true })
    expect(calls[0].search({ again: "q-1", ended: "" })).toEqual({ again: undefined, ended: "" })
  }

  it("again löst genau ein game:create aus, auch bei doppeltem Rendern", async () => {
    savePlayOptions("ada", {
      scoringMode: "speed", teams: "self", teamCount: 3, leaderboard: "all", endScreen: "top3", timeLimit: true,
      roundRecap: false, participantCap: null, experienceMode: "classic", classId: null,
    })
    search = { again: "q-1" }
    await onPage(plainConfig, async (container) => {
      // The list of running games is late.
      expect(creates()).toEqual([])
      await receive(EVENTS.MANAGER.GAMES_DATA, [foreign])
      expect(creates()).toEqual([{
        quizzId: "q-1",
        selectedModes: { scoringMode: "speed", teamMode: true, teamAssignment: "self", teamCount: 3, leaderboard: "all", endScreen: "top3" },
        requestId: expect.any(Number),
      }])
      removesAgain()
      expect(reactProps(byId(container, "quizz-row-q-1")!)["aria-checked"]).toBe(true)

      // The address still names the quiz for a moment; new data renders the page again.
      currentUseConfig.mockReturnValue({ ...plainConfig })
      await receive(EVENTS.MANAGER.GAMES_DATA, [foreign])
      expect(creates()).toHaveLength(1)

      // A second «Nochmals spielen» for the same quiz counts again.
      await receive(EVENTS.GAME.ERROR_MESSAGE, "errors:game.serverBusy")
      search = {}
      await receive(EVENTS.MANAGER.GAMES_DATA, [game])
      expect(creates()).toHaveLength(1)
      search = { again: "q-1" }
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      expect(creates()).toHaveLength(2)
    }, twice)
  })

  it("again startet nichts, solange ein eigenes Spiel läuft, auch nicht mit dem Startknopf", async () => {
    search = { again: "q-1" }
    await onPage(plainConfig, async (container) => {
      await receive(EVENTS.MANAGER.GAMES_DATA, [game, foreign])
      removesAgain()
      expect(alerts(container)).toContain(running)
      expect(reactProps(byId(container, "quizz-row-q-1")!)["aria-checked"]).toBe(true)

      await clickOn(container, "quizz-start-btn")
      await receive(EVENTS.MANAGER.GAMES_DATA, [game, foreign])
      expect(creates()).toEqual([])

      // Ended in the meantime, for example under «Laufende Spiele» on another device.
      await clickOn(container, "quizz-start-btn")
      await receive(EVENTS.MANAGER.GAMES_DATA, [foreign])
      expect(creates()).toHaveLength(1)
    }, twice)
  })

  it("nach einem Verbindungsabbruch prüft der zweite Klick zuerst die laufenden Spiele", async () => {
    await onPage(plainConfig, async (container) => {
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      await clickOn(container, "quizz-row-q-1")
      await clickOn(container, "quizz-start-btn")
      expect(creates()).toHaveLength(1)

      await React.act(async () => setConnected(false))
      expect(alerts(container)).toEqual([errorsDe.connection.interrupted])
      await React.act(async () => setConnected(true))
      const asked = listRequests()
      await clickOn(container, "quizz-start-btn")
      expect(listRequests()).toBe(asked + 1)
      expect(creates()).toHaveLength(1)

      // The server had opened the lobby. Only its answer was lost.
      await receive(EVENTS.MANAGER.GAMES_DATA, [game])
      expect(creates()).toHaveLength(1)
      expect(alerts(container)).toEqual([running, "manager:play.resume"])

      await clickOn(container, "quizz-start-btn")
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      expect(creates()).toHaveLength(2)
    })
  })

  it("wiederholt einen Start ohne Antwort mit derselben Nummer, auch nach einem Reiterwechsel", async () => {
    await onPage(plainConfig, async (container) => {
      await clickOn(container, "quizz-row-q-1")
      await clickOn(container, "quizz-start-btn")
      await React.act(async () => setConnected(false))
      await React.act(async () => setConnected(true))
      await clickOn(container, "quizz-start-btn")
      // Empty: the first start may still wait for the database.
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      const [first, repeated] = creates()
      expect(repeated.requestId).toBe(first.requestId)

      await unmount()
      search = { again: "q-1" }
      await mount(<ConfigSelectQuizz />)
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      expect(creates()[2].requestId).toBe(first.requestId)

      await receive(EVENTS.MANAGER.GAME_CREATED, { gameId: "g-1", inviteCode: "123456", requestId: first.requestId })
      expect(navigate).toHaveBeenLastCalledWith({ to: "/party/manager/$gameId", params: { gameId: "g-1" } })
      await unmount()
      search = {}
      const next = await mount(<ConfigSelectQuizz />)
      await clickOn(next, "quizz-row-q-1")
      await clickOn(next, "quizz-start-btn")
      expect(creates()[3].requestId).not.toBe(first.requestId)
    })
  })

  it("ein unterbrochener Start prüft auch nach einem Reiterwechsel zuerst die laufenden Spiele", async () => {
    const interrupt = async () => {
      await React.act(async () => setConnected(false))
      await React.act(async () => setConnected(true))
      await unmount()
      search = {}
      const returned = await mount(<ConfigSelectQuizz />)
      await clickOn(returned, "quizz-row-q-1")
      await clickOn(returned, "quizz-start-btn")
      return returned
    }
    await onPage(plainConfig, async (container) => {
      await clickOn(container, "quizz-row-q-1")
      await clickOn(container, "quizz-start-btn")
      const returned = await interrupt()
      expect(creates()).toHaveLength(1)
      await receive(EVENTS.MANAGER.GAMES_DATA, [game])
      expect(creates()).toHaveLength(1)
      expect(alerts(returned)).toContain(running)
    })

    // Interrupted while «Spielen» was still waiting for the list.
    forgetStart()
    stubStorage()
    search = { again: "q-1" }
    await onPage(plainConfig, async () => {
      await interrupt()
      expect(creates()).toEqual([])
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      expect(creates()).toHaveLength(1)
    })
  })

  it("ein anderes Quiz nach einem Abbruch ist ein neuer Start mit eigener Nummer", async () => {
    await onPage({ ...plainConfig, quizz: [QUIZZ, { ...QUIZZ, id: "q-2" }] }, async (container) => {
      await clickOn(container, "quizz-row-q-1")
      await clickOn(container, "quizz-start-btn")
      await React.act(async () => setConnected(false))
      await React.act(async () => setConnected(true))
      await clickOn(container, "quizz-row-q-2")
      await clickOn(container, "quizz-start-btn")
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      const [first, other] = creates()
      expect(other.quizzId).toBe("q-2")
      expect(other.requestId).not.toBe(first.requestId)
    })
  })

  it("eine Antwort ohne Nummer öffnet nur den einzigen offenen Start", async () => {
    const start = async (container: Container) => {
      await clickOn(container, "quizz-row-q-1")
      await clickOn(container, "quizz-start-btn")
    }
    const answer = (gameId: string) => receive(EVENTS.MANAGER.GAME_CREATED, { gameId, inviteCode: "123456" })
    await onPage(plainConfig, async (container) => {
      await start(container)
      await unmount()
      const again = await mount(<ConfigSelectQuizz />)
      await start(again)
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      // An older server: this may be the late answer to the first start.
      await answer("g-first")
      expect(navigate).not.toHaveBeenCalled()

      // Nothing can end the wait any more, so the button is free, but asks first.
      await clickOn(again, "quizz-start-btn")
      expect(creates()).toHaveLength(2)
      await unmount()

      // Answers do not outlive their connection.
      mockedSocket.id = "another-socket"
      await start(await mount(<ConfigSelectQuizz />))
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      await answer("g-only")
      expect(navigate).toHaveBeenCalledExactlyOnceWith({ to: "/party/manager/$gameId", params: { gameId: "g-only" } })
    })
  })

  it("bricht die Verbindung während der Prüfung ab, startet eine späte Liste nichts", async () => {
    search = { again: "q-1" }
    await onPage(plainConfig, async (container) => {
      await React.act(async () => setConnected(false))
      expect(alerts(container)).toEqual([errorsDe.connection.interrupted])
      await React.act(async () => setConnected(true))
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      expect(creates()).toEqual([])
    }, twice)
  })

  it.each([2, undefined] as const)("gameCreated öffnet den Warteraum der eigenen Anfrage mit Teamzahl %s", async (teamCount) => {
    const created = (gameId: string, requestId?: number) =>
      receive(EVENTS.MANAGER.GAME_CREATED, { gameId, inviteCode: "123456", requestId, ...(teamCount && { teamCount }) })
    const opened = () => navigate.mock.calls.map(([target]) => target)
    useManagerStore.setState({ gameId: null, inviteCode: null, status: null })
    await onPage(plainConfig, async (container) => {
      await created("g-unasked")
      expect(opened()).toEqual([])

      await clickOn(container, "quizz-row-q-1")
      await clickOn(container, "quizz-start-btn")
      const { requestId } = creates()[0]
      await created("g-earlier", requestId - 1)
      expect(opened()).toEqual([])
      expect(useManagerStore.getState().gameId).toBeNull()

      await created("g-mine", requestId)
      expect(opened()).toEqual([{ to: "/party/manager/$gameId", params: { gameId: "g-mine" } }])
      expect(useManagerStore.getState()).toMatchObject({
        gameId: "g-mine",
        inviteCode: "123456",
        status: { name: "SHOW_ROOM", data: { text: "game:waitingForPlayers", inviteCode: "123456", teamCount } },
      })
    })
  })

  it("gameCreated zu einer abgebrochenen Anfrage wechselt nicht und zeigt das Spiel als laufend", async () => {
    await onPage(plainConfig, async (container) => {
      await clickOn(container, "quizz-row-q-1")
      await clickOn(container, "quizz-start-btn")
      const { requestId } = creates()[0]
      await React.act(async () => setConnected(false))
      await React.act(async () => setConnected(true))
      const asked = listRequests()
      await receive(EVENTS.MANAGER.GAME_CREATED, { gameId: "g-1", inviteCode: "123456", requestId })
      expect(navigate).not.toHaveBeenCalled()
      expect(listRequests()).toBe(asked + 1)
      await receive(EVENTS.MANAGER.GAMES_DATA, [game])
      expect(texts(container)).toContain(running)
    })
  })

  it("again: gelöschtes Quiz zeigt den Grund und startet nicht", async () => {
    search = { again: "q-gone" }
    await onPage(plainConfig, async (container) => {
      expect(alerts(container)).toEqual([errorsDe.quizz.notFound])
      expect(creates()).toEqual([])
      expect(navigate).toHaveBeenCalledOnce()
    }, twice)
  })

  it("again: Ablehnung zeigt den Grund, das Quiz bleibt gewählt, nichts wiederholt sich", async () => {
    search = { again: "q-1" }
    await onPage(plainConfig, async (container) => {
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      await receive(EVENTS.GAME.ERROR_MESSAGE, "errors:game.serverBusy")
      expect(alerts(container)).toEqual([joinDe.game.serverBusy])
      expect(reactProps(byId(container, "quizz-row-q-1")!)["aria-checked"]).toBe(true)
      expect(creates()).toHaveLength(1)
    }, twice)
  })

  it("again: Verbindungsabbruch zeigt den Grund und startet nach dem Verbinden nicht von selbst", async () => {
    search = { again: "q-1" }
    await onPage(plainConfig, async (container) => {
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      await React.act(async () => setConnected(false))
      expect(alerts(container)).toEqual([errorsDe.connection.interrupted])
      await React.act(async () => setConnected(true))
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      expect(creates()).toHaveLength(1)
      expect(reactProps(byId(container, "quizz-row-q-1")!)["aria-checked"]).toBe(true)
      await clickOn(container, "quizz-start-btn")
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      expect(creates()).toHaveLength(2)
    }, twice)
  })

  it("again wartet mit gemerkter Klasse auf die Klassenliste", async () => {
    stored.set("razzoozle_play_options_v1:ada", JSON.stringify({ classId: "7" }))
    search = { again: "q-1" }
    await onPage({ ...plainConfig, klassenEnabled: true }, async () => {
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      expect(creates()).toEqual([])
      await receive(EVENTS.CLASS.DATA, [])
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      expect(creates()).toMatchObject([{ quizzId: "q-1", classId: 7, selectedModes: { klassen: true } }])
    })
  })

  it("again: Verbindungsabbruch vor der ersten Klassenliste beendet den Versuch", async () => {
    stored.set("razzoozle_play_options_v1:ada", JSON.stringify({ classId: "7" }))
    search = { again: "q-1" }
    await onPage({ ...plainConfig, klassenEnabled: true }, async (container) => {
      expect(navigate).not.toHaveBeenCalled()
      await React.act(async () => setConnected(false))
      expect(alerts(container)).toEqual([errorsDe.connection.offline])
      removesAgain()
      expect(reactProps(byId(container, "quizz-row-q-1")!)["aria-checked"]).toBe(true)

      await React.act(async () => setConnected(true))
      await receive(EVENTS.CLASS.DATA, [])
      expect(creates()).toEqual([])
      await clickOn(container, "quizz-start-btn")
      await receive(EVENTS.MANAGER.GAMES_DATA, [])
      expect(creates()).toMatchObject([{ quizzId: "q-1", classId: 7 }])
    }, twice)
  })
})
