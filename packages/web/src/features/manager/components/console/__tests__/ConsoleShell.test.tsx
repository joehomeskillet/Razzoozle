// Manager top-nav + Verwaltung menu (Gitea #1158 / star-brand.md §Navigation).
// Vitest env is node (no jsdom): renderToStaticMarkup only. Force isDesktop via
// a matchMedia stub so the desktop branch (top tabs + gear menu) is exercised.

import { renderToStaticMarkup } from "react-dom/server"
import type { LucideIcon } from "lucide-react"
import {
  Award,
  ClipboardList,
  GraduationCap,
  Images,
  Library,
  ListChecks,
  Palette,
  Play,
  Puzzle,
  Radio,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trophy,
  UserCog,
  Users,
} from "lucide-react"
import { describe, expect, it, vi } from "vitest"

import type { ConsoleNavItem } from "@razzoozle/web/features/manager/components/console/ConsoleShell"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? key,
    i18n: { language: "de" },
  }),
}))

// The header actions live in Configurations. Its page and its connections do not matter here.
vi.mock("@tanstack/react-router", () => ({
  useParams: () => ({ tab: "play" }),
  useNavigate: () => () => {},
}))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: null, isConnected: false, reconnect: () => {} }),
  useEvent: () => {},
  revokeSession: async () => true,
}))
vi.mock("@razzoozle/web/features/manager/components/configurations/ConfigSelectQuizz", () => ({
  default: () => null,
}))
// Static markup reads a store's initial state, so signing in through setState has no effect.
vi.mock("@razzoozle/web/features/game/stores/manager", async (importActual) => {
  const { useManagerStore } =
    await importActual<typeof import("@razzoozle/web/features/game/stores/manager")>()
  return {
    useManagerStore: Object.assign(
      () => ({ ...useManagerStore.getState(), role: "admin" }),
      useManagerStore,
    ),
  }
})

// Radix DropdownMenu.Content is closed-by-default and portal-based — under
// renderToStaticMarkup it would not emit menu items. Stub a always-open
// structure so the Verwaltung reachability assertions can read labels.
vi.mock("@radix-ui/react-dropdown-menu", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <>{children}</>
  return {
    Root: ({ children }: { children?: React.ReactNode }) => (
      <div data-testid="admin-menu-root">{children}</div>
    ),
    Trigger: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
    Portal: Pass,
    Content: ({ children }: { children?: React.ReactNode }) => (
      <div role="menu" data-testid="admin-menu-content">
        {children}
      </div>
    ),
    Item: ({
      children,
      className,
    }: {
      children?: React.ReactNode
      className?: string
      onSelect?: () => void
    }) => (
      <div role="menuitem" className={className}>
        {children}
      </div>
    ),
    Label: ({
      children,
      className,
    }: {
      children?: React.ReactNode
      className?: string
    }) => <div className={className}>{children}</div>,
  }
})

// Force useIsDesktopNav's lazy useState initializer onto the desktop branch.
// motion/react also touches window event listeners during SSR markup, so the
// stub must look enough like a browser window to not throw.
const noop = () => {}
vi.stubGlobal("window", {
  matchMedia: () => ({
    matches: true,
    media: "",
    addEventListener: noop,
    removeEventListener: noop,
    addListener: noop,
    removeListener: noop,
    dispatchEvent: () => false,
    onchange: null,
  }),
  addEventListener: noop,
  removeEventListener: noop,
  dispatchEvent: () => false,
  requestAnimationFrame: (cb: (t: number) => void) => {
    cb(0)
    return 0
  },
  cancelAnimationFrame: noop,
  getComputedStyle: () => ({ getPropertyValue: () => "" }),
  innerWidth: 1280,
  innerHeight: 800,
  devicePixelRatio: 1,
  navigator: { userAgent: "node" },
})
// motion projection also reads document; keep a minimal stub.
if (typeof globalThis.document === "undefined") {
  vi.stubGlobal("document", {
    addEventListener: noop,
    removeEventListener: noop,
    documentElement: { style: {}, clientWidth: 1280, clientHeight: 800 },
    body: { style: {} },
    createElement: () => ({
      style: {},
      setAttribute: noop,
      appendChild: noop,
      removeChild: noop,
    }),
  })
}

// Import after mocks + window stub (module-scope side effects above are fine).
import ConsoleShell from "@razzoozle/web/features/manager/components/console/ConsoleShell"
import Configurations, {
  BUILTIN_TABS,
} from "@razzoozle/web/features/manager/components/configurations"
import { popoverItemClass } from "@razzoozle/web/components/manager/popover"

