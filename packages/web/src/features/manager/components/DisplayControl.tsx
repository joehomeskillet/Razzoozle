import { hostPopoverWide, placeHostPopover } from "./hostPopover"
import { EVENTS } from "@razzoozle/common/constants"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import QRCode from "@razzoozle/web/components/QRCode"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useOnClickOutside } from "@razzoozle/web/hooks/useOnClickOutside"
import clsx from "clsx"
import { ExternalLink, MonitorCheck, ScreenShare } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

// Quiet grey like in the console: dimmed ink cannot be read.
const QUIET = "disabled:bg-surface-3 disabled:text-ink-medium disabled:opacity-100"

// Persistent phone-side remote control for the beamer/Raspberry-Pi satellite
// display. Lives in the manager game header so the admin can pair (or re-pair)
// the big screen at any point during the game — lobby, questions, results —
// straight from their phone. The Pi shows a short code on /display; the admin
// types it here and the server (which already holds the manager password +
// gameId) binds that on-screen kiosk to the live game.
const DisplayControl = () => {
  const { gameId, inviteCode, password, setInviteCode } = useManagerStore()
  const { socket, isConnected } = useSocket()
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState("")
  const [paired, setPaired] = useState(false)
  const displayUrl = open ? `${window.location.origin}/display` : ""
  const panelRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // Tracks the previous `open` value so focus is only restored to the trigger
  // on a genuine close (not on the initial mount, which would steal focus).
  const wasOpenRef = useRef(false)
  const restoreFocusRef = useRef(true)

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

  // Focus the code field when the popover opens; restore focus to the trigger
  // button when it closes via Escape, pairing success, or toggle (not when
  // clicking outside onto another control).
  useEffect(() => {
    if (open) {
      inputRef.current?.focus()
    } else if (wasOpenRef.current && restoreFocusRef.current) {
      ;(triggerRef.current ?? panelRef.current?.querySelector("button"))?.focus()
    }
    if (!open) {
      restoreFocusRef.current = true
    }
    wasOpenRef.current = open
  }, [open])

  // Re-measure after open and after a resize. The button sits in the centred
  // toolbar row, so a 448px panel can leave the left edge around 640px.
  useLayoutEffect(() => {
    const panel = popoverRef.current
    if (!open || !panel) return
    const place = () => placeHostPopover(panel)
    place()
    window.addEventListener("resize", place)
    return () => window.removeEventListener("resize", place)
  }, [open])

  // The PIN lives in memory only and the host's reconnect does not return it, so
  // after a reload it comes from the list of running games.
  useEffect(() => {
    if (gameId && isConnected) {
      socket.emit(EVENTS.MANAGER.LIST_GAMES)
    }
  }, [gameId, isConnected, socket])

  useEvent(EVENTS.MANAGER.GAMES_DATA, (games) => {
    const current = games.find((game) => game.gameId === gameId)

    if (current) {
      setInviteCode(current.inviteCode)
    }
  })

  const pair = () => {
    if (!gameId || code.trim().length === 0) {
      return
    }

    // The server authorizes by manager-socket identity; password is sent only
    // for wire-compat (may be absent after a reload) and is ignored server-side.
    socket.emit(EVENTS.DISPLAY.PAIR, {
      code: code.trim().toUpperCase(),
      managerPassword: password ?? "",
      gameId,
    })
  }

  const copyDisplayUrl = async () => {
    try {
      await navigator.clipboard.writeText(displayUrl)
      toast.success(t("common:copied"))
    } catch {
      toast.error(t("manager:result.share.copyFailed"))
    }
  }

  // Opens the big screen as a tab on this device. It pairs itself with the game
  // PIN, so the button stays disabled until the PIN is known. `noopener` matters:
  // otherwise the browser copies this tab's sessionStorage, including the manager
  // token, into the new tab.
  const openHere = () => {
    if (!gameId || !inviteCode) {
      return
    }

    window.open(
      `/satellite/${encodeURIComponent(gameId)}#pin=${encodeURIComponent(inviteCode)}`,
      "_blank",
      "noopener",
    )
  }

  useEvent(EVENTS.DISPLAY.PAIR_SUCCESS, () => {
    setPaired(true)
    setCode("")
    restoreFocusRef.current = true
    setOpen(false)
    toast.success(t("manager:satellite.paired"))
  })

  useEvent(EVENTS.DISPLAY.PAIR_ERROR, (message) => {
    toast.error(t(message, { defaultValue: message }))
  })

  // The server re-pushes the live display list on every pair / ping / kiosk
  // disconnect. It is the only signal for a screen that paired itself by PIN,
  // and an empty list means the beamer is gone.
  useEvent(EVENTS.DISPLAY.STATUS, ({ displays }) => {
    if (Array.isArray(displays)) {
      setPaired(displays.length > 0)
    }
  })

  return (
    <div
      className="sm:relative"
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
        variant="stage"
        size="sm"
        onClick={() => {
          restoreFocusRef.current = true
          setOpen((v) => !v)
        }}
        title={t("manager:satellite.title")}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="display-control-popover"
        aria-label={t("manager:satellite.title")}
        // Paired keeps a green status fill (AA: green-800 on green-100) so the
        // host can see the beamer is bound at a glance; otherwise it reads as a
        // plain secondary control in the cluster. The status fill takes
        // precedence over the secondary button's hover and pressed fills.
        className={clsx({
          "border-status-online-bg bg-status-online-bg! text-status-online-text hover:border-status-online-text":
            paired,
        })}
      >
        {paired ? (
          <MonitorCheck aria-hidden />
        ) : (
          <ScreenShare aria-hidden />
        )}
        {/* The long paired label only fits beside the host controls from 2xl.
            Below that the green fill and the check carry the state. */}
        <span className={clsx("hidden sm:inline", paired && "2xl:hidden")}>
          {t("manager:tabs.satellite")}
        </span>
        {paired && (
          <span className="hidden 2xl:inline">
            {t("manager:satellite.paired")}
          </span>
        )}
      </Button>

      {open && (
        <div
          ref={popoverRef}
          id="display-control-popover"
          role="dialog"
          tabIndex={-1}
          onClick={(event) => {
            if (document.activeElement === document.body) {
              event.currentTarget.focus({ preventScroll: true })
            }
          }}
          aria-label={t("manager:satellite.title")}
          className={hostPopoverWide}
        >
          <p className="text-base font-semibold">{t("manager:satellite.title")}</p>
          <p className="mt-1 text-base leading-snug">
            {t("manager:satellite.howto")}
          </p>
          <div className="mt-3 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            <QRCode value={displayUrl} size={112} className="shrink-0" />
            <div className="w-full min-w-0 sm:w-auto sm:flex-1">
              {/* Beside a long address there is no room for the button, it goes below. */}
              <div className="flex w-full flex-wrap items-center justify-center gap-2 sm:justify-start">
                <a
                  href={displayUrl}
                  target="_blank"
                  rel="noopener"
                  title={displayUrl}
                  className="min-w-0 text-base wrap-anywhere underline"
                >
                  {displayUrl.replace(/^https?:\/\//, "")}
                </a>
                <Button
                  type="button"
                  variant="stage"
                  className="shrink-0"
                  onClick={copyDisplayUrl}
                >
                  {t("common:copy")}
                </Button>
              </div>
              <label
                htmlFor="display-pair-code"
                className="mt-3 mb-1 block text-base font-medium text-field-ink"
              >
                {t("manager:satellite.codeLabel")}
              </label>
              <div className="flex gap-2">
                <Input
                  id="display-pair-code"
                  ref={inputRef}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && pair()}
                  placeholder={t("manager:satellite.codePlaceholder")}
                  maxLength={6}
                  className="min-w-0 flex-1"
                />
                <Button
                  type="button"
                  variant="primary"
                  className={clsx("shrink-0", QUIET)}
                  onClick={pair}
                  disabled={!gameId || code.trim().length === 0}
                >
                  {t("manager:satellite.pair")}
                </Button>
              </div>
            </div>
          </div>
          <Button
            type="button"
            variant="stage"
            className={clsx("mt-3 w-full", QUIET)}
            onClick={openHere}
            disabled={!gameId || !inviteCode}
          >
            <ExternalLink aria-hidden />
            {t("manager:satellite.openHere")}
          </Button>
          <p className="mt-2 text-base leading-snug text-ink-subtle">
            {t("manager:satellite.kept")}
          </p>
          {paired && (
            <p className="mt-2 flex items-center gap-1 text-base font-semibold text-status-online-text">
              <MonitorCheck className="size-4" />
              {t("manager:satellite.paired")}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

export default DisplayControl
