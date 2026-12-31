import { EVENTS } from "@razzoozle/common/constants"
import live from "@razzoozle/common/fixtures/theme-live-2026-12-30.json"
import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { parseTheme } from "@razzoozle/web/features/theme/apply"
import { receiveTheme } from "@razzoozle/web/features/theme/receiveTheme"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { act } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  FakeFileReader,
  mountHook,
  reply,
  resetHarness,
  sent,
  setConnected,
  toast,
  unmount,
} from "../testHarness"
import { ACK_TIMEOUT_MS, UPLOAD_TIMEOUT_MS } from "../useAckQueue"
import { useConfigTheme } from "./useConfigTheme"

const mocks = vi.hoisted(() => ({ shouldBlock: (_args: unknown) => false as boolean }))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("@razzoozle/web/features/theme/apply", async (original) => {
  const actual = await original<typeof import("@razzoozle/web/features/theme/apply")>()
  return { ...actual, applyTheme: vi.fn(), parseTheme: vi.fn(actual.parseTheme) }
})
vi.mock("@tanstack/react-router", () => ({
  useBlocker: (options: { shouldBlockFn: typeof mocks.shouldBlock }) => {
    mocks.shouldBlock = options.shouldBlockFn
    return { status: "idle" }
  },
}))

const { SET_THEME, SET_THEME_SUCCESS, THEME, THEME_ERROR, UPLOAD_BACKGROUND, BACKGROUND_UPLOADED } = EVENTS.MANAGER
const leaving = {
  current: { pathname: "/manager/config/design" },
  next: { pathname: "/manager/config/play" },
}
/** Everything the old editor could change. */
const own: Theme = {
  ...DEFAULT_THEME,
  logo: "/theme/school.svg",
  colorPrimary: "#FFCC5E",
  teamColors: { ...DEFAULT_THEME.teamColors, red: "#AA0000" },
  sounds: { ...DEFAULT_THEME.sounds, show: "/media/sounds/show.mp3" },
  customCssEnabled: true,
  skeletonVersion: 3,
}

const stored = () => useThemeStore.getState().theme
const open = (theme: Theme = DEFAULT_THEME) => {
  useThemeStore.setState({ theme })
  return mountHook(useConfigTheme)
}
type Tab = Awaited<ReturnType<typeof open>>
const change = (tab: Tab, patch: Parameters<ReturnType<Tab>["change"]>[0]) => act(async () => tab().change(patch))
const save = (tab: Tab) => act(async () => tab().save())
/** The server speaks. The design it names has been parsed when this returns. */
const answer = async (event: string, value: unknown) => {
  await reply(event, value)
  await act(async () => vi.dynamicImportSettled())
}
/** What the root route does with a design somebody else has saved. */
const saveElsewhere = async (theme: Theme) => {
  await reply(THEME, theme)
  await act(async () => { await receiveTheme(theme) })
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const picture = (name = "schule.png", bytes = PNG) => new File([new Uint8Array(bytes)], name, { type: "image/png" })
let size = { width: 800, height: 240 }
const choose = (tab: Tab, file: File) => act(async () => tab().chooseLogo(file))

beforeEach(() => {
  useManagerStore.setState({ token: "session" })
  size = { width: 800, height: 240 }
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ ...size, close: () => {} })))
})
afterEach(async () => {
  await resetHarness()
  useThemeStore.setState(useThemeStore.getInitialState(), true)
})