const icon = (I: LucideIcon): LucideIcon => I

/** All 16 real manager nav keys (profile is never passed to ConsoleShell). */
const FULL_NAV: ConsoleNavItem[] = [
  { key: "play", label: "Spielen", icon: icon(Play) },
  { key: "running", label: "Laufende Spiele", icon: icon(Radio) },
  { key: "results", label: "Ergebnisse", icon: icon(Trophy) },
  { key: "achievements", label: "Achievements", icon: icon(Award) },
  { key: "catalog", label: "Katalog", icon: icon(Library) },
  { key: "media", label: "Medien", icon: icon(Images) },
  { key: "submissions", label: "Vorschläge", icon: icon(ClipboardList) },
  { key: "quiz", label: "Quiz", icon: icon(ListChecks) },
  { key: "classes", label: "Klassen", icon: icon(GraduationCap) },
  { key: "students", label: "Schülerverwaltung", icon: icon(Users) },
  { key: "labels", label: "Fächer", icon: icon(Puzzle) },
  { key: "design", label: "Design", icon: icon(Palette) },
  { key: "gamemode", label: "Modus", icon: icon(Users) },
  { key: "ai", label: "KI", icon: icon(Sparkles) },
  { key: "users", label: "Nutzerverwaltung", icon: icon(UserCog) },
  { key: "dev", label: "Dev", icon: icon(Terminal) },
]

const TOP_TAB_LABELS = [
  "Spielen",
  "Laufende Spiele",
  "Ergebnisse",
  "Katalog",
  "Medien",
  "Vorschläge",
] as const

const ADMIN_MENU_LABELS = [
  // Owner-named targets
  "Quiz",
  "Klassen",
  "Schülerverwaltung",
  "Fächer",
  "Design",
  // Reachability-Gate extras
  "Modus",
  "Achievements",
  "KI",
  "Nutzerverwaltung",
  "Dev",
] as const

const renderShell = (activeKey: string) =>
  renderToStaticMarkup(
    <ConsoleShell
      brand={<span>Brand</span>}
      title="Manager"
      nav={FULL_NAV}
      activeKey={activeKey}
      onSelect={() => {}}
    >
      <div>Content</div>
    </ConsoleShell>,
  )

/** Pull the Verwaltung trigger button markup out of the shell HTML. */
const adminTriggerHtml = (html: string): string => {
  const match = /<button[^>]*aria-label="manager:tabs\.adminMenu\.label"[^>]*>[\s\S]*?<\/button>/.exec(
    html,
  )
  return match?.[0] ?? ""
}

describe("ConsoleShell desktop top-nav", () => {
  it("renders all 6 horizontal top tabs from the live nav prop", () => {
    const html = renderShell("play")

    expect(html).toContain('aria-orientation="horizontal"')
    // No vertical rail on desktop.
    expect(html).not.toContain('aria-orientation="vertical"')

    for (const label of TOP_TAB_LABELS) {
      expect(html).toContain(label)
    }

    // Horizontal strip is a tablist with role=tab buttons for the 6 keys.
    const horizontalChunk =
      /aria-orientation="horizontal"[\s\S]*?<\/div>\s*<\/nav>/.exec(html)?.[0] ??
      ""
    expect(horizontalChunk).not.toBe("")
    for (const label of TOP_TAB_LABELS) {
      expect(horizontalChunk).toContain(label)
    }
    // quiz is admin-menu only — must not appear as a top tab label in the strip
    // (it may still appear elsewhere if ever duplicated; the strip itself is
    // scoped by the horizontal tablist chunk above).
    expect(horizontalChunk).not.toContain(">Quiz<")
    // achievements moved into the Verwaltung menu — no longer a top tab.
    expect(horizontalChunk).not.toContain(">Achievements<")
  })

  it("lists all 10 Verwaltung targets (5 owner-named + 5 reachability)", () => {
    const html = renderShell("play")

    expect(html).toContain('data-testid="admin-menu-content"')
    // Extract menuitem nodes only — avoids a brittle outer-div span that
    // would stop at the first nested section wrapper.
    const menuitemLabels = [
      ...html.matchAll(/role="menuitem"[^>]*>([\s\S]*?)<\/div>/g),
    ].map((m) => m[1])
    expect(menuitemLabels.length).toBe(ADMIN_MENU_LABELS.length)

    for (const label of ADMIN_MENU_LABELS) {
      expect(menuitemLabels.some((chunk) => chunk.includes(label))).toBe(true)
    }
  })

  it("marks the Verwaltung button active for admin destinations only", () => {
    const designHtml = renderShell("design")
    const designTrigger = adminTriggerHtml(designHtml)
    expect(designTrigger).not.toBe("")
    expect(designTrigger).toContain('aria-current="page"')
    expect(designTrigger).toContain('data-active="true"')
    expect(designTrigger).toContain("after:bg-brand-accent")

    const gamemodeHtml = renderShell("gamemode")
    const gamemodeTrigger = adminTriggerHtml(gamemodeHtml)
    expect(gamemodeTrigger).toContain('aria-current="page"')
    expect(gamemodeTrigger).toContain('data-active="true"')
    expect(gamemodeTrigger).toContain("after:bg-brand-accent")

    const playHtml = renderShell("play")
    const playTrigger = adminTriggerHtml(playHtml)
    expect(playTrigger).not.toBe("")
    expect(playTrigger).not.toContain('aria-current="page"')
    expect(playTrigger).not.toContain('data-active="true"')
    expect(playTrigger).not.toContain("console-nav-current")
  })
})

