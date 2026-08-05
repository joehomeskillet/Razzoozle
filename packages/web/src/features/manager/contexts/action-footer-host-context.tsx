import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"
import clsx from "clsx"
import type { ActionFooterVariant } from "@razzoozle/web/components/ui/ActionFooter.compact.types"

// Re-export for downstream WPs (1.2 ActionFooterCompact, 2.1 ConsoleShell)
// so they only need to import from this context module.
export type { ActionFooterVariant }

export const ACTION_FOOTER_GRADIENT_CLASS =
  "bg-gradient-to-r from-[var(--accent-tint)] to-[var(--surface)]"

/**
 * Reserved footer band height (border-box), sized to match the tallest
 * populated row so the band never grows on tabs with actions vs tabs
 * without (CLS fix — footer used to visibly jump between tabs).
 * Derived from the SAME tokens the row content itself uses:
 * border-t (1px) + pt-3 (0.75rem) + button/icon row min-h-11 (2.75rem) +
 * pb-3 (0.75rem) = 4.3125rem. Keep in sync with `Button`'s `md` size and
 * `IconBarButton`'s 44×44 (`h-11 w-11`) — both are the 2.75rem row height.
 */
const ACTION_FOOTER_MIN_HEIGHT_CLASS = "min-h-[4.3125rem]"

/**
 * AF-15 mode only (reason strings live on TabDef). AF03 host contract issue 1009.
 */
export type ActionFooterPolicyMode = "required" | "optional" | "none"

/**
 * Shell-local portal host API (Master-WP §3.3 / AF03).
 * Tabs keep state; ActionFooter portals into `target` (AF04).
 *
 * `variant` (Wave-0 contract-freeze, AF-compact WP-0.2) tells ActionFooter
 * which host render-mode is active for the current shell. Defaults to
 * `"default"` (full-width text-action footer); ConsoleShell flips it to
 * `"compact"` for tabs that opted in via `TabDef.actionFooterVariant`.
 * Read-only here — the source of truth lives in TabDef + ConsoleShell.
 */
export interface ConsoleActionFooterHost {
  /** DOM node inside `.console-shell` for createPortal. Null until mounted. */
  target: HTMLElement | null
  /**
   * Register exactly one footer instance for the active tab.
   * Returns a cleanup that MUST run on unmount (removes the instance).
   * A second distinct instanceId is a hard error in development/test.
   */
  register: (instanceId: string) => () => void
  /** Live registration count — host is invisible when 0. */
  registrationCount: number
  /** Callback ref for the host `<footer>` (must sit inside `.console-shell`). */
  setTarget: (node: HTMLElement | null) => void
  /**
   * AF-compact WP-0.2: which footer render-mode the host should use.
   * `"default"` = full-width text-action footer (legacy).
   * `"compact"` = icon-only `CompactIconBar` (44×44 touch-targets).
   * Read-only from ActionFooter; ConsoleShell (WP-2.1) will thread a
   * `variant` prop on the Provider to flip this for opt-in tabs.
   */
  variant: ActionFooterVariant
}

export interface ActionFooterRegistry {
  readonly count: number
  register: (instanceId: string) => () => void
  assertPolicy: (policy: ActionFooterPolicyMode | undefined) => void
  subscribe: (listener: () => void) => () => void
}

const isStrictMode = (): boolean => {
  try {
    return Boolean(import.meta.env?.DEV) || import.meta.env?.MODE === "test"
  } catch {
    return process.env.NODE_ENV !== "production"
  }
}

/**
 * Pure registry (unit-testable without DOM). Used by the React provider.
 */
/**
 * AF04 sets this to `"error"` once ActionFooter registers via the portal host.
 * Until then required+empty only warns so sticky call-sites keep working.
 */
export let REQUIRED_FOOTER_ENFORCEMENT: "warn" | "error" = "warn"

export function setRequiredFooterEnforcement(mode: "warn" | "error"): void {
  REQUIRED_FOOTER_ENFORCEMENT = mode
}

