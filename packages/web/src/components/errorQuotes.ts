// Curated nerd-humor quote banks, one per error variant. The canonical source
// is i18n (locales/<lng>/errors.json → "errors:quotes.<variant>"), so the line
// follows the active language. When `errors.json` is missing or not loaded,
// pickQuote returns null so no wrong-language fallback text is shown.
//
// Picked at CALL time via pickQuote(variant), so a re-render after a "back"
// navigation or a remount yields a fresh line. Math.random is fine here — the
// reproducibility of the choice carries no weight.

import i18n from "@razzoozle/web/i18n"

export type ErrorVariant = "notFound" | "client" | "server" | "generic"

// Read the localized bank for `variant` directly from the chosen language's
// `errors` resource bundle (never via i18next's `en` fallbackLng). Returns a
// non-empty string[] or null if the bundle or key is missing.
const chosenBundle = (): { quotes?: Record<string, unknown> } | undefined => {
  const raw = i18n.language || i18n.resolvedLanguage
  if (!raw) return undefined
  const base = raw.split("-")[0]
  return (
    (i18n.getResourceBundle(raw, "errors") as
      | { quotes?: Record<string, unknown> }
      | undefined) ??
    (base && base !== raw
      ? (i18n.getResourceBundle(base, "errors") as
          | { quotes?: Record<string, unknown> }
          | undefined)
      : undefined)
  )
}

const i18nBank = (variant: ErrorVariant): string[] | null => {
  const value = chosenBundle()?.quotes?.[variant]
  if (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((entry) => typeof entry === "string")
  ) {
    return value as string[]
  }
  return null
}

/**
 * Returns one random line from the localized i18n bank matching `variant`, or
 * null if the `errors` namespace is not loaded. Called at render time so each
 * mount/remount (or locale switch) picks from the active language, falling back
 * to the generic i18n bank for unexpected variant names.
 */
export const pickQuote = (variant: ErrorVariant): string | null => {
  const bank = i18nBank(variant) ?? i18nBank("generic")
  if (!bank) return null
  return bank[Math.floor(Math.random() * bank.length)] ?? null
}

export default pickQuote
