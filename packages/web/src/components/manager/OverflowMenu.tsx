import Button from "@razzoozle/web/components/Button"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"
import clsx from "clsx"
import { ChevronDown, MoreVertical } from "lucide-react"
import { useCallback, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"

export interface OverflowMenuProps {
  actions: readonly ListRowAction[]
  /** Name the target when several menus share one page. */
  label?: string
  split?: boolean
  tabIndex?: number
  disabled?: boolean
  testId?: string
}

function positionMenu(
  menu: HTMLDivElement,
  trigger: HTMLButtonElement,
  dialog: HTMLElement | null,
) {
  const anchor = trigger.getBoundingClientRect()
  let top = 0
  let bottom = window.innerHeight
  for (let parent = trigger.parentElement; parent; parent = parent.parentElement) {
    if (getComputedStyle(parent).overflowY === "visible") continue
    const bounds = parent.getBoundingClientRect()
    top = Math.max(top, bounds.top)
    bottom = Math.min(bottom, bounds.bottom)
  }

  const gap = 4
  const above = anchor.top - top - gap
  const below = bottom - anchor.bottom - gap
  const height = menu.scrollHeight + menu.offsetHeight - menu.clientHeight
  const opensUp = below < height && above > below
  menu.style.maxHeight = `${Math.max(0, opensUp ? above : below)}px`
  const left = Math.max(0, Math.min(anchor.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth))
  if (dialog) {
    const bounds = dialog.getBoundingClientRect()
    const menuTop = opensUp ? anchor.top - gap - menu.offsetHeight : anchor.bottom + gap
    menu.style.top = `${menuTop - bounds.top - dialog.clientTop + dialog.scrollTop}px`
    menu.style.left = `${left - bounds.left - dialog.clientLeft + dialog.scrollLeft}px`
  } else {
    menu.style.top = opensUp ? "auto" : `${anchor.bottom + gap}px`
    menu.style.bottom = opensUp ? `${window.innerHeight - anchor.top + gap}px` : "auto"
    menu.style.left = `${left}px`
  }
}

const OverflowMenu = ({ actions, label, split, tabIndex, disabled, testId }: OverflowMenuProps) => {
  const { t } = useTranslation()
  const [expanded, setOpen] = useState(false)
  const open = expanded && !disabled
  const [fallback, setFallback] = useState<{ dialog: HTMLElement | null; consoleTheme: boolean } | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const handleClose = useCallback(() => {
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }, [])

  const usableItems = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not(:disabled)',
      ) ?? [],
    )

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return
    if (e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      handleClose()
      return
    }
    if (e.key === "Tab") {
      // Resume sequential focus navigation from the trigger, including browser scrolling.
      handleClose()
      return
    }

    const items = usableItems()
    if (items.length === 0) return
    const current = items.findIndex((item) => item === document.activeElement)

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault()
        items[(current + 1) % items.length].focus()
        break
      case "ArrowUp":
        e.preventDefault()
        items[current <= 0 ? items.length - 1 : current - 1].focus()
        break
      case "Home":
        e.preventDefault()
        items[0].focus()
        break
      case "End":
        e.preventDefault()
        items[items.length - 1].focus()
        break
      default:
        break
    }
  }

  useLayoutEffect(() => {
    if (disabled) {
      setOpen(false)
      return
    }
    const menu = menuRef.current
    const trigger = triggerRef.current
    if (!open || !menu || !trigger) return

    if (!fallback) menu.showPopover({ source: trigger })
    const dialog = fallback?.dialog ?? null
    positionMenu(menu, trigger, dialog)
    usableItems()[0]?.focus({ preventScroll: true })

    const reposition = (event: Event) => {
      if (event.target === menu) return
      if (trigger.getClientRects().length === 0) {
        setOpen(false)
        return
      }
      positionMenu(menu, trigger, dialog)
    }
    const isInsideMenu = (target: Node | null) => trigger.contains(target) || menu.contains(target)
    const dismissOnOutside = (event: PointerEvent) => {
      if (!isInsideMenu(event.target as Node)) handleClose()
    }
    const insideDialog = !!trigger.closest?.("[role=dialog]")
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !isInsideMenu(event.target as Node)) return
      // Close the menu before the enclosing Radix dialog handles Escape.
      event.preventDefault()
      event.stopPropagation()
      handleClose()
    }
    window.addEventListener("resize", reposition)
    window.addEventListener("scroll", reposition, true)
    if (insideDialog) window.addEventListener("keydown", dismissOnEscape, true)
    if (fallback) document.addEventListener("pointerdown", dismissOnOutside, true)
    return () => {
      window.removeEventListener("resize", reposition)
      window.removeEventListener("scroll", reposition, true)
      if (insideDialog) window.removeEventListener("keydown", dismissOnEscape, true)
      if (fallback) document.removeEventListener("pointerdown", dismissOnOutside, true)
    }
  }, [open, fallback, handleClose, disabled])

  const menu = open && (
    <div
      ref={menuRef}
      role="menu"
      popover={fallback ? undefined : "auto"}
      onToggle={(event) => {
        if (event.newState !== "closed") return

        const focused = document.activeElement
        if (focused === document.body || event.currentTarget.contains(focused)) {
          handleClose()
        } else {
          setOpen(false)
        }
      }}
      className={clsx(
        "console-scroll animate-menu-in inset-auto m-0 min-w-40 max-w-full overflow-y-auto bg-surface",
        label ? "workspace rounded-sm border-2 border-ink p-1 wrap-anywhere" : "rounded-theme border-2 border-hairline p-0.75",
        fallback?.dialog ? "absolute" : "fixed",
        fallback && "z-50",
        fallback?.consoleTheme && "console-shell",
      )}
    >
      {actions.map(({ key, icon: Icon, label, onClick, disabled, title, destructive, testId }) => (
        <button
          key={key}
          type="button"
          role="menuitem"
          tabIndex={-1}
          onClick={() => {
            onClick({ currentTarget: triggerRef.current })
            handleClose()
          }}
          disabled={disabled}
          aria-label={title ?? label}
          title={title ?? label}
          data-testid={testId ?? key}
          className={`flex w-full min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary ${
            disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
          } ${
            destructive
              ? "text-status-offline-text enabled:hover:bg-status-offline-bg"
              : "text-ink-muted enabled:hover:bg-surface-3"
          }`}
        >
          <Icon className="size-5 flex-shrink-0" aria-hidden />
          <span className="flex-1 text-left">{label}</span>
        </button>
      ))}
    </div>
  )

  return (
    <div className="relative shrink-0" onKeyDown={handleKeyDown}>
      <Button
        ref={triggerRef}
        variant={split ? "primary" : "ghost"}
        size="icon"
        tabIndex={tabIndex}
        type="button"
        disabled={disabled}
        data-testid={testId}
        onClick={() => {
          const trigger = triggerRef.current
          if (!open && trigger && typeof trigger.showPopover !== "function") {
            const dialog = trigger.closest<HTMLElement>("[role=dialog]")
            // Stay in the focus trap, outside the transformed and scrollable list rows.
            setFallback({ dialog, consoleTheme: !dialog && !!trigger.closest(".console-shell") })
          }
          setOpen(!open)
        }}
        aria-label={label ?? t("manager:quizz.moreActions")}
        aria-expanded={open}
        aria-haspopup="menu"
        className={split ? "shrink-0 rounded-l-none rounded-r-sm border-l-2 border-surface" : "shrink-0 text-ink-muted"}
      >
        {split ? <ChevronDown aria-hidden /> : <MoreVertical className="size-5" aria-hidden />}
      </Button>
      {fallback ? menu && createPortal(menu, fallback.dialog ?? document.body) : menu}
    </div>
  )
}

export default OverflowMenu