describe("what is sent", () => {
  it("changes nothing but the sound of a design with its own colours, sounds, CSS and SVG logo", async () => {
    const tab = await open(own)
    expect(tab().customized).toBe(true)
    await change(tab, { soundMode: "quiet" })
    await save(tab)
    // Also not the light main colour: only a new one gets darker.
    expect(sent(SET_THEME)).toEqual([{ ...own, soundMode: "quiet" }])
  })

  it("keeps a landscape that was switched off", async () => {
    const { backgrounds } = DEFAULT_THEME
    const managerGame = { ...backgrounds.animated.managerGame, type: "none" as const }
    const theme = { ...DEFAULT_THEME, backgrounds: { ...backgrounds, animated: { ...backgrounds.animated, managerGame } } }
    const tab = await open(theme)
    expect(tab().customized).toBe(true)
    await change(tab, { motionMode: "calm" })
    await save(tab)
    expect(sent(SET_THEME)).toEqual([{ ...theme, motionMode: "calm" }])
    await answer(SET_THEME_SUCCESS, { ...theme, motionMode: "calm" })
    expect(stored().backgrounds.animated.managerGame.type).toBe("none")
    expect(tab().customized).toBe(true)
  })

  it("adds the own change to the logo somebody else has saved meanwhile", async () => {
    const tab = await open()
    await change(tab, { soundMode: "off" })
    expect(tab().changedElsewhere).toBe(false)
    const theirs = { ...DEFAULT_THEME, logo: "/media/backgrounds/logo-theirs.png" }
    await saveElsewhere(theirs)
    expect(tab().changedElsewhere).toBe(true)
    expect(tab().draft).toEqual({ ...theirs, soundMode: "off" })
    await save(tab)
    expect(sent(SET_THEME)).toEqual([{ ...theirs, soundMode: "off" }])
    await answer(SET_THEME_SUCCESS, { ...theirs, soundMode: "off" })
    expect(tab().changedElsewhere).toBe(false)
  })

  it("sends only the character change on top of the latest design", async () => {
    const tab = await open()
    await change(tab, { characterMode: "reduced" })
    const theirs = { ...own, characterMode: "off" as const, soundMode: "quiet" as const }
    await saveElsewhere(theirs)
    await save(tab)
    expect(sent(SET_THEME)).toEqual([{ ...theirs, characterMode: "reduced" }])
  })

  it("keeps the latest character choice when only the sound was edited", async () => {
    const tab = await open()
    await change(tab, { soundMode: "quiet" })
    const theirs = { ...DEFAULT_THEME, characterMode: "full" as const }
    await saveElsewhere(theirs)
    await save(tab)
    expect(sent(SET_THEME)).toEqual([{ ...theirs, soundMode: "quiet" }])
  })

  it("removes the explicit character choice when saving the original", async () => {
    const tab = await open({ ...DEFAULT_THEME, characterMode: "off" })
    await act(async () => tab().restoreOriginal())
    expect(tab()).toMatchObject({ isDirty: true, customized: false, losesMore: false })
    expect(tab().draft).not.toHaveProperty("characterMode")
    await save(tab)
    expect(sent(SET_THEME)).toEqual([{ ...DEFAULT_THEME, resetCharacterMode: true }])
    await answer(SET_THEME_SUCCESS, DEFAULT_THEME)
    expect(tab()).toMatchObject({ isDirty: false, saveState: "saved" })
  })

  it("does not take a value back that was only tried", async () => {
    const tab = await open()
    await change(tab, { motionMode: "off" })
    await change(tab, { motionMode: "normal", soundMode: "quiet" })
    await saveElsewhere({ ...DEFAULT_THEME, motionMode: "calm" })
    await save(tab)
    expect(sent(SET_THEME)).toEqual([{ ...DEFAULT_THEME, motionMode: "calm", soundMode: "quiet" }])
  })

  it.each([
    ["full", DEFAULT_THEME],
    ["off", own],
  ] as const)("discards a character trial when returning to the automatic mode %s", async (mode, theme) => {
    const tab = await open(theme)
    await change(tab, { characterMode: "reduced" })
    expect(tab().isDirty).toBe(true)
    await change(tab, { characterMode: mode })
    expect(tab().isDirty).toBe(false)
    expect(mocks.shouldBlock(leaving)).toBe(false)
    expect(tab().draft).not.toHaveProperty("characterMode")
    expect(sent(SET_THEME)).toEqual([])
  })

  it("keeps an explicit character choice that overrides the draft logo", async () => {
    const tab = await open()
    await choose(tab, picture())
    await change(tab, { characterMode: "full" })
    expect(tab().draft.characterMode).toBe("full")
  })

  it("follows a design saved elsewhere while nothing is changed here", async () => {
    const tab = await open()
    await saveElsewhere({ ...DEFAULT_THEME, soundMode: "quiet" })
    expect(tab()).toMatchObject({ isDirty: false, changedElsewhere: false, draft: { soundMode: "quiet" } })
    await change(tab, { motionMode: "calm" })
    expect(tab().changedElsewhere).toBe(false)
  })

  it("darkens a light main colour and shows what was chosen", async () => {
    const tab = await open()
    await act(async () => tab().setColor("#FFCC5E"))
    expect(tab().pickedColor).toBe("#FFCC5E")
    expect(tab().darkened).toBe(true)
    const { colorPrimary } = tab().draft
    expect(colorPrimary).not.toBe("#FFCC5E")
    await save(tab)
    expect(sent(SET_THEME)).toEqual([{ ...DEFAULT_THEME, colorPrimary }])

    await act(async () => tab().setColor("#004F52"))
    expect(tab()).toMatchObject({ darkened: false, pickedColor: "#004F52", draft: { colorPrimary: "#004F52" } })
  })

  it("sends the whole original once that is chosen", async () => {
    const theme = { ...own, customCssEnabled: false, skeletonVersion: 0 }
    const tab = await open(theme)
    await act(async () => tab().restoreOriginal())
    expect(sent(SET_THEME)).toEqual([])
    expect(stored()).toEqual(theme)
    expect(tab()).toMatchObject({ isDirty: true, customized: false })
    await change(tab, { soundMode: "quiet" })
    await save(tab)
    expect(sent(SET_THEME)).toEqual([{ ...DEFAULT_THEME, soundMode: "quiet", resetCharacterMode: true }])
  })

  it("counts the original as saved although the server keeps its CSS file in use", async () => {
    const tab = await open(own)
    expect(tab().losesMore).toBe(true)
    await act(async () => tab().restoreOriginal())
    await save(tab)
    // Whatever is sent, the server sets the switches by the files it has.
    const kept = { ...DEFAULT_THEME, customCssEnabled: true, skeletonVersion: 3 }
    await answer(SET_THEME_SUCCESS, kept)
    expect(stored()).toEqual(kept)
    expect(tab()).toMatchObject({ saveState: "saved", isDirty: false, draft: kept })
    expect(mocks.shouldBlock(leaving)).toBe(false)
    // The file is still in use, and another reset would not remove it either.
    expect(tab()).toMatchObject({ customized: true, losesMore: false })
  })

  it("takes the confirmed design for saved, also where the server changed it", async () => {
    const tab = await open()
    await change(tab, { soundMode: "quiet" })
    await save(tab)
    await answer(SET_THEME_SUCCESS, { ...DEFAULT_THEME, soundMode: "off" })
    expect(tab()).toMatchObject({ saveState: "saved", isDirty: false, draft: { soundMode: "off" } })
  })

  it("waits for a confirmed design that is still being read", async () => {
    const tab = await open()
    await change(tab, { soundMode: "quiet" })
    const parse = vi.mocked(parseTheme).getMockImplementation()!
    let release = () => {}
    vi.mocked(parseTheme).mockImplementationOnce(async (value) => {
      await new Promise<void>((resolve) => { release = resolve })
      return parse(value)
    })
    // The Dev page has saved CSS. Its answer lets the next request of the queue go.
    const theirs = { ...DEFAULT_THEME, backgrounds: { ...DEFAULT_THEME.backgrounds, animatedCss: ".new {}" } }
    let taken!: Promise<unknown>
    await act(async () => { taken = receiveTheme(theirs) })
    await save(tab)
    expect(sent(SET_THEME)).toEqual([])
    await act(async () => { release(); await taken })
    expect(sent(SET_THEME)).toEqual([{ ...theirs, soundMode: "quiet" }])
  })

  it("fills up a short main colour for the colour field only", async () => {
    const theme = { ...DEFAULT_THEME, colorPrimary: "#369" }
    const tab = await open(theme)
    expect(tab()).toMatchObject({ pickedColor: "#336699", isDirty: false, draft: { colorPrimary: "#369" } })
    await change(tab, { soundMode: "quiet" })
    await save(tab)
    expect(sent(SET_THEME)).toEqual([{ ...theme, soundMode: "quiet" }])
  })

  it("has nothing to save when the original is in force", async () => {
    const tab = await open()
    await act(async () => tab().restoreOriginal())
    expect(tab().isDirty).toBe(false)
  })
})

