// «Ton am Beamer» from the options up to the game: the real dialog switches it,
// the real game frame hands it to the beamer.
import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper/GameWrapper"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { act, type ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { mount, resetHarness, sent, unmount } from "../testHarness"
import { OptionsDialog } from "./OptionsDialog"
import { defaultPlayOptions } from "./playOptions"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children, footer }: { open: boolean; children: ReactNode; footer?: ReactNode }) =>
    open ? <>{children}{footer}</> : null,
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/game/utils/firstCorrectSound", () => ({ preloadFirstCorrectSound: vi.fn() }))
vi.mock("@razzoozle/web/features/manager/components/DisplayControl", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/manager/components/DisplayStatusCard", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/manager/components/SimControl", () => ({ default: () => null }))

const config: ManagerConfig = { quizz: [], results: [], submissions: [], scoringMode: "speed" }
const stored = new Map<string, string>()

const propsOf = (node: DomElement, matches: (element: DomElement) => boolean): { onClick: () => void } | undefined => {
  if (node.nodeType !== 1) return undefined
  if (matches(node)) return Reflect.get(node, Object.keys(node).find((key) => key.startsWith("__reactProps$"))!)
  for (const child of node.children as DomElement[]) {
    const found = propsOf(child, matches)
    if (found) return found
  }
  return undefined
}
/** Opens the options, turns the sound over and leaves with the given button. */
const changeSound = async (leaveWith: "play-options-apply-btn" | "play-options-cancel-btn") => {
  const container = await mount(
    <OptionsDialog
      open
      options={defaultPlayOptions(config)}
      config={config}
      classes={[]}
      onApply={vi.fn()}
      onClose={vi.fn()}
      returnFocusTo={() => ""}
    />,
  )
  await act(async () => propsOf(container, (node) => node.getAttribute("id") === "play-sound-switch")?.onClick())
  await act(async () => propsOf(container, (node) => node.getAttribute("data-testid") === leaveWith)?.onClick())
  await unmount()
}
const openGame = async () => {
  useManagerStore.setState({ gameId: "game-a", awaitingSync: false })
  await mount(<GameWrapper statusName={STATUS.SHOW_ROOM} manager />)
  return sent(EVENTS.DISPLAY.SET_MUTED)
}

beforeEach(() => {
  stored.clear()
  vi.stubGlobal("requestAnimationFrame", () => 0)
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  })
  useSoundStore.setState({ muted: false, localMuted: false, displayMuted: null })
})
afterEach(async () => {
  await resetHarness()
  useManagerStore.setState({ gameId: null, awaitingSync: false })
})

it("Ton aus → erstes SET_MUTED trägt muted: true", async () => {
  await changeSound("play-options-apply-btn")
  expect((await openGame())[0]).toEqual({ gameId: "game-a", muted: true, initialize: true })
  // Remembered on this device like the speaker button in the game.
  expect(stored.get("rahoot_muted")).toBe("true")
})

it("ohne Übernehmen bleibt der Ton an", async () => {
  await changeSound("play-options-cancel-btn")
  expect((await openGame())[0]).toEqual({ gameId: "game-a", muted: false, initialize: true })
  expect(stored.has("rahoot_muted")).toBe(false)
})
