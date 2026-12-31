import Markdown from "@razzoozle/web/components/Markdown"
import { createDomDocument, type DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import ReactMarkdown from "react-markdown"
import { expect, it, vi } from "vitest"

vi.mock("react-markdown", async (importOriginal) => {
  const original = await importOriginal<typeof import("react-markdown")>()
  return { ...original, default: vi.fn(original.default) }
})

const render = (text: string) =>
  renderToStaticMarkup(<Markdown>{text}</Markdown>)

it("renders plain quiz labels without invoking the Markdown parser", () => {
  vi.mocked(ReactMarkdown).mockClear()
  expect(render("Which planet has rings?")).toBe('<span class="">Which planet has rings?</span>')
  expect(render("Saturn – 土星")).toBe('<span class="">Saturn – 土星</span>')
  expect(render("5$ oder 10$")).toBe('<span class="">5$ oder 10$</span>')
  expect(ReactMarkdown).not.toHaveBeenCalled()
})

it("keeps strikethrough, explicit links and every character of bare addresses", () => {
  expect(render("~~alt~~ **neu**")).toContain("<del>alt</del> <strong>neu</strong>")
  expect(render("[Karte](https://example.org/a)")).toContain('href="https://example.org/a"')

  // Bare addresses are plain text: the autolink extension needs a lookbehind
  // RegExp, a syntax error for Safari before 16.4.
  const bare = "Siehe https://example.org/a, www.example.org oder ada@example.org"
  expect(render(bare)).toBe(`<span class="">${bare}</span>`)
})

it("sends entities and unsafe links through the restricted parser", () => {
  expect(render("Salt &amp; pepper")).toBe('<span class="">Salt &amp; pepper</span>')
  expect(render("[text](javascript:alert%281%29)")).not.toMatch(/javascript/iu)
})

it.each([
  "1. August", "14. Juli 1789", "2) rot", "- 5", "+ 3 Grad", "# 1", ">5", "---",
  "1. **Weltkrieg**\n- 5", "a | b\n--- | ---\nc | d",
])("preserves block markers in quiz text: %s", text => {
  expect(render(text)).toBe('<span class="">' +
    text.replace(">", "&gt;").replace("**Weltkrieg**", "<strong>Weltkrieg</strong>") + "</span>")
})

it.each(["5*3*2 = ?", "a_1_2", "5~3~2", "a~1~b"])("preserves symbols inside expressions: %s", text => {
  expect(render(text)).toBe('<span class="">' + text + "</span>")
})

it("keeps inline formatting, code and links around expressions", () => {
  const text = "**5*3*2** *kursiv* ~alt~ `5*3*2` [5*3*2](https://example.org/5*3*2)"
  expect(render(text)).toContain("<strong>5*3*2</strong> <em>kursiv</em> <del>alt</del> <code>5*3*2</code>")
  expect(render(text)).toContain('href="https://example.org/5*3*2"')
  expect(render(text)).toContain(">5*3*2</a>")
})

async function withMountedMarkdown(text: string, check: (outer: DomElement) => void) {
  const doc = createDomDocument()
  Object.assign(doc, {
    compatMode: "CSS1Compat",
    createElementNS: (_ns: string, tag: string) => doc.createElement(tag),
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = doc.createElement("div")
  const root = createRoot(container as unknown as HTMLElement)
  try {
    act(() => root.render(<Markdown>{text}</Markdown>))
    await vi.dynamicImportSettled()
    const [outer] = container.children as DomElement[]
    expect(outer).toBeDefined()
    check(outer!)
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
}

it("renders a formula inside an intact strong element", async () => {
  await withMountedMarkdown("**Berechne \\(x^2\\) genau**", outer => {
    expect(outer.children).toHaveLength(1)
    const [strong] = outer.children as DomElement[]
    expect(strong?.tagName).toBe("STRONG")
    const [prefix, formula, suffix] = strong!.children as (DomElement | { nodeValue: string })[]
    expect(strong?.children).toHaveLength(3)
    expect(prefix).toHaveProperty("nodeValue", "Berechne ")
    expect(suffix).toHaveProperty("nodeValue", " genau")
    expect((formula as DomElement).getAttribute("role")).toBe("math")
    expect((formula as DomElement).getAttribute("aria-label")).toBe("x²")
  })
})

it("links_and_code_keep_their_text", async () => {
  const source = '[Bruch \\(y\\)](https://de.wikipedia.org/wiki/Bruch_\\(Mathematik\\) "\\(Mathematik\\)") ' +
    "`\\(x\\)`"
  const html = render(source)
  expect(html).toContain('href="https://de.wikipedia.org/wiki/Bruch_(Mathematik)"')
  expect(html).toContain('title="(Mathematik)"')
  expect(html).toContain("<code>\\(x\\)</code>")
  expect(render("[unsicher](\\(javascript:alert%281%29\\))"))
    .toContain('href=""')

  await withMountedMarkdown(source, outer => {
    const [link] = outer.children as DomElement[]
    expect(link?.tagName).toBe("A")
    expect(link?.children).toHaveLength(2)
    const [label, formula] = link!.children
    expect(label).toHaveProperty("nodeValue", "Bruch ")
    expect((formula as DomElement).getAttribute("role")).toBe("math")
    expect((formula as DomElement).getAttribute("aria-label")).toBe("y")
  })
})

it("normalizes restored link destinations exactly once", () => {
  const url = "https://example.org/\\(Zürich%20\\pi\\)"
  expect(render("[Ort](" + url + ")")).toContain('href="https://example.org/(Z%C3%BCrich%20%5Cpi)"')
  expect(render("[Ort][1]\n\n[1]: " + url)).toContain('href="https://example.org/(Z%C3%BCrich%20%5Cpi)"')
})

it("keeps existing private-use text beside a formula", () => {
  expect(render("\uE0000\uE001 &#xE000;0&#xE001; \\(y\\)"))
    .toBe('<span class="">\uE0000\uE001 \uE0000\uE001 <span>\\(y\\)</span></span>')
})
