// AF-compact WP-0 — proof of production callsite wiring without modal side effects.

import { renderToStaticMarkup } from "react-dom/server"
import { createRoot, type Root } from "react-dom/client"
import { act, type ReactNode } from "react"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import type { ManagerConfig } from "@razzoozle/common/types/manager"

// The shell mock can embed the production footer host. Off unless a test
// turns it on, so the static markup cases stay free of host effects.
const hostProbe = vi.hoisted(() => ({
  registerId: "",
  useRealHost: false,
  // Real ConsoleShell plus one real tab. The stand-in shell copies
  // footerPolicy itself, so it cannot catch a dropped forward or a footer
  // the production tab registers.
  useRealShell: false,
  useRealRunning: false,
}))

let activeTab = "users"
interface CapturedShellProps {
  children?: ReactNode
  activeKey?: string
  footerPolicy?: string
  variant?: string
}

let shellProps: CapturedShellProps = {}
let Configurations: typeof import("../index").default

vi.mock("@tanstack/react-router", () => ({
  useParams: () => ({ tab: activeTab }),
  useNavigate: () => vi.fn(),
}))

// Real ConsoleShell pulls motion and Radix. Same node-env stand-ins as
// ConsoleShell.drawer.test.tsx — they do not forward footerPolicy.
vi.mock("motion/react", () => ({
  useReducedMotion: () => true,
  motion: {
    section: ({
      children,
      className,
    }: {
      children?: ReactNode
      className?: string
    }) => <section className={className}>{children}</section>,
  },
}))

vi.mock("@radix-ui/react-dialog", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    Root: Pass,
    Trigger: Pass,
    Portal: Pass,
    Overlay: () => null,
    Title: Pass,
    Close: Pass,
    Content: ({
      children,
      className,
    }: {
      children?: ReactNode
      className?: string
    }) => (
      <div data-testid="drawer" className={className}>
        {children}
      </div>
    ),
  }
})

vi.mock("@radix-ui/react-dropdown-menu", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    Root: Pass,
    Trigger: Pass,
    Portal: Pass,
    Label: Pass,
    Item: Pass,
    Content: ({
      children,
      className,
    }: {
      children?: ReactNode
      className?: string
    }) => (
      <div data-testid="admin-menu" className={className}>
        {children}
      </div>
    ),
  }
})

vi.mock("@radix-ui/react-alert-dialog", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return {
    Root: Pass,
    Trigger: Pass,
    Portal: Pass,
    Overlay: () => null,
    Title: Pass,
    Description: Pass,
    Cancel: Pass,
    Action: Pass,
    Content: Pass,
  }
})

vi.mock(
  "@razzoozle/web/features/manager/components/console/ConsoleShell",
  async () => {
    const React = await import("react")
    const actual = await vi.importActual<
      typeof import("@razzoozle/web/features/manager/components/console/ConsoleShell")
    >("@razzoozle/web/features/manager/components/console/ConsoleShell")
    const { ActionFooterHostProvider, useActionFooterHost } = await import(
      "@razzoozle/web/features/manager/contexts/action-footer-host-context"
    )

    // Registers through the host the shell would provide. Depends on
    // `register` (stable), not the whole host — the host object changes
    // whenever the registration count changes.
    function FooterProbe({ registerId }: { registerId: string }) {
      const host = useActionFooterHost()
      React.useLayoutEffect(() => {
        if (!registerId) return
        return host.register(registerId)
      }, [host.register, registerId])
      return null
    }

    const RealShell = actual.default as (
      props: CapturedShellProps,
    ) => ReturnType<typeof React.createElement>

    return {
      default: (props: CapturedShellProps) => {
        shellProps = props
        if (hostProbe.useRealShell) return <RealShell {...props} />
        const body = (
          <div data-testid="console-shell-mock">
            <div data-testid="console-shell-children">{props.children}</div>
          </div>
        )
        if (!hostProbe.useRealHost) return body
        const footerPolicy =
          props.footerPolicy === "required" ||
          props.footerPolicy === "optional" ||
          props.footerPolicy === "none"
            ? props.footerPolicy
            : undefined
        return (
          <ActionFooterHostProvider
            activeKey={props.activeKey ?? ""}
            footerPolicy={footerPolicy}
            variant={props.variant === "compact" ? "compact" : "default"}
            strict
          >
            <FooterProbe registerId={hostProbe.registerId} />
            {body}
          </ActionFooterHostProvider>
        )
      },
    }
  },
)

const data: ManagerConfig = {
  quizz: [],
  submissions: [],
  results: [],
}

vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigUsers",
  () => ({
    default: () => <div data-testid="users-view" />,
  }),
)

vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigSelectQuizz",
  () => ({
    default: () => <div data-testid="play-view" />,
  }),
)

vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigCatalog",
  () => ({
    default: () => <div data-testid="catalog-view" />,
  }),
)
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigAchievements",
  () => ({
    default: () => <div />,
  }),
)
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigAI",
  () => ({
    default: () => <div />,
  }),
)
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigDev",
  () => ({
    default: () => <div />,
  }),
)
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigGameMode",
  () => ({
    default: () => <div />,
  }),
)
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigManageQuizz",
  () => ({
    default: () => <div />,
  }),
)
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigMedia",
  () => ({
    default: () => <div />,
  }),
)
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigProfile",
  () => ({
    default: () => <div />,
  }),
)
vi.mock("@razzoozle/web/components/LanguageSwitcher", () => ({
  default: () => <div />,
}))

vi.mock(
  "@razzoozle/web/features/manager/components/console/RunningGamesSection",
  async () => {
    const React = await import("react")
    const actual = await vi.importActual<
      typeof import("@razzoozle/web/features/manager/components/console/RunningGamesSection")
    >("@razzoozle/web/features/manager/components/console/RunningGamesSection")
    return {
      default: () =>
        hostProbe.useRealRunning
          ? React.createElement(actual.default)
          : React.createElement("div"),
    }
  },
)
vi.mock("@razzoozle/web/features/game/stores/manager", async () => {
  const actual = await vi.importActual<
    typeof import("@razzoozle/web/features/game/stores/manager")
  >("@razzoozle/web/features/game/stores/manager")
  return {
    ...actual,
    useManagerStore: Object.assign(() => ({
      role: "admin",
      username: "admin",
      logout: vi.fn(),
    }), { subscribe: actual.useManagerStore.subscribe }),
  }
})

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({
    socket: { emit: vi.fn(), on: vi.fn(), off: vi.fn() },
    isConnected: false,
  }),
  useEvent: () => {},
}))

vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  ConfigProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useConfig: () => ({ submissions: [], devMode: false, klassenEnabled: false }),
}))

vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigResults",
  () => ({
    default: () => <div />,
  }),
)
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigSubmissions",
  () => ({
    default: () => <div />,
  }),
)
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigTheme",
  () => ({
    default: () => <div />,
  }),
)
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigKlassen",
  () => ({
    default: () => <div />,
  }),
)
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/ConfigSchueler",
  () => ({
    default: () => <div />,
  }),
)
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/labels/ConfigLabels",
  () => ({
    default: () => <div />,
  }),
)
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

beforeAll(async () => {
  ;({ default: Configurations } = await import("../index"))
})

const renderConfigs = (tab: string) => {
  shellProps = {}
  activeTab = tab
  hostProbe.useRealHost = false
  hostProbe.useRealShell = false
  hostProbe.useRealRunning = false
  hostProbe.registerId = ""
  const markup = renderToStaticMarkup(<Configurations data={data} />)
  return markup
}

type HostDomElement = {
  nodeType: number
  nodeName: string
  tagName: string
  parentNode: HostDomElement | null
  ownerDocument: HostDomDocument
  children: unknown[]
  className: string
  textContent: string
  nodeValue: string
  style: { setProperty: () => void; getPropertyValue: () => string }
  appendChild: (child: unknown) => unknown
  insertBefore: (child: unknown, before: unknown) => unknown
  removeChild: (child: unknown) => unknown
  addEventListener: () => void
  removeEventListener: () => void
  scrollTo: () => void
  setAttribute: (name: string, value: string) => void
  getAttribute: (name: string) => string | null
  removeAttribute: (name: string) => void
  remove: () => void
}

type HostDomDocument = {
  nodeType: number
  visibilityState: string
  activeElement: HostDomElement | null
  body: HostDomElement
  documentElement: HostDomElement
  defaultView: HostDomWindow
  createElement: (tag: string) => HostDomElement
  createElementNS: (namespace: string, tag: string) => HostDomElement
  createTextNode: (text: string) => HostDomElement
  addEventListener: () => void
  removeEventListener: () => void
}

type HostDomWindow = {
  document: HostDomDocument
  HTMLIFrameElement: new () => object
  setTimeout: typeof setTimeout
  clearTimeout: typeof clearTimeout
  matchMedia: (query: string) => {
    matches: boolean
    media: string
    addEventListener: () => void
    removeEventListener: () => void
  }
  localStorage: {
    getItem: (key: string) => string | null
    setItem: (key: string, value: string) => void
    removeItem: (key: string) => void
  }
  addEventListener: () => void
  removeEventListener: () => void
}

