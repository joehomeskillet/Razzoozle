// @vitest-environment node
/** The download of a game world fails: its placeholder stands on an empty ground too. */
import { afterEach, expect, it, vi } from "vitest"

import { useLandscapeHeight } from "@razzoozle/web/components/landscapeFit"
import { mount, resetHarness, unmount } from "@razzoozle/web/features/manager/components/configurations/testHarness"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"

vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).i18n,
)
vi.mock("@razzoozle/web/utils/chunkRecovery", async (original) => ({
  ...await original<object>(),
  reloadWhenReachable: vi.fn(),
}))
vi.mock("@razzoozle/web/experiences/deep-sea/DeepSeaDisplay", () => ({
  get DeepSeaDisplay() {
    throw new TypeError("Failed to fetch dynamically imported module: /assets/deep-sea.js")
  },
}))

import { ExperienceDisplay } from "../ExperienceDisplay"

afterEach(resetHarness)

const reads = (node: DomElement, text: string): boolean =>
  (node as DomElement & { textContent?: string }).textContent === text ||
  (node.children ?? []).some((child) => reads(child as DomElement, text))

it("keeps the landscape of the lobby away when a game world does not load", async () => {
  let height = -1
  const Landscape = () => {
    Object.assign(window, { innerWidth: 1366, innerHeight: 768 })
    Object.assign(document, { documentElement: { getAttribute: () => "lobby" } })
    height = useLandscapeHeight("stage")
    return null
  }
  await mount(<Landscape />)
  expect(height).toBeGreaterThan(100)
  await unmount()
  const screen = await mount(
    <>
      <ExperienceDisplay data={{ mode: "deepSeaEscape", phase: "intro", answered: 0, total: 6 }} />
      <Landscape />
    </>,
  )
  expect(reads(screen, "roundProgress.label")).toBe(true)
  expect(height).toBe(0)
})
