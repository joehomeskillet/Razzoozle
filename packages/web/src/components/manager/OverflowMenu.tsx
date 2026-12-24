import Button from "@razzoozle/web/components/Button"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"
import { MoreVertical } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

export interface OverflowMenuProps {
  actions: ListRowAction[]
}

const OverflowMenu = ({ actions }: OverflowMenuProps) => {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const handleClose = () => {
    setOpen(false)
    triggerRef.current?.focus()
  }

  const usableItems = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not(:disabled)',
      ) ?? [],
    )

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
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

  useEffect(() => {
    if (open) {
      usableItems()[0]?.focus()
    }
  }, [open])

  return (
    <div className="relative shrink-0" onKeyDown={handleKeyDown}>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="icon"
        type="button"
        onClick={() => setOpen(!open)}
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
            onClick={handleClose}
            aria-hidden
          />
          <div
            ref={menuRef}
            role="menu"
            className="absolute right-0 top-full z-50 mt-1 min-w-40 rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] p-1 shadow-[var(--shadow-flat)]"
          >
            {actions.map(({ key, icon: Icon, label, onClick, disabled, title, destructive }) => (
              <button
                key={key}
                type="button"
                role="menuitem"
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
        </>
      )}
    </div>
  )
}

export default OverflowMenu
