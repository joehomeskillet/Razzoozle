import { EVENTS } from "@razzoozle/common/constants"
import i18n, { loadRouteTranslations } from "@razzoozle/web/i18n"
import { renderToStaticMarkup } from "react-dom/server"
import toast from "react-hot-toast"
import { beforeEach, expect, it, vi } from "vitest"
import ConfigResults from "./ConfigResults"
import { useLabelManager } from "./labels/useLabelManager"

const listeners = vi.hoisted(
  () => new Map<string, (payload: unknown) => void>(),
)

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: vi.fn() }, isConnected: false }),
  useEvent: (event: string, callback: (payload: unknown) => void) => {
    listeners.set(event, callback)
  },
}))

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  ...(await import("./testHarness")).router,
}))

vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ results: [] }),
}))

vi.mock("@razzoozle/web/features/manager/contexts/select-console-tab", () => ({
  useSelectConsoleTab: () => vi.fn(),
}))

vi.mock("react-hot-toast", () => ({
  default: { error: vi.fn() },
}))

const LabelManager = () => {
  useLabelManager()
  return null
}

beforeEach(async () => {
  listeners.clear()
  vi.clearAllMocks()
  await i18n.changeLanguage("en")
  await loadRouteTranslations("/manager/config/results")
})

it("shows the specific ownership error from label assignment", () => {
  renderToStaticMarkup(<LabelManager />)
  listeners.get(EVENTS.LABEL.ERROR)?.({ message: "errors:label.entityNotOwned" })
  expect(toast.error).toHaveBeenCalledWith("You don’t have permission to edit this entity.")
})

it("translates bulk deletion errors and ignores other manager errors", () => {
  renderToStaticMarkup(<ConfigResults />)
  const onError = listeners.get(EVENTS.MANAGER.ERROR_MESSAGE)
  onError?.("errors:manager.invalidPassword")
  expect(toast.error).not.toHaveBeenCalled()
  onError?.("errors:results.bulkFailed")
  expect(toast.error).toHaveBeenCalledWith("Bulk deletion failed.")
})

it.each(["de", "en", "es", "fr", "it", "zh"])(
  "loads the server's invalid game payload message in %s",
  async (language) => {
    await i18n.changeLanguage(language)
    const copy = i18n.getResource(language, "join", "game.invalidPayload")
    expect(copy).toEqual(expect.any(String))
    expect(i18n.t("errors:game.invalidPayload", { fallbackLng: false })).toBe(copy)
  },
)
