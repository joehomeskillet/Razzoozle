// The Design page with its real state, on the DOM shim of the manager tabs. Only the
// socket, the router, the animation library and the dialogs are stand-ins.
import { EVENTS } from "@razzoozle/common/constants"
import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import type * as React from "react"
import { act } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { io, mount, reply, resetHarness, sent } from "../testHarness"
import ConfigTheme from "./ConfigTheme"
import { MAIN_TONES } from "./mainColor"

const router = vi.hoisted(() => ({ blocked: false, reset: vi.fn(), proceed: vi.fn() }))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("@razzoozle/web/features/theme/apply", async (original) => ({
  ...(await original<typeof import("@razzoozle/web/features/theme/apply")>()),
  applyTheme: vi.fn(),
}))
vi.mock("@tanstack/react-router", () => ({
  useBlocker: () => router.blocked
    ? { status: "blocked", reset: router.reset, proceed: router.proceed }
    : { status: "idle" },
}))
vi.mock("react-dom", async (original) => ({
  ...(await original<typeof import("react-dom")>()),
  createPortal: (children: React.ReactNode) => children,
}))
vi.mock("@razzoozle/web/features/manager/contexts/action-footer-host-context", () => ({
  useActionFooterHostOptional: () => ({ target: {}, register: () => () => undefined }),
}))
vi.mock("motion/react", async (original) => ({
  ...(await original<typeof import("motion/react")>()),
  MotionConfig: ({ children }: React.PropsWithChildren) => children,
  motion: { div: ({ initial, variants: _v, animate: _a, transition: _t, ...props }: Record<string, unknown>) =>
    <div {...props} data-initial={String(initial)} /> },
}))
// The two screens live in frames that do not load here: what matters is what they are given.
vi.mock("./DesignPreview", () => ({
  DesignPreview: ({ draft, playKey }: { draft: Theme, playKey: number }) => (
    <div data-testid="design-preview" data-motion={draft.motionMode} data-logo={draft.logo ?? ""} data-play={String(playKey)} />
  ),
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({ open, title, description, confirmLabel, onConfirm, onOpenChange }: {
    open: boolean
    title: string
    description: React.ReactNode
    confirmLabel: string
    onConfirm: () => void
    onOpenChange: (open: boolean) => void
  }) => open && (
    <div role="alertdialog" aria-label={title}>
      <p>{description}</p>
      <button type="button" aria-label="cancel" onClick={() => onOpenChange(false)} />
      <button type="button" aria-label={confirmLabel} onClick={() => { onOpenChange(false); onConfirm() }} />
    </div>
  ),
}))

const { SET_THEME, SET_THEME_SUCCESS, THEME_ERROR } = EVENTS.MANAGER

type Props = Record<string, unknown> & { onClick?: (event: object) => void, onChange?: (event: object) => void }
let page: DomElement
const nodes = (node: DomElement = page): DomElement[] => [node, ...node.children.flatMap((child) =>
  child && typeof child === "object" && "tagName" in child ? nodes(child as DomElement) : [])]
const propsOf = (node: DomElement) =>
  Reflect.get(node, Object.keys(node).find((key) => key.startsWith("__reactProps$"))!) as Props
const all = (attribute: string, value?: string) =>
  nodes().filter((node) => value === undefined ? node.hasAttribute(attribute) : node.getAttribute(attribute) === value)
const one = (attribute: string, value: string) => {
  const [first] = all(attribute, value)
  if (!first) throw new Error(`Nothing has ${attribute}="${value}"`)
  return first
}
const text = (node: DomElement = page): string => [
  (node as { textContent?: string }).textContent ?? "",
  ...node.children.map((child) => typeof child === "object" && child && "tagName" in child
    ? text(child as DomElement)
    : (child as { nodeValue?: string }).nodeValue ?? ""),
].join(" ")
const click = (node: DomElement) => act(async () => propsOf(node).onClick?.({ currentTarget: null, preventDefault: () => {} }))
const footer = (key: "reset" | "save") => one("data-testid", `design-${key}-btn`)
const pick = (group: string, value: string) => act(async () => {
  const radio = nodes(one("data-testid", group)).find((node) => node.tagName === "INPUT" && propsOf(node).value === value)!
  propsOf(radio).onChange!({ target: { value }, currentTarget: { value } })
})
const checked = (group: string) => nodes(one("data-testid", group))
  .filter((node) => node.tagName === "INPUT" && propsOf(node).checked).map((node) => propsOf(node).value)
