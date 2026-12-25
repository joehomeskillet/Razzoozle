import Button from "@razzoozle/web/components/Button"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"
import { MoreVertical } from "lucide-react"
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

export interface OverflowMenuProps {
  actions: ListRowAction[]
}

// The console panel clips overflow. Measure against that scrollport, not only the viewport.
function clipBounds(from: HTMLElement) {
  let top = 0
  let bottom = window.innerHeight
  let node: HTMLElement | null = from.parentElement
  while (node) {
    const overflowY = getComputedStyle(node).overflowY
    if (overflowY === "auto" || overflowY === "scroll" || overflowY === "hidden" || overflowY === "clip") {
      const rect = node.getBoundingClientRect()
      top = Math.max(top, rect.top)
      bottom = Math.min(bottom, rect.bottom)
    }
    node = node.parentElement
  }
  return { top, bottom }
}

function menuItems(menu: HTMLElement) {
  return [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])')]
}

function focusWithoutScroll(node: HTMLElement | null | undefined) {
  node?.focus({ preventScroll: true })
}

function tabbableOutsideMenu() {
  const selector = "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])"
  return [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => {
    if (el.closest('[role="menu"]')) return false
    const style = getComputedStyle(el)
    if (style.display === "none" || style.visibility === "hidden") return false
    return el.getClientRects().length > 0
  })
}

const OverflowMenu = ({ actions }: OverflowMenuProps) => {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [opensUp, setOpensUp] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const closeMenu = (restoreFocus: boolean) => {
    setOpen(false)
    setOpensUp(false)
    if (restoreFocus) focusWithoutScroll(triggerRef.current)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      closeMenu(true)
      return
    }
    if (event.key === "Tab") {
      event.preventDefault()
      const trigger = triggerRef.current
      const items = tabbableOutsideMenu()
      const index = trigger ? items.indexOf(trigger) : -1
      const next = index >= 0 ? items[index + (event.shiftKey ? -1 : 1)] : undefined
      closeMenu(false)
      focusWithoutScroll(next ?? trigger)
      return
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    const menu = menuRef.current
    if (!menu) return
    const items = menuItems(menu)
    if (items.length === 0) return
    event.preventDefault()
    const current = items.indexOf(document.activeElement as HTMLButtonElement)
    const delta = event.key === "ArrowDown" ? 1 : -1
    const nextIndex = current === -1
      ? (delta === 1 ? 0 : items.length - 1)
      : (current + delta + items.length) % items.length
    focusWithoutScroll(items[nextIndex])
  }

  useEffect(() => {
    if (open) {
      focusWithoutScroll(menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])'))
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open || !menuRef.current || !triggerRef.current) return
    const trigger = triggerRef.current.getBoundingClientRect()
    const clip = clipBounds(triggerRef.current)
    const needed = menuRef.current.offsetHeight + 8
    const spaceBelow = clip.bottom - trigger.bottom
    const spaceAbove = trigger.top - clip.top
    const next = spaceBelow < needed && spaceAbove > spaceBelow
    setOpensUp((current) => (current === next ? current : next))
  }, [open, actions])

  return (
    <div className="relative shrink-0" onKeyDown={handleKeyDown}>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="icon"
        type="button"
        onClick={() => {
          setOpensUp(false)
          setOpen((value) => !value)
        }}
        aria-label={t("manager:quizz.moreActions")}
        aria-expanded={open}
        aria-haspopup="menu"
        className="shrink-0 text-[var(--ink-faint)] hover:bg-[var(--surface-3)] hover:text-[var(--ink-muted)]"
      >
        <MoreVertical className="size-5" aria-hidden />
      </Button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => closeMenu(true)}
            aria-hidden
          />
          <div
            ref={menuRef}
            role="menu"
            className={`absolute right-0 z-50 min-w-40 overflow-hidden rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] shadow-[var(--shadow-flat)] ${
              opensUp ? "bottom-full mb-1" : "top-full mt-1"
            }`}
          >
            {actions.map(({ key, icon: Icon, label, onClick, disabled, title, destructive }) => (
              <button
                key={key}
                type="button"
                role="menuitem"
                onClick={() => {
                  onClick()
                  closeMenu(true)
                }}
                disabled={disabled}
                aria-label={title ?? label}
                title={title ?? label}
                data-testid={key}
                className={`flex w-full min-h-11 items-center gap-3 px-3 py-2 text-sm transition-colors ${
                  disabled ? "opacity-50 cursor-not-allowed" : "hover:bg-[var(--surface-3)] cursor-pointer"
                } ${
                  destructive
                    ? "text-[var(--state-wrong)] hover:bg-[var(--state-wrong-soft)]"
                    : "text-[var(--ink-muted)]"
                }`}
              >
                <Icon className="size-5 flex-shrink-0" aria-hidden />
                <span className="flex-1 text-left">{label}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default OverflowMenu
