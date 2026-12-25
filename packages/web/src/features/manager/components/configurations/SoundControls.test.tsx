import { EVENTS } from "@razzoozle/common/constants"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { act, type ChangeEvent, type ReactNode } from "react"
import { afterEach, expect, it, vi } from "vitest"

import SoundControls from "./SoundControls"
import {
  FakeFileReader,
  mount,
  reply,
  resetHarness,
  sent,
  setConnected,
  toast,
} from "./testHarness"
import { useConfigTheme } from "./theme/useConfigTheme"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("./testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("./testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("./testHarness")).toast }))
vi.mock("@razzoozle/web/features/theme/apply", () => ({ applyTheme: vi.fn() }))
vi.mock("@razzoozle/web/features/theme/preview-channel", () => ({
  openThemePreviewChannel: () => null,
  postThemeDraft: () => undefined,
}))
vi.mock("@tanstack/react-router", () => ({ useBlocker: () => ({ status: "idle" }) }))
vi.mock("@razzoozle/web/components/Button", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({
  SectionCard: ({ children }: { children: ReactNode }) => children,
}))

afterEach(resetHarness)

let theme: ReturnType<typeof useConfigTheme>
const DesignTab = () => {
  theme = useConfigTheme()
  return <SoundControls draft={theme.draft} onSlotChange={theme.setSoundSlot} />
}

type InputProps = { onChange: (event: ChangeEvent<HTMLInputElement>) => void; disabled: boolean }
const firstInput = (element: DomElement): InputProps | undefined => {
  if (element.tagName === "INPUT") {
    const key = Object.keys(element).find((name) => name.startsWith("__reactProps"))
    return key ? Reflect.get(element, key) : undefined
  }
  for (const child of (element.children ?? []) as DomElement[]) {
    const found = firstInput(child)
    if (found) return found
  }
}

const openTab = async () => {
  useThemeStore.setState({ theme: DEFAULT_THEME })
  const container = await mount(<DesignTab />)
  vi.stubGlobal("FileReader", FakeFileReader)
  const input = () => firstInput(container)!
  const upload = async () => {
    const files = [new File(["x"], "a.mp3", { type: "audio/mpeg" })]
    await act(async () =>
      input().onChange({
        target: { files, value: "" },
      } as unknown as ChangeEvent<HTMLInputElement>),
    )
    await vi.waitFor(() => expect(sent(EVENTS.MANAGER.UPLOAD_SOUND)).toHaveLength(1))
  }
  return { input, upload }
}

it("does not take a refused sound for a refused theme save", async () => {
  const { input, upload } = await openTab()
  await act(async () => theme.preview({ ...theme.draft, appTitle: "Neu" }))
  await upload()
  await act(async () => theme.handleSave())
  expect(sent(EVENTS.MANAGER.SET_THEME)).toEqual([])

  await reply(EVENTS.MANAGER.THEME_ERROR, "errors:theme.invalidAudio")
  expect(input().disabled).toBe(false)
  expect(sent(EVENTS.MANAGER.SET_THEME)).toHaveLength(1)
  await reply(EVENTS.MANAGER.SET_THEME_SUCCESS, { ...DEFAULT_THEME, appTitle: "Neu" })
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:theme.toast.saved")
  expect(toast.error).not.toHaveBeenCalled()
})

it("puts the served file into the draft", async () => {
  const { input, upload } = await openTab()
  await upload()
  const [{ slot }] = sent(EVENTS.MANAGER.UPLOAD_SOUND) as { slot: keyof typeof theme.draft.sounds }[]
  expect(input().disabled).toBe(true)
  await reply(EVENTS.MANAGER.SOUND_UPLOADED, { slot, assetRef: "/theme/a.mp3" })
  expect(theme.draft.sounds[slot]).toBe("/theme/a.mp3")
  expect(input().disabled).toBe(false)
})

it.each([
  ["on a disconnect", () => setConnected(false)],
  ["when the server never answers", () => act(async () => vi.advanceTimersByTime(60_000))],
])("releases the slot %s", async (_name, fail) => {
  const { input, upload } = await openTab()
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true })
  await upload()
  expect(input().disabled).toBe(true)
  await fail()
  expect(input().disabled).toBe(false)
})
