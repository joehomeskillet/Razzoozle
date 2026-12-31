import i18n, {
  type BackendModule,
  type ReadCallback,
  type Resource,
  type ResourceKey,
} from "i18next"
import LanguageDetector from "i18next-browser-languagedetector"
import { initReactI18next } from "react-i18next"

// Per-locale namespace JSON files. Non-eager: each becomes its own lazy chunk
// so only the active language is pulled into the initial bundle (the rest are
// fetched on demand when the user switches language).
const loaders = import.meta.glob<{ default: ResourceKey }>(
  "./locales/*/*.json",
)

const LOADER_RE = /\.\/locales\/(\w+)\/(\w+)\.json$/u
const SUPPORTED = ["en", "de", "es", "fr", "it", "zh"] as const
const INITIAL_NAMESPACES = ["common", "join", "submit"]
const GAME_NAMESPACES = ["errors", "game"]

const baseLang = (lng?: string) => (lng ?? "en").split("-")[0]

const findLoader = (lang: string, ns: string) =>
  Object.entries(loaders).find(([path]) => {
    const match = LOADER_RE.exec(path)
    return match && match[1] === lang && match[2] === ns
  })?.[1]

// Chrome 100 and iOS 16.0 keep a failed import() until reload, so calling it again
// sends no request. The retry reads the locale as a plain JSON asset instead.
const retryUrls = import.meta.glob<string>(
  "./locales/*/{common,errors,experience_hud,game,join,quizz,submit}.json",
  { query: "?url&no-inline", import: "default", eager: true },
)
const RETRY_DELAY_MS = 300
const LOCALE_FETCH_TIMEOUT_MS = 1_500
// On a slow network the page is already waiting, so a restore may take longer.
const RESTORE_TIMEOUT_MS = 10_000
const OWN_LANGUAGE_HEAD_START_MS = 500
const RECOVERY_DELAYS_MS = [2_000, 5_000, 10_000]
export const LOCALE_RETRY_INTERVAL_MS = 3_000

const delay = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) })

const fetchJson = async (url: string, timeoutMs: number): Promise<ResourceKey> => {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) {
      throw new Error(`Locale request failed (${response.status})`)
    }
    return await response.json()
  } finally {
    clearTimeout(timeout)
  }
}

// The latest import per JSON address. Past its time limit it may still arrive.
const imports = new Map<string, Promise<ResourceKey>>()

/** The JSON or the import still under way, whichever arrives first. */
const fetchLocale = (url: string, timeoutMs: number): Promise<ResourceKey> => {
  const fetching = fetchJson(url, timeoutMs)
  const importing = imports.get(url)
  return importing ? Promise.race([fetching, importing.catch(() => fetching)]) : fetching
}

const readChunk = async (
  lang: string,
  ns: string,
  loader: () => Promise<{ default: ResourceKey }>,
): Promise<ResourceKey> => {
  const importing = loader().then((chunk) => chunk.default)
  const url = retryUrls[`./locales/${lang}/${ns}.json`]
  // Without a JSON to fall back on, a time limit would only lose the text.
  if (!url) return importing
  imports.set(url, importing)
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      importing,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Locale import timed out")), LOCALE_FETCH_TIMEOUT_MS)
      }),
    ])
  } catch {
    // i18next remembers the failure and never asks again, so a late file adds itself.
    void importing.then((data) => {
      if (i18n.isInitialized && !i18n.hasResourceBundle(lang, ns)) i18n.addResourceBundle(lang, ns, data)
    }, () => {})
    await delay(RETRY_DELAY_MS)
    return await fetchLocale(url, LOCALE_FETCH_TIMEOUT_MS)
  } finally {
    clearTimeout(timeout)
  }
}

// Tiny i18next backend that resolves a single (language, namespace) to its
// lazily-imported JSON chunk. Non-active languages never enter the eager bundle.
const lazyBackend: BackendModule = {
  type: "backend",
  init: () => {},
  read(language: string, namespace: string, callback: ReadCallback) {
    const loader = findLoader(language, namespace)
    if (!loader) {
      callback(new Error(`No locale chunk for ${language}/${namespace}`), false)
      return
    }
    readChunk(language, namespace, loader).then(
      (data) => callback(null, data),
      (err) => callback(err as Error, false),
    )
  },
}

const syncHtmlLang = (lng?: string) => {
  if (typeof document === "undefined") {
    return
  }
  document.documentElement.lang = baseLang(lng)
}

