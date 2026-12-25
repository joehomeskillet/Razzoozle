import { EVENTS, SOUND_SLOTS } from "@razzoozle/common/constants"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import errors from "@razzoozle/web/locales/de/errors.json"
import manager from "@razzoozle/web/locales/de/manager.json"
import { act, type ChangeEvent, type MouseEventHandler, type ReactNode } from "react"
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
vi.mock("react-i18next", async () => {
  const { createInstance } = await import("i18next")
  const i18n = createInstance()
  await i18n.init({ lng: "de", resources: { de: { errors, manager } } })
  return { useTranslation: () => ({ t: i18n.t }) }
})
vi.mock("react-hot-toast", async () => ({ default: (await import("./testHarness")).toast }))
vi.mock("@razzoozle/web/features/theme/apply", () => ({ applyTheme: vi.fn() }))
vi.mock("@razzoozle/web/features/theme/preview-channel", () => ({
  openThemePreviewChannel: () => null,
  postThemeDraft: () => undefined,
}))
vi.mock("@tanstack/react-router", () => ({ useBlocker: () => ({ status: "idle" }) }))
vi.mock("@razzoozle/web/components/Button", () => ({
  default: (props: {
    "aria-label"?: string
    onClick?: MouseEventHandler<HTMLButtonElement>
    variant?: string
    size?: string
    className?: string
  }) => (
    <button
      aria-label={props["aria-label"]}
      data-variant={props.variant}
      data-size={props.size}
      className={props.className}
      onClick={props.onClick}
    />
  ),
}))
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
const elements = (element: DomElement, tag: string): DomElement[] => [
  ...(element.tagName === tag ? [element] : []),
  ...(element.children ?? []).flatMap((child) => elements(child as DomElement, tag)),
]
const props = (element: DomElement): unknown =>
  Reflect.get(element, Object.keys(element).find((name) => name.startsWith("__reactProps"))!)
const alerts = (container: DomElement) =>
  elements(container, "P")
    .filter((element) => element.getAttribute("role") === "alert")
    .map((element) => (props(element) as { children: string }).children)

const openTab = async () => {
  useThemeStore.setState({ theme: DEFAULT_THEME })
  const container = await mount(<DesignTab />)
  vi.stubGlobal("FileReader", FakeFileReader)
  const input = () => props(elements(container, "INPUT")[0]!) as InputProps
  const selectFile = (file: File) =>
    act(async () => {
      input().onChange({
        target: { files: [file], value: "" },
      } as unknown as ChangeEvent<HTMLInputElement>)
    })
  const upload = async () => {
    await selectFile(new File(["x"], "a.mp3", { type: "audio/mpeg" }))
    await vi.waitFor(() => expect(sent(EVENTS.MANAGER.UPLOAD_SOUND)).toHaveLength(1))
  }
  return { container, input, selectFile, upload }
}

it("renders secondary sm buttons with 44px mobile touch target on sound rows", async () => {
  const { container } = await openTab()
  const buttons = elements(container, "BUTTON")
  expect(buttons).toHaveLength(SOUND_SLOTS.length * 2)
  for (const btn of buttons) {
    expect(btn.getAttribute("data-variant")).toBe("secondary")
    expect(btn.getAttribute("data-size")).toBe("sm")
    expect(btn.getAttribute("class")).toContain("min-h-11 sm:min-h-0")
  }
})

it("renders a translated label for every sound slot", async () => {
  const { container } = await openTab()
  const labels = elements(container, "INPUT").map((input) => input.getAttribute("aria-label"))
  expect(labels).toEqual(SOUND_SLOTS.map((slot) =>
    `${manager.theme.sounds.upload} — ${manager.theme.sounds.slots[slot]}`,
  ))
})

it("reports an oversized audio file with the audio size error", async () => {
  const { container, selectFile } = await openTab()
  await selectFile(new File([new Uint8Array(4 * 1024 * 1024 + 1)], "a.mp3"))
  expect(alerts(container)).toEqual([errors.theme.audioTooLarge])
  expect(sent(EVENTS.MANAGER.UPLOAD_SOUND)).toEqual([])
})

