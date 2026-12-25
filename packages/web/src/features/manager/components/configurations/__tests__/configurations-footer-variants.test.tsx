// AF-compact WP-0 — proof of production callsite wiring without modal side effects.

import { renderToStaticMarkup } from "react-dom/server"
import type { ReactNode } from "react"
import { beforeAll, describe, expect, it, vi } from "vitest"

import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { createActionFooterRegistry } from "@razzoozle/web/features/manager/contexts/action-footer-host-context"

let activeTab = "users"
interface CapturedShellProps {
  children?: ReactNode
  footerPolicy?: string
  variant?: string
}

let shellProps: CapturedShellProps = {}
let Configurations: typeof import("../index").default

vi.mock("@tanstack/react-router", () => ({
  useParams: () => ({ tab: activeTab }),
  useNavigate: () => vi.fn(),
}))

vi.mock(
  "@razzoozle/web/features/manager/components/console/ConsoleShell",
  () => ({
    default: (props: CapturedShellProps) => {
      shellProps = props
      return (
        <div data-testid="console-shell-mock">
          <div data-testid="console-shell-children">{props.children}</div>
        </div>
      )
    },
  }),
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
  () => ({
    default: () => <div />,
  }),
)
vi.mock("@razzoozle/web/features/game/stores/manager", async () => {
  const actual = await vi.importActual<
    typeof import("@razzoozle/web/features/game/stores/manager")
  >("@razzoozle/web/features/game/stores/manager")
  return {
    ...actual,
    useManagerStore: () => ({
      role: "admin",
      username: "admin",
      logout: vi.fn(),
    }),
  }
})

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: vi.fn() } }),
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
  const markup = renderToStaticMarkup(<Configurations data={data} />)
  return markup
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

  it("does not warn AF03 when those tabs open with no registered footer", async () => {
    const { BUILTIN_TABS } = await import("../index")
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      for (const key of TABS_WITHOUT_FOOTER_ACTIONS) {
        const tab = BUILTIN_TABS.find((entry) => entry.key === key)
        renderConfigs(key)
        expect(shellProps.footerPolicy).toBe(tab?.actionFooter)
        const registry = createActionFooterRegistry({ strict: true })
        expect(() => registry.assertPolicy(tab?.actionFooter)).not.toThrow()
      }
      const af03 = warn.mock.calls.filter((call) =>
        String(call[0]).includes("[AF03]"),
      )
      expect(af03).toEqual([])
    } finally {
      warn.mockRestore()
    }
  })

  it("trips the existing guard when one of those tabs registers a footer", async () => {
    const { BUILTIN_TABS } = await import("../index")
    for (const key of TABS_WITHOUT_FOOTER_ACTIONS) {
      const tab = BUILTIN_TABS.find((entry) => entry.key === key)
      const registry = createActionFooterRegistry({ strict: true })
      registry.register(`${key}-footer`)
      expect(() => registry.assertPolicy(tab?.actionFooter)).toThrow(
        /policy "none"/,
      )
    }
  })
})
