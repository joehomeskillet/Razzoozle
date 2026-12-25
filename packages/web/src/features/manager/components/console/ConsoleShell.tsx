import * as Dialog from "@radix-ui/react-dialog"
import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import clsx from "clsx"
import type { LucideIcon } from "lucide-react"
import { Menu, Settings, X } from "lucide-react"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { resetListMotion } from "./listMotion"
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import Button from "@razzoozle/web/components/Button"
import NavItem from "@razzoozle/web/features/manager/components/console/NavItem"
import SubGroup from "@razzoozle/web/features/manager/components/console/SubGroup"
import "@razzoozle/web/features/manager/components/console/tokens.css"
import {
  ACTION_FOOTER_GRADIENT_CLASS,
  ActionFooterHostProvider,
  ActionFooterHostSlot,
  type ActionFooterPolicyMode,
  type ActionFooterVariant,
} from "@razzoozle/web/features/manager/contexts/action-footer-host-context"

export interface ConsoleNavItem {
  /** Stable key used for active comparison + React keys. */
  key: string
  /** Visible, already-translated label. */
  label: string
  icon: LucideIcon
  /** Optional count badge (e.g. moderation queue). */
  count?: number
}

export interface ConsoleShellProps {
  /** Brand mark shown left in the header band (logo / appTitle). */
  brand: ReactNode
  /** Current section title shown in the header band. */
  title: string
  /** Right-hand header slot (language switcher + logout, etc.). */
  headerActions?: ReactNode
  /** Nav entries, in display order. */
  nav: ConsoleNavItem[]
  /** Key of the active entry. */
  activeKey: string
  /** Fired with the selected key on click or keyboard activation. */
  onSelect: (key: string) => void
  /** The active section's content. */
  children: ReactNode
  className?: string
  /**
   * AF-15 footer policy for the active tab (AF03 #1009).
   * Used for dev/test contract checks on the shell host registry.
   */
  footerPolicy?: ActionFooterPolicyMode
  /**
   * AF-compact WP-2.1: which footer render-mode the host uses for the
   * active tab. Sourced from `TabDef.actionFooterVariant` (caller resolves
   * the active tab to its variant). Omitted/undefined keeps the legacy
   * "default" footer — opt-in tabs set this to "compact" so the host
   * swaps chrome for `ActionFooterCompact`.
   */
  variant?: ActionFooterVariant
}

// The desktop-rail breakpoint (design.md Mobile-First scale: 920/600/375).
// Below it, the persistent rail is swapped for a hamburger-triggered Drawer
// (D12) — deciding *where* the nav DOM mounts (rail vs. Radix Dialog portal)
// needs JS, so this is the one deliberate JS breakpoint in an otherwise
// CSS-responsive shell. Keep this value in sync with the `min-[920px]:`
// Tailwind classes below.
const NAV_DESKTOP_QUERY = "(min-width: 920px)"

const useIsDesktopNav = (): boolean => {
  const [isDesktop, setIsDesktop] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia(NAV_DESKTOP_QUERY).matches,
  )

  useEffect(() => {
    if (typeof window === "undefined") return
    const mql = window.matchMedia(NAV_DESKTOP_QUERY)
    const handleChange = () => setIsDesktop(mql.matches)
    handleChange()
    mql.addEventListener("change", handleChange)
    return () => mql.removeEventListener("change", handleChange)
  }, [])

  return isDesktop
}

interface NavSection {
  /** i18n key for the group heading, or null for an ungrouped tail bucket. */
  labelKey: string | null
  items: ConsoleNavItem[]
}