it("reports a failed file read with the audio upload error", async () => {
  const { container, input, selectFile } = await openTab()
  vi.stubGlobal("FileReader", class extends FakeFileReader {
    readAsDataURL() {
      this.onerror?.()
    }
  })
  await selectFile(new File(["x"], "a.mp3", { type: "audio/mpeg" }))
  expect(alerts(container)).toEqual([errors.theme.audioUploadFailed])
  expect(input().disabled).toBe(false)
  expect(sent(EVENTS.MANAGER.UPLOAD_SOUND)).toEqual([])
})

it("reports a server upload failure only at the sound slot", async () => {
  const { container, input, upload } = await openTab()
  await upload()
  await reply(EVENTS.MANAGER.THEME_ERROR, "errors:theme.audioUploadFailed")
  expect(alerts(container)).toEqual([errors.theme.audioUploadFailed])
  expect(input().disabled).toBe(false)
  expect(toast.error).not.toHaveBeenCalled()
})

it("reports playback failure only for the current preview", async () => {
  const { container } = await openTab()
  const paused = vi.fn()
  let failCurrent: (error: Error) => void = () => undefined
  vi.stubGlobal("Audio", class {
    private reject!: (error: Error) => void
    play() {
      return new Promise<void>((_resolve, reject) => {
        this.reject = reject
        failCurrent = reject
      })
    }
    pause() {
      paused()
      this.reject(new DOMException("Preview stopped", "AbortError"))
    }
  })
  const previews = elements(container, "BUTTON")
    .filter((button) => button.getAttribute("aria-label") === manager.theme.sounds.test)
  const start = (index: number) => act(async () => {
    const preview = props(previews[index]!) as { onClick: () => void }
    preview.onClick()
  })

  await start(0)
  await start(1)
  expect(paused).toHaveBeenCalledOnce()
  expect(alerts(container)).toEqual([])

  await act(async () => failCurrent(new Error("Playback blocked")))
  const rows = elements(container, "LI")
  expect(alerts(rows[0]!)).toEqual([])
  expect(alerts(rows[1]!)).toEqual([errors.theme.audioPlaybackFailed])
})

it("does not take a refused sound for a refused theme save", async () => {
  const { input, upload } = await openTab()
  await act(async () => theme.preview({ ...theme.draft, appTitle: "Neu" }))
  await upload()
  await act(async () => theme.handleSave())
  expect(sent(EVENTS.MANAGER.SET_THEME)).toEqual([])

  await reply(EVENTS.MANAGER.THEME_ERROR, "errors:theme.invalidAudio")
  expect(input().disabled).toBe(false)
  expect(sent(EVENTS.MANAGER.SET_THEME)).toHaveLength(0)
  await act(async () => theme.handleSave())
  expect(sent(EVENTS.MANAGER.SET_THEME)).toHaveLength(1)
  await reply(EVENTS.MANAGER.SET_THEME_SUCCESS, { ...DEFAULT_THEME, appTitle: "Neu" })
  expect(toast.success).toHaveBeenCalledExactlyOnceWith(manager.theme.toast.saved)
  expect(toast.error).toHaveBeenCalledExactlyOnceWith(
    manager.media.uploading,
    { id: "theme-sound-upload" },
  )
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

it("does not save a replaced audio path while its upload is pending", async () => {
  const { upload } = await openTab()
  const slot = SOUND_SLOTS[0]!
  await act(async () => theme.preview({
    ...theme.draft,
    sounds: { ...theme.draft.sounds, [slot]: "/theme/old.mp3" },
  }))
  await upload()
  await act(async () => theme.handleSave())
  await reply(EVENTS.MANAGER.SOUND_UPLOADED, { slot, assetRef: "/theme/new.mp3" })

  expect(sent(EVENTS.MANAGER.SET_THEME)).toEqual([])
  await act(async () => theme.handleSave())
  expect(sent(EVENTS.MANAGER.SET_THEME)).toEqual([
    expect.objectContaining({ sounds: expect.objectContaining({ [slot]: "/theme/new.mp3" }) }),
  ])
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
