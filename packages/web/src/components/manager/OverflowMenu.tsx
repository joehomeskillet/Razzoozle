import Button from "@razzoozle/web/components/Button"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"
import { MoreVertical } from "lucide-react"
import { useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"

export interface OverflowMenuProps {
  actions: ListRowAction[]
}

function positionMenu(menu: HTMLDivElement, trigger: HTMLButtonElement) {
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
  menu.style.top = opensUp ? "auto" : `${anchor.bottom + gap}px`
  menu.style.bottom = opensUp ? `${window.innerHeight - anchor.top + gap}px` : "auto"
  menu.style.left = `${Math.max(0, Math.min(anchor.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth))}px`
}

const OverflowMenu = ({ actions }: OverflowMenuProps) => {
  const { t } = useTranslation()
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null)
  const native = typeof trigger?.showPopover === "function"
  const menuRef = useRef<HTMLDivElement>(null)

  const handleClose = () => {
    setTrigger(null)
    trigger?.focus()
  }

  const usableItems = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not(:disabled)',
      ) ?? [],
    )

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!trigger) return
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
    const menu = menuRef.current
    if (!menu || !trigger) return

    const dismissOutside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!menu.contains(target) && !trigger.contains(target)) setTrigger(null)
    }
    if (typeof menu.showPopover === "function") {
      menu.showPopover({ source: trigger })
    } else {
      document.addEventListener("pointerdown", dismissOutside, true)
    }
    positionMenu(menu, trigger)
    usableItems()[0]?.focus({ preventScroll: true })

    const reposition = (event: Event) => {
      if (event.target !== menu) positionMenu(menu, trigger)
    }
    window.addEventListener("resize", reposition)
    window.addEventListener("scroll", reposition, true)
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true)
      window.removeEventListener("resize", reposition)
      window.removeEventListener("scroll", reposition, true)
    }
  }, [trigger])

  const menu = trigger && (
    <div
      ref={menuRef}
      role="menu"
      popover={native ? "auto" : undefined}
      onToggle={(event) => {
        if (event.newState !== "closed") return

        const focused = document.activeElement
        if (focused === document.body || event.currentTarget.contains(focused)) {
          handleClose()
        } else {
          setTrigger(null)
        }
      }}
      className="console-shell console-scroll animate-menu-in fixed inset-auto z-50 m-0 min-w-40 max-w-full overflow-y-auto rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-1 shadow-[var(--shadow-flat)]"
    >
      {actions.map(({ key, icon: Icon, label, onClick, disabled, title, destructive }) => (
        <button
          key={key}
          type="button"
          role="menuitem"
          tabIndex={-1}
          onClick={() => {
            onClick()
            handleClose()
          }}
          disabled={disabled}
          aria-label={title ?? label}
          title={title ?? label}
          data-testid={key}
          className={`flex w-full min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] ${
            disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
          } ${
            destructive
              ? "text-status-offline-text enabled:hover:bg-status-offline-bg"
              : "text-[var(--ink-muted)] enabled:hover:bg-[var(--surface-3)]"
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
        variant="ghost"
        size="icon"
        type="button"
        onClick={(event) => setTrigger(trigger ? null : event.currentTarget)}
        aria-label={t("manager:quizz.moreActions")}
        aria-expanded={!!trigger}
        aria-haspopup="menu"
        className="shrink-0 text-[var(--ink-faint)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-muted)]"
      >
        <MoreVertical className="size-5" aria-hidden />
      </Button>

      {/* Escape transformed list rows while staying inside the Radix focus scope. */}
      {trigger && !native
        ? createPortal(menu, trigger.closest('[role="dialog"], dialog') ?? document.body)
        : menu}
    </div>
  )
}

export default OverflowMenu
