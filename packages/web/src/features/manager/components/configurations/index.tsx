import type { ManagerConfig } from "@razzoozle/common/types/manager"
import Button from "@razzoozle/web/components/Button"
import LanguageSwitcher from "@razzoozle/web/components/LanguageSwitcher"
import {
  revokeSession,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import ConfigAI from "@razzoozle/web/features/manager/components/configurations/ConfigAI"
import ConfigAchievements from "@razzoozle/web/features/manager/components/configurations/ConfigAchievements"
import ConfigCatalog from "@razzoozle/web/features/manager/components/configurations/ConfigCatalog"
import ConfigDev from "./ConfigDev"
import {
  BUILTIN_TAB_RULES,
  isTabAllowed,
  TAB_STORAGE_KEY,
  type TabRule,
} from "./tabRules"
import ConfigGameMode from "@razzoozle/web/features/manager/components/configurations/ConfigGameMode"
import ConfigManageQuizz from "@razzoozle/web/features/manager/components/configurations/ConfigManageQuizz"
import ConfigMedia from "@razzoozle/web/features/manager/components/configurations/ConfigMedia"
import ConfigProfile from "@razzoozle/web/features/manager/components/configurations/ConfigProfile"
import ConfigResults from "@razzoozle/web/features/manager/components/configurations/ConfigResults"
import ConfigSelectQuizz from "@razzoozle/web/features/manager/components/configurations/ConfigSelectQuizz"
import ConfigSubmissions from "@razzoozle/web/features/manager/components/configurations/ConfigSubmissions"
import ConfigTheme from "@razzoozle/web/features/manager/components/configurations/ConfigTheme"
import ConfigUsers from "@razzoozle/web/features/manager/components/configurations/ConfigUsers"
import ConfigKlassen from "@razzoozle/web/features/manager/components/configurations/klassen"
import ConfigSchueler from "@razzoozle/web/features/manager/components/configurations/schueler"
import ConfigLabels from "@razzoozle/web/features/manager/components/configurations/labels/ConfigLabels"
import RunningGamesSection from "@razzoozle/web/features/manager/components/console/RunningGamesSection"
import ConsoleShell, {
  type ConsoleNavItem,
} from "@razzoozle/web/features/manager/components/console/ConsoleShell"
import {
  ConfigProvider,
  useConfig,
} from "@razzoozle/web/features/manager/contexts/config-context"
import { ActiveConsoleTabProvider } from "@razzoozle/web/features/manager/contexts/active-console-tab"
import { SelectConsoleTabProvider } from "@razzoozle/web/features/manager/contexts/select-console-tab"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import logoMark from "@razzoozle/web/assets/logo-mark.svg"
import clsx from "clsx"
import {
  Award,
  ClipboardList,
  GraduationCap,
  Images,
  Library,
  type LucideIcon,
  ListChecks,
  LogOut,
  Palette,
  Play,
  Puzzle,
  Radio,
  Sparkles,
  Terminal,
  Trophy,
  User,
  UserCog,
  Users,
} from "lucide-react"
import {
  type ComponentType,
  useEffect,
  useState,
} from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { useNavigate, useParams } from "@tanstack/react-router"

/**
 * Per-tab footer policy (AF-15). The host still reserves the band
 * (Lead-Decision 2026-08-02) regardless of this value. Tabs with no footer
 * actions use "none" plus a reason so opening them does not warn AF03.
 * "optional" stays for the shared host type.
 */
export type ActionFooterPolicy =
  | { actionFooter: "required" }
  | { actionFooter: "optional"; actionFooterReason: string }
  | { actionFooter: "none"; actionFooterReason: string }

/**
 * AF-compact (WP-0 contract): tabs opt into the compact icon-bar footer.
 * "default" = current ActionFooter zones; "compact" = icon-only bar.
 */
export type ActionFooterVariant = "default" | "compact"

type TabView = {
  nameKey: string
  icon: LucideIcon
  component: ComponentType
  /**
   * Footer variant. "default" → standard ActionFooter zones; "compact" →
   * CompactIconBar. Optional — undefined falls back to "default" at runtime.
   */
  actionFooterVariant?: ActionFooterVariant
} & ActionFooterPolicy

export type TabDef = TabRule & TabView

// UI bindings are only needed when the console renders.
const TAB_VIEWS: Record<(typeof BUILTIN_TAB_RULES)[number]["key"], TabView> = {
  play: {
    nameKey: "manager:tabs.play",
    icon: Play,
    component: ConfigSelectQuizz,
    actionFooter: "required",
    // WP wp-ea1a389d5d03 — start-option controls moved into options dialog;
    // bottom bar order remains Copy, Spieloptionen, Start.
    actionFooterVariant: "compact",
  },
  quiz: {
    nameKey: "manager:tabs.quizz",
    icon: ListChecks,
    component: ConfigManageQuizz,
    actionFooter: "required",
    // WP wp-b-1 — Quiz tab migrates to the icon-only ActionFooterCompact
    // (Create / Import / Open Template). Mirrors the play, catalog and
    // users tabs in #1045.
    actionFooterVariant: "compact",
  },
  catalog: {
    nameKey: "manager:tabs.catalog",
    icon: Library,
    component: ConfigCatalog,
    actionFooter: "required",
    actionFooterVariant: "compact",
  },
  classes: {
    nameKey: "manager:tabs.klassen",
    icon: GraduationCap,
    component: ConfigKlassen,
    actionFooter: "required",
    actionFooterVariant: "compact",
  },
  students: {
    nameKey: "manager:tabs.schueler",
    icon: Users,
    component: ConfigSchueler,
    actionFooter: "required",
    actionFooterVariant: "compact",
  },
  media: {
    nameKey: "manager:tabs.media",
    icon: Images,
    component: ConfigMedia,
    actionFooter: "required",
    actionFooterVariant: "compact",
  },
  results: {
    nameKey: "manager:tabs.results",
    icon: Trophy,
    component: ConfigResults,
    actionFooter: "none",
    actionFooterReason:
      "Results are reviewed in the list; this tab has no footer actions",
    actionFooterVariant: "compact",
  },
  submissions: {
    nameKey: "manager:tabs.submissions",
    icon: ClipboardList,
    component: ConfigSubmissions,
    actionFooter: "required",
    actionFooterVariant: "compact",
  },
  profile: {
    nameKey: "manager:tabs.profile",
    icon: User,
    component: ConfigProfile,
    actionFooter: "required",
    actionFooterVariant: "compact",
  },
  gamemode: {
    nameKey: "manager:tabs.gamemode",
    icon: Users,
    component: ConfigGameMode,
    actionFooter: "none",
    actionFooterReason:
      "Each control saves itself; this tab has no footer actions",
    actionFooterVariant: "compact",
  },
  ai: {
    nameKey: "manager:tabs.ki",
    icon: Sparkles,
    component: ConfigAI,
    actionFooter: "required",
    actionFooterVariant: "compact",
  },
  achievements: {
    nameKey: "manager:tabs.achievements",
    icon: Award,
    component: ConfigAchievements,
    actionFooter: "required",
    actionFooterVariant: "compact",
  },
  running: {
    nameKey: "manager:tabs.running",
    icon: Radio,
    component: RunningGamesSection,
    actionFooter: "none",
    actionFooterReason:
      "Running games are monitored in the list; this tab has no footer actions",
    actionFooterVariant: "compact",
  },
  users: {
    nameKey: "manager:tabs.users",
    icon: UserCog,
    component: ConfigUsers,
    actionFooter: "required",
    actionFooterVariant: "compact",
  },
  design: {
    nameKey: "manager:tabs.design",
    icon: Palette,
    component: ConfigTheme,
    actionFooter: "required",
    // WP wp-b-6 — design tab joined the AF-compact rollout (PR #1045
    // landed play/users/catalog). Reset + Save collapse into the icon bar;
    // the host stays the gradient band so the wave-1 chrome is unchanged.
    actionFooterVariant: "compact",
  },
  labels: {
    nameKey: "manager:tabs.labels",
    icon: Puzzle,
    component: ConfigLabels,
    actionFooter: "required",
    actionFooterVariant: "compact",
  },
  dev: {
    nameKey: "manager:tabs.dev",
    icon: Terminal,
    component: ConfigDev,
    actionFooter: "required",
    actionFooterVariant: "compact",
  },
}

export const BUILTIN_TABS: TabDef[] = BUILTIN_TAB_RULES.map((rule) => ({
  ...rule,
  ...TAB_VIEWS[rule.key],
}))

/**
 * Compact brand mark for the console header band. Mirrors <Background>'s themed
 * branding logic (custom logo wins, else appTitle text, else bundled logo) but
 * sized for an in-panel header rather than the hero slot.
 */
const ConsoleBrand = () => {
  const { theme } = useThemeStore()
  const appTitle = theme.appTitle?.trim()

  if (theme.logo) {
    return (
      <img
        src={theme.logo}
        alt={appTitle ?? "logo"}
        className="h-7 w-auto min-w-0 max-w-full object-contain"
      />
    )
  }

  if (appTitle) {
    return <span className="truncate">{appTitle}</span>
  }

  return <img src={logoMark} alt="logo" className="h-7 w-auto min-w-0 max-w-full object-contain" />
}

interface ConsoleBodyProps {
  activeKey: string
  onSelect: (key: string) => void
}

// Inner body lives under ConfigProvider so it can read the live submissions
// count for the "Vorschläge" badge.
const ConsoleBody = ({ activeKey, onSelect }: ConsoleBodyProps) => {
  const { logout, reset } = useManagerStore()
  const { reconnect } = useSocket()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { submissions, devMode, klassenEnabled } = useConfig()
  const { role } = useManagerStore()
  const [loggingOut, setLoggingOut] = useState(false)

  const tabs = BUILTIN_TABS
  const pendingCount = submissions.filter((s) => s.status === "pending").length
  const gateOpts = {
    devMode: Boolean(devMode),
    klassenEnabled: Boolean(klassenEnabled ?? false),
    role: role ?? "user",
  }
  const allowedTabs = tabs.filter((tab) => isTabAllowed(tab, gateOpts))

  const handleLogout = async () => {
    if (loggingOut) return
    setLoggingOut(true)
    const { token } = useManagerStore.getState()
    const revoked = !token || await revokeSession(token)
    setLoggingOut(false)
    if (useManagerStore.getState().token !== token) return
    logout()
    reset()
    reconnect()
    if (!revoked) toast.error(t("errors:manager.logoutUnconfirmed"))
    void navigate({ to: "/manager" })
  }

  const nav: ConsoleNavItem[] = allowedTabs
    .filter((tab) => tab.key !== "profile")
    .map((tab) => ({
    key: tab.key,
    label: t(tab.nameKey, { defaultValue: tab.nameKey }),
    icon: tab.icon,
    count: tab.key === "submissions" ? pendingCount : undefined,
  }))

  // Config hydration signal: klassenEnabled is optional on ManagerConfig and
  // starts undefined until the server CONFIG event sets it (true/false).
  // Until then, allowedTabs under-counts (klassen-gated tabs filtered via
  // Boolean(undefined ?? false)), so falling back to allowedTabs[0] would
  // incorrectly redirect deep-links like /manager/config/classes → play.
  const configHydrated = typeof klassenEnabled !== "undefined"

  // Prefer an allowed match. Before hydration, keep the URL tab even if it is
  // not yet in allowedTabs. Only after hydration fall back to the first allowed.
  const matchedAllowed = allowedTabs.find((tab) => tab.key === activeKey)
  const matchedAny = tabs.find((tab) => tab.key === activeKey)
  const active =
    matchedAllowed ??
    (!configHydrated && matchedAny
      ? matchedAny
      : (allowedTabs[0] ?? tabs[0]))
  const ActiveComponent = active.component

  useEffect(() => {
    // Pre-hydration mismatches are expected while allowedTabs is incomplete —
    // do not navigate away from the URL tab until config has arrived.
    if (!configHydrated) return
    if (active.key !== activeKey) {
      onSelect(active.key)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active.key, activeKey, configHydrated])

  // Profile lives in headerActions (SDD §4.2), not the nav rail. When the
  // profile route is active the rail correctly has zero selection — the
  // profile button itself is the single active indicator (SDD §4.3).
  const isProfileActive = active.key === "profile"

  return (
    <ConsoleShell
      brand={
        // Brand mark jumps to the Spielen tab (star-brand.md §Navigation).
        // Plain button — no react-router Link import in this file.
        <button
          type="button"
          onClick={() => onSelect("play")}
          aria-label={t("manager:tabs.play")}
          className={clsx(
            "flex min-h-11 min-w-11 max-w-full items-center justify-center rounded-[var(--radius-theme)] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
            active.key !== "play" && "hover:bg-surface-2",
          )}
        >
          <ConsoleBrand />
        </button>
      }
      title={t("manager:configurationsTitle")}
      nav={nav}
      activeKey={active.key}
      onSelect={onSelect}
      variant={active.actionFooterVariant}
      footerPolicy={active.actionFooter}
      headerActions={
        <>
          <LanguageSwitcher consoleTheme />
          <Button
            variant="ghost"
            size="icon"
            type="button"
            onClick={() => onSelect("profile")}
            title={t("manager:tabs.profile")}
            aria-label={t("manager:tabs.profile")}
            aria-current={isProfileActive ? "page" : undefined}
            data-active={isProfileActive ? "true" : undefined}
            className={
              isProfileActive
                ? // Match NavItem active treatment: accent-tint fill + accent-
                  // contrast ink. Keep tint on hover/active so ghost defaults
                  // don't erase the selected state. Ring separates the chip
                  // from the header's own accent-tint gradient wash.
                  "bg-accent-tint text-accent-contrast " +
                    "hover:bg-accent-tint active:bg-accent-tint " +
                    "ring-2 ring-[var(--accent-contrast)]/35"
                : undefined
            }
          >
            <User
              className="size-5"
              strokeWidth={isProfileActive ? 2.6 : 2}
              aria-hidden
            />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            title={t("manager:logout")}
            aria-label={t("manager:logout")}
          >
            <LogOut className="size-5" />
          </Button>
        </>
      }
    >
      <ActiveConsoleTabProvider value={active.key}>
        <SelectConsoleTabProvider onSelect={onSelect}>
        <ActiveComponent />
        </SelectConsoleTabProvider>
      </ActiveConsoleTabProvider>
    </ConsoleShell>
  )
}

interface Props {
  data: ManagerConfig
}

// Active tab is the route param (`/manager/config/$tab`). localStorage is still
// written on change for reload continuity via the bare `/manager/config`
// redirect — it is not the source of truth while the console is open.
const Configurations = ({ data }: Props) => {
  const { tab: activeKey } = useParams({ from: "/manager/config/$tab" })
  const navigate = useNavigate()

  const handleSelect = (key: string) => {
    try {
      window.localStorage.setItem(TAB_STORAGE_KEY, key)
    } catch {
      // Ignore storage failures (private mode / quota).
    }
    if (key === activeKey) return
    void navigate({
      to: "/manager/config/$tab",
      params: { tab: key },
    })
  }

  return (
    <ConfigProvider data={data}>
      <ConsoleBody activeKey={activeKey} onSelect={handleSelect} />
    </ConfigProvider>
  )
}

export default Configurations
