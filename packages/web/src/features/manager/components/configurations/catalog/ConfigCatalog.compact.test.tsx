// Create belongs to the catalog header. Delete belongs to the selection.

import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"

import ConfigCatalog from "../ConfigCatalog"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({
    socket: {
      emit: vi.fn(),
      on: vi.fn(),
      off: vi.fn(),
    },
  }),
  useEvent: () => undefined,
}))

vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: (
    selector: (state: { config?: { klassenEnabled?: boolean } }) => unknown,
  ) => selector({ config: { klassenEnabled: false } }),
}))

vi.mock(
  "@razzoozle/web/features/manager/components/configurations/labels/useLabelManager",
  () => ({
    useLabelManager: () => ({ labels: [] }),
  }),
)

it("offers creation once in the header while waiting for the first response", () => {
  const html = renderToStaticMarkup(<ConfigCatalog />)
  expect(html.match(/aria-label="manager:catalog.addManual"/g)).toHaveLength(1)
  expect(html).toContain("manager:catalog.title")
  expect(html).toContain("common:loading")
  expect(html).not.toContain("manager:catalog.emptyHeadline")
  expect(html).not.toContain("action-footer")
  expect(html).not.toContain("catalog-bulk-delete-btn")
})
