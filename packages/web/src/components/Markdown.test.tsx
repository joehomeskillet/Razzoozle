import Markdown from "@razzoozle/web/components/Markdown"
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

it("sends entities, block syntax and unsafe links through the restricted parser", () => {
  expect(render("Salt &amp; pepper")).toBe('<span class="">Salt &amp; pepper</span>')
  expect(render("1. A choice")).toBe('<span class="">\nA choice\n</span>')
  expect(render("[text](javascript:alert%281%29)")).not.toContain("javascript:")
})