// The D12 mobile-nav IA (design.md §8·B) — flat nav items collapse into 4
// groups, in this exact order, on the Drawer (mobile only; desktop uses the
// top-tab strip + Verwaltung menu instead).
const NAV_GROUPS: { labelKey: string; keys: readonly string[] }[] = [
  {
    labelKey: "manager:tabs.groups.operations",
    keys: ["play", "running", "results", "achievements"],
  },
  {
    labelKey: "manager:tabs.groups.content",
    keys: ["quiz", "catalog", "media", "submissions"],
  },
  {
    labelKey: "manager:tabs.groups.school",
    keys: ["classes", "students", "labels"],
  },
  {
    labelKey: "manager:tabs.groups.system",
    keys: ["design", "gamemode", "ai", "users", "dev"],
  },
]

/**
 * Desktop top-nav order: `operations` minus `achievements` (moved into the
 * Verwaltung menu — not a daily-driver tab) + `content` without `quiz`
 * (star-brand.md §Navigation). Icons/labels come from the live `nav` prop.
 */
const TOP_TAB_KEYS = [
  "play",
  "running",
  "results",
  "catalog",
  "media",
  "submissions",
] as const

/**
 * Desktop "Verwaltung" menu sections (Owner-Entscheid + Reachability-Gate).
 * Owner-named targets: quiz / classes / students / labels / design.
 * Extra system keys stay reachable after the sidebar is gone.
 */
const MENU_SECTIONS: { labelKey: string; keys: readonly string[] }[] = [
  {
    labelKey: "manager:tabs.adminMenu.sections.content",
    keys: ["quiz"],
  },
  {
    labelKey: "manager:tabs.adminMenu.sections.school",
    keys: ["classes", "students", "labels"],
  },
  {
    labelKey: "manager:tabs.adminMenu.sections.system",
    keys: ["design", "gamemode", "achievements", "ai", "users", "dev"],
  },
]

/**
 * Buckets the flat nav array into the D12 groups, in the documented order.
 * A key the caller passes that isn't part of the documented groups (a future,
 * unmapped section) still renders — appended, ungrouped — so a new tab never
 * silently disappears from the nav.
 */
const groupNavItems = (nav: ConsoleNavItem[]): NavSection[] => {
  const byKey = new Map(nav.map((item) => [item.key, item]))
  const used = new Set<string>()

  const sections = NAV_GROUPS.map(({ labelKey, keys }): NavSection => {
    const items = keys
      .map((key) => byKey.get(key))
      .filter((item): item is ConsoleNavItem => item !== undefined)
    items.forEach((item) => used.add(item.key))
    return { labelKey, items }
  }).filter((section) => section.items.length > 0)

  const rest = nav.filter((item) => !used.has(item.key))
  if (rest.length > 0) {
    sections.push({ labelKey: null, items: rest })
  }

  return sections
}

/** Desktop top strip: only the 7 day-to-day keys present in `nav`. */
const pickTopTabs = (nav: ConsoleNavItem[]): ConsoleNavItem[] => {
  const byKey = new Map(nav.map((item) => [item.key, item]))
  return TOP_TAB_KEYS.map((key) => byKey.get(key)).filter(
    (item): item is ConsoleNavItem => item !== undefined,
  )
}

/**
 * Desktop Verwaltung menu: MENU_SECTIONS filtered against real `nav`, with
 * top-tab keys excluded and any leftover nav items as an ungrouped tail
 * (same "never silently disappear" guarantee as {@link groupNavItems}).
 */
const groupAdminMenuItems = (nav: ConsoleNavItem[]): NavSection[] => {
  const byKey = new Map(nav.map((item) => [item.key, item]))
  // Top-tabs are not menu items — mark them used so they never land in rest.
  const used = new Set<string>(TOP_TAB_KEYS)

  const sections = MENU_SECTIONS.map(({ labelKey, keys }): NavSection => {
    const items = keys
      .map((key) => byKey.get(key))
      .filter((item): item is ConsoleNavItem => item !== undefined)
    items.forEach((item) => used.add(item.key))
    return { labelKey, items }
  }).filter((section) => section.items.length > 0)

  const rest = nav.filter((item) => !used.has(item.key))
  if (rest.length > 0) {
    sections.push({ labelKey: null, items: rest })
  }

  return sections
}

