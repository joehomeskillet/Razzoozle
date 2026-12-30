import { EVENTS } from "@razzoozle/common/constants"
import live from "@razzoozle/common/fixtures/theme-live-2026-12-30.json"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import Button from "@razzoozle/web/components/Button"
import type { ActionFooterCompact } from "@razzoozle/web/components/ui"
import {
  cleanup, click, emitted, find, fire, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { parseTheme } from "@razzoozle/web/features/theme/apply"
import { receiveTheme } from "@razzoozle/web/features/theme/receiveTheme"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import german from "@razzoozle/web/locales/de/errors.json"
import { act, type ComponentProps } from "react"
import { afterEach, expect, it, vi } from "vitest"
import ConfigDev from "./ConfigDev"
import { useSkeletonDrafts } from "../skeleton/useSkeletonDrafts"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock("react-hot-toast", () => ({ default: toast }))
vi.mock("react-i18next", async () => {
  const { i18nMock } = await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
  return { useTranslation: () => {
    const translation = i18nMock.useTranslation()
    const t: typeof translation.t = (key, options) => key === "errors:theme.saveFailed"
      ? german.theme.saveFailed
      : translation.t(key, options)
    return { ...translation, t }
  } }
})
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock)
vi.mock("@razzoozle/web/features/theme/apply", async (original) => {
  const actual = await original<typeof import("@razzoozle/web/features/theme/apply")>()
  return { ...actual, applyTheme: vi.fn(), parseTheme: vi.fn(actual.parseTheme) }
})
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({ useConfig: () => ({}) }))
vi.mock("@razzoozle/web/components/ui", async (importOriginal) => ({
  ...await importOriginal<typeof import("@razzoozle/web/components/ui")>(),
  ActionFooterCompact: ({ actions }: ComponentProps<typeof ActionFooterCompact>) => actions.map((action) => (
    <Button key={action.key} data-testid={action.testId} disabled={action.disabled} onClick={action.onClick} />
  )),
}))
vi.mock("../ConfigSkeleton", () => ({
  default: function SkeletonActions() {
    const { save, reset, savingKind, resetting } = useSkeletonDrafts()
    return (
      <>
        <Button data-testid="skeleton-save" onClick={() => save("css")} disabled={savingKind !== null} />
        <Button data-testid="skeleton-reset" onClick={reset} disabled={resetting} />
      </>
    )
  },
  resetTriggerFromClick: () => null,
  restoreResetFocus: () => undefined,
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({ open, onConfirm }: { open: boolean; onConfirm: () => void }) =>
    open ? <Button data-testid="confirm-reset" onClick={onConfirm} /> : null,
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  useThemeStore.setState(useThemeStore.getInitialState())
})

/** The server confirms with the design it has saved, which is parsed before it counts. */
const confirm = async (theme: unknown) => {
  await fire(EVENTS.MANAGER.SET_THEME_SUCCESS, theme)
  await act(async () => vi.dynamicImportSettled())
}

it("updates animated CSS only after the server confirms a save or reset", async () => {
  const withCss = (animatedCss: string) => ({
    ...DEFAULT_THEME,
    backgrounds: { ...DEFAULT_THEME.backgrounds, animatedCss },
  })
  useThemeStore.getState().setTheme(withCss(".old {}"))
  setupDom()
  await render(<ConfigDev />)

  const editor = () => find((props) => props.id === "anim-bg-css")
  const action = (id: string) => find((props) => props["data-testid"] === id)
  const activeCss = () => useThemeStore.getState().theme.backgrounds.animatedCss
  await perform(() => editor().onChange({ target: { value: ".new {}" } }))
  await click(action("dev-save-btn"))
  expect(emitted(EVENTS.MANAGER.SET_THEME)).toEqual([withCss(".new {}")])
  expect(activeCss()).toBe(".old {}")
  expect(toast.success).not.toHaveBeenCalled()

  await fire(EVENTS.MANAGER.THEME_ERROR, "errors:theme.saveFailed")
  expect(toast.error).toHaveBeenCalledExactlyOnceWith(german.theme.saveFailed)
  expect(activeCss()).toBe(".old {}")
  expect(editor().value).toBe(".new {}")
  await click(action("dev-save-btn"))
  await confirm(withCss(".new {}"))
  expect(activeCss()).toBe(".new {}")
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:theme.toast.saved")

  await click(action("dev-reset-btn"))
  expect(emitted(EVENTS.MANAGER.SET_THEME)).toHaveLength(2)
  await click(action("confirm-reset"))
  expect(emitted(EVENTS.MANAGER.SET_THEME).at(-1)).toEqual(withCss(""))
  expect(activeCss()).toBe(".new {}")
  expect(editor().value).toBe(".new {}")
  await confirm(withCss(""))
  expect(activeCss()).toBe("")
  expect(editor().value).toBe("")
  expect(toast.success).toHaveBeenLastCalledWith("manager:achievementsConfig.resetDone")
})

it("waits for a design that is still being read", async () => {
  setupDom()
  await render(<ConfigDev />)
  await perform(() => find((props) => props.id === "anim-bg-css").onChange({ target: { value: ".new {}" } }))
  const parse = vi.mocked(parseTheme).getMockImplementation()!
  let release = () => {}
  vi.mocked(parseTheme).mockImplementationOnce(async (value) => {
    await new Promise<void>((resolve) => { release = resolve })
    return parse(value)
  })
  // The answer to a save of the Design page lets this request go.
  let taken!: Promise<unknown>
  await act(async () => { taken = receiveTheme({ ...DEFAULT_THEME, logo: "/theme/school.svg" }) })
  await click(find((props) => props["data-testid"] === "dev-save-btn"))
  await act(async () => {})
  expect(emitted(EVENTS.MANAGER.SET_THEME)).toEqual([])
  await act(async () => { release(); await taken })
  expect(emitted(EVENTS.MANAGER.SET_THEME)).toEqual([
    expect.objectContaining({ logo: "/theme/school.svg", backgrounds: { ...DEFAULT_THEME.backgrounds, animatedCss: ".new {}" } }),
  ])
})

it("replaces the old bundled colours in the confirmation", async () => {
  setupDom()
  await render(<ConfigDev />)
  await perform(() => find((props) => props.id === "anim-bg-css").onChange({ target: { value: ".new {}" } }))
  await click(find((props) => props["data-testid"] === "dev-save-btn"))
  await confirm({ ...live, backgrounds: { ...live.backgrounds, animatedCss: ".new {}" } })
  const { theme } = useThemeStore.getState()
  expect(theme.colorPrimary).toBe(DEFAULT_THEME.colorPrimary)
  expect(theme.backgrounds.animatedCss).toBe(".new {}")
})

it.each(["save", "reset"])("only reports the skeleton %s failure while its own request is pending", async (action) => {
  setupDom()
  await render(<ConfigDev />)
  await fire(EVENTS.MANAGER.THEME_ERROR, "errors:theme.saveFailed")
  expect(toast.error).not.toHaveBeenCalled()

  const button = () => find((props) => props["data-testid"] === `skeleton-${action}`)
  await click(button())
  expect(button().disabled).toBe(true)
  await fire(EVENTS.MANAGER.THEME_ERROR, "errors:theme.saveFailed")
  expect(button().disabled).toBe(false)
  expect(toast.error).toHaveBeenCalledExactlyOnceWith(german.theme.saveFailed)
})
