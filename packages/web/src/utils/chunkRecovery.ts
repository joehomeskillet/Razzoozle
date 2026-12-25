// Browsers keep a failed import for the life of the document, together with
// every module that depends on it. React.lazy and TanStack's lazyRouteComponent
// keep the error too. Importing again therefore cannot help: only a new document
// can load the chunk.
const RELOADS_KEY = "chunk-recovery:"
const MAX_RELOADS = 3
const RETRY_MS = 3_000
const ATTEMPT_TIMEOUT_MS = 20_000
const CHUNK_TIMEOUT_MS = 1_000

/** Chrome, Firefox, WebKit, and Vite for a style sheet. An error that a loaded module throws keeps its own text. */
const LOAD_FAILURE =
  /^(?:Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS)/u

export const isChunkFailure = (error: unknown): boolean =>
  error instanceof Error && LOAD_FAILURE.test(error.message)

/**
 * TanStack's lazyRouteComponent reloads the page itself when a route fails to load
 * for the first time in a tab, even if the server is down or a display would lose
 * its pairing. Vite reports the failure before the router handles it: with the
 * router's own mark set, the error goes to the error page and reloadWhenReachable.
 */
export const takeOverRouterReload = (): void => {
  window.addEventListener("vite:preloadError", ({ payload }) => {
    if (isChunkFailure(payload)) {
      sessionStorage.setItem(`tanstack_router_reload:${payload.message}`, "1")
    }
  })
}

/**
 * WebKit can hand a failed response to the next document until the same
 * address has been fetched again. The new page may name different chunks.
 */
const refetchChunks = (signal: AbortSignal) => {
  const links = document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')
  return Promise.allSettled(Array.from(links, ({ href }) => fetch(href, { signal })))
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
 * Reloads the page as soon as the server answers, at most three times per page,
 * so that a chunk that stays broken cannot cause a reload loop. A display that
 * would lose its pairing keeps its fallback instead.
 * Returns a function that stops waiting.
 */
export const reloadWhenReachable = (): (() => void) | undefined => {
  if (reloadEndsPairing()) return undefined

  const key = RELOADS_KEY + window.location.pathname
  let request: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const attempt = async () => {
    request?.abort()
    clearTimeout(timer)
    const current = new AbortController()
    request = current
    const { signal } = current
    try {
      const reloads = Number(sessionStorage.getItem(key))
      if (reloads >= MAX_RELOADS) return
      timer = setTimeout(attempt, ATTEMPT_TIMEOUT_MS)
      const page = await fetch("/", { signal, cache: "no-store" })
      if (!page.ok) throw new Error("Page unavailable")
      if (signal.aborted) return
      clearTimeout(timer)
      const chunksSettled = await Promise.race([
        refetchChunks(signal).then(() => true),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), CHUNK_TIMEOUT_MS)
        }),
      ])
      if (signal.aborted) return
      clearTimeout(timer)
      if (!chunksSettled) current.abort()
      sessionStorage.setItem(key, String(reloads + 1))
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