describe("the answer of the server", () => {
  it("replaces the previous default primary color everywhere and counts nothing as changed", async () => {
    const tab = await open()
    await change(tab, { soundMode: "quiet" })
    await save(tab)
    expect(tab().saveState).toBe("saving")
    // From a server that still holds the design of 9.3.
    await answer(SET_THEME_SUCCESS, { ...live, colorPrimary: "#7c3aed", soundMode: "quiet" })
    const expected = { ...DEFAULT_THEME, soundMode: "quiet" }
    expect(stored()).toEqual(expected)
    expect(tab()).toMatchObject({ draft: expected, isDirty: false, customized: false, saveState: "saved" })

    await change(tab, { motionMode: "off" })
    expect(tab().saveState).toBe("save")
    await save(tab)
    expect(sent(SET_THEME).at(-1)).toEqual({ ...expected, motionMode: "off" })
  })

  it("keeps the draft after a refusal and tries again", async () => {
    const tab = await open()
    await change(tab, { soundMode: "off" })
    await save(tab)
    await reply(THEME_ERROR, "errors:theme.saveFailed")
    expect(tab()).toMatchObject({ saveState: "retry", error: "errors:theme.saveFailed", isDirty: true, draft: { soundMode: "off" } })
    expect(toast.error).not.toHaveBeenCalled()

    await save(tab)
    expect(sent(SET_THEME)).toHaveLength(2)
    expect(tab().saveState).toBe("saving")
    await answer(SET_THEME_SUCCESS, { ...DEFAULT_THEME, soundMode: "off" })
    expect(tab()).toMatchObject({ saveState: "saved", isDirty: false })
  })

  it("reports a save without a connection", async () => {
    const tab = await open()
    await change(tab, { soundMode: "off" })
    await setConnected(false)
    await save(tab)
    expect(tab()).toMatchObject({ saveState: "retry", error: "errors:connection.offline", isDirty: true })
  })

  it("takes a confirmation that comes after the timeout", async () => {
    const tab = await open()
    vi.useFakeTimers()
    await change(tab, { soundMode: "off" })
    await save(tab)
    await act(async () => vi.advanceTimersByTime(ACK_TIMEOUT_MS))
    expect(tab()).toMatchObject({ saveState: "retry", error: "errors:connection.timeout" })
    vi.useRealTimers()
    await answer(SET_THEME_SUCCESS, { ...DEFAULT_THEME, soundMode: "off" })
    expect(tab()).toMatchObject({ saveState: "saved", isDirty: false })
  })

  it("reaches the store after the tab was left", async () => {
    const tab = await open()
    await change(tab, { soundMode: "off" })
    await save(tab)
    await unmount()
    await answer(SET_THEME_SUCCESS, { ...DEFAULT_THEME, soundMode: "off" })
    expect(stored().soundMode).toBe("off")
  })
})

