import { EVENTS } from "@razzoozle/common/constants"
import { act, useState } from "react"
import { afterEach, expect, it, vi } from "vitest"

import { mountHook, reply, resetHarness, sent, setConnected, toast } from "./testHarness"
import { useOptimisticConfigToggle } from "./useOptimisticConfigToggle"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("./testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("./testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("./testHarness")).toast }))

afterEach(resetHarness)

const sideEffect = vi.fn()
const useTeamMode = () => {
  const [value, setValue] = useState(false)
  const toggle = useOptimisticConfigToggle({
    value,
    setValue,
    patchKey: "teamMode",
    toastMessage: () => "saved",
    sideEffect,
  })
  return { value, ...toggle }
}

it("reports success only after the config echo carries the new value", async () => {
  const toggle = await mountHook(useTeamMode)
  await act(async () => toggle().commit(true))
  expect(sent(EVENTS.MANAGER.SET_GAME_CONFIG)).toEqual([{ teamMode: true }])
  expect(toggle()).toMatchObject({ value: true, saving: true })

  await reply(EVENTS.MANAGER.CONFIG, { teamMode: false })
  expect(toast.success).not.toHaveBeenCalled()

  await reply(EVENTS.MANAGER.CONFIG, { teamMode: true })
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("saved")
  expect(toggle()).toMatchObject({ value: true, saving: false })
})

it.each([
  ["a server error", () => reply(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.saveFailed"), "errors:manager.saveFailed"],
  [
    "a server rejection after admin access is lost",
    () => reply(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.gameConfigAdminRequired"),
    "errors:manager.gameConfigAdminRequired",
  ],
  ["a disconnect", () => setConnected(false), "errors:connection.interrupted"],
])("puts the previous value back after %s", async (_name, fail, message) => {
  const toggle = await mountHook(useTeamMode)
  await act(async () => toggle().commit(true))
  await fail()

  expect(toggle()).toMatchObject({ value: false, saving: false })
  expect(sideEffect).toHaveBeenLastCalledWith(false)
  expect(toast.error).toHaveBeenCalledExactlyOnceWith(message)
  expect(toast.success).not.toHaveBeenCalled()
})

it("does not switch while offline", async () => {
  const toggle = await mountHook(useTeamMode)
  await setConnected(false)
  await act(async () => toggle().commit(true))
  expect(sent(EVENTS.MANAGER.SET_GAME_CONFIG)).toEqual([])
  expect(toggle()).toMatchObject({ value: false, saving: false })
})

it("fails only the toggle the server refused when two are switched at once", async () => {
  const useBoth = () => {
    const [locked, setLocked] = useState(false)
    const teamMode = useTeamMode()
    const joinLocked = useOptimisticConfigToggle({
      value: locked,
      setValue: setLocked,
      patchKey: "joinLocked",
      toastMessage: () => "locked",
    })
    return { teamMode, joinLocked: { value: locked, ...joinLocked } }
  }
  const toggles = await mountHook(useBoth)
  await act(async () => {
    toggles().teamMode.commit(true)
    toggles().joinLocked.commit(true)
  })
  expect(sent(EVENTS.MANAGER.SET_GAME_CONFIG)).toEqual([{ teamMode: true }])
  expect(toggles().joinLocked).toMatchObject({ value: true, saving: true })

  await reply(EVENTS.MANAGER.ERROR_MESSAGE, "errors:manager.saveFailed")
  expect(toggles().teamMode).toMatchObject({ value: false, saving: false })
  expect(toggles().joinLocked).toMatchObject({ value: true, saving: true })
  expect(sent(EVENTS.MANAGER.SET_GAME_CONFIG)).toHaveLength(2)

  await reply(EVENTS.MANAGER.CONFIG, { teamMode: false, joinLocked: true })
  expect(toggles().joinLocked).toMatchObject({ value: true, saving: false })
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("locked")
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:manager.saveFailed")
})