describe("Tagwerk frame", () => {
  const text = (html: string) => html.replace(/<[^>]*>/g, "")

  const renderConsole = (klassenEnabled: boolean) =>
    renderToStaticMarkup(
      <Configurations data={{ quizz: [], results: [], submissions: [], klassenEnabled }} />,
    )
  const labels = (html: string, role: string, tag: string) =>
    [...html.matchAll(new RegExp(`<${tag}[^>]*role="${role}"[^>]*>([\\s\\S]*?)</${tag}>`, "g"))]
      .map(([, content]) => text(content).replace("manager:tabs.", ""))
  const TABS = ["play", "running", "results", "catalog", "media", "submissions"]

  it("Kopfknöpfe in heutiger Reihenfolge", () => {
    const html = renderConsole(false)
    const actions = html.slice(html.indexOf("</nav>"), html.indexOf("</header>"))
    const buttons = [...actions.matchAll(/<button[^>]*aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/button>/g)]
      .map(([, name, content]) => [name, text(content)])

    expect(buttons).toEqual([
      ["common:language.label", "DE"],
      ["manager:tabs.profile", ""],
      ["manager:logout", "manager:logout"],
      ["manager:tabs.adminMenu.label", "manager:tabs.adminMenu.label"],
    ])
  })

  it("Reiter und Menü unverändert ohne Schulmodus", () => {
    const html = renderConsole(false)
    expect(labels(html, "tab", "button")).toEqual(TABS)
    expect(labels(html, "menuitem", "div")).toEqual([
      "quizz", "design", "gamemode", "achievements", "ki", "users",
    ])
  })

  it("Schulmodus ergänzt nur die drei Schuleinträge im Menü", () => {
    const html = renderConsole(true)
    expect(labels(html, "tab", "button")).toEqual(TABS)
    expect(labels(html, "menuitem", "div")).toEqual([
      "quizz", "klassen", "schueler", "labels", "design", "gamemode", "achievements", "ki", "users",
    ])
  })

  it("Modus hat ein eigenes Symbol", () => {
    const modeIcon = BUILTIN_TABS.find((tab) => tab.key === "gamemode")?.icon
    expect(modeIcon).toBe(SlidersHorizontal)
    expect(BUILTIN_TABS.filter((tab) => tab.icon === modeIcon)).toHaveLength(1)
  })

  it("marks the current tab with ink and a yellow bar, not with a surface", () => {
    const current = /<button[^>]*aria-selected="true"[^>]*class="([^"]*)"/
      .exec(renderShell("results"))?.[1].split(" ") ?? []
    expect(current).toEqual(expect.arrayContaining(["text-ink", "font-semibold", "after:h-1", "after:bg-brand-accent"]))
    expect(current.filter((name) => name.startsWith("bg-"))).toEqual([])
  })

  it("gives the Verwaltung menu the shared popover classes", () => {
    const items = [...renderShell("play").matchAll(/role="menuitem" class="([^"]*)"/g)]
      .map(([, names]) => names.split(" "))
    expect(items).toHaveLength(ADMIN_MENU_LABELS.length)
    for (const names of items) {
      expect(names).toEqual(expect.arrayContaining(popoverItemClass.split(" ")))
    }
  })
})
