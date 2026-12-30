import { createDomDocument, type DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { RichText } from "./RichText"

let root: Root
let container: DomElement
const render = (text: string) => act(() => root.render(<RichText text={text} />))
const nodes = (node = container): DomElement[] =>
  [node, ...((node.children ?? []) as DomElement[]).flatMap(nodes)]
const textContent = () => nodes().map(node =>
  Reflect.get(node, "nodeValue") ?? Reflect.get(node, "textContent") ?? "",
).join("")
const formulas = () => nodes().filter(node => node.className === "katex")

beforeEach(() => {
  const doc = createDomDocument()
  Object.assign(doc, {
    compatMode: "CSS1Compat",
    createElementNS: (_ns: string, tag: string) => doc.createElement(tag),
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  container = doc.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(() => {
  act(() => root.unmount())
  vi.doUnmock("./rich-text-katex")
  vi.unstubAllGlobals()
})

it("plain_text_with_dollars_does_not_import_katex", async () => {
  const load = vi.fn(() => vi.importActual("./rich-text-katex"))
  vi.doMock("./rich-text-katex", load)
  const text = "Preis $5 und $10, 5$, 10$ \\(\\) \\(" + "x".repeat(513) + "\\) \\("
  render(text)
  await vi.dynamicImportSettled()
  expect(textContent()).toBe(text)
  expect(load).not.toHaveBeenCalled()
})

it("loads_only_for_formula_and_keeps_source_on_error", async () => {
  const text = "A \\(\\frac{1}{2}\\), \\(\\sqrt{9}\\), \\(x^2\\)."
  render(text)
  expect(textContent()).toBe(text)
  await vi.dynamicImportSettled()
  expect(formulas()).toHaveLength(3)
  expect(nodes().some(node => node.tagName === "MATH")).toBe(false)
  expect(nodes().filter(node => node.tagName && node.getAttribute("role") === "math")
    .map(node => node.getAttribute("aria-label"))).toEqual(["\\frac{1}{2}", "\\sqrt{9}", "x^2"])
  const invalid = "A \\(\\frac{1}\\)."
  render(invalid)
  await vi.dynamicImportSettled()
  expect(textContent()).toBe(invalid)
})

it("keeps the source on a rejected import", async () => {
  vi.doMock("./rich-text-katex", () => { throw new Error("offline") })
  render("\\(x\\)")
  await vi.dynamicImportSettled()
  expect(textContent()).toBe("\\(x\\)")
})

it("does not render into a detached node after the text changes", async () => {
  render("\\(x\\)")
  const previous = nodes().find(node => node.tagName === "SPAN")!
  render("Preis $5")
  await vi.dynamicImportSettled()
  expect(previous.children).toHaveLength(0)
  expect(textContent()).toBe("Preis $5")
})

it("untrusted_formula_has_no_external_effect", async () => {
  const unsafe = "<b>Text</b> \\(\\href{https://example.org}{Klick}\\)"
  const recursive = "\\(\\def\\loop{\\loop}\\loop\\)"
  render(unsafe + recursive)
  await vi.dynamicImportSettled()
  expect(nodes().some(node => ["A", "B"].includes(node.tagName))).toBe(false)
  expect(textContent()).toContain("<b>Text</b>")
  expect(textContent()).toContain(recursive)
})

it("allows 100 macro expansions and caps dimensions at 20 em", async () => {
  const formula = (n: number) => "\\(\\def\\a{z}" + "\\a".repeat(n) + "\\)"
  render(formula(100) + formula(101) + "\\(\\rule{80em}{1em}\\)")
  await vi.dynamicImportSettled()
  expect(formulas()).toHaveLength(2)
  expect(textContent()).toContain(formula(101))
  const rule = nodes().find(node => node.className === "mord katex-rule")
  expect(rule?.style).toHaveProperty("borderRightWidth", "20em")
})

it("limits each formula to 512 UTF-16 units and isolates macro definitions", async () => {
  const tooLong = "\\(" + "x".repeat(511) + "😀\\)"
  render("\\(" + "x".repeat(512) + "\\)" + tooLong + "\\(\\gdef\\abc{1}a\\)\\(\\abc\\)")
  await vi.dynamicImportSettled()
  expect(formulas()).toHaveLength(2)
  expect(textContent()).toContain(tooLong)
  expect(textContent()).toContain("\\(\\abc\\)")
})