const stored = () => useThemeStore.getState().theme
const open = async (theme: Theme = DEFAULT_THEME) => {
  useThemeStore.setState({ theme })
  page = await mount(<ConfigTheme />)
}
const custom: Theme = { ...DEFAULT_THEME, teamColors: { ...DEFAULT_THEME.teamColors, red: DEFAULT_THEME.colorSecondary } }

const tones: { frequency: { value: number }, volume: number }[] = []
const startAudio = vi.fn()

beforeEach(() => {
  useManagerStore.setState({ token: "session" })
  router.blocked = false
  tones.length = 0
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn())
  vi.stubGlobal("AudioContext", class {
    currentTime = 0
    destination = {}
    constructor() { startAudio() }
    close = async () => {}
    resume = async () => {}
    createOscillator = () => {
      const tone = { frequency: { value: 0 }, volume: 0 }
      tones.push(tone)
      return { ...tone, frequency: tone.frequency, connect: (next: unknown) => next, start: () => {}, stop: () => {} }
    }
    createGain = () => ({
      gain: {
        setValueAtTime: (value: number) => { tones.at(-1)!.volume = value },
        exponentialRampToValueAtTime: () => {},
      },
      connect: (next: unknown) => next,
    })
  })
})
afterEach(async () => {
  await resetHarness()
  useThemeStore.setState(useThemeStore.getInitialState(), true)
})

it("offers five settings and no templates, with reset and save in the bar as before", async () => {
  await open()
  const titles = nodes().filter(({ tagName }) => tagName === "H2").map((node) => text(node).trim())
  expect(titles).toEqual(["logo", "color", "sound", "motion", "characters"].map((key) => `manager:design.${key}`))
  expect(text()).not.toContain("manager:theme.templates")
  expect(io.emit).not.toHaveBeenCalled()
  expect(all("role", "switch")).toEqual([])

  expect(all("data-action-key").map((node) => node.getAttribute("data-action-key"))).toEqual(["design-reset", "design-save"])
  expect(footer("reset").getAttribute("aria-label")).toBe("manager:design.reset")
  expect(text()).toContain("manager:design.scope")
})

it("names the lock of the save button and every state of saving", async () => {
  await open()
  const label = () => footer("save").getAttribute("aria-label")
  const locked = () => footer("save").getAttribute("aria-disabled") === "true"
  expect([label(), locked()]).toEqual(["manager:design.save", true])
  expect(text(footer("save"))).toContain("manager:reasons.noChanges")

  await pick("design-sound", "quiet")
  expect([label(), locked()]).toEqual(["manager:design.save", false])

  await click(footer("save"))
  expect([label(), locked()]).toEqual(["manager:design.saving", true])
  expect(text(footer("save"))).toContain("manager:reasons.busy")
  expect(propsOf(one("data-testid", "design-settings")).disabled).toBe(true)
  expect(footer("reset").getAttribute("aria-disabled")).toBe("true")

  await reply(SET_THEME_SUCCESS, { ...DEFAULT_THEME, soundMode: "quiet" })
  await act(async () => vi.dynamicImportSettled())
  expect([label(), locked()]).toEqual(["manager:design.saved", true])
  expect(propsOf(one("data-testid", "design-settings")).disabled).toBe(false)
})

it("shows why the characters are off for a custom name until a mode is chosen", async () => {
  await open({ ...DEFAULT_THEME, appTitle: "Schule Seeblick" })
  expect(checked("design-characters")).toEqual(["off"])
  expect(text()).toContain("manager:design.charactersWithLogo")

  await pick("design-characters", "full")
  expect(checked("design-characters")).toEqual(["full"])
  expect(text()).not.toContain("manager:design.charactersWithLogo")
})

it("keeps the draft after an error and offers to save again", async () => {
  await open()
  await pick("design-motion", "off")
  await click(footer("save"))
  await reply(THEME_ERROR, "errors:theme.imageTooManyPixels")
  const alert = one("role", "alert")
  expect(text(alert)).toContain("manager:design.failed")
  expect(text(alert)).toContain("errors:theme.imageTooManyPixels")
  expect(checked("design-motion")).toEqual(["off"])
  expect(footer("save").getAttribute("aria-label")).toBe("manager:design.retry")

  await click(footer("save"))
  expect(all("role", "alert")).toEqual([])
  expect(sent(SET_THEME)).toEqual(Array(2).fill({ ...DEFAULT_THEME, motionMode: "off" }))
})