describe("the logo", () => {
  beforeEach(() => vi.stubGlobal("FileReader", FakeFileReader))
  const uploaded = "/media/backgrounds/logo-new.png"
  const readFile = () => vi.waitFor(() => expect(sent(UPLOAD_BACKGROUND)).toHaveLength(1))

  it("is in the draft at once and reaches the server only with the save", async () => {
    const tab = await open()
    await choose(tab, picture())
    expect(tab().draft.logo).toMatch(/^blob:/)
    expect(tab()).toMatchObject({ isDirty: true, logoName: "schule.png", logoError: undefined })
    expect(sent(UPLOAD_BACKGROUND)).toEqual([])

    await save(tab)
    await readFile()
    expect(sent(UPLOAD_BACKGROUND)).toEqual([{ slot: "logo", dataUrl: expect.stringMatching(/^data:image\/png;base64,/) }])
    expect(sent(SET_THEME)).toEqual([])
    // The design of the server at the moment it is sent, not at the click.
    const theirs = { ...DEFAULT_THEME, soundMode: "quiet" as const }
    await saveElsewhere(theirs)
    await reply(BACKGROUND_UPLOADED, { slot: "logo", path: uploaded })
    expect(sent(SET_THEME)).toEqual([{ ...theirs, logo: uploaded }])
    await answer(SET_THEME_SUCCESS, { ...theirs, logo: uploaded })
    expect(tab()).toMatchObject({ saveState: "saved", isDirty: false, logoName: "schule.png", draft: { logo: uploaded } })
  })

  it("does not upload twice when only the design was refused", async () => {
    const tab = await open()
    await choose(tab, picture())
    await save(tab)
    await readFile()
    await reply(BACKGROUND_UPLOADED, { slot: "logo", path: uploaded })
    await reply(THEME_ERROR, "errors:theme.saveFailed")
    expect(tab().saveState).toBe("retry")
    await save(tab)
    expect(sent(UPLOAD_BACKGROUND)).toHaveLength(1)
    expect(sent(SET_THEME)).toEqual(Array(2).fill({ ...DEFAULT_THEME, logo: uploaded }))
  })

  it("sends no design after a refused upload", async () => {
    const tab = await open()
    await choose(tab, picture())
    await save(tab)
    await readFile()
    await reply(THEME_ERROR, "errors:theme.invalidImage")
    expect(sent(SET_THEME)).toEqual([])
    expect(tab()).toMatchObject({ saveState: "retry", error: "errors:theme.invalidImage", isDirty: true })
  })

  it("sends no design when the upload never ends", async () => {
    const tab = await open()
    await choose(tab, picture())
    await save(tab)
    await readFile()
    await setConnected(false)
    expect(sent(SET_THEME)).toEqual([])
    expect(tab()).toMatchObject({ saveState: "retry", error: "errors:connection.interrupted" })
    expect(UPLOAD_TIMEOUT_MS).toBeGreaterThan(ACK_TIMEOUT_MS)
  })

  it.each([
    ["wider than 4096 pixels", picture(), { width: 5000, height: 10 }, "manager:design.tooManyPixels"],
    ["larger than 2 MB", picture("gross.png", Array(2_000_001).fill(0x89)), size, "manager:design.tooBig"],
    ["neither PNG, JPG nor WebP", picture("bild.png", [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]), size, "manager:design.unreadable"],
  ])("refuses a file that is %s and keeps the logo", async (_case, file, dimensions, message) => {
    size = dimensions
    const tab = await open(own)
    await choose(tab, file)
    expect(tab()).toMatchObject({ logoError: message, isDirty: false, draft: { logo: own.logo } })
  })

  it("refuses a file the browser cannot decode", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => { throw new DOMException("broken", "InvalidStateError") }))
    const tab = await open(own)
    await choose(tab, picture())
    expect(tab()).toMatchObject({ logoError: "manager:design.unreadable", draft: { logo: own.logo } })
  })

  it("names the type by the content, as the server checks it", async () => {
    const tab = await open()
    await choose(tab, picture("foto.png", [0xff, 0xd8, 0xff, 0xe0]))
    await save(tab)
    await readFile()
    expect(sent(UPLOAD_BACKGROUND)).toEqual([{ slot: "logo", dataUrl: expect.stringMatching(/^data:image\/jpeg;/) }])
  })

  it("keeps the last of two files, whichever is read first", async () => {
    const tab = await open()
    let release = () => {}
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ ...size, close: () => {} }))
      .mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve({ ...size, close: () => {} }) })))
    let first!: Promise<void>
    await act(async () => { first = tab().chooseLogo(picture("eins.png")) })
    expect(tab().readingLogo).toBe(true)
    await choose(tab, picture("zwei.png"))
    await act(async () => { release(); await first })
    expect(tab()).toMatchObject({ logoName: "zwei.png", readingLogo: false })
  })

  it("is gone from the draft after removing it", async () => {
    const tab = await open(own)
    await act(async () => tab().removeLogo())
    expect(tab()).toMatchObject({ isDirty: true, draft: { logo: null } })
    await save(tab)
    expect(sent(SET_THEME)).toEqual([{ ...own, logo: null }])
  })
})

