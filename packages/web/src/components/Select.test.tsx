import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import Select from "./Select"

describe("Select", () => {
  it("reserves room for the arrow on the right", () => {
    const classes =
      (/class="([^"]*)"/.exec(renderToStaticMarkup(<Select />)))?.[1].split(" ") ?? []

    expect(classes).toContain("pl-3")
    expect(classes).toContain("pr-9")
    expect(classes).not.toContain("px-3")
  })
})
