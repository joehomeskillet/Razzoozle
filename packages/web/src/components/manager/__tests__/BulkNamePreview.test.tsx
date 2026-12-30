import BulkNamePreview from "@razzoozle/web/components/manager/BulkNamePreview"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, { count }: { count: number }) => `${key}=${count}` }),
}))

it("zeigt einen Eintrag pro Zeile und danach den Rest", () => {
  const html = renderToStaticMarkup(
    <BulkNamePreview items={["A, B", "C", "D", "E", "F", "G"]} getName={(name) => name}>
      Wirklich löschen?
    </BulkNamePreview>,
  )
  const lines = [...html.matchAll(/<span class="block">([^<]*)<\/span>/g)].map(([, text]) => text)
  expect(lines).toEqual(["A, B", "C", "D", "E", "F", "manager:bulk.andNMore=1"])
  expect(html).toContain("Wirklich löschen?")
})
