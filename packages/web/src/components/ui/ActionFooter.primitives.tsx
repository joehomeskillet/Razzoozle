import clsx from "clsx"
import {
  ChevronDown,
  ClipboardList,
  SlidersHorizontal,
  Copy,
  Ellipsis,
  Eye,
  Import as ImportIcon,
  LayoutTemplate,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  SkipForward,
  Sparkles,
  Trash2,
  Upload,
  type LucideIcon,
} from "lucide-react"
import { Children, type ReactNode, useEffect, useId, useState } from "react"
import { useTranslation } from "react-i18next"
import type {
  CompactActionIntent,
  CompactIconBarAction,
  CompactIconName,
} from "./ActionFooter.compact.types"

/**
 * AF05 #1011 — typed zone primitives for ActionFooter.
 * Labels, compact fields, mobile disclosure. No sticky/layout chrome.
 */

export interface ActionFooterSummaryProps {
  /** Primary context line (quiz title, selection count, …). */
  title: ReactNode
  /** Secondary meta (question count, dirty bulk hint, …). */
  meta?: ReactNode
  className?: string
}

/** Context zone: selection / record identity. */
export function ActionFooterSummary({
  title,
  meta,
  className,
}: ActionFooterSummaryProps) {
  return (
    <div
      data-testid="action-footer-summary"
      className={clsx("min-w-0 flex-1 sm:mr-auto", className)}
    >
      <div className="text-ink truncate text-sm font-semibold">{title}</div>
      {meta != null && meta !== false && (
        <div className="text-ink-muted truncate text-xs">{meta}</div>
      )}
    </div>
  )
}

export interface ActionFooterFieldProps {
  /** Visible label — required for a11y (AF-11 / AF-13). */
  label: ReactNode
  /** Optional id linkage for the control. */
  htmlFor?: string
  /**
   * Field density.
   * `stacked` (default) — label above the control; current AF05 layout.
   * `inline` — label and control on one 44px-aligned row, visibly labelled
   *   (AF-11), `for`/`id` link preserved. Stable htmlFor/id association.
   *   Min-width safety + no horizontal scroll from the primitive itself.
   */
  density?: "stacked" | "inline"
  children: ReactNode
  className?: string
}

/** Compact labelled control for the Controls zone. */
export function ActionFooterField({
  label,
  htmlFor,
  density = "stacked",
  children,
  className,
}: ActionFooterFieldProps) {
  const autoId = useId()
  const labelId = `${autoId}-label`
  const isInline = density === "inline"
  return (
    <div
      data-testid="action-footer-field"
      data-density={density}
      className={clsx(
        "flex min-w-0",
        isInline ? "min-h-11 items-center gap-2" : "flex-col gap-1",
        className,
      )}
    >
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-ink-muted text-sm font-medium">
          {label}
        </label>
      ) : (
        <span id={labelId} className="text-ink-muted text-sm font-medium">
          {label}
        </span>
      )}
      <div
        role="group"
        aria-labelledby={htmlFor ? undefined : labelId}
        className="min-h-11 min-w-0"
      >
        {children}
      </div>
    </div>
  )
}

export interface ActionFooterControlsProps {
  children: ReactNode
  className?: string
}

/** Flex wrap for compact footer controls (no horizontal page scroll). */
export function ActionFooterControls({
  children,
  className,
}: ActionFooterControlsProps) {
  return (
    <div
      data-testid="action-footer-controls"
      className={clsx("flex min-w-0 flex-wrap items-end gap-3", className)}
    >
      {children}
    </div>
  )
}

export interface ActionFooterActionsProps {
  /** At most two visible secondary actions (AF-05 / AF-06). */
  secondary?: ReactNode
  /** Overflow / ⋮ menu slot. */
  overflow?: ReactNode
  /** Exactly one primary — rendered last in DOM (AF-06). */
  primary?: ReactNode
  className?: string
}

/**
 * Action cluster: secondary → overflow → primary (DOM order = tab order).
 * Dev/test: warns if more than two secondary children.
 */
export function ActionFooterActions({
  secondary,
  overflow,
  primary,
  className,
}: ActionFooterActionsProps) {
  if (
    process.env.NODE_ENV !== "production" &&
    secondary != null &&
    Children.count(secondary) > 2
  ) {
    console.warn(
      "ActionFooterActions: at most two visible secondary actions (AF-05).",
    )
  }

  return (
    <div
      data-testid="action-footer-actions"
      className={clsx(
        "flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:justify-end",
        className,
      )}
    >
      {secondary != null && (
        <div
          data-testid="action-footer-secondary"
          className="flex flex-col gap-2 sm:flex-row sm:items-center"
        >
          {secondary}
        </div>
      )}
      {overflow != null && (
        <div data-testid="action-footer-overflow">{overflow}</div>
      )}
      {primary != null && (
        <div data-testid="action-footer-primary" className="sm:order-none">
          {primary}
        </div>
      )}
    </div>
  )
}

