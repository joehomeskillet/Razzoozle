import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import Loader from "./Loader"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

it("keeps a labelled arc visible when CSS motion is off", () => {
  const html = renderToStaticMarkup(<Loader className="size-5" />)
  expect(html).toContain('role="status"')
  expect(html).toContain('aria-label="common:loading"')
  expect(html).toContain('stroke-dasharray="107 107"')
  expect(html).toContain("size-5")
  expect(html).not.toContain("<animate")
})
