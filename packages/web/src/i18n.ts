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
const INITIAL_NAMESPACES = ["common", "errors", "game", "submit"]

const baseLang = (lng?: string) => (lng ?? "en").split("-")[0]

const findLoader = (lang: string, ns: string) =>
  Object.entries(loaders).find(([path]) => {
    const match = LOADER_RE.exec(path)
    return match && match[1] === lang && match[2] === ns
  })?.[1]

// Chrome 100 and iOS 16.0 keep a failed import() until reload, so calling it again
// sends no request. The retry reads the locale as a plain JSON asset instead.
const retryUrls = import.meta.glob<string>(
  "./locales/*/{common,errors,experience_hud,game,submit}.json",
  { query: "?url&no-inline", import: "default", eager: true },
)
const RETRY_DELAY_MS = 300
const LOCALE_FETCH_TIMEOUT_MS = 1_500
const RECOVERY_DELAYS_MS = [2_000, 5_000, 10_000]

const fetchLocale = async (url: string): Promise<ResourceKey> => {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), LOCALE_FETCH_TIMEOUT_MS)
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

const readChunk = async (
  lang: string,
  ns: string,
  loader: () => Promise<{ default: ResourceKey }>,
): Promise<ResourceKey> => {
  try {
    return (await loader()).default
  } catch (err) {
    const url = retryUrls[`./locales/${lang}/${ns}.json`]
    if (!url) {
      throw err
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS))
    return fetchLocale(url)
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
i18n.on("languageChanged", (lng) => {
  syncHtmlLang(lng)
})

if (typeof window !== "undefined") {
  const missing = i18n.languages.flatMap((lang) =>
    INITIAL_NAMESPACES.filter((ns) => !i18n.hasResourceBundle(lang, ns))
      .map((ns) => ({ lang, ns })),
  )
  if (missing.length) {
    // i18next skips previously failed reads even on reloadResources().
    let running = false
    let nextRetry = 0
    let retry: ReturnType<typeof setTimeout> | undefined
    const recover = async () => {
      if (running) return
      running = true
      clearTimeout(retry)
      await Promise.allSettled(missing.map(async ({ lang, ns }) => {
        if (i18n.hasResourceBundle(lang, ns)) return
        const data = await fetchLocale(retryUrls[`./locales/${lang}/${ns}.json`])
        i18n.addResourceBundle(lang, ns, data)
      }))
      running = false
      if (missing.every(({ lang, ns }) => i18n.hasResourceBundle(lang, ns))) {
        window.removeEventListener("online", recover)
        window.removeEventListener("focus", recover)
      } else {
        // A brief outage can end while the tab stays focused and online.
        const delay = RECOVERY_DELAYS_MS[nextRetry]
        if (delay !== undefined) {
          retry = setTimeout(() => {
            nextRetry += 1
            void recover()
          }, delay)
        }
      }
    }
    window.addEventListener("online", recover)
    window.addEventListener("focus", recover)
    void recover()
  }
}

export function loadRouteTranslations(pathname: string): Promise<void> | undefined {
  const [, section, child, tab] = pathname.split("/")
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
      namespaces = child === "play" ? ["display", "manager", "quizz", "experience_hud"] : ["display"]
      break
    case "satellite":
      namespaces = ["display", "manager", "quizz", "experience_hud"]
      break
    case "r":
      namespaces = ["results", "manager"]
      break
    case "theme-preview":
      namespaces = ["manager"]
      break
    default:
      return
  }

  return i18n.loadNamespaces(namespaces).then(() => undefined)
}

export default i18n
