import { EVENTS } from "@razzoozle/common/constants"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { act } from "react"
import { afterEach, expect, it, vi } from "vitest"

import { mountHook, reply, resetHarness, sent } from "../testHarness"
import { useSkeletonDrafts } from "./useSkeletonDrafts"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))

afterEach(async () => {
  await resetHarness()
  useThemeStore.setState(useThemeStore.getInitialState())
})

const enable = (customCssEnabled: boolean, customJsEnabled: boolean) =>
  act(async () => useThemeStore.getState().setTheme({ ...DEFAULT_THEME, customCssEnabled, customJsEnabled }))

const serve = (files: Record<string, string>) => {
  const load = vi.fn(async (path: string) => new Response(files[path]))
  vi.stubGlobal("fetch", load)
  return load
}

it("keeps unsaved CSS when saving a script switches scripts on", async () => {
  const load = serve({ "/theme/skeleton.css": ".old {}", "/theme/skeleton.js": "run()" })
  await enable(true, false)
  const drafts = await mountHook(useSkeletonDrafts)
  expect(drafts().cssDraft).toBe(".old {}")

  await act(async () => {
    drafts().setCssDraft(".new {}")
    drafts().setJsDraft("run()")
  })
  await act(async () => drafts().save("js"))
  expect(sent(EVENTS.MANAGER.SET_SKELETON_ASSET)).toEqual([{ kind: "js", content: "run()" }])
  await enable(true, true)
  await reply(EVENTS.MANAGER.SET_SKELETON_ASSET_SUCCESS, { kind: "js" })

  expect(drafts().cssDraft).toBe(".new {}")
  expect(drafts().jsDraft).toBe("run()")
  expect(load.mock.calls.filter(([path]) => path === "/theme/skeleton.css")).toHaveLength(1)
})

it("keeps text typed before the stored file arrives", async () => {
  let arrive = (_response: Response) => {}
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => { arrive = resolve }))
  await enable(true, false)
  const drafts = await mountHook(useSkeletonDrafts)

  await act(async () => drafts().setCssDraft(".typed {}"))
  await act(async () => arrive(new Response(".old {}")))
  expect(drafts().cssDraft).toBe(".typed {}")
})

it("loads a file again that is switched on after a reset", async () => {
  serve({ "/theme/skeleton.css": ".imported {}" })
  await enable(true, false)
  const drafts = await mountHook(useSkeletonDrafts)
  await act(async () => drafts().setCssDraft(".typed {}"))
  await enable(false, false)
  await reply(EVENTS.MANAGER.RESET_SKELETON_SUCCESS)
  expect(drafts().cssDraft).toBe("")

  await enable(true, false)
  expect(drafts().cssDraft).toBe(".imported {}")
})
