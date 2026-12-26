/**
 * Semantic theme color roles for effect descriptors.
 *
 * Descriptors reference roles only — never raw hex values. Renderers resolve
 * roles to CSS custom properties via the theme token system (e.g.
 * `getThemeTokenCssVar('--color-primary')` for `"primary"`).
 */
export type ExperienceEffectColorRole =
  | "primary"
  | "secondary"
  | "accent"
  | "success"
  | "warning"
  | "error"
  | "neutral"
  | "correct"
  | "wrong"
  | "info"
  | "muted"