/**
 * The admin-console frame (spec §2 / star-brand.md §Navigation): branded
 * header band with a horizontal top-tab strip on wide viewports (≥920px) plus
 * a "Verwaltung" gear menu for secondary destinations; below 920px a
 * hamburger-triggered Drawer still shows the full D12-grouped nav. ActionFooter
 * host/slot chrome is unchanged.
 *
 * Desktop top tabs are a horizontal roving `role="tablist"` — ArrowLeft/
 * ArrowRight and Home/End move focus and select (focus-follows-select). The
 * mobile Drawer keeps its own vertical tablist with focus-only arrows.
 *
 * Generic + presentational except for the D12 group labels, the admin-menu
 * section labels, and the Drawer's own chrome strings, which this component
 * translates itself — every OTHER string (brand, title, nav labels, header
 * actions) is still passed in by the caller.
 */
const ConsoleShell = ({
  brand,
  title,
  headerActions,
  nav,
  activeKey,
  onSelect,
  children,
  className,
  footerPolicy,
  variant,
}: ConsoleShellProps) => {
  const { t } = useTranslation()
  const baseId = useId()
  const tablistRef = useRef<HTMLDivElement>(null)
  const topTablistRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const isDesktop = useIsDesktopNav()
  const [drawerOpen, setDrawerOpen] = useState(false)

  useEffect(() => useManagerStore.subscribe((state, previous) => {
    if (previous.token && !state.token) resetListMotion()
  }), [])

  // Reset the content scroll to the top when the active section changes — the
  // single tabpanel is reused across tabs, so without this a switch would
  // inherit the previous tab's scroll offset. Instant (not smooth) to stay calm.
  useEffect(() => {
    panelRef.current?.scrollTo({ top: 0 })
  }, [activeKey])

  // Resizing past the desktop breakpoint mid-interaction shouldn't leave a
  // stray open Drawer overlaying the top-nav chrome.
  useEffect(() => {
    if (isDesktop) setDrawerOpen(false)
  }, [isDesktop])

  const sections = useMemo(() => groupNavItems(nav), [nav])
  const orderedNav = useMemo(
    () => sections.flatMap((section) => section.items),
    [sections],
  )
  const topTabs = useMemo(() => pickTopTabs(nav), [nav])
  const adminSections = useMemo(() => groupAdminMenuItems(nav), [nav])
  const isAdminActive = useMemo(
    () =>
      adminSections.some((section) =>
        section.items.some((item) => item.key === activeKey),
      ),
    [adminSections, activeKey],
  )
  const activeInTopTabs = useMemo(
    () => topTabs.some((item) => item.key === activeKey),
    [topTabs, activeKey],
  )

  // Roving tabindex entry points. A section without a tab of its own (profile;
  // admin destinations on desktop) leaves no active tab, so the first one takes
  // the tab stop. Otherwise the whole tablist drops out of the tab order.
  const drawerTabStop = orderedNav.some((item) => item.key === activeKey)
    ? activeKey
    : orderedNav[0]?.key
  const topTabStop = activeInTopTabs ? activeKey : topTabs[0]?.key

  // ── Mobile Drawer roving tablist (vertical) — unchanged ──────────────────
  const focusItemAt = useCallback(
    (index: number) => {
      const list = tablistRef.current
      if (!list) return
      const items = list.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      const clamped = (index + items.length) % items.length
      items[clamped]?.focus()
      if (isDesktop) {
        items[clamped]?.click()
      }
    },
    [isDesktop],
  )

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      // Drawer arrows move focus without selecting, so step from the focused
      // tab. Fall back to activeKey, then to the first item, so arrow-key nav
      // never goes dead.
      const focusedIndex = Array.from(
        event.currentTarget.querySelectorAll('[role="tab"]'),
      ).findIndex((tab) => tab === document.activeElement)
      const activeIndex = orderedNav.findIndex((item) => item.key === activeKey)
      const currentIndex =
        focusedIndex >= 0 ? focusedIndex : Math.max(activeIndex, 0)

      switch (event.key) {
        case "ArrowRight":
        case "ArrowDown":
          event.preventDefault()
          focusItemAt(currentIndex + 1)
          break
        case "ArrowLeft":
        case "ArrowUp":
          event.preventDefault()
          focusItemAt(currentIndex - 1)
          break
        case "Home":
          event.preventDefault()
          focusItemAt(0)
          break
        case "End":
          event.preventDefault()
          focusItemAt(orderedNav.length - 1)
          break
        default:
          break
      }
    },
    [activeKey, focusItemAt, orderedNav],
  )

  // ── Desktop top-nav roving tablist (horizontal, focus-follows-select) ────
  const focusTopItemAt = useCallback((index: number) => {
    const list = topTablistRef.current
    if (!list) return
    const items = list.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    if (items.length === 0) return
    const clamped = (index + items.length) % items.length
    items[clamped]?.focus()
    items[clamped]?.click()
  }, [])

  const handleTopKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const foundIndex = topTabs.findIndex((item) => item.key === activeKey)
      const currentIndex = foundIndex < 0 ? 0 : foundIndex

      switch (event.key) {
        case "ArrowRight":
          event.preventDefault()
          focusTopItemAt(currentIndex + 1)
          break
        case "ArrowLeft":
          event.preventDefault()
          focusTopItemAt(currentIndex - 1)
          break
        case "Home":
          event.preventDefault()
          focusTopItemAt(0)
          break
        case "End":
          event.preventDefault()
          focusTopItemAt(topTabs.length - 1)
          break
        default:
          break
      }
    },
    [activeKey, focusTopItemAt, topTabs],
  )

  const handleDrawerSelect = useCallback(
    (key: string) => {
      onSelect(key)
      setDrawerOpen(false)
    },
    [onSelect],
  )

  const renderNavSections = (onItemSelect: (key: string) => void) => (
    <div
      ref={tablistRef}
      role="tablist"
      aria-label={title}
      aria-orientation="vertical"
      onKeyDown={handleKeyDown}
      className="flex flex-col gap-3 overflow-y-auto nav-scroll"
    >
      {sections.map((section, index) => (
        <SubGroup
          key={section.labelKey ?? `nav-group-${index}`}
          className="flex flex-col gap-1"
        >
          {section.labelKey && (
            <p className="px-1 pb-1 text-xs font-semibold tracking-wide text-[var(--ink-faint)] uppercase">
              {t(section.labelKey)}
            </p>
          )}
          {section.items.map((item) => (
            <NavItem
              key={item.key}
              id={`${baseId}-tab-${item.key}`}
              aria-controls={`${baseId}-panel`}
              icon={item.icon}
              label={item.label}
              count={item.count}
              active={item.key === activeKey}
              tabIndex={item.key === drawerTabStop ? 0 : -1}
              orientation="vertical"
              className="w-full"
              onClick={() => onItemSelect(item.key)}
            />
          ))}
        </SubGroup>
      ))}
    </div>
  )

  // Tabs mount in the desktop top strip (when the active key is one of them)
  // or in the open mobile drawer. Admin-menu destinations use aria-label.
  const activeTabId = `${baseId}-tab-${activeKey}`
  const tabsMounted = (isDesktop && activeInTopTabs) || drawerOpen
  const activeTabLabel =
    orderedNav.find((item) => item.key === activeKey)?.label ?? title
  const adminMenuLabel = t("manager:tabs.adminMenu.label")

  return (
    <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
      <ActionFooterHostProvider
        activeKey={activeKey}
        footerPolicy={footerPolicy}
        variant={variant}
      >
      <section
        className={clsx(
          // Fills the full-viewport frame with a UNIFORM margin on every side
          // (m-2/sm:m-3) — flex `align-self: stretch` sizes the width, so no
          // explicit w-full / max-width / mx-auto (those capped + centered on
          // wide screens → unequal left/right vs top/bottom gaps).
          // `console-shell` pins the brand tokens to fixed values (tokens.css) so an
          // active skeleton/theme never recolors the admin console — it stays a
          // stable workspace regardless of the player-facing theme.
          "console-shell animate-shell-in z-10 m-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[var(--radius-theme)] bg-[var(--surface-2)] shadow-lg sm:m-3",
          className,
        )}
      >
        {/* ── Branded header band (spec §2 differentiation move) ───────────── */}
        <header
          className={clsx(
            "flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--line)] px-4 py-3 sm:px-6",
            // Subtle accent-tinted gradient → warm, but legible under any theme.
            ACTION_FOOTER_GRADIENT_CLASS,
          )}
        >
          {!isDesktop && (
            <Dialog.Trigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("manager:aria.openNav", {
                  defaultValue: "Open navigation",
                })}
                className="text-[var(--ink-subtle)] hover:text-[var(--ink)]"
              >
                <Menu className="size-5" aria-hidden />
              </Button>
            </Dialog.Trigger>
          )}
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex min-w-0 items-center gap-2 font-bold text-[var(--ink)]">
              {brand}
            </div>
            {/* Title + divider: tablet only (sm–919px). Rendered conditionally
                on the same isDesktop flag that mounts the top-tab strip — the
                arbitrary 920px min-width variant proved unreliable in the
                cascade (title stayed visible at 1280px and pushed the 7 tabs
                into overflow), and JS already knows the breakpoint. */}
            {!isDesktop && (
              <>
                <span
                  aria-hidden
                  className="hidden h-5 w-px bg-[var(--line)] sm:block"
                />
                {/* Not a heading: PageHeader renders the page's h1 (D18). */}
                <span className="hidden truncate text-lg font-bold text-[var(--ink-muted)] sm:block">
                  {title}
                </span>
              </>
            )}
          </div>

          {/* Desktop (≥920px): horizontal day-to-day top tabs */}
          {isDesktop && topTabs.length > 0 && (
            <nav aria-label={title} className="min-w-0 flex-1 overflow-x-auto">
              <div
                ref={topTablistRef}
                role="tablist"
                aria-label={title}
                aria-orientation="horizontal"
                onKeyDown={handleTopKeyDown}
                className="flex items-center gap-0.5"
              >
                {topTabs.map((item) => (
                  <NavItem
                    key={item.key}
                    id={`${baseId}-tab-${item.key}`}
                    aria-controls={`${baseId}-panel`}
                    icon={item.icon}
                    label={item.label}
                    count={item.count}
                    active={item.key === activeKey}
                    tabIndex={item.key === topTabStop ? 0 : -1}
                    orientation="horizontal"
                    onClick={() => onSelect(item.key)}
                  />
                ))}
              </div>
            </nav>
          )}

          {(headerActions || isDesktop) && (
            <div className="ml-auto flex items-center gap-2">
              {headerActions}
              {/* Verwaltung gear: desktop only — mobile already reaches every
                  tab via the Drawer (no second mobile nav surface). */}
              {isDesktop && (
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      type="button"
                      aria-label={adminMenuLabel}
                      title={adminMenuLabel}
                      aria-current={isAdminActive ? "page" : undefined}
                      data-active={isAdminActive ? "true" : undefined}
                      className={
                        isAdminActive
                          ? // Match Profile / NavItem active treatment.
                            "bg-accent-tint text-accent-contrast " +
                              "hover:bg-accent-tint active:bg-accent-tint " +
                              "ring-2 ring-[var(--accent-contrast)]/35"
                          : undefined
                      }
                    >
                      <Settings
                        className="size-5"
                        strokeWidth={isAdminActive ? 2.6 : 2}
                        aria-hidden
                      />
                    </Button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      align="end"
                      sideOffset={4}
                      // Portaled out of the shell: re-pin the console tokens.
                      className="console-shell animate-menu-in z-50 min-w-52 overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] p-1 shadow-[var(--shadow-flat)]"
                    >
                      {adminSections.map((section, index) => (
                        <div
                          key={section.labelKey ?? `admin-group-${index}`}
                          className={clsx(index > 0 && "mt-1 border-t border-[var(--line)] pt-1")}
                        >
                          {section.labelKey && (
                            <DropdownMenu.Label className="px-2 py-1.5 text-xs font-semibold tracking-wide text-[var(--ink-faint)] uppercase">
                              {t(section.labelKey)}
                            </DropdownMenu.Label>
                          )}
                          {section.items.map((item) => {
                            const Icon = item.icon
                            const itemActive = item.key === activeKey
                            return (
                              <DropdownMenu.Item
                                key={item.key}
                                // Radix closes the menu on select; do not
                                // manage open state manually.
                                onSelect={() => onSelect(item.key)}
                                className={clsx(
                                  "flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-semibold outline-none",
                                  "focus:bg-[var(--surface-3)] data-[highlighted]:bg-[var(--surface-3)]",
                                  itemActive
                                    ? "bg-accent-tint text-accent-contrast"
                                    : "text-[var(--ink-medium)]",
                                )}
                              >
                                <Icon
                                  className="size-4 shrink-0"
                                  strokeWidth={itemActive ? 2.6 : 2}
                                  aria-hidden
                                />
                                <span className="min-w-0 flex-1 truncate">
                                  {item.label}
                                </span>
                              </DropdownMenu.Item>
                            )
                          })}
                        </div>
                      ))}
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              )}
            </div>
          )}
          {/* Mobile: title sits on its own line under the brand. */}
          <p className="w-full truncate text-lg font-bold text-[var(--ink-muted)] sm:hidden">
            {title}
          </p>
        </header>

        {/* AF03/AF04: host mounts early (DOM before tabpanel) so the portal
            target ref is ready when ActionFooter registers; `order-last` keeps
            it visually at the shell bottom under header + body. */}
        <ActionFooterHostSlot className="order-last" />

        {/* ── Body: full-width content (sidebar removed on desktop) ────────── */}
        <div className="order-2 flex min-h-0 flex-1 flex-col">
          <div
            ref={panelRef}
            role="tabpanel"
            id={`${baseId}-panel`}
            aria-labelledby={tabsMounted ? activeTabId : undefined}
            aria-label={tabsMounted ? undefined : activeTabLabel}
            tabIndex={0}
            // AF04: footer is a shell sibling (not sticky in this panel) — no
            // scrollPaddingBottom / pb-20 clearance for ActionFooter overlay.
            className={clsx(
              "console-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-4 sm:p-6",
              "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)]",
            )}
          >
            <div key={activeKey} className="flex min-h-0 flex-1 animate-tab-in flex-col">
              {children}
            </div>
          </div>
        </div>
      </section>
      </ActionFooterHostProvider>

      {/* ── Mobile nav Drawer (D12 + D10 dialog standard) — full 4-group IA ─ */}
      <Dialog.Portal>
        <Dialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          // Portaled out of the shell: re-pin the console tokens.
          className="console-shell data-[state=open]:animate-drawer-in data-[state=closed]:animate-drawer-out fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col gap-3 bg-[var(--surface)] p-3 shadow-xl focus-visible:outline-none"
        >
          <div className="flex items-center justify-between px-1">
            <Dialog.Title className="text-sm font-semibold text-[var(--ink-muted)]">
              {t("manager:aria.navTitle", { defaultValue: "Navigation" })}
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("common:close")}
                className="text-[var(--ink-subtle)] hover:text-[var(--ink)]"
              >
                <X className="size-5" aria-hidden />
              </Button>
            </Dialog.Close>
          </div>
          {renderNavSections(handleDrawerSelect)}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export default ConsoleShell