// Detect the active language synchronously (same order as i18next's detector)
// so we can eager-load only that locale's namespaces before init — guaranteeing
// the active language is present for the first synchronous `t()` calls.
const detectInitialLang = (): string => {
  let stored: string | null = null
  try {
    stored = typeof localStorage !== "undefined" ? localStorage.getItem("i18nextLng") : null
  } catch {
    stored = null
  }
  const navLang =
    typeof navigator !== "undefined" ? navigator.language : undefined
  const candidate = baseLang(stored ?? navLang ?? "en")
  return (SUPPORTED as readonly string[]).includes(candidate) ? candidate : "en"
}

const initialLang = detectInitialLang()

// Load the shared namespaces before rendering. The router asks the backend
// for the remaining ones when a route needs them.
export async function loadInitialNamespaces(lang: string): Promise<Resource> {
  const resources: Resource = { [lang]: {} }
  await Promise.all(
    INITIAL_NAMESPACES.map(async (ns) => {
      const loader = findLoader(lang, ns)
      if (!loader) {
        return
      }
      try {
        resources[lang][ns] = await readChunk(lang, ns, loader)
      } catch (err) {
        // A lost file must not stop the app before React renders.
        console.warn(`Locale chunk ${lang}/${ns} failed to load`, err)
      }
    }),
  )
  return resources
}

const initialResources = await loadInitialNamespaces(initialLang)

await i18n
  .use(lazyBackend)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    lng: initialLang,
    fallbackLng: "en",
    supportedLngs: SUPPORTED as unknown as string[],
    defaultNS: "common",
    // Wire errors and stored game keys keep their original names.
    fallbackNS: "join",
    // All of them, also the failed ones: init then loads their English fallback.
    ns: INITIAL_NAMESPACES,
    resources: initialResources,
    partialBundledLanguages: true,
    detection: {
      order: ["localStorage", "navigator"],
      caches: ["localStorage"],
    },
    interpolation: { escapeValue: false },
    react: { bindI18nStore: "added" },
  })

syncHtmlLang(i18n.resolvedLanguage ?? i18n.language)
let changingLanguage: string | undefined
i18n.on("languageChanging", (lng) => {
  changingLanguage = lng
})
i18n.on("languageChanged", (lng) => {
  changingLanguage = undefined
  syncHtmlLang(lng)
})

const restores = new Map<string, Promise<void>>()
const restoreLocale = async (lang: string, ns: string): Promise<void> => {
  if (i18n.hasResourceBundle(lang, ns)) return
  const url = retryUrls[`./locales/${lang}/${ns}.json`]
  if (!url) throw new Error(`No locale JSON for ${lang}/${ns}`)
  const pending = restores.get(url)
  if (pending) return pending
  const request = fetchLocale(url, RESTORE_TIMEOUT_MS).then((data) => {
    i18n.addResourceBundle(lang, ns, data)
  }).finally(() => restores.delete(url))
  restores.set(url, request)
  return request
}

function recoverMissingLocales(languages: readonly string[], namespaces: readonly string[], signal?: AbortSignal) {
  if (typeof window === "undefined" || signal?.aborted) return
  const missing = languages.flatMap((lang) =>
    namespaces.filter((ns) => !i18n.hasResourceBundle(lang, ns))
      .map((ns) => ({ lang, ns })),
  )
  if (!missing.length) return
  // i18next skips previously failed reads even on reloadResources().
  let running = false
  let nextRetry = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    clearTimeout(retry)
    window.removeEventListener("online", recover)
    window.removeEventListener("focus", recover)
    signal?.removeEventListener("abort", stop)
  }
  const recover = async () => {
    if (running) return
    running = true
    clearTimeout(retry)
    await Promise.allSettled(missing.map(({ lang, ns }) => restoreLocale(lang, ns)))
    running = false
    if (signal?.aborted || missing.every(({ lang, ns }) => i18n.hasResourceBundle(lang, ns))) {
      stop()
    } else {
      // A brief outage can end while the tab stays focused and online.
      const delay = RECOVERY_DELAYS_MS[nextRetry++]
      if (delay !== undefined) {
        retry = setTimeout(recover, delay)
      }
    }
  }
  window.addEventListener("online", recover)
  window.addEventListener("focus", recover)
  signal?.addEventListener("abort", stop, { once: true })
  void recover()
}

recoverMissingLocales(i18n.languages, INITIAL_NAMESPACES)

export async function retryJoinTranslations() {
  await Promise.allSettled(i18n.languages.map((lang) => restoreLocale(lang, "join")))
}

export function prefetchGameTranslations(): void {
  void i18n.loadNamespaces(GAME_NAMESPACES)
}

