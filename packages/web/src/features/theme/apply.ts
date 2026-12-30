import { DEFAULT_THEME, getCustomAppTitle, type Theme } from "@razzoozle/common/types/theme"
import { THEME_TOKENS } from "@razzoozle/common/theme-tokens"
import { contrastingText, hexToRgb, relativeLuminance, type Rgb } from "@razzoozle/web/features/manager/components/console/contrast"
import type { RazzoozleGlobal } from "@razzoozle/web/features/manager/plugins/host"
import { scenePodium } from "../../../../../design.tokens.json"

export type Scene = "start" | "lobby" | "question" | "reveal" | "ranking" | "podium" | "work"
export type Surface = "stage" | "phone" | "console"
export type SceneAttributes = [scene: string | null, surface: string | null]

const attributes = ["data-scene", "data-surface"] as const
export const sceneRoutes: SceneAttributes[] = []
/** Called after every change of the scene on <html>. */
export const sceneListeners = new Set<() => void>()
let original: (string | null)[]

export function applyScene(html: HTMLElement) {
  const values = sceneRoutes.at(-1) ?? original
  attributes.forEach((attribute, index) => {
    const value = values[index]!
    if (value === null) html.removeAttribute(attribute)
    else html.setAttribute(attribute, value)
  })
  sceneListeners.forEach((listener) => listener())
}

export function registerScene(entry: SceneAttributes, index = sceneRoutes.length) {
  const html = document.documentElement
  if (!html) return
  if (!sceneRoutes.length) original = attributes.map((attribute) => html.getAttribute(attribute))
  sceneRoutes.splice(index, 0, entry)
  applyScene(html)

  return () => {
    const index = sceneRoutes.indexOf(entry)
    if (index === -1) return
    sceneRoutes.splice(index, 1)
    applyScene(html)
  }
}

const MIN_CONTRAST = 4.5
const PRIMARY_PRESS_MIX = 0.2
const DEFAULT_PRIMARY = hexToRgb(DEFAULT_THEME.colorPrimary)!
const DARKEST_LIGHT_GROUND = hexToRgb(scenePodium.bg.$value)!

const mixRgb = ({ r, g, b }: Rgb, target: number, amount: number): Rgb => {
  const mix = (channel: number) => Math.round(channel + (target - channel) * amount)
  return { r: mix(r), g: mix(g), b: mix(b) }
}

const rgbColor = ({ r, g, b }: Rgb) => {
  return `rgb(${r}, ${g}, ${b})`
}

export function primaryContrast(color: string) {
  const primary = hexToRgb(color) ?? DEFAULT_PRIMARY
  return { "--primary-contrast-text": contrastingText(primary) }
}

// Resolve a dot-path (e.g. "stateColors.correct") into a nested object.
const get = (obj: unknown, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (o, k) => (o as Record<string, unknown> | null | undefined)?.[k],
      obj,
    )

