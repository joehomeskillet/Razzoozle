import {
  DISPLAY_STALE_MS,
  EVENTS,
} from "@razzoozle/common/constants"
import { useEvent } from "@razzoozle/web/features/game/contexts/socket-context"
import { useOnClickOutside } from "@razzoozle/web/hooks/useOnClickOutside"
import Button from "@razzoozle/web/components/Button"
import Badge from "@razzoozle/web/components/manager/Badge"
import clsx from "clsx"
import { Monitor } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

// WP-15 — manager-facing live status card for paired satellite displays.
//
// Subscribes to DISPLAY.STATUS (server pushes the current display list to THIS
// manager socket on pair / ping / disconnect / sweep, plus reconnect self-heals
// via the next 10s ping). Renders each display's name, a relative "last seen"
// and an online/stale badge derived from lastPingAt vs DISPLAY_STALE_MS.
//
// Lives in the manager game header alongside DisplayControl, so the host can see
// at a glance whether the beamer is alive without leaving the game screen.

interface DisplayRow {
  socketId: string
  name: string
  lastPingAt: number // epoch seconds (dayjs().unix())
}

const STALE_SECONDS = DISPLAY_STALE_MS / 1000

const DisplayStatusCard = () => {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [displays, setDisplays] = useState<DisplayRow[]>([])
  // A ticking "now" (epoch seconds) so the relative "last seen" and the
  // online/stale badge re-evaluate every second without a server round-trip.
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  const panelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const statusRef = useRef<HTMLDivElement>(null)

  useOnClickOutside({ ref: panelRef, handler: () => setOpen(false) })
  useOnClickOutside({
    ref: panelRef,
    handler: () => setOpen(false),
    eventType: "focusin",
  })

  useEffect(() => {
    const onPopoverOpen = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== "display-status") {
        setOpen(false)
      }
    }
    document.addEventListener("razzoozle:toolbar-popover-open", onPopoverOpen)
    return () =>
      document.removeEventListener("razzoozle:toolbar-popover-open", onPopoverOpen)
  }, [])

  useEffect(() => {
    if (!open) return
    statusRef.current?.focus({ preventScroll: true })
    if (
      typeof document.dispatchEvent === "function" &&
      typeof CustomEvent === "function"
    ) {
      document.dispatchEvent(
        new CustomEvent("razzoozle:toolbar-popover-open", {
          detail: "display-status",
        }),
      )
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return
      const active = document.activeElement
      if (
        active &&
        active !== document.body &&
        active !== document.documentElement &&
        !panelRef.current?.contains(active)
      ) {
        return
      }
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [open])

  useEvent(EVENTS.DISPLAY.STATUS, ({ displays: next }) => {
    setNow(Math.floor(Date.now() / 1000))
    setDisplays(Array.isArray(next) ? next : [])
  })

  // The "now" tick only matters while there is at least one display whose
  // relative "last seen" / staleness badge is on screen. With no displays
  // nothing depends on `now`, so we skip the interval instead of running it for
  // the whole component lifetime.
  useEffect(() => {
    if (displays.length === 0) {
      return
    }

    const id = setInterval(() => {
      setNow(Math.floor(Date.now() / 1000))
    }, 1000)

    return () => {
      clearInterval(id)
    }
  }, [displays.length])

  // Online = at least one display seen within the staleness window. Drives the
  // button's status fill so the host sees a connected beamer at a glance.
  const onlineCount = displays.filter(
    (d) => now - d.lastPingAt <= STALE_SECONDS,
  ).length

  return (
    <div
      className="sm:relative"
      ref={panelRef}
    >
      <Button
        ref={triggerRef}
        variant="secondary"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        title={t("manager:display.status.title")}
        aria-expanded={open}
        aria-controls="display-status-popover"
        aria-label={`${t("manager:display.status.title")} (${displays.length})`}
        className={clsx("min-h-11 duration-150", {
          "border-status-online-bg bg-status-online-bg! text-status-online-text hover:border-status-online-text":
            onlineCount > 0,
        })}
      >
        <Monitor className="size-5" aria-hidden />
        {displays.length > 0 ? (
          <span className="hidden tabular-nums sm:inline">{displays.length}</span>
        ) : null}
      </Button>

      {open && (
        <div
          id="display-status-popover"
          ref={statusRef}
          role="region"
          tabIndex={-1}
          aria-label={t("manager:display.status.title")}
          className="console-scroll absolute right-0 z-30 mt-2 w-72 max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-8rem)] overflow-y-auto rounded-lg bg-[var(--surface)] p-3 text-left text-[var(--ink-muted)] shadow-xl max-sm:inset-x-0 max-sm:top-full max-sm:mx-auto supports-[height:100dvh]:max-h-[calc(100dvh-8rem)]"
        >
          <p className="text-sm font-bold">
            {t("manager:display.status.title")}
          </p>

          {displays.length === 0 ? (
            <p className="mt-2 text-xs leading-snug text-[var(--ink-medium)]">
              {t("manager:display.status.empty")}
            </p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {displays.map((d) => {
                const ageSeconds = Math.max(0, now - d.lastPingAt)
                const stale = ageSeconds > STALE_SECONDS

                return (
                  <li
                    key={d.socketId}
                    className="flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {d.name ||
                          t("manager:display.status.unnamed", {
                            defaultValue: "Beamer",
                          })}
                      </p>
                      <p className="text-xs text-[var(--ink-subtle)]">
                        {t("manager:display.status.lastSeen", {
                          seconds: ageSeconds,
                        })}
                      </p>
                    </div>
                    <Badge
                      tone={stale ? undefined : "success"}
                      className={clsx("shrink-0", stale && "bg-surface-4 text-ink-medium")}
                    >
                      {stale
                        ? t("manager:display.status.stale")
                        : t("manager:display.status.online")}
                    </Badge>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

export default DisplayStatusCard
