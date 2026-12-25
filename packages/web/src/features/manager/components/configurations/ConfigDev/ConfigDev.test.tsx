import { EVENTS } from "@razzoozle/common/constants"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import Button from "@razzoozle/web/components/Button"
import type { ActionFooterCompact } from "@razzoozle/web/components/ui"
import {
  cleanup, click, emitted, find, fire, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import german from "@razzoozle/web/locales/de/errors.json"
import type { ComponentProps } from "react"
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
  await fire(EVENTS.MANAGER.SET_THEME_SUCCESS, withCss(".new {}"))
  expect(activeCss()).toBe(".new {}")
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:theme.toast.saved")

  await click(action("dev-reset-btn"))
  expect(emitted(EVENTS.MANAGER.SET_THEME)).toHaveLength(2)
  await click(action("confirm-reset"))
  expect(emitted(EVENTS.MANAGER.SET_THEME).at(-1)).toEqual(withCss(""))
  expect(activeCss()).toBe(".new {}")
  expect(editor().value).toBe(".new {}")
  await fire(EVENTS.MANAGER.SET_THEME_SUCCESS, withCss(""))
  expect(activeCss()).toBe("")
  expect(editor().value).toBe("")
  expect(toast.success).toHaveBeenLastCalledWith("manager:achievementsConfig.resetDone")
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