function installHostDom(): HostDomElement {
  const win = {} as HostDomWindow
  const doc = {} as HostDomDocument
  const create = (tag: string): HostDomElement => {
    const children: unknown[] = []
    const attributes = new Map<string, string>()
    const element: HostDomElement = {
      nodeType: 1,
      nodeName: tag.toUpperCase(),
      tagName: tag.toUpperCase(),
      parentNode: null,
      ownerDocument: doc,
      children,
      className: "",
      textContent: "",
      nodeValue: "",
      style: { setProperty: () => {}, getPropertyValue: () => "" },
      appendChild(child) {
        if (isHostElement(child)) child.parentNode = element
        children.push(child)
        return child
      },
      insertBefore(child, before) {
        void before
        return element.appendChild(child)
      },
      removeChild(child) {
        const index = children.indexOf(child)
        if (index >= 0) {
          children.splice(index, 1)
          if (isHostElement(child)) child.parentNode = null
        }
        return child
      },
      addEventListener() {},
      removeEventListener() {},
      scrollTo() {},
      setAttribute(name, value) {
        attributes.set(name, value)
      },
      getAttribute(name) {
        return attributes.get(name) ?? null
      },
      removeAttribute(name) {
        attributes.delete(name)
      },
      remove() {
        element.parentNode?.removeChild(element)
      },
    }
    return element
  }

  win.document = doc
  win.HTMLIFrameElement = class HTMLIFrameElement {
    readonly tagName = "IFRAME"
  }
  win.setTimeout = globalThis.setTimeout.bind(globalThis)
  win.clearTimeout = globalThis.clearTimeout.bind(globalThis)
  win.matchMedia = () => ({
    matches: false,
    media: "",
    addEventListener() {},
    removeEventListener() {},
  })
  win.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  }
  win.addEventListener = () => {}
  win.removeEventListener = () => {}
  doc.nodeType = 9
  doc.visibilityState = "visible"
  doc.activeElement = null
  doc.defaultView = win
  doc.createElement = create
  doc.createElementNS = (_namespace: string, tag: string) => create(tag)
  doc.createTextNode = (text) => {
    const node = create("#text")
    node.nodeType = 3
    node.nodeName = "#text"
    node.textContent = text
    node.nodeValue = text
    return node
  }
  doc.addEventListener = () => {}
  doc.removeEventListener = () => {}
  doc.documentElement = create("html")
  doc.body = create("body")
  doc.documentElement.appendChild(doc.body)
  vi.stubGlobal("window", win)
  vi.stubGlobal("document", doc)
  vi.stubGlobal("HTMLElement", class HTMLElement {})
  vi.stubGlobal("Node", class Node {})
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = create("div")
  doc.body.appendChild(container)
  return container
}

function collectText(node: unknown): string {
  if (!isHostElement(node)) return ""
  if (node.nodeType === 3) return node.textContent || node.nodeValue
  let nested = ""
  for (const child of node.children) nested += collectText(child)
  // React sets textContent on a host node when it does not append a text child.
  return nested || node.textContent
}

function hasTestId(node: unknown, id: string): boolean {
  if (!isHostElement(node)) return false
  if (node.getAttribute("data-testid") === id) return true
  return node.children.some((child) => hasTestId(child, id))
}

function isHostElement(value: unknown): value is HostDomElement {
  return (
    typeof value === "object" &&
    value !== null &&
    "parentNode" in value &&
    "nodeType" in value
  )
}

async function flushHostTurn() {
  await act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0)
    })
  })
  await act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0)
    })
  })
}

describe("configurations footer variants", () => {
  it("registers users tab as compact and render-users view", () => {
    const html = renderConfigs("users")
    expect(html).toContain('data-testid="users-view"')
    expect(shellProps.variant).toBe("compact")
    expect(shellProps.footerPolicy).toBe("required")
  })

  it("opts play tab into compact footer variant and keeps play list view", () => {
    const html = renderConfigs("play")
    expect(html).toContain('data-testid="play-view"')
    expect(shellProps.variant).toBe("compact")
    expect(shellProps.footerPolicy).toBe("required")
  })

  it("pins BUILTIN_TABS play entry to compact variant", async () => {
    const { BUILTIN_TABS } = await import("../index")
    const play = BUILTIN_TABS.find((tab) => tab.key === "play")
    expect(play).toBeDefined()
    // WP wp-ea1a389d5d03 — six control families now live in page content,
    // so the play tab no longer needs the full ActionFooter markup; it opts
    // into the compact icon bar instead.
    expect(play?.actionFooterVariant).toBe("compact")
    expect(play?.actionFooter).toBe("required")
  })

  it("registers catalog tab as compact and keeps actionFooter required", () => {
    const html = renderConfigs("catalog")
    expect(html).toContain('data-testid="catalog-view"')
    expect(shellProps.variant).toBe("compact")
    expect(shellProps.footerPolicy).toBe("required")
  })
})

const TABS_WITHOUT_FOOTER_ACTIONS = ["results", "gamemode", "running"] as const

