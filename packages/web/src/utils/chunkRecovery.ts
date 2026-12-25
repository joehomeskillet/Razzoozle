// Browsers keep a failed import for the life of the document, together with
// every module that depends on it. React.lazy and TanStack's lazyRouteComponent
// keep the error too. Importing again therefore cannot help: only a new document
// can load the chunk.
const RELOAD_KEY = "chunk-recovery:reloaded-at"
const RETRY_MS = 3_000
const ATTEMPT_TIMEOUT_MS = 20_000
const REQUIRED_GAP_MS = 30_000
const OPTIONAL_GAP_MS = 10 * 60_000

const failures = new WeakSet<Error>()

/** Vite reports every failed import here, whatever the browser calls the error. */
export const trackChunkFailures = (): void => {
  window.addEventListener("vite:preloadError", ({ payload }) => {
    failures.add(payload)
  })
}

/**
 * Requests the page and the chunks Vite has asked for so far; rejects while one
 * of them is unavailable. WebKit also hands the failed response to the next
 * document until the same address has been fetched again.
 */
const refetchChunks = async (signal: AbortSignal): Promise<void> => {
  const links = document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')
  const responses = await Promise.all(
    ["/", ...Array.from(links, ({ href }) => href)].map((url) => fetch(url, { signal })),
  )
  // A chunk that is gone after an update is no reason to wait: the new page names another one.
  if (responses.some(({ status }) => status >= 500)) throw new Error("Server unavailable")
}

export const isChunkFailure = (error: unknown): boolean =>
  error instanceof Error && failures.has(error)

/**
 * Reloads the page as soon as the server answers, at most once per gap.
 * Returns a function that stops waiting.
 */
export const reloadWhenReachable = (gapMs = REQUIRED_GAP_MS): (() => void) => {
  let request: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const attempt = async () => {
    request?.abort()
    clearTimeout(timer)
    const current = new AbortController()
    request = current
    const { signal } = current
    try {
      const wait = Number(sessionStorage.getItem(RELOAD_KEY)) + gapMs - Date.now()
      if (wait > 0) {
        timer = setTimeout(attempt, wait)
        return
      }
      timer = setTimeout(attempt, ATTEMPT_TIMEOUT_MS)
      await refetchChunks(signal)
      if (signal.aborted) return
      sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
      window.location.reload()
    } catch {
      // Still unavailable. Without session storage nothing would stop a reload loop.
      if (signal.aborted) return
      clearTimeout(timer)
      timer = setTimeout(attempt, RETRY_MS)
    }
  }
  window.addEventListener("online", attempt)
  void attempt()
  return () => {
    request?.abort()
    clearTimeout(timer)
    window.removeEventListener("online", attempt)
  }
}

/**
 * The server binds a display that was paired by code, or by a token that has
 * already left the address, to its current connection. Only a PIN pairs again.
 */
const reloadEndsPairing = (): boolean => {
  const { pathname, search, hash } = window.location
  if (pathname === "/display/play") return new URLSearchParams(search).has("gameId")
  return pathname.startsWith("/satellite/") && !new URLSearchParams(hash.slice(1)).has("pin")
}

/**
 * Reloads for a part the game can do without. A chunk that stays broken must not
 * keep interrupting the game, and a display must not lose its pairing over it.
 */
export const reloadForOptionalPart = (): (() => void) | undefined =>
  reloadEndsPairing() ? undefined : reloadWhenReachable(OPTIONAL_GAP_MS)
