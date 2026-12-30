import { EVENTS, MEDIA_UPLOAD_MAX_BYTES } from "@razzoozle/common/constants"
import live from "@razzoozle/common/fixtures/theme-live-2026-12-30.json"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { act } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import {
  FakeFileReader,
  mountHook,
  reconnect,
  reply,
  resetHarness,
  sent,
  setConnected,
  toast,
  unmount,
} from "../testHarness"
import { UPLOAD_TIMEOUT_MS } from "../useAckQueue"
import { useConfigTheme } from "./useConfigTheme"

const mocks = vi.hoisted(() => ({
  applyTheme: vi.fn(),
  shouldBlock: (_args: unknown) => false as boolean,
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("@razzoozle/web/features/theme/apply", async (original) => ({
  ...(await original<typeof import("@razzoozle/web/features/theme/apply")>()),
  applyTheme: mocks.applyTheme,
}))
vi.mock("@razzoozle/web/features/theme/preview-channel", () => ({
  openThemePreviewChannel: () => null,
  postThemeDraft: () => undefined,
}))
vi.mock("@tanstack/react-router", () => ({
  useBlocker: (options: { shouldBlockFn: typeof mocks.shouldBlock }) => {
    mocks.shouldBlock = options.shouldBlockFn
    return { status: "idle" }
  },
}))

const saved = { ...DEFAULT_THEME, appTitle: "Schule" }
const leaving = {
  current: { pathname: "/manager/config/design" },
  next: { pathname: "/manager/config/play" },
}

beforeEach(() => {
  useThemeStore.setState({ theme: saved })
  useManagerStore.setState({ token: "session" })
})
afterEach(resetHarness)

it("brings the saved theme back when the tab is left with an unsaved preview", async () => {
  const theme = await mountHook(useConfigTheme)
  await act(async () => theme().handleReset())
  expect(mocks.applyTheme).toHaveBeenLastCalledWith(expect.objectContaining({ appTitle: null }))
  await unmount()
  expect(mocks.applyTheme).toHaveBeenLastCalledWith(saved)
})

const replyTemplates = async (themes: Record<string, unknown>) => {
  await reply(EVENTS.THEME_TEMPLATE.DATA, Object.entries(themes).map(([id, theme]) => ({ id, name: id, theme })))
  await act(async () => vi.dynamicImportSettled())
}

it("offers a template of the old design in the bundled one and keeps later choices", async () => {
  const theme = await mountHook(useConfigTheme)
  const own = { ...DEFAULT_THEME, colorPrimary: live.colorPrimary }
  await replyTemplates({ alt: { ...live, accentColor: "#ff2d6e" }, neu: own })
  const [old, recent] = theme().templates

  await act(async () => theme().handleApplyTemplate(old))
  expect(theme().draft).toEqual({ ...DEFAULT_THEME, accentColor: "#ff2d6e" })
  await act(async () => theme().handleEditTemplate(recent))
  expect(theme().draft).toEqual(own)
})

it("fills the gaps of a stored template and leaves out a broken one", async () => {
  const theme = await mountHook(useConfigTheme)
  const { colorPrimary, colorSecondary, answerColors } = live
  const required = { colorPrimary, colorSecondary, answerColors }
  await replyTemplates({
    half: { ...required, footerColors: { bg: "#ff2d6e" } },
    empty: { ...required, footerColors: null, teamColors: null },
    broken: { ...required, timerUrgent: "red" },
    last: required,
  })

  expect(theme().templates.map(({ id }) => id)).toEqual(["half", "empty", "last"])
  const [half, empty] = theme().templates
  await act(async () => theme().handleApplyTemplate(half))
  // The old text belongs to this ground, not the light one of today.
  expect(theme().draft).toEqual({ ...DEFAULT_THEME, footerColors: { bg: "#ff2d6e", text: live.footerColors.text } })
  await act(async () => theme().handleApplyTemplate(empty))
  expect(theme().draft).toEqual(DEFAULT_THEME)
})

it("asks before leaving only while the draft is unsaved", async () => {
  const theme = await mountHook(useConfigTheme)
  expect(mocks.shouldBlock(leaving)).toBe(false)

  await act(async () => theme().preview({ ...theme().draft, appTitle: "Neu" }))
  expect(mocks.shouldBlock(leaving)).toBe(true)

  await act(async () => theme().handleSave())
  await reply(EVENTS.MANAGER.SET_THEME_SUCCESS, { ...saved, appTitle: "Neu" })
  expect(mocks.shouldBlock(leaving)).toBe(false)
})

it("does not hold back a logout", async () => {
  const theme = await mountHook(useConfigTheme)
  await act(async () => theme().handleReset())
  useManagerStore.setState({ token: null })
  expect(mocks.shouldBlock(leaving)).toBe(false)
})

it("translates a refused save and keeps the draft unsaved", async () => {
  const theme = await mountHook(useConfigTheme)
  await act(async () => theme().preview({ ...theme().draft, appTitle: "Neu" }))
  await act(async () => theme().handleSave())
  await reply(EVENTS.MANAGER.THEME_ERROR, "errors:theme.invalidAppTitle")

  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:theme.invalidAppTitle")
  expect(toast.success).not.toHaveBeenCalled()
  expect(mocks.shouldBlock(leaving)).toBe(true)
})

it("rejects an oversized logo before starting an upload", async () => {
  const theme = await mountHook(useConfigTheme)
  const logo = new File(["x"], "logo.png", { type: "image/png" })
  Object.defineProperty(logo, "size", { value: MEDIA_UPLOAD_MAX_BYTES + 1 })

  await act(async () => theme().handleUpload("logo")(logo))

  expect(theme().slotErrors.logo).toBe("errors:theme.imageTooLarge")
  expect(sent(EVENTS.MANAGER.UPLOAD_BACKGROUND)).toEqual([])
})

it("ends a running image upload on a disconnect", async () => {
  const theme = await mountHook(useConfigTheme)
  vi.stubGlobal("FileReader", FakeFileReader)
  await act(async () => {
    theme().handleUpload("logo")(new File(["x"], "logo.png", { type: "image/png" }))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  expect(theme().pendingSlot).toBe("logo")
  expect(sent(EVENTS.MANAGER.UPLOAD_BACKGROUND)).toHaveLength(1)

  await setConnected(false)
  expect(theme().pendingSlot).toBeNull()
  expect(theme().slotErrors.logo).toBe("errors:theme.uploadInterrupted")
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:theme.uploadInterrupted", expect.anything())
})

it("asks for a new upload when the connection is lost after the timeout", async () => {
  const tab = await mountHook(useConfigTheme)
  vi.stubGlobal("FileReader", FakeFileReader)
  vi.useFakeTimers()
  await act(async () => {
    tab().handleUpload("auth")(new File(["x"], "large.png", { type: "image/png" }))
  })
  await act(async () => vi.advanceTimersByTime(UPLOAD_TIMEOUT_MS))
  expect(tab().slotErrors.auth).toBe("errors:connection.timeout")

  await setConnected(false)
  expect(tab().slotErrors.auth).toBe("errors:theme.uploadInterrupted")
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:theme.uploadInterrupted", expect.anything())
})

it.each([
  ["cleared", null],
  ["replaced", "/media/backgrounds/auth-template.png"],
])("keeps a slot that was %s while the image reply was overdue", async (_change, chosen) => {
  useThemeStore.setState({
    theme: { ...saved, backgrounds: { ...saved.backgrounds, auth: "/media/backgrounds/auth-old.png" } },
  })
  const tab = await mountHook(useConfigTheme)
  vi.stubGlobal("FileReader", FakeFileReader)
  vi.useFakeTimers()
  await act(async () => {
    tab().handleUpload("auth")(new File(["x"], "large.png", { type: "image/png" }))
  })
  await act(async () => vi.advanceTimersByTime(UPLOAD_TIMEOUT_MS))
  await act(async () =>
    tab().preview({ ...tab().draft, backgrounds: { ...tab().draft.backgrounds, auth: chosen } }),
  )

  await reply(EVENTS.MANAGER.BACKGROUND_UPLOADED, { slot: "auth", path: "/media/backgrounds/auth-late.png" })
  expect(tab().draft.backgrounds.auth).toBe(chosen)
  expect(tab().slotErrors.auth).toBeUndefined()
  expect(toast.success).not.toHaveBeenCalled()
})

it.each([false, true])("stores a saved theme after the tab is left (reply overdue: %s)", async (overdue) => {
  const next = { ...saved, appTitle: "Neu" }
  const tab = await mountHook(useConfigTheme)
  vi.useFakeTimers()
  await act(async () => tab().preview(next))
  await act(async () => tab().handleSave())
  await unmount()
  // Longer than the queue waits for a normal reply.
  if (overdue) await act(async () => vi.advanceTimersByTime(UPLOAD_TIMEOUT_MS))

  await reply(EVENTS.MANAGER.SET_THEME_SUCCESS, next)
  expect(useThemeStore.getState().theme.appTitle).toBe("Neu")
  expect(mocks.applyTheme).toHaveBeenLastCalledWith(next)
})

it.each([false, true])("counts an uploaded sound as saved (reply overdue: %s)", async (overdue) => {
  const tab = await mountHook(useConfigTheme)
  vi.stubGlobal("FileReader", FakeFileReader)
  vi.useFakeTimers()
  await act(async () => {
    void tab().setSoundSlot("answersMusic", new File(["x"], "sound.mp3", { type: "audio/mpeg" }))
  })
  if (overdue) await act(async () => vi.advanceTimersByTime(UPLOAD_TIMEOUT_MS))
  await reply(EVENTS.MANAGER.SOUND_UPLOADED, { slot: "answersMusic", assetRef: "/theme/new.mp3" })
  expect(mocks.shouldBlock(leaving)).toBe(false)
  expect(useThemeStore.getState().theme.sounds.answersMusic).toBe("/theme/new.mp3")

  await act(async () => tab().handleReset())
  await act(async () => tab().preview({ ...tab().draft, appTitle: saved.appTitle }))
  expect(tab().draft.sounds.answersMusic).toBeNull()
  expect(mocks.shouldBlock(leaving)).toBe(true)
})

it("does not queue a save while a logo upload is running", async () => {
  useThemeStore.setState({ theme: { ...saved, logo: "/media/backgrounds/logo-old.png" } })
  const tab = await mountHook(useConfigTheme)
  vi.stubGlobal("FileReader", FakeFileReader)
  await act(async () => {
    tab().handleUpload("logo")(new File(["x"], "logo.png", { type: "image/png" }))
    tab().handleSave()
  })
  expect(tab().uploading).toBe(true)
  await reply(EVENTS.MANAGER.BACKGROUND_UPLOADED, { slot: "logo", path: "/media/backgrounds/logo-new.png" })
  expect(sent(EVENTS.MANAGER.SET_THEME)).toEqual([])
  expect(tab().uploading).toBe(false)

  await act(async () => tab().handleSave())
  expect(sent(EVENTS.MANAGER.SET_THEME)).toEqual([
    expect.objectContaining({ logo: "/media/backgrounds/logo-new.png" }),
  ])
  await reply(EVENTS.MANAGER.SET_THEME_SUCCESS, tab().draft)
})

it.each([true, false])("restores the uploaded background as an unsaved change (return before reply: %s)", async (returnBeforeReply) => {
  const slot = "auth"
  const path = "/media/backgrounds/auth-new.png"
  let tab = await mountHook(useConfigTheme)
  vi.stubGlobal("FileReader", FakeFileReader)
  await act(async () => {
    tab().handleUpload(slot)(new File(["x"], "background.png", { type: "image/png" }))
  })
  expect(sent(EVENTS.MANAGER.UPLOAD_BACKGROUND)).toHaveLength(1)
  await unmount()

  if (returnBeforeReply) {
    tab = await mountHook(useConfigTheme)
    await act(async () => tab().preview({ ...tab().draft, appTitle: "Neu" }))
    expect(tab().uploading).toBe(true)
    await act(async () => tab().handleSave())
  }
  await reply(EVENTS.MANAGER.BACKGROUND_UPLOADED, { slot, path })
  if (!returnBeforeReply) tab = await mountHook(useConfigTheme)

  expect(sent(EVENTS.MANAGER.SET_THEME)).toEqual([])
  expect(mocks.shouldBlock(leaving)).toBe(true)
  expect(useThemeStore.getState().theme.backgrounds[slot]).toBe(saved.backgrounds[slot])
  await act(async () => tab().handleSave())
  expect(sent(EVENTS.MANAGER.SET_THEME)).toEqual([
    expect.objectContaining({
      appTitle: returnBeforeReply ? "Neu" : saved.appTitle,
      backgrounds: expect.objectContaining({ [slot]: path }),
    }),
  ])
  await reply(EVENTS.MANAGER.SET_THEME_SUCCESS, tab().draft)
})

it("keeps the initial theme load pending when a sound upload completes first", async () => {
  useThemeStore.setState(useThemeStore.getInitialState(), true)
  const tab = await mountHook(useConfigTheme)
  const slot = "answersMusic"
  const assetRef = "/theme/new.mp3"
  vi.stubGlobal("FileReader", FakeFileReader)
  let upload!: Promise<string | null>
  await act(async () => {
    upload = tab().setSoundSlot(slot, new File(["x"], "sound.mp3", { type: "audio/mpeg" }))
  })
  await reply(EVENTS.MANAGER.SOUND_UPLOADED, { slot, assetRef })

  await expect(upload).resolves.toBeNull()
  expect(useThemeStore.getState().theme.sounds[slot]).toBe(assetRef)
  expect(useThemeStore.getState().loaded).toBe(false)
})

it.each([true, false])("retains an uploaded sound across tab changes (return before reply: %s)", async (returnBeforeReply) => {
  const slot = "answersMusic"
  const assetRef = "/theme/new.mp3"
  useThemeStore.setState({
    theme: { ...saved, sounds: { ...saved.sounds, [slot]: "/theme/old.mp3" } },
  })
  let tab = await mountHook(useConfigTheme)
  vi.stubGlobal("FileReader", FakeFileReader)
  let upload!: Promise<string | null>
  await act(async () => {
    upload = tab().setSoundSlot(slot, new File(["x"], "sound.mp3", { type: "audio/mpeg" }))
  })
  expect(sent(EVENTS.MANAGER.UPLOAD_SOUND)).toHaveLength(1)
  expect(mocks.shouldBlock(leaving)).toBe(false)
  await unmount()

  if (returnBeforeReply) {
    tab = await mountHook(useConfigTheme)
    await act(async () => tab().preview({ ...tab().draft, appTitle: "Neu" }))
    await act(async () => tab().handleSave())
  }

  await reply(EVENTS.MANAGER.SOUND_UPLOADED, { slot, assetRef })
  await expect(upload).resolves.toBeNull()
  expect(sent(EVENTS.MANAGER.SET_THEME)).toEqual([])
  expect(useThemeStore.getState().theme.sounds[slot]).toBe(assetRef)
  if (!returnBeforeReply) tab = await mountHook(useConfigTheme)

  await act(async () => tab().handleSave())
  expect(sent(EVENTS.MANAGER.SET_THEME)).toEqual([
    expect.objectContaining({
      appTitle: returnBeforeReply ? "Neu" : saved.appTitle,
      sounds: expect.objectContaining({ [slot]: assetRef }),
    }),
  ])
})

it.each([true, false])(
  "applies a late BACKGROUND_UPLOADED reply after the upload queue timed out (unmounted: %s)",
  async (leaveWhileWaiting) => {
    const slot = "auth"
    const path = "/media/backgrounds/auth-late.png"
    let tab = await mountHook(useConfigTheme)
    vi.stubGlobal("FileReader", FakeFileReader)
    vi.useFakeTimers()

    await act(async () => {
      tab().handleUpload(slot)(new File(["x"], "large.png", { type: "image/png" }))
    })
    expect(sent(EVENTS.MANAGER.UPLOAD_BACKGROUND)).toHaveLength(1)
    expect(tab().pendingSlot).toBe(slot)

    await act(async () => vi.advanceTimersByTime(UPLOAD_TIMEOUT_MS))
    expect(tab().pendingSlot).toBeNull()
    expect(tab().slotErrors[slot]).toBe("errors:connection.timeout")
    expect(tab().uploading).toBe(false)

    if (leaveWhileWaiting) await unmount()

    await reply(EVENTS.MANAGER.BACKGROUND_UPLOADED, { slot, path })
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:theme.toast.imageUploaded")

    if (leaveWhileWaiting) tab = await mountHook(useConfigTheme)

    expect(tab().slotErrors[slot]).toBeUndefined()
    expect(tab().draft.backgrounds[slot]).toBe(path)
    expect(mocks.shouldBlock(leaving)).toBe(true)
  },
)

it("does not let an earlier upload overwrite a newer upload for the same slot", async () => {
  const slot = "auth"
  const tab = await mountHook(useConfigTheme)
  vi.stubGlobal("FileReader", FakeFileReader)
  vi.useFakeTimers()

  await act(async () => {
    tab().handleUpload(slot)(new File(["old"], "old.png", { type: "image/png" }))
  })
  await act(async () => vi.advanceTimersByTime(UPLOAD_TIMEOUT_MS))
  expect(tab().slotErrors[slot]).toBe("errors:connection.timeout")

  // Start a newer upload on the same slot; the timed-out job is dropped on reconnect.
  await act(async () => {
    tab().handleUpload(slot)(new File(["new"], "new.png", { type: "image/png" }))
  })
  expect(reconnect).toHaveBeenCalledOnce()
  expect(tab().slotErrors[slot]).toBeUndefined()
  expect(tab().pendingSlot).toBe(slot)

  await setConnected(true)
  expect(sent(EVENTS.MANAGER.UPLOAD_BACKGROUND)).toHaveLength(2)

  await reply(EVENTS.MANAGER.BACKGROUND_UPLOADED, {
    slot,
    path: "/media/backgrounds/auth-new.png",
  })
  expect(tab().draft.backgrounds[slot]).toBe("/media/backgrounds/auth-new.png")
  expect(tab().pendingSlot).toBeNull()
  expect(tab().slotErrors[slot]).toBeUndefined()
})

it("keeps the newer queued upload when an older in-flight upload finishes first", async () => {
  const slot = "auth"
  const tab = await mountHook(useConfigTheme)
  vi.stubGlobal("FileReader", FakeFileReader)

  await act(async () => {
    tab().handleUpload(slot)(new File(["old"], "old.png", { type: "image/png" }))
    tab().handleUpload(slot)(new File(["new"], "new.png", { type: "image/png" }))
  })
  expect(sent(EVENTS.MANAGER.UPLOAD_BACKGROUND)).toHaveLength(1)

  await reply(EVENTS.MANAGER.BACKGROUND_UPLOADED, {
    slot,
    path: "/media/backgrounds/auth-old.png",
  })
  expect(tab().draft.backgrounds[slot]).toBeNull()
  expect(tab().pendingSlot).toBe(slot)
  expect(toast.success).not.toHaveBeenCalled()

  await reply(EVENTS.MANAGER.BACKGROUND_UPLOADED, {
    slot,
    path: "/media/backgrounds/auth-new.png",
  })
  expect(tab().draft.backgrounds[slot]).toBe("/media/backgrounds/auth-new.png")
  expect(tab().pendingSlot).toBeNull()
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:theme.toast.imageUploaded")
})
