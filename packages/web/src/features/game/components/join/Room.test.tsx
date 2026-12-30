import { EVENTS } from "@razzoozle/common/constants"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { handleSwUpdateActivated, initSwAutoReload } from "@razzoozle/web/features/game/utils/swAutoReload"
import { Route } from "@razzoozle/web/pages/(auth)/index"
import {
  button, cleanup, click, emit, find, findAll, fire, hasText, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { createInstance } from "i18next"
import { act } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import common from "@razzoozle/web/locales/de/common.json"
import game from "@razzoozle/web/locales/de/game.json"
import join from "@razzoozle/web/locales/de/join.json"

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => vi.fn(),
  useSearch: () => ({ pin: "123456" }),
}))
vi.mock("@razzoozle/web/i18n", () => ({ prefetchGameTranslations: vi.fn() }))
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => ({
  ...(await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock,
}))
vi.mock("@razzoozle/web/components/landscapeFit", () => ({
  useLandscapeFit: () => {},
  useLandscapeHeight: () => 0,
}))
vi.mock("@razzoozle/web/features/game/phone/FitText", () => ({
  FitText: ({ text }: { text: string }) => <span>{text}</span>,
}))

const i18n = createInstance()
void i18n.init({ lng: "de", initAsync: false, defaultNS: "common", resources: { de: { common, game, join } } })
const PlayerAuthPage = Route.options.component!
const room = { gameId: "room", inviteCode: "123456" }
const nameFields = () => findAll((p) => p["data-testid"] === "username-input")
const answer = async (payload: unknown) => {
  fire(EVENTS.GAME.SUCCESS_ROOM, payload)
  await act(vi.dynamicImportSettled)
}

beforeEach(() => {
  setupDom()
  vi.stubGlobal("document", Object.assign(document, { getElementById: () => null }))
  render(<I18nextProvider i18n={i18n}><PlayerAuthPage /></I18nextProvider>)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  usePlayerStore.getState().reset()
})

it("defers a worker update through PIN and name entry until the join is abandoned", async () => {
  fire(EVENTS.GAME.ERROR_MESSAGE, "errors:game.notFound", { inviteCode: "123456" })
  const reload = vi.fn()
  const serviceWorker = { controller: {}, addEventListener: vi.fn() }
  vi.stubGlobal("navigator", { serviceWorker })
  Object.assign(window, { location: { reload } })
  Object.assign(document, { querySelector: () => null })
  initSwAutoReload({ state: { location: { pathname: "/" } }, subscribe: () => () => {} })
  const digit = () => find((p) => p["data-testid"] === "pin-input-digit-0")
  act(() => digit().onChange({ target: { value: "7" } }))
  expect(find((p) => p["data-testid"] === "pin-input-digit-1").value).toBe("")
  serviceWorker.controller = {}
  handleSwUpdateActivated()
  expect(reload).not.toHaveBeenCalled()
  act(() => digit().onChange({ target: { value: "123456" } }))
  await answer(room)
  const name = find((p) => p["data-testid"] === "username-input")
  act(() => name.onChange({ target: { value: "Lena" } }))
  serviceWorker.controller = {}
  handleSwUpdateActivated()
  expect(reload).not.toHaveBeenCalled()
  render(null)
  expect(reload).toHaveBeenCalledOnce()
})

it("offers a retry after eight seconds and resends the same PIN once", async () => {
  render(null)
  vi.useFakeTimers()
  emit.mockClear()
  render(<I18nextProvider i18n={i18n}><PlayerAuthPage /></I18nextProvider>)
  expect(emit).toHaveBeenCalledExactlyOnceWith(EVENTS.PLAYER.JOIN, "123456")
  perform(() => { vi.advanceTimersByTime(7999) })
  expect(hasText("Nochmals versuchen")).toBe(false)
  perform(() => { vi.advanceTimersByTime(1) })
  expect(hasText(join.joinTimeout)).toBe(true)
  const retry = button("Nochmals versuchen")
  perform(() => {
    retry.onClick()
    retry.onClick()
  })
  expect(emit.mock.calls).toEqual(Array(2).fill([EVENTS.PLAYER.JOIN, "123456"]))
  expect(hasText("Nochmals versuchen")).toBe(false)
  await answer(room)
  expect(nameFields()).toHaveLength(1)
})

it("blocked_room_is_told_before_the_name", async () => {
  expect(emit).toHaveBeenCalledExactlyOnceWith(EVENTS.PLAYER.JOIN, "123456")
  fire(EVENTS.GAME.SUCCESS_ROOM, { ...room, joinBlocked: "full" })
  expect(nameFields()).toHaveLength(0)
  await act(vi.dynamicImportSettled)
  expect(hasText("Das Spiel ist")).toBe(true)
  click(button("Nochmals versuchen"))
  click(button("Nochmals versuchen"))
  expect(emit.mock.calls).toEqual(Array(2).fill([EVENTS.PLAYER.JOIN, "123456"]))

  await answer({ ...room, joinBlocked: "locked" })
  expect(nameFields()).toHaveLength(0)
  expect(hasText("Der Warteraum ist")).toBe(true)
  click(button("Nochmals versuchen"))
  await answer(room)
  expect(nameFields()).toHaveLength(1)
  expect(usePlayerStore.getState().pendingRoom).not.toHaveProperty("joinBlocked")
})

it.each([
  ["errors:game.gameFull", "Das Spiel ist"],
  ["errors:game.locked", "Der Warteraum ist"],
] as const)("shows the same notice when login gets %s", async (message, heading) => {
  await answer(room)
  const name = find((p) => p["data-testid"] === "username-input")
  act(() => name.onChange({ target: { value: "Lena" } }))
  click(button("Mitspielen"))
  expect(emit).toHaveBeenLastCalledWith(EVENTS.PLAYER.LOGIN, expect.objectContaining({ gameId: room.gameId }))
  fire(EVENTS.GAME.ERROR_MESSAGE, message)
  await act(vi.dynamicImportSettled)
  expect(nameFields()).toHaveLength(0)
  expect(hasText(heading)).toBe(true)
  click(button("Andere PIN"))
  const field = find((p) => p["data-testid"] === "pin-input-digit-0")
  expect(field.value).toBe("")
  expect(emit).toHaveBeenCalledTimes(2)
  act(() => field.onChange({ target: { value: "654321" } }))
  expect(emit).toHaveBeenLastCalledWith(EVENTS.PLAYER.JOIN, "654321")
})

it.each(["room", { ...room, joinBlocked: "unsupported" }])("accepts a legacy room reply (%j)", async (payload) => {
  await answer(payload)
  expect(nameFields()).toHaveLength(1)
  expect(usePlayerStore.getState().pendingRoom?.joinBlocked).toBeUndefined()
})
