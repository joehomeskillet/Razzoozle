import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useHostCommand } from "@razzoozle/web/features/game/hooks/useHostCommand"
import Button from "@razzoozle/web/components/Button"
import NumberInput from "@razzoozle/web/components/NumberInput"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useOnClickOutside } from "@razzoozle/web/hooks/useOnClickOutside"
import clsx from "clsx"
import { Bot } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const SimControl = () => {
  const { gameId, status } = useManagerStore()
  const { sendCommand } = useHostCommand()
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [count, setCount] = useState(5)
  const [error, setError] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const wasOpenRef = useRef(false)
  const restoreFocusRef = useRef(true)
  const windowOpen = status?.name === STATUS.SELECT_ANSWER

  useOnClickOutside({
    ref: panelRef,
    handler: () => {
      restoreFocusRef.current = false
      setOpen(false)
    },
  })
  // Tabbing on to another control closes it too; the focus stays there.
  useOnClickOutside({
    ref: panelRef,
    handler: () => {
      restoreFocusRef.current = false
      setOpen(false)
    },
    eventType: "focusin",
  })

  useEffect(() => {
    if (open) {
      inputRef.current?.focus()
    } else if (wasOpenRef.current && restoreFocusRef.current) {
      triggerRef.current?.focus()
    }
    if (!open) {
      restoreFocusRef.current = true
    }
    wasOpenRef.current = open
  }, [open])

  // The pre-game password screen owns the only other ERROR_MESSAGE listener, but
  // it's unmounted once the game starts. Without this in-game listener, a server
  // rejection of ADD_BOTS would fail silently. We only surface sim-related errors
  // here (and reopen the popover) so the host sees why the add didn't take.
  useEvent(
    EVENTS.MANAGER.ERROR_MESSAGE,
    useCallback((message: string) => {
      if (message.startsWith("errors:manager.sim")) {
        setError(message)
        setOpen(true)
      }
    }, []),
  )

  const addBots = async () => {
    if (!gameId || count < 1 || windowOpen) {
      return
    }

    setError(null)
    if (await sendCommand(EVENTS.MANAGER.ADD_BOTS, { gameId, count })) {
      restoreFocusRef.current = true
      setOpen(false)
    }
  }

  return (
    <div
      className="relative"
      ref={panelRef}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault()
          e.stopPropagation()
          restoreFocusRef.current = true
          setOpen(false)
        }
      }}
    >
      <Button
        ref={triggerRef}
        variant="secondary"
        size="sm"
        onClick={() =>
          setOpen((v) => {
            const next = !v
            restoreFocusRef.current = true
            if (next) {
              setError(null)
            }
            return next
          })
        }
        title={t("manager:sim.button")}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="sim-control-popover"
        aria-label={t("manager:sim.button")}
        className={clsx("min-h-11")}
      >
        <Bot className="size-5" aria-hidden />
        <span className="hidden sm:inline">{t("manager:sim.button")}</span>
      </Button>

      {open && (
        <div
          id="sim-control-popover"
          role="dialog"
          tabIndex={-1}
          onClick={(event) => {
            if (document.activeElement === document.body) {
              event.currentTarget.focus({ preventScroll: true })
            }
          }}
          aria-label={t("manager:sim.button")}
          className="absolute right-0 z-30 mt-2 animate-menu-in w-72 max-w-[calc(100vw-1.5rem)] rounded-lg bg-[var(--surface)] p-3 text-left text-[var(--ink)] shadow-[var(--shadow-flat)]"
        >
          <p className="text-sm font-bold">{t("manager:sim.button")}</p>
          <div className="mt-2 flex gap-2">
            <label className="sr-only" htmlFor="sim-control-count">
              {t("manager:sim.count")}
            </label>
            <NumberInput
              id="sim-control-count"
              ref={inputRef}
              min={1}
              max={50}
              value={count}
              onChange={(e) => {
                setError(null)
                setCount(Math.min(50, Math.max(1, Number(e.target.value) || 1)))
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !windowOpen) {
                  e.preventDefault()
                  addBots()
                }
              }}
            />
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={addBots}
              disabled={!gameId || count < 1 || windowOpen}
            >
              {t("manager:sim.add")}
            </Button>
          </div>
          {error && (
            <p className="mt-2 text-xs leading-snug text-[var(--state-wrong)]" role="alert">
              {t(error)}
            </p>
          )}
          {windowOpen && (
            <p className="mt-2 text-xs leading-snug text-[var(--ink-medium)]">
              {t("manager:sim.windowHint")}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

export default SimControl
