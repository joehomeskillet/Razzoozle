import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import AnimatedErrorPage from "./AnimatedErrorPage"

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }))
vi.mock("@razzoozle/web/components/errorQuotes", () => ({ pickQuote: () => "Ein Geist!" }))

it("renders the localized 404 quote without extra quotation marks", () => {
  vi.stubGlobal("__APP_VERSION__", "test")
  try {
    const html = renderToStaticMarkup(<AnimatedErrorPage variant="notFound" />)
    expect(html).toContain(">Ein Geist!</p>")
  } finally {
    vi.unstubAllGlobals()
  }
})
