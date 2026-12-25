import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import SoloShell from "./SoloShell"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

it("only fades the screen: the question brings its own entrance", () => {
  const html = renderToStaticMarkup(
    <SoloShell playerName="Lena" totalPoints={0} phaseKey={0} variant="solo">
      Frage
    </SoloShell>,
  )
  const screen = /<div class="[^"]*scroll-pb-20[^"]*"[^>]*>/.exec(html)?.[0]
  expect(screen).toContain("opacity:0")
  expect(screen).not.toContain("transform")
})