it("previews without the network and without a tone when the sound is off", async () => {
  await open()
  await pick("design-sound", "off")
  await click(one("data-testid", "design-test"))
  expect(startAudio).not.toHaveBeenCalled()
  expect(text()).toContain("manager:design.status")

  await pick("design-sound", "quiet")
  await pick("design-sound", "normal")
  expect(tones).toHaveLength(2)
  expect(tones[0]!.volume).toBeCloseTo(tones[1]!.volume * 0.3)
  expect(fetch).not.toHaveBeenCalled()
  expect(io.emit).not.toHaveBeenCalled()
  expect(stored()).toEqual(DEFAULT_THEME)
})

it("plays the movement of the chosen mode, not that of the saved one", async () => {
  await open()
  const preview = () => one("data-testid", "design-preview")
  const given = () => [preview().getAttribute("data-motion"), preview().getAttribute("data-play")]
  expect(given()).toEqual(["normal", "0"])
  await pick("design-motion", "calm")
  expect(given()).toEqual(["calm", "1"])
  await pick("design-motion", "off")
  expect(given()).toEqual(["off", "2"])
  // The choice of a movement is silent.
  expect(startAudio).not.toHaveBeenCalled()
})

it("keeps the draft when the question about the original is cancelled", async () => {
  await open(custom)
  await pick("design-sound", "quiet")
  await click(footer("reset"))
  const dialog = one("role", "alertdialog")
  expect(dialog.getAttribute("aria-label")).toBe("manager:design.resetTitle")
  expect(text(dialog)).toContain("manager:design.resetText")
  expect(text(dialog)).toContain("manager:design.resetLegacy")
  await click(one("aria-label", "cancel"))
  expect(all("role", "alertdialog")).toEqual([])
  expect(checked("design-sound")).toEqual(["quiet"])
  expect(text()).toContain("manager:design.legacy")

  await click(footer("reset"))
  await click(one("aria-label", "manager:design.resetConfirm"))
  expect(checked("design-sound")).toEqual(["normal"])
  expect(text()).not.toContain("manager:design.legacy")
  expect(sent(SET_THEME)).toEqual([])
  await click(footer("save"))
  expect(sent(SET_THEME)).toEqual([{ ...DEFAULT_THEME, resetCharacterMode: true }])
})

it("names no older changes in the question when there are none", async () => {
  await open()
  await click(footer("reset"))
  expect(text(one("role", "alertdialog"))).not.toContain("manager:design.resetLegacy")
  expect(text()).not.toContain("manager:design.legacy")
})

it("keeps the draft when leaving is cancelled", async () => {
  router.blocked = true
  await open()
  await pick("design-sound", "quiet")
  expect(one("role", "alertdialog").getAttribute("aria-label")).toBe("manager:editor.leaveTitle")
  await click(one("aria-label", "cancel"))
  expect(router.reset).toHaveBeenCalledOnce()
  expect(router.proceed).not.toHaveBeenCalled()
  expect(checked("design-sound")).toEqual(["quiet"])
})

it("offers the six tones by name and marks the chosen one", async () => {
  await open()
  expect(checked("design-color")).toEqual([DEFAULT_THEME.colorPrimary])
  const [, lake] = MAIN_TONES
  await pick("design-color", lake.hex)
  expect(checked("design-color")).toEqual([lake.hex])
  expect(text(one("data-testid", "design-color-name"))).toContain("manager:design.tones.lake")
  for (const { id } of MAIN_TONES) expect(text(one("data-testid", "design-color"))).toContain(`manager:design.tones.${id}`)
})

it("says that a light colour of one's own gets darker", async () => {
  await open()
  const input = () => nodes().find((node) => node.tagName === "INPUT" && propsOf(node).type === "color")!
  await act(async () => propsOf(input()).onChange!({ target: { value: DEFAULT_THEME.accentColor } }))
  expect(checked("design-color")).toEqual([])
  expect(text(one("data-testid", "design-color-name"))).toContain("manager:design.customColor")
  expect(text()).toContain("manager:design.darkened")
  expect(propsOf(input()).value).toBe(DEFAULT_THEME.accentColor)
})

it("removes a logo and says what stands there instead", async () => {
  await open({ ...DEFAULT_THEME, logo: "/theme/school.svg" })
  expect(all("data-logo", "/theme/school.svg")).toHaveLength(1)
  expect(text()).toContain("manager:design.logoChange")
  const focus = vi.fn()
  Object.assign(one("data-testid", "design-logo-choose"), { focus })
  await click(one("data-testid", "design-logo-remove"))
  // The button that had the focus is gone.
  expect(focus).toHaveBeenCalledOnce()
  expect(all("data-logo", "/theme/school.svg")).toEqual([])
  expect(text()).toContain("manager:design.logoEmpty")
  expect(text()).toContain("manager:design.logoChoose")
  expect(all("data-testid", "design-logo-remove")).toEqual([])
})
