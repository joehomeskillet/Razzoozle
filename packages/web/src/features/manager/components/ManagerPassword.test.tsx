import { afterEach, expect, it, vi } from "vitest"
import { mount, resetHarness } from "./configurations/testHarness"
import ManagerPassword from "./ManagerPassword"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({ useEvent: () => {} }))
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("@razzoozle/web/experiences/shared/test-utils/dom-shim", async (original) => {
  const dom = await original<typeof import("@razzoozle/web/experiences/shared/test-utils/dom-shim")>()
  return {
    ...dom,
    createDomDocument() {
      const doc = dom.createDomDocument()
      const createElement = doc.createElement
      doc.createElement = (tag) => {
        const element = createElement(tag)
        return Object.assign(element, { focus: () => { doc.activeElement = element } })
      }
      Object.assign(doc, { createElementNS: (_ns: string, tag: string) => doc.createElement(tag) })
      Object.assign(doc.defaultView, { matchMedia })
      return doc
    },
  }
})

const matchMedia = vi.fn()
afterEach(resetHarness)

it.each([true, false])("focuses the username on load only with a fine pointer (%s)", async (fine) => {
  matchMedia.mockImplementation((query: string) => ({ matches: query === "(pointer: fine)" && fine }))
  const { ownerDocument } = await mount(<ManagerPassword onSubmit={vi.fn()} />)
  expect(ownerDocument.activeElement?.getAttribute("id") ?? null).toBe(fine ? "manager-username" : null)
})