export function createActionFooterRegistry(
  options: { strict?: boolean; onError?: (message: string) => void } = {},
): ActionFooterRegistry {
  const strict = options.strict ?? isStrictMode()
  const ids = new Set<string>()
  const listeners = new Set<() => void>()

  const notify = () => {
    for (const listener of listeners) listener()
  }

  const fail = (message: string) => {
    options.onError?.(message)
    if (strict) {
      throw new Error(message)
    }
  }

  return {
    get count() {
      return ids.size
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    register(instanceId: string) {
      if (!instanceId) {
        fail("ConsoleActionFooter: register() requires a non-empty instanceId")
      }
      if (ids.size > 0 && !ids.has(instanceId)) {
        fail(
          `ConsoleActionFooter: only one footer may register per tab (active=${[...ids].join(",")}, new=${instanceId})`,
        )
      }
      ids.add(instanceId)
      notify()
      return () => {
        ids.delete(instanceId)
        notify()
      }
    },
    assertPolicy(policy) {
      // required+empty: WARN until AF04 portals ActionFooter into the host.
      // Hard-fail would crash every required tab while footers still mount
      // as sticky tabpanel children. AF04 flips REQUIRED_FOOTER_ENFORCEMENT.
      if (policy === "required" && ids.size === 0) {
        const message =
          'ConsoleActionFooter: policy "required" but no footer is registered'
        if (REQUIRED_FOOTER_ENFORCEMENT === "error") {
          fail(message)
        } else {
          options.onError?.(message)
          if (typeof console !== "undefined") {
            console.warn(`[AF03] ${message}`)
          }
        }
      }
      if (policy === "none" && ids.size > 0) {
        fail('ConsoleActionFooter: policy "none" but a footer is registered')
      }
    },
  }
}

const ActionFooterHostContext = createContext<ConsoleActionFooterHost | null>(
  null,
)

export interface ActionFooterHostProviderProps {
  children: ReactNode
  /** Active tab key — re-validates policy when the tab changes. */
  activeKey: string
  /** AF-15 policy for the active tab (from TabDef.actionFooter). */
  footerPolicy?: ActionFooterPolicyMode
  /** Override strictness (tests). Default: DEV or vitest. */
  strict?: boolean
  /**
   * AF-compact WP-2.1: which footer render-mode the host should use.
   * "default" = full-width text-action footer (legacy).
   * "compact" = icon-only `CompactIconBar` (44x44 touch-targets).
   * Defaults to "default" so existing callers stay byte-identical.
   * Sourced from `TabDef.actionFooterVariant` (ConsoleShell computes the
   * active tab's variant and forwards here).
   */
  variant?: ActionFooterVariant
}

/**
 * Provides the shell-local ActionFooter portal host API.
 * Place {@link ActionFooterHostSlot} as a direct child of `.console-shell`
 * (sibling of BodyGrid) so tokens and full-width band stay correct.
 */
export function ActionFooterHostProvider({
  children,
  activeKey,
  footerPolicy,
  strict,
  variant: variantProp,
}: ActionFooterHostProviderProps) {
  const registryRef = useRef<ActionFooterRegistry | null>(null)
  if (!registryRef.current) {
    registryRef.current = createActionFooterRegistry({ strict })
  }
  const registry = registryRef.current

  const [target, setTargetState] = useState<HTMLElement | null>(null)
  const [registrationCount, setRegistrationCount] = useState(0)
  // AF-compact WP-2.1: ConsoleShell forwards the active tab's
  // `TabDef.actionFooterVariant` here; absent/undefined keeps the legacy
  // default footer (no breaking change for existing tabs).
  const variant: ActionFooterVariant = variantProp ?? "default"
  // Keep a ref so the context API object stays stable across count updates
  // (ActionFooter only depends on register/target — not registrationCount).
  // Subscribe in layout phase. IMPORTANT: child ActionFooter may register in
  // its useLayoutEffect *before* this parent effect runs (child-first order).
  // Re-read count after subscribe so we never stay stuck at 0 with a live
  // registration (that left the host at h-0 and clipped portaled actions).
  useLayoutEffect(() => {
    const unsub = registry.subscribe(() => {
      setRegistrationCount(registry.count)
    })
    setRegistrationCount(registry.count)
    return unsub
  }, [registry])

  // After tab change / registration updates, re-check policy (AF-16).
  // `window` is absent under node SSR tests — skip there.
  useEffect(() => {
    if (typeof window === "undefined") return
    const id = window.setTimeout(() => {
      try {
        registry.assertPolicy(footerPolicy)
      } catch {
        // strict registry already threw; non-strict only onError'd
      }
    }, 0)
    return () => window.clearTimeout(id)
  }, [activeKey, footerPolicy, registry, registrationCount])

  const register = useCallback(
    (instanceId: string) => registry.register(instanceId),
    [registry],
  )

  // Stable setTarget — ignore identical node to avoid extra renders.
  const setTarget = useCallback((node: HTMLElement | null) => {
    setTargetState((prev) => (prev === node ? prev : node))
  }, [])

  // registrationCount is still exposed for HostSlot, but listed so HostSlot
  // re-renders; ActionFooter must not put `host` in effect deps as a whole.
  const value = useMemo<ConsoleActionFooterHost>(
    () => ({
      target,
      register,
      registrationCount,
      setTarget,
      variant,
    }),
    [target, register, registrationCount, setTarget, variant],
  )

  return (
    <ActionFooterHostContext.Provider value={value}>
      {children}
    </ActionFooterHostContext.Provider>
  )
}

/**
 * Visible shell footer band. Mount as last child of `.console-shell`
 * (sibling of BodyGrid — NOT inside the tabpanel). AF-02 / AF-03.
 *
 * Lead-Decision 2026-08-02 (AF-Mandatory / PR 1055): the action footer slot
 * ALWAYS renders, even when no action footer instance has registered for the
 * active tab. Type-level `actionFooter: "required"` policy guarantees every
 * BUILTIN_TABS entry opts in, so an empty slot is a real UX state — e.g. the
 * AI tab has no actions today — and the layout must stay consistent across
 * tabs. Previously this slot collapsed to `h-0` on `:empty` (AF-14); that
 * collapse is gone so the chrome band stays reserved below the tabpanel.
 *
 * `ACTION_FOOTER_MIN_HEIGHT_CLASS` reserves the FULL populated-row height
 * (border + padding + 44px button/icon row), not just the chrome padding —
 * otherwise tabs without a registered action rendered ~13px shorter than
 * tabs with one, causing a visible footer height jump on tab switch.
 *
 * No sticky / fixed / negative margins (AF-17).
 */
export function ActionFooterHostSlot({ className }: { className?: string }) {
  const host = useActionFooterHost()
  const { t } = useTranslation("manager")

  return (
    <footer
      ref={host.setTarget}
      data-testid="console-action-footer-host"
      data-registered={host.registrationCount}
      aria-label={t("aria.actionFooter", {
        defaultValue: "Page actions",
      })}
      className={clsx(
        "shrink-0",
        ACTION_FOOTER_MIN_HEIGHT_CLASS,
        ACTION_FOOTER_GRADIENT_CLASS,
        // Always-visible chrome — Lead-Decision 2026-08-02: footer slot must
        // keep its reserved band even when no actions are portaled in, so the
        // layout is identical across tabs (e.g. AI tab has zero actions today).
        "border-t border-[var(--line)] shadow-[var(--shadow-flat)]",
        "px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-6",
        className,
      )}
    />
  )
}

/**
 * Hook for ActionFooter (AF04) and tests.
 * Throws outside the provider (fail-fast, same as other console contexts).
 */
export function useActionFooterHost(): ConsoleActionFooterHost {
  const ctx = useContext(ActionFooterHostContext)
  if (!ctx) {
    throw new Error(
      "useActionFooterHost must be used within ActionFooterHostProvider (ConsoleShell)",
    )
  }
  return ctx
}

/** Optional variant — returns null when outside the shell (non-console pages). */
export function useActionFooterHostOptional(): ConsoleActionFooterHost | null {
  return useContext(ActionFooterHostContext)
}