describe("leaving", () => {
  it("is held back only while something is unsaved", async () => {
    const tab = await open()
    expect(mocks.shouldBlock(leaving)).toBe(false)
    await change(tab, { soundMode: "off" })
    expect(mocks.shouldBlock(leaving)).toBe(true)
    await save(tab)
    await answer(SET_THEME_SUCCESS, { ...DEFAULT_THEME, soundMode: "off" })
    expect(mocks.shouldBlock(leaving)).toBe(false)
  })

  it("drops the save that still waited for the logo", async () => {
    vi.stubGlobal("FileReader", FakeFileReader)
    const tab = await open()
    await choose(tab, picture())
    await save(tab)
    await vi.waitFor(() => expect(sent(UPLOAD_BACKGROUND)).toHaveLength(1))
    await unmount()
    await reply(BACKGROUND_UPLOADED, { slot: "logo", path: "/media/backgrounds/logo-new.png" })
    expect(sent(SET_THEME)).toEqual([])

    // The next visit starts from the design of the server and can save.
    const next = await mountHook(useConfigTheme)
    expect(next()).toMatchObject({ isDirty: false, draft: { logo: null } })
    await change(next, { soundMode: "off" })
    await save(next)
    expect(sent(SET_THEME)).toEqual([{ ...DEFAULT_THEME, soundMode: "off" }])
  })

  it("does not hold back a logout", async () => {
    const tab = await open()
    await change(tab, { soundMode: "off" })
    useManagerStore.setState({ token: null })
    expect(mocks.shouldBlock(leaving)).toBe(false)
  })
})
