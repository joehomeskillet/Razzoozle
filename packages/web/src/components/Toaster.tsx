import { useEffect, useState } from "react"
import toast, { ToastBar, Toaster as ToasterRaw, type Toast } from "react-hot-toast"

// The wrapper is the one live region. An open Radix dialog sets aria-hidden on
// everything outside it except [aria-live] elements, so toasts stay audible.
// Each toast drops its own role/aria-live, or it would be announced twice.
const NO_LIVE_REGION = {} as Toast["ariaProps"]

const CONNECTION_TOAST_ID = "connection-status"

// The last row reads a notice on the stage too. The library's own width is not in a layer,
// so only an important rule beats it.
const ON_STAGE =
  "in-data-[surface=stage]:text-stage-label in-data-[surface=stage]:max-w-[min(92vw,48rem)]!"

// GameWrapper must not subscribe to the toaster store. react-hot-toast 2.6
// removes the first listener with this id on unmount, and that listener is
// this bar. While the player already shows the in-game reconnect banner, the
// loading connection toast would be a second notice.
let hideConnectionLoading = false
const hideListeners = new Set<() => void>()

export function setHideConnectionLoading(hide: boolean) {
  if (hideConnectionLoading === hide) return
  hideConnectionLoading = hide
  if (hide) toast.remove(CONNECTION_TOAST_ID)
  for (const listener of hideListeners) listener()
}

function useHideConnectionLoading() {
  const [hide, setHide] = useState(hideConnectionLoading)
  useEffect(() => {
    const listener = () => setHide(hideConnectionLoading)
    hideListeners.add(listener)
    return () => {
      hideListeners.delete(listener)
    }
  }, [])
  return hide
}

export type ToastPlacement = "top" | "console"

const CONSOLE_PATH = /^\/manager\/(?:config|quizz|template)(?:\/|$)/u

/** Places short notices above the manager action bar on console routes. */
export function toastPlacement(pathname: string): ToastPlacement {
  return CONSOLE_PATH.test(pathname) ? "console" : "top"
}

const Toaster = ({ placement = "top" }: { placement?: ToastPlacement }) => {
  const hideLoading = useHideConnectionLoading()
  const isConsole = placement === "console"
  const position = isConsole ? "bottom-center" : "top-center"

  return (
    <div aria-live="polite">
      <ToasterRaw
        position={position}
        containerStyle={
          isConsole
            ? { bottom: "calc(env(safe-area-inset-bottom, 0px) + 85px)" }
            : { top: "calc(env(safe-area-inset-top, 0px) + 16px)" }
        }
        toastOptions={{
          className: ON_STAGE,
          error: { duration: 6000 },
        }}
      >
        {(t) =>
          hideLoading && t.id === CONNECTION_TOAST_ID && t.type === "loading" ? (
            <></>
          ) : (
            <ToastBar
              toast={{ ...t, ariaProps: NO_LIVE_REGION }}
              position={position}
              style={{
                ...t.style,
                background: "var(--surface)",
                color: "var(--ink)",
                fontWeight: 700,
                ...(isConsole ? { pointerEvents: "none" } : null),
              }}
            >
              {({ icon, message }) => (
                <>
                  {icon}
                  {message}
                </>
              )}
            </ToastBar>
          )
        }
      </ToasterRaw>
    </div>
  )
}

export default Toaster
