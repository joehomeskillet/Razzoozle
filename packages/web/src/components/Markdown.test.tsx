import Markdown from "@razzoozle/web/components/Markdown"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"

const render = (text: string) =>
  renderToStaticMarkup(<Markdown>{text}</Markdown>)

it("keeps strikethrough, explicit links and every character of bare addresses", () => {
  expect(render("~~alt~~ **neu**")).toContain("<del>alt</del> <strong>neu</strong>")
  expect(render("[Karte](https://example.org/a)")).toContain('href="https://example.org/a"')

  // Bare addresses are plain text: the autolink extension needs a lookbehind
  // RegExp, a syntax error for Safari before 16.4.
  const bare = "Siehe https://example.org/a, www.example.org oder ada@example.org"
  expect(render(bare)).toBe(`<span class="">${bare}</span>`)
})