export interface ActionFooterOptionsDisclosureProps {
  /** Visible summary label (mobile options). */
  label?: string
  /** Optional badge of changed/active options. */
  changedCount?: number
  /** Default closed on mobile (AF-10). */
  defaultOpen?: boolean
  children: ReactNode
  className?: string
}

/**
 * Mobile controls disclosure (`<details>`). Desktop callers hide this and
 * show controls inline instead.
 */
export function ActionFooterOptionsDisclosure({
  label,
  changedCount,
  defaultOpen = false,
  children,
  className,
}: ActionFooterOptionsDisclosureProps) {
  const { t } = useTranslation("manager")
  const resolvedLabel =
    label ?? t("actionFooter.options", { defaultValue: "Options" })

  return (
    <details
      data-testid="action-footer-options-disclosure"
      className={clsx(
        "group w-full rounded-theme border border-line bg-surface",
        className,
      )}
      open={defaultOpen || undefined}
    >
      <summary
        className={clsx(
          "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2",
          "text-sm font-medium text-ink",
          "marker:content-none [&::-webkit-details-marker]:hidden",
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{resolvedLabel}</span>
          {changedCount != null && changedCount > 0 && (
            <span
              data-testid="action-footer-options-changed"
              className="bg-accent-tint text-accent-contrast rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums"
            >
              {changedCount}
            </span>
          )}
        </span>
        <ChevronDown
          className="size-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="border-t border-line px-3 py-3">{children}</div>
    </details>
  )
}

/**
 * AF07 — CompactIconBar atom + dock. 44×44 icon button + row container
 * (`role="group"`). Token-only coloring, motion-reduce aware, focus-visible outline.
 */

const ICON_BAR_ICON_MAP: Record<CompactIconName, LucideIcon> = {
  Play,
  Pause,
  SkipForward,
  Eye,
  Minus,
  Plus,
  Copy,
  Create: Plus,
  Assign: ClipboardList,
  Save,
  Upload,
  Reset: RotateCcw,
  Import: ImportIcon,
  Template: LayoutTemplate,
  Sparkles,
  Delete: Trash2,
  Overflow: Ellipsis,
  SlidersHorizontal,
}

const ICON_BAR_INTENT_CLASSES: Record<CompactActionIntent, string> = {
  primary:
    "bg-brand-primary text-primary-contrast-text hover:bg-primary-hover active:bg-primary-pressed",
  secondary:
    "border border-hairline bg-surface text-ink-muted hover:bg-surface-2 active:bg-surface-3",
  danger:
    "bg-status-offline-bg text-status-offline-text hover:bg-danger-hover active:bg-danger-pressed",
  ghost: "hover:bg-accent-tint focus-visible:bg-accent-tint text-ink",
}

/** What keeps a hint open. Keyboard focus and a tap count as focus. */
type HintSource = "hover" | "focus"

export interface IconBarButtonProps {
  action: CompactIconBarAction
  className?: string
  /** Hint visibility is owned by IconBarDock so only one hint is open. */
  hintOpen?: boolean
  onHintOpen?: (trigger: HTMLButtonElement, source: HintSource) => void
  onHintClose?: (source: HintSource) => void
}

/** Single icon button — 44×44 touch target, token-driven active state. */
export function IconBarButton({
  action,
  className,
  hintOpen = false,
  onHintOpen,
  onHintClose,
}: IconBarButtonProps) {
  const Icon = ICON_BAR_ICON_MAP[action.iconName]
  const intent = action.intent ?? "ghost"
  const disabledDescriptionId = `${useId()}-disabled-reason`
  const popupTriggerId = action.popup?.controls
    ? `${action.popup.controls}-trigger`
    : undefined
  const hasDisabledReason = Boolean(action.disabled && action.disabledReason)
  const describedBy = hasDisabledReason ? disabledDescriptionId : undefined
  const hint = hasDisabledReason ? action.disabledReason : action.label
  const isPrimary = intent === "primary"

  return (
    <button
      type="button"
      id={popupTriggerId}
      onClick={
        action.disabled
          ? (event) => {
              event.preventDefault()
              onHintOpen?.(event.currentTarget, "focus")
            }
          : action.onClick
      }
      // Touch has no hover: a tap opens the hint through click instead.
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") {
          onHintOpen?.(event.currentTarget, "hover")
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "touch") onHintClose?.("hover")
      }}
      onFocus={(event) => {
        if (action.disabled || event.currentTarget.matches(":focus-visible")) {
          onHintOpen?.(event.currentTarget, "focus")
        }
      }}
      onBlur={() => onHintClose?.("focus")}
      aria-label={action.label}
      aria-pressed={action.toggle ? action.active : undefined}
      aria-disabled={action.disabled || undefined}
      aria-haspopup={action.popup?.hasPopup}
      aria-controls={action.popup?.controls}
      aria-expanded={action.popup?.expanded}
      aria-describedby={describedBy}
      data-action-key={action.key}
      data-testid={action.testId ?? `icon-bar-button-${action.key}`}
      className={clsx(
        // On phones the hint anchors to the dock, so it cannot leave the console.
        "inline-flex h-11 items-center justify-center rounded-lg sm:relative",
        // Primary keeps its label beside the icon at every width. Where the row
        // is too long, only this label gets shorter: no icon is ever cut off.
        intent === "primary" ? "w-auto min-w-11 gap-2 px-3" : "w-11 shrink-0",
        action.showLabelOnLaptop && "lg:w-auto lg:min-w-11 lg:gap-2 lg:px-3",
        "transition-colors motion-reduce:transition-none",
        action.disabled
          ? "cursor-not-allowed bg-surface-3 text-ink-medium"
          : action.active
            ? "bg-accent-contrast text-surface"
            : ICON_BAR_INTENT_CLASSES[intent],
        className,
      )}
    >
      <Icon
        className={clsx("size-5 shrink-0", action.disabled && "opacity-50")}
        aria-hidden
        strokeWidth={2}
      />
      {(isPrimary || action.showLabelOnLaptop) && (
        <span
          data-footer-label="true"
          className={clsx(
            "min-w-0 truncate text-sm font-semibold",
            !isPrimary && "hidden lg:inline",
          )}
        >
          {action.label}
        </span>
      )}
      {/* A visible label needs no hint that repeats it, only the reason of a lock. */}
      {(hasDisabledReason || !isPrimary) && (
        <span
          aria-hidden="true"
          className={clsx(
            // The dock sits at the right console edge, so the hint grows leftwards
            // and wraps. Otherwise the shell's overflow-hidden cuts it off.
            "pointer-events-none absolute right-0 bottom-full mb-2 w-max max-w-48",
            "z-10 rounded-theme text-left wrap-break-word",
            "border border-line bg-surface-2 px-2 py-1 text-xs",
            "text-ink transition-[opacity,visibility] duration-150 motion-reduce:transition-none",
            hintOpen ? "visible opacity-100" : "invisible opacity-0",
            action.showLabelOnLaptop && !hasDisabledReason && "lg:hidden",
          )}
        >
          {hint}
        </span>
      )}
      {describedBy && (
        <span id={describedBy} className="sr-only">
          {action.disabledReason}
        </span>
      )}
    </button>
  )
}

