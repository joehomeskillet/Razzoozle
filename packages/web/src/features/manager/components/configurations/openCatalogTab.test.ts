import { describe, expect, it, vi } from "vitest"

import { openCatalogTab } from "./openCatalogTab"

describe("openCatalogTab", () => {
  it("selects the catalog console tab", () => {
    const selectTab = vi.fn()

    openCatalogTab(selectTab)

    expect(selectTab).toHaveBeenCalledTimes(1)
    expect(selectTab).toHaveBeenCalledWith("catalog")
  })
})
