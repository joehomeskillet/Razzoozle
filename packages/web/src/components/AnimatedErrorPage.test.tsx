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

it.each(["notFound", "generic"] as const)("renders readable illustrations for %s errors", (variant) => {
  vi.stubGlobal("__APP_VERSION__", "test")
  try {
    const html = renderToStaticMarkup(<AnimatedErrorPage variant={variant} />)
    expect(html).toContain("size-14 text-primary-readable")
  } finally {
    vi.unstubAllGlobals()
  }
})

it("keeps its picture free of letters that fade in and out", () => {
  vi.stubGlobal("__APP_VERSION__", "test")
  try {
    const picture = /<div[^>]*aria-hidden="true">(.*?)<h1/s.exec(renderToStaticMarkup(<AnimatedErrorPage variant="notFound" />))![1]!
    expect(picture.replace(/<[^>]*>/g, "")).toBe("")
  } finally {
    vi.unstubAllGlobals()
  }
})