export interface IconBarDockProps {
  actions: readonly CompactIconBarAction[]
  ariaLabel?: string
  className?: string
}

/** Row of IconBarButtons — `role="group"` for landmark semantics. */
export function IconBarDock({
  actions,
  ariaLabel,
  className,
}: IconBarDockProps) {
  // At most one entry per source. The latest one is shown, and the other one
  // takes over when it closes.
  const [hints, setHints] = useState<
    { key: string; trigger: HTMLButtonElement; source: HintSource }[]
  >([])
  const visibleKey = hints.at(-1)?.key

  useEffect(() => {
    if (hints.length === 0) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHints([])
    }
    // iOS keeps focus where it was on an outside tap, so blur is not enough.
    const closeOnOutsidePress = (event: PointerEvent) => {
      setHints((open) =>
        open.filter((h) => h.trigger.contains(event.target as Node)),
      )
    }
    document.addEventListener("keydown", closeOnEscape)
    document.addEventListener("pointerdown", closeOnOutsidePress)
    return () => {
      document.removeEventListener("keydown", closeOnEscape)
      document.removeEventListener("pointerdown", closeOnOutsidePress)
    }
  }, [hints])

  const primaryCount = actions.filter(
    (action) => action.intent === "primary",
  ).length

  if (primaryCount > 1) {
    throw new Error("IconBarDock: at most one primary action is allowed")
  }

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={clsx("relative flex min-w-0 items-center gap-2", className)}
    >
      {actions.map((a) => (
        <IconBarButton
          key={a.key}
          action={a}
          hintOpen={visibleKey === a.key}
          onHintOpen={(trigger, source) =>
            setHints((open) => [
              ...open.filter((h) => h.source !== source),
              { key: a.key, trigger, source },
            ])
          }
          onHintClose={(source) =>
            setHints((open) =>
              open.filter((h) => h.source !== source || h.key !== a.key),
            )
          }
        />
      ))}
    </div>
  )
}
