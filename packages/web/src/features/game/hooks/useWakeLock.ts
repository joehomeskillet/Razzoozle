/**
 * useWakeLock — keep the screen on while a live view is in front.
 *
 * Asks for `navigator.wakeLock` type "screen" when `active` is true.
 * The browser drops that lock as soon as the page is hidden; on the next
 * visible transition we ask again. A grant that lands after leave, after
 * `active` flipped false, or while the document is hidden is released
 * immediately. Low battery, insecure context, and a missing API are ignored.
 */
import { useEffect, useRef } from "react"

type ScreenSentinel = {
  release: () => Promise<void>
}

type ScreenWakeLock = {
  request: (type: "screen") => Promise<ScreenSentinel>
}

function screenWakeLock(): ScreenWakeLock | null {
  if (typeof navigator === "undefined") return null
  const candidate = (
    navigator as Navigator & { wakeLock?: Partial<ScreenWakeLock> }
  ).wakeLock
  if (!candidate || typeof candidate.request !== "function") return null
  return candidate as ScreenWakeLock
}

function releaseSentinel(lock: ScreenSentinel | null): void {
  if (!lock) return
  try {
    void lock.release().catch(() => {
      // The browser already released it (hidden tab, navigation).
    })
  } catch {
    // Synchronous denial is the same benign case.
  }
}

export function useWakeLock(active: boolean): void {
  const activeRef = useRef(active)
  activeRef.current = active

  useEffect(() => {
    if (!active) return
    const wakeLock = screenWakeLock()
    if (!wakeLock || typeof document === "undefined") return

    let cancelled = false
    let sentinel: ScreenSentinel | null = null
    let pending = false

    const acquire = () => {
      if (cancelled || !activeRef.current || pending || sentinel) return
      if (document.visibilityState === "hidden") return
      pending = true
      let granted: Promise<ScreenSentinel>
      try {
        granted = wakeLock.request("screen")
      } catch {
        pending = false
        return
      }
      void granted.then(
        (lock) => {
          pending = false
          const stale =
            cancelled ||
            !activeRef.current ||
            document.visibilityState !== "visible"
          if (stale) {
            releaseSentinel(lock)
            return
          }
          sentinel = lock
        },
        () => {
          pending = false
        },
      )
    }

    const onVisibility = () => {
      if (document.visibilityState !== "visible") {
        // The user agent drops the lock in the background. Forget the
        // handle so the return trip asks for a new one.
        const current = sentinel
        sentinel = null
        releaseSentinel(current)
        return
      }
      acquire()
    }

    acquire()
    document.addEventListener("visibilitychange", onVisibility)

    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", onVisibility)
      const current = sentinel
      sentinel = null
      releaseSentinel(current)
    }
  }, [active])
}
