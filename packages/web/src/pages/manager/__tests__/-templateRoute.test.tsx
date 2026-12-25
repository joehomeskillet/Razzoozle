import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  cleanup, findAll, hasText, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import commonDe from "@razzoozle/web/locales/de/common.json"
import errorsDe from "@razzoozle/web/locales/de/errors.json"
import managerDe from "@razzoozle/web/locales/de/manager.json"
import { createInstance } from "i18next"
import { act } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, expect, it, vi } from "vitest"
import { Route } from "../template.$templateId"

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({
    ...options,
    useParams: () => ({ templateId: "unknown" }),
  }),
  useNavigate: () => vi.fn(),
}))
const api = vi.hoisted(() => ({ errorKey: undefined as string | undefined }))
vi.mock("@razzoozle/web/lib/templatesApi", async (importOriginal) => {
  const real = await importOriginal<typeof import("@razzoozle/web/lib/templatesApi")>()
  return {
    ...real,
    getTemplate: () =>
      Promise.reject(
        new real.TemplateApiError("Failed to get template: Template not found", api.errorKey),
      ),
  }
})
vi.mock("@razzoozle/web/features/quizz/components/QuizzEditorShell", () => ({ default: () => null }))

afterEach(cleanup)

/** Elements whose whole content is this text. */
const countText = (text: string) => findAll((p) => p.children === text).length

const renderPage = async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["common", "errors", "manager"],
    resources: { de: { common: commonDe, errors: errorsDe, manager: managerDe } },
  })
  setupDom()
  useManagerStore.setState({ role: "admin" })
  const Page = (Route as unknown as { component: () => React.ReactElement }).component
  render(<I18nextProvider i18n={i18n}><Page /></I18nextProvider>)
  await act(async () => {})
}

it("shows a translated sentence once instead of the raw API text", async () => {
  api.errorKey = undefined
  await renderPage()

  expect(hasText("Failed to get template")).toBe(false)
  expect(countText(managerDe.templates.loadError)).toBe(1)
  expect(hasText(commonDe.back)).toBe(true)
  expect(hasText("common.back")).toBe(false)
})

it("shows the server's error key translated", async () => {
  api.errorKey = "errors:submission.notFound"
  await renderPage()

  expect(countText(errorsDe.submission.notFound)).toBe(1)
  expect(countText(managerDe.templates.loadError)).toBe(0)
})
