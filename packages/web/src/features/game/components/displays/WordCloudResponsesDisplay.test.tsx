import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import { WordCloudResponsesDisplay } from "./WordCloudResponsesDisplay"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

/** The words in the order they are shown, each with its colour. */
const words = (textResponses: Record<string, number>) =>
  [...renderToStaticMarkup(<WordCloudResponsesDisplay textResponses={textResponses} />)
    .matchAll(/<span[^>]*class="[^"]*(bg-answer-\d)[^"]*"[^>]*data-testid="word-cloud-item-([^"]+)"/g)]
    .map(([, colour, word]) => [word, colour])

it("Wortwolke ist auf beiden Bildschirmen gleich", () => {
  const host = words({ Sonne: 3, Mond: 3, Berg: 5 })
  expect(host.map(([word]) => word)).toEqual(["Berg", "Mond", "Sonne"])
  expect(new Set(host.map(([, colour]) => colour)).size).toBe(3)
  expect(words({ Berg: 5, Mond: 3, Sonne: 3 })).toEqual(host)
})