// Apply theme values as CSS custom properties on <html>. Tailwind v4 utilities
// (bg-primary, etc.) reference --color-* via var(), so overriding them at runtime
// re-colors the whole UI. Other tokens are consumed via bg-[var(--x)] classes.
export const applyTheme = (theme: Theme) => {
  // Shallow-merge top-level fields, but deep-merge `animation`: a partial nested
  // object (e.g. only springStiffness from an old theme.json) would otherwise
  // replace the whole block and leave springDamping/scales undefined, which
  // flows into useReveal as `stiffness: undefined`. Backfill from DEFAULT_THEME.
  const t: Theme = {
    ...DEFAULT_THEME,
    ...theme,
    animation: { ...DEFAULT_THEME.animation, ...theme.animation },
  }
  const { style, dataset } = document.documentElement
  dataset.motion = t.motionMode ?? "normal"
  const opt = t as unknown as Record<string, unknown>
  const themedPrimary = hexToRgb(t.colorPrimary)
  const primary = themedPrimary ?? DEFAULT_PRIMARY
  const primaryTokens = primaryContrast(t.colorPrimary)
  const themedCream = typeof opt.colorFieldCream === "string" ? hexToRgb(opt.colorFieldCream) : null
  // Text on the darkest light ground is readable on every other one and on cards.
  const lightSurface = Math.min(relativeLuminance(DARKEST_LIGHT_GROUND), themedCream ? relativeLuminance(themedCream) : 1)
  const readableOnLight = (color: Rgb) => (lightSurface + 0.05) / (relativeLuminance(color) + 0.05) >= MIN_CONTRAST
  // Use the accent's first mix directly for browsers without color-mix().
  const darkened = mixRgb(primary, 0, 0.34)
  const accentFallback = readableOnLight(darkened) ? undefined : "var(--color-field-ink)"
  // Lighten near black for a visible change, or when darkening would fail contrast.
  const shade = mixRgb(primary, 0, PRIMARY_PRESS_MIX)
  const tint = relativeLuminance(primary) < 0.025 ||
    (primaryTokens["--primary-contrast-text"] === "black" && (relativeLuminance(shade) + 0.05) / 0.05 < MIN_CONTRAST) ? 255 : 0

  style.setProperty("--color-primary", themedPrimary ? t.colorPrimary : DEFAULT_THEME.colorPrimary)
  for (const [token, value] of Object.entries(primaryTokens)) {
    style.setProperty(token, value)
  }
  style.setProperty("--primary-hover", rgbColor(mixRgb(primary, tint, 0.1)))
  style.setProperty("--primary-pressed", rgbColor(mixRgb(primary, tint, PRIMARY_PRESS_MIX)))
  style.setProperty(
    "--primary-readable",
    readableOnLight(primary) ? "var(--color-primary)" : accentFallback ?? rgbColor(darkened),
  )
  style.setProperty("--accent-contrast-fallback", accentFallback ?? "initial")
  style.setProperty("--color-secondary", t.colorSecondary)
  style.setProperty("--color-text", t.colorText)
  style.setProperty("--color-accent", t.accentColor)
  style.setProperty("--answer-text", t.answerTextColor)
  t.answerColors.forEach((color, i) => {
    style.setProperty(`--answer-${i + 1}`, color)
  })
  style.setProperty("--radius-theme", `${t.radius}px`)
  style.setProperty("--bg-scrim", `${t.scrim / 100}`)

  // Front-of-house cream field + ink tokens (Wave 1). These are
  // optional on the served theme: only override when present, otherwise the
  // :root defaults stand. Read via an indexed view so this stays tsc-clean
  // whether or not the Theme type declares the fields yet, and never crashes if
  // a partial/old theme.json omits them.
  const setOptional = (cssVar: string, value: unknown) => {
    if (typeof value === "string") style.setProperty(cssVar, value)
  }
  setOptional("--color-field-cream", opt.colorFieldCream)
  setOptional("--color-field-ink", opt.colorFieldInk)

  // Registry loop — the 1:1 color tokens (teams, tiers, state, rank, misc). The
  // derived vars (-ring/-text/-glow/-soft) track these via color-mix in index.css
  // with zero JS. The `?? DEFAULT_THEME` fallback also covers a shallow-merged
  // partial nested object.
  for (const tok of THEME_TOKENS) {
    const v = get(t, tok.path) ?? get(DEFAULT_THEME, tok.path)
    if (typeof v === "string") style.setProperty(tok.cssVar, v)
  }

  const setText = (cssVar: string, color: string | undefined, fallback: string) =>
    style.setProperty(cssVar, contrastingText(hexToRgb(color ?? fallback) ?? hexToRgb(fallback)!))
  setText("--accent-contrast-text-computed", t.accentColor, DEFAULT_THEME.accentColor)
  for (const state of ["correct", "wrong"] as const) {
    setText(`--state-${state}-text`, t.stateColors?.[state], DEFAULT_THEME.stateColors[state])
  }
  for (const team of ["red", "blue", "green", "yellow"] as const) {
    setText(`--team-${team}-contrast`, t.teamColors?.[team], DEFAULT_THEME.teamColors[team])
  }

  if (typeof document !== "undefined") {
    document.title = getCustomAppTitle(t.appTitle) ?? "Razzoozle"

    // The app renders a single flat style. Keep a stable, constant
    // data-theme-style="flat" on <html> so a skeleton's theme.css can still
    // gate on [data-theme-style="flat"] (the documented flat selector), matching
    // the constant the skeleton demo/doc emit.
    document.documentElement.dataset.themeStyle = "flat"

    // Skeleton CSS override — idempotent <link> keyed by id, version-busted so a
    // skeletonVersion bump reloads the file. Removed when disabled.
    const ensureLink = (enabled: boolean, v: number) => {
      const id = "skeleton-css"
      let el = document.getElementById(id) as HTMLLinkElement | null
      if (!enabled) {
        el?.remove()
        return
      }
      if (!el) {
        el = document.createElement("link")
        el.id = id
        el.rel = "stylesheet"
        document.head.appendChild(el)
      }
      el.href = `/theme/skeleton.css?v=${v}`
    }
    ensureLink(t.customCssEnabled, t.skeletonVersion)

    // Skeleton JS override — same idempotent pattern with a <script> appended to
    // <body>. Re-injecting on a version bump loads the new file (old side effects
    // persist until a full reload — documented ceiling). Manager-gated; this is
    // stored-XSS by design (see contract §1).
    if (typeof window !== "undefined") {
      // Minimal documented global the skeleton JS can read. MERGE (never
      // reassign) so we preserve any registerTab/api fields the manager plugin
      // host (manager/plugins/host.ts) merged on — a full reassign here would
      // wipe them on every theme broadcast / save / preview slider drag. Shares
      // the RazzoozleGlobal shape with the host so both sides agree on the type.
      const w = window as unknown as { razzoozle?: RazzoozleGlobal }
      w.razzoozle = Object.assign(w.razzoozle ?? {}, {
        theme: t,
        skeletonVersion: t.skeletonVersion,
      })
    }
    const ensureScript = (enabled: boolean, v: number) => {
      const id = "skeleton-js"
      let el = document.getElementById(id) as HTMLScriptElement | null
      if (!enabled) {
        el?.remove()
        return
      }
      if (!el) {
        el = document.createElement("script")
        el.id = id
        document.body.appendChild(el)
      }
      el.src = `/theme/skeleton.js?v=${v}`
    }
    ensureScript(t.customJsEnabled, t.skeletonVersion)
  }
}

const isThemeObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function backfillTheme(defaults: unknown, value: unknown): unknown {
  // A group of fields is never null, so null is a gap like a missing one.
  if (isThemeObject(defaults) && value === null) return defaults
  if (!isThemeObject(defaults) || !isThemeObject(value)) return value
  return {
    ...defaults,
    ...Object.fromEntries(
      Object.entries(value).map(([key, field]) => [key, backfillTheme(defaults[key], field)]),
    ),
  }
}

export async function parseTheme(value: unknown): Promise<Theme | undefined> {
  if (!isThemeObject(value)) return
  const [{ themeValidator }, { dropLegacyDefaults, themeDefaults }] = await Promise.all([
    import("@razzoozle/common/validators/theme"),
    import("@razzoozle/common/theme-legacy"),
  ])
  const result = themeValidator.safeParse(backfillTheme(themeDefaults(value), value))
  return result.success ? dropLegacyDefaults(result.data) : undefined
}

// Fetch the persisted theme from the served config volume; fall back to the
// bundled default (and fill any missing fields) if missing or invalid.
//
// This NEVER rejects: any failure — network error, non-2xx response, malformed
// or non-object JSON — resolves to the bundled DEFAULT_THEME. A theme-fetch
// failure must never crash the app or surface an unhandled promise rejection,
// so the worst case is simply that the default look is used (WP-C item 4).
export const fetchTheme = async (signal?: AbortSignal): Promise<Theme> => {
  try {
    const res = await fetch("/theme/theme.json", {
      cache: "no-store",
      signal,
    })

    if (!res.ok) {
      return DEFAULT_THEME
    }

    return await parseTheme(await res.json()) ?? DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}