describe("tabs without footer actions", () => {
  it("passes actionFooter none with a reason for results, gamemode and running", async () => {
    const { BUILTIN_TABS } = await import("../index")
    for (const key of TABS_WITHOUT_FOOTER_ACTIONS) {
      const tab = BUILTIN_TABS.find((entry) => entry.key === key)
      expect(tab?.actionFooter).toBe("none")
      if (tab?.actionFooter !== "none") continue
      expect(tab.actionFooterReason.trim().length).toBeGreaterThan(0)
      renderConfigs(key)
      expect(shellProps.footerPolicy).toBe("none")
    }
  })

  describe("real host on tab switch", () => {
    let root: Root | null = null
    let hostContainer: HostDomElement | null = null

    beforeEach(() => {
      hostProbe.useRealHost = true
      hostProbe.useRealShell = false
      hostProbe.useRealRunning = false
      hostProbe.registerId = ""
      hostContainer = installHostDom()
      root = createRoot(hostContainer as unknown as HTMLElement)
    })

    afterEach(() => {
      if (root) {
        act(() => {
          root?.unmount()
        })
        root = null
      }
      hostContainer = null
      hostProbe.useRealHost = false
      hostProbe.useRealShell = false
      hostProbe.useRealRunning = false
      hostProbe.registerId = ""
      vi.unstubAllGlobals()
    })

    it("does not warn AF03 when switching across tabs with no footer", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
      try {
        for (const key of TABS_WITHOUT_FOOTER_ACTIONS) {
          activeTab = key
          await act(async () => {
            root?.render(<Configurations data={data} />)
          })
          await flushHostTurn()
        }
        const af03 = warn.mock.calls.filter((call) =>
          String(call[0]).includes("[AF03]"),
        )
        expect(af03).toEqual([])

        // Required tab, still no footer: the host must emit AF03. If the
        // effect stopped calling assertPolicy, the none-tabs above would
        // stay silent and this switch would too.
        activeTab = "play"
        await act(async () => {
          root?.render(<Configurations data={data} />)
        })
        await flushHostTurn()
        const afterRequired = warn.mock.calls.filter((call) =>
          String(call[0]).includes("[AF03]"),
        )
        expect(afterRequired.length).toBeGreaterThan(0)
      } finally {
        warn.mockRestore()
      }
    })

    it("trips the host guard when a footer is registered on a none-tab switch", async () => {
      activeTab = "results"
      await act(async () => {
        root?.render(<Configurations data={data} />)
      })
      await flushHostTurn()

      const hits: string[] = []
      const realError = globalThis.Error
      // Vitest only accepts a real function as a constructor mock. The host
      // swallows the strict throw, so the constructed message is the signal.
      function trapPolicyError(message?: string) {
        if (typeof message === "string" && message.includes('policy "none"')) {
          hits.push(message)
        }
        return new realError(message)
      }
      const spy = vi.spyOn(globalThis, "Error").mockImplementation(
        trapPolicyError,
      )
      try {
        hostProbe.registerId = "rogue-footer"
        activeTab = "gamemode"
        await act(async () => {
          root?.render(<Configurations data={data} />)
        })
        await flushHostTurn()
        expect(hits.length).toBeGreaterThan(0)
      } finally {
        spy.mockRestore()
      }
    })

    it("switches the real running tab through the real shell", async () => {
      const container = hostContainer
      if (!container) throw new Error("host dom missing")
      hostProbe.useRealShell = true
      hostProbe.useRealRunning = true
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
      const noneHits: string[] = []
      const realError = globalThis.Error
      function trapPolicyError(message?: string) {
        if (typeof message === "string" && message.includes('policy "none"')) {
          noneHits.push(message)
        }
        return new realError(message)
      }
      const spy = vi.spyOn(globalThis, "Error").mockImplementation(
        trapPolicyError,
      )
      try {
        activeTab = "running"
        await act(async () => {
          root?.render(<Configurations data={data} />)
        })
        await flushHostTurn()

        // Real tab mounted inside the real shell's footer host.
        expect(collectText(container)).toContain(
          "manager:runningGames.emptyHeadline",
        )
        expect(hasTestId(container, "console-action-footer-host")).toBe(true)
        expect(noneHits).toEqual([])
        const af03 = () =>
          warn.mock.calls.filter((call) => String(call[0]).includes("[AF03]"))
        expect(af03()).toEqual([])

        // Shell still forwards the next tab's policy. Dropping footerPolicy
        // would keep this required tab silent.
        activeTab = "play"
        await act(async () => {
          root?.render(<Configurations data={data} />)
        })
        await flushHostTurn()
        expect(noneHits).toEqual([])
        expect(af03().length).toBeGreaterThan(0)
        expect(collectText(container)).not.toContain(
          "manager:runningGames.emptyHeadline",
        )
      } finally {
        spy.mockRestore()
        warn.mockRestore()
      }
    })
  })
})