/**
 * The first language that arrives opens the game. When another one than the own
 * comes first, the own one still gets a head start.
 */
const firstCopy = ([own, ...others]: Promise<void>[]) => Promise.any([
  own,
  ...others.map(async (copy) => {
    await copy
    await Promise.race([own.catch(() => {}), delay(OWN_LANGUAGE_HEAD_START_MS)])
  }),
])

function waitForLocaleRetry(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const resume = () => {
      clearTimeout(timer)
      globalThis.window?.removeEventListener("online", resume)
      signal.removeEventListener("abort", resume)
      resolve()
    }
    const timer = setTimeout(resume, LOCALE_RETRY_INTERVAL_MS)
    globalThis.window?.addEventListener("online", resume, { once: true })
    signal.addEventListener("abort", resume, { once: true })
  })
}

export async function loadRouteTranslations(pathname: string, signal?: AbortSignal): Promise<void> {
  const [, section, child, tab] = pathname.split("/")
  if (!section) return
  let namespaces: string[]
  switch (section) {
    case "manager":
      namespaces = ["manager"]
      if (child) namespaces.push("quizz")
      if (child === "config" && tab === "results") namespaces.push("results")
      break
    case "party":
      namespaces = child === "manager" ? ["manager", "quizz", "experience_hud"] : ["quizz"]
      break
    case "quizz":
      namespaces = ["quizz"]
      break
    case "display":
      // The editor preview runs in its own frame and shows the answer texts of the stage.
      namespaces = child === "play" ? ["display", "manager", "quizz", "experience_hud"]
        : child === "editor" ? ["display", "quizz"] : ["display"]
      break
    case "satellite":
      namespaces = ["display", "manager", "quizz", "experience_hud"]
      break
    case "r":
      namespaces = ["results", "manager"]
      break
    default:
      namespaces = []
  }

  const playsGame = ["party", "quizz", "satellite"].includes(section) || (section === "display" && child === "play")
  const routeNamespaces = [...namespaces, ...GAME_NAMESPACES]
  const loading = i18n.loadNamespaces(routeNamespaces)
  // A language switch that started on the PIN screen may have captured only
  // the startup namespaces. Include the new route in that language as well.
  const pendingLang = changingLanguage && baseLang(changingLanguage)
  const languages = pendingLang && !i18n.languages.includes(pendingLang)
    ? [...i18n.languages, pendingLang]
    : i18n.languages
  if (!playsGame) {
    if (pendingLang) {
      const missing = routeNamespaces.filter((ns) => !i18n.hasResourceBundle(pendingLang, ns))
      if (missing.length) await i18n.reloadResources([pendingLang], missing)
    }
    await loading
    recoverMissingLocales(languages, ["join", ...GAME_NAMESPACES, ...namespaces.filter((ns) => ns === "quizz")], signal)
    return
  }

  const loadLocale = async (lang: string, ns: string) => {
    if (!i18n.hasResourceBundle(lang, ns)) await i18n.reloadResources([lang], [ns])
    if (retryUrls[`./locales/${lang}/${ns}.json`]) await restoreLocale(lang, ns)
  }
  // Start every language together. One game bundle suffices, including cached English.
  const hasGameCopy = i18n.languages.some((lang) => i18n.hasResourceBundle(lang, "game"))
  const gameCopies = languages.map((lang) => loadLocale(lang, "game"))
  const gameCopy = hasGameCopy ? undefined : firstCopy(gameCopies.slice(0, i18n.languages.length))
  const optional = routeNamespaces.filter((ns) => ns === "errors" || ns === "quizz")
  void Promise.allSettled([...gameCopies, ...languages.flatMap((lang) => optional.map((ns) => loadLocale(lang, ns)))])
    .then(() => recoverMissingLocales(languages, [...optional, "game"], signal))

  const routeCopy = Promise.allSettled(languages.flatMap((lang) =>
    namespaces.filter((ns) => ns !== "quizz").map((ns) => loadLocale(lang, ns)),
  ))
  try {
    await gameCopy
  } catch {
    if (!signal) throw new Error("Locale namespace unavailable: game")
    // Keep the navigation pending so the current socket and pairing survive the outage.
    while (!signal.aborted) {
      await waitForLocaleRetry(signal)
      if (signal.aborted) return
      const available = await firstCopy(i18n.languages.map((lang) => restoreLocale(lang, "game")))
        .then(() => true, () => false)
      if (available) break
    }
  }
  await routeCopy
}

export default i18n
