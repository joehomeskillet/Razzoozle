import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { describe, expect, it } from "vitest"

import { isThemeDraftDirty } from "./themeDraft"

describe("isThemeDraftDirty", () => {
  it("is clean for the saved theme and dirty after an unsaved edit", () => {
    const saved = { ...DEFAULT_THEME, appTitle: "Razzoozle" }

    expect(isThemeDraftDirty(saved, saved)).toBe(false)
    expect(
      isThemeDraftDirty({ ...saved, appTitle: "Entwurf" }, saved),
    ).toBe(true)
  })
})
