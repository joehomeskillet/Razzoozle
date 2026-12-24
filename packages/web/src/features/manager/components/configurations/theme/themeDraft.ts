import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"

/** True when the editor draft is not the saved theme (defaults filled in). */
export function isThemeDraftDirty(draft: Theme, saved: Theme): boolean {
  const baseline: Theme = { ...DEFAULT_THEME, ...saved }
  return JSON.stringify(draft) !== JSON.stringify(baseline)
}
