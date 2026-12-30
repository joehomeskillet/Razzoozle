import { createDomDocument, type DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import ConsoleShell from "@razzoozle/web/features/manager/components/console/ConsoleShell"
import { Play, Trophy } from "lucide-react"
import { act, type ComponentType, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, expect, it, vi } from "vitest"

vi.mock("@tanstack/react-router", () => ({
  createRootRoute: (opts: unknown) => opts,
  Outlet: () => (
    <ConsoleShell
      brand={<span>Logo</span>}
      title="Konsole"
      nav={[
        { key: "play", label: "Spielen", icon: Play },
        { key: "results", label: "Ergebnisse", icon: Trophy },
      ]}
      activeKey="play"
      onSelect={() => {}}
    >
      <input id="tab-content-input" type="text" />
    </ConsoleShell>
  ),
  useRouterState: () => "/manager/config/play",
}))

vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: Object.assign(
    () => ({
      theme: { backgrounds: { animated: {} } },
      loaded: true,
      globalTheme: false,
      setTheme: vi.fn(),
    }),
    { getState: () => ({ initializeTheme: () => null }) },
  ),
}))

vi.mock("@razzoozle/web/features/theme/apply", async (original) => ({
  ...(await original<object>()),
  applyTheme: vi.fn(),
  fetchTheme: vi.fn(async () => null),
}))

vi.mock("@razzoozle/web/features/theme/usePlayTheme", () => ({
  usePlayTheme: vi.fn(),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  SocketProvider: ({ children }: { children: ReactNode }) => children,
  useEvent: () => {},
  useSocket: () => ({ isConnected: true, connect: vi.fn() }),
}))

vi.mock("@razzoozle/web/i18n", () => ({
  loadRouteTranslations: vi.fn(),
}))

vi.mock("react-i18next", () => ({
  initReactI18next: { type: "3rdParty", init: () => {} },
  useTranslation: () => ({ t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key }),
}))

vi.mock("motion/react", () => ({
  MotionConfig: ({ children }: { children: ReactNode }) => children,
}))

vi.mock("@razzoozle/web/components/ErrorBoundary", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}))

const { Route } = await import("../__root")

let root: Root | undefined

const find = (node: DomElement, matches: (el: DomElement) => boolean): DomElement | undefined => {
  if (matches(node)) return node
  for (const child of node.children) {
    if ((child as DomElement).nodeType === 1) {
      const hit = find(child as DomElement, matches)
      if (hit) return hit
    }
  }
}

afterEach(async () => {
  if (root) {
    await act(async () => root?.unmount())
    root = undefined
  }
  vi.unstubAllGlobals()
})

it("moves focus to the ConsoleShell tabpanel instead of header logo/tabs when activating the skip link", async () => {
  const doc = createDomDocument()
  const addClick = (el: DomElement) => {
    const base = el
    let onClick: ((e: { preventDefault: () => void; currentTarget: DomElement }) => void) | undefined
    return Object.assign(base, {
      focus: () => {
        doc.activeElement = base
      },
      querySelector: (selector: string): DomElement | null => {
        if (selector === "[data-skip-target]") {
          return find(base, (child) => child.hasAttribute("data-skip-target")) ?? null
        }
        return null
      },
      scrollTo: vi.fn(),
      click: () => {
        const key = Object.keys(base).find((k) => k.startsWith("__reactProps$"))
        const props = key ? (Reflect.get(base, key) as { onClick?: typeof onClick }) : {}
        onClick = props.onClick
        onClick?.({ preventDefault: vi.fn(), currentTarget: base })
      },
    })
  }
  const origCreate = doc.createElement
  doc.createElement = (tag) => addClick(origCreate(tag))
  Object.assign(doc, {
    createElementNS: (_namespace: string, tag: string) => doc.createElement(tag),
    getElementById: (id: string) =>
      find(doc.body, (el) => el.getAttribute("id") === id) ?? null,
    createTextNode: (text: string) => ({ nodeType: 3, nodeValue: text }),
  })
  Object.assign(doc.defaultView, {
    setTimeout,
    clearTimeout,
    matchMedia: () => ({
      matches: true,
      media: "",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)

  const host = doc.createElement("div")
  doc.body.appendChild(host)
  root = createRoot(host as unknown as HTMLElement)
  const { component: Root } = Route as unknown as { component: ComponentType }
  await act(async () => root?.render(<Root />))

  const skipLink = find(host, (el) => el.tagName === "A" && el.getAttribute("href") === "#main")!
  expect(skipLink).toBeDefined()

  await act(async () => {
    ;(skipLink as unknown as { click: () => void }).click()
  })

  expect(doc.activeElement?.getAttribute("role")).toBe("tabpanel")
  expect(find(doc.activeElement!, (el) => el.getAttribute("id") === "tab-content-input")).toBeDefined()
})
