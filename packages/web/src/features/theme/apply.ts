import { DEFAULT_THEME, getCustomAppTitle, type Theme } from "@razzoozle/common/types/theme"
import { THEME_TOKENS } from "@razzoozle/common/theme-tokens"
import { contrastingText, hexToRgb, relativeLuminance, type Rgb } from "@razzoozle/web/features/manager/components/console/contrast"
import type { RazzoozleGlobal } from "@razzoozle/web/features/manager/plugins/host"
import { fields } from "../../../../../design.tokens.json"

const MIN_CONTRAST = 4.5
const PRIMARY_PRESS_MIX = 0.2
const DEFAULT_PRIMARY = hexToRgb(DEFAULT_THEME.colorPrimary)!
const DEFAULT_CREAM = hexToRgb(fields.cream.$value)!

const mixRgb = ({ r, g, b }: Rgb, target: number, amount: number): Rgb => {
  const mix = (channel: number) => Math.round(channel + (target - channel) * amount)
  return { r: mix(r), g: mix(g), b: mix(b) }
}

const rgbColor = ({ r, g, b }: Rgb) => {
  return `rgb(${r}, ${g}, ${b})`
}

export function primaryContrast(color: string) {
  const primary = hexToRgb(color) ?? DEFAULT_PRIMARY
  const luminance = relativeLuminance(primary)
  return {
    "--primary-contrast-text": contrastingText(primary),
    // Preserve 4.5:1 against the entry field as well as white inputs.
    "--entry-focus": luminance > 0.15 ? "var(--entry-ink)" : "var(--color-primary)",
    "--entry-edge": luminance > 0.25 ? "var(--entry-ink)" : "transparent",
  }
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
  const { style } = document.documentElement
  const opt = t as unknown as Record<string, unknown>
  const themedPrimary = hexToRgb(t.colorPrimary)
  const primary = themedPrimary ?? DEFAULT_PRIMARY
  const primaryTokens = primaryContrast(t.colorPrimary)
  const themedCream = typeof opt.colorFieldCream === "string" ? hexToRgb(opt.colorFieldCream) : null
  const cream = themedCream ?? DEFAULT_CREAM
  // Match the darkest stop of the body gradient, and cover white cards too.
  const lightSurface = relativeLuminance(mixRgb(cream, 0, 0.06))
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

  // Front-of-house cream field + ink-on-accent tokens (Wave 1). These are
  // optional on the served theme: only override when present, otherwise the
  // index.css :root defaults (cream #F4F1EA / ink #0E1120) stand. Read via an
  // indexed view so this stays tsc-clean whether or not the Theme type declares
  // the fields yet, and never crashes if a partial/old theme.json omits them.
  const setOptional = (cssVar: string, value: unknown) => {
    if (typeof value === "string") style.setProperty(cssVar, value)
  }
  setOptional("--color-field-cream", opt.colorFieldCream)
  setOptional("--color-field-ink", opt.colorFieldInk)
  setOptional("--accent-contrast-text", opt.accentContrastText)

  // Registry loop — the 1:1 color tokens (teams, tiers, state, rank, misc). The
  // derived vars (-ring/-text/-glow/-soft/--timer-track) track these via
  // color-mix in index.css with zero JS. The `?? DEFAULT_THEME` fallback also
  // covers a shallow-merged partial nested object.
  for (const tok of THEME_TOKENS) {
    const v = get(t, tok.path) ?? get(DEFAULT_THEME, tok.path)
    if (typeof v === "string") style.setProperty(tok.cssVar, v)
  }

  for (const state of ["correct", "wrong"] as const) {
    const color = t.stateColors?.[state] ?? DEFAULT_THEME.stateColors[state]
    const background = hexToRgb(color) ?? hexToRgb(DEFAULT_THEME.stateColors[state])!
    style.setProperty(`--state-${state}-text`, contrastingText(background))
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

    const parsed: unknown = await res.json()

    // Guard against valid-but-unexpected JSON (null, an array, a primitive):
    // only merge when it's a plain object, otherwise keep the pure default.
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return DEFAULT_THEME
    }

    // Backfill defaults first (so a partial/old theme.json keeps validating),
    // then run it through the zod validator instead of an unchecked
    // `as Partial<Theme>` cast. safeParse normalizes nested defaults and rejects
    // malformed values (bad hex, out-of-range numbers); on failure we fall back
    // to the bundled default rather than apply an invalid theme.
    const { themeValidator } = await import("@razzoozle/common/validators/theme")
    const result = themeValidator.safeParse({ ...DEFAULT_THEME, ...parsed })

    return result.success ? result.data : DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}
