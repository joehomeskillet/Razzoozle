import { setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { vi } from "vitest"

// The shim has no media queries or roving focus. The browser tests exercise both.
export function setupCatalogDom() {
  setupDom()
  Object.assign(window, { matchMedia: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
  const create = document.createElement.bind(document)
  document.createElement = (name: string) => Object.assign(create(name), {
    querySelectorAll: () => [],
    contains: () => false,
  })
}
