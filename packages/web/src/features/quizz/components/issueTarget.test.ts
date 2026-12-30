import { describe, expect, it } from "vitest"

import { issueTarget } from "./issueTarget"

// Vitest runs in Node. Represent only the DOM information used for targeting.
const control = (tagName: string, path?: string, { visible = true, type = "text" } = {}) => ({
  tagName,
  path,
  getAttribute: () => path ?? null,
  matches: () => type === "file" || type === "hidden",
  closest: () => null,
  getClientRects: () => visible ? [{}] : [],
  ownerDocument: { defaultView: { getComputedStyle: () => ({ visibility: "visible" }) } },
})

const frame = (...controls: ReturnType<typeof control>[]) => ({
  querySelectorAll: (selector: string) => controls.filter((element) =>
    selector === "input" ? element.tagName === "INPUT" : element.path !== undefined),
}) as unknown as ParentNode

describe("issueTarget", () => {
  const label = control("INPUT", "leftItems.0.label")
  const option = control("INPUT", "leftItems.0.options.0")
  const otherRow = control("INPUT", "leftItems.01.label")
  const firstSolution = control("BUTTON", "solutions")
  const nextSolution = control("BUTTON", "solutions")

  it("finds the exact field of a nested issue", () => {
    expect(issueTarget(frame(otherRow, option, label), ["leftItems", 0, "label"])).toBe(label)
  })

  it("uses the first field of the same row for a missing option", () => {
    expect(issueTarget(frame(otherRow, label, option), ["leftItems", 0, "options", 2])).toBe(label)
  })

  it("finds the first solutions button", () => {
    expect(issueTarget(frame(label, firstSolution, nextSolution), ["solutions"])).toBe(firstSolution)
  })

  it("falls back to the first visible input, skipping file and hidden inputs", () => {
    const file = control("INPUT", "upload", { type: "file" })
    const hidden = control("INPUT", undefined, { visible: false })
    const hiddenType = control("INPUT", undefined, { type: "hidden" })
    expect(issueTarget(frame(file, hidden, hiddenType, label, option), ["unknown"])).toBe(label)
    expect(issueTarget(frame(file, hidden, hiddenType), ["upload"])).toBeUndefined()
  })
})
