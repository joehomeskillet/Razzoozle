import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  cleanup, hasText, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import commonDe from "@razzoozle/web/locales/de/common.json"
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
vi.mock("@razzoozle/web/lib/templatesApi", () => ({
  getTemplate: () => Promise.reject(new Error("HTTP 404")),
}))
vi.mock("@razzoozle/web/features/quizz/components/QuizzEditorShell", () => ({ default: () => null }))

afterEach(cleanup)

it("labels the way back from an unknown template", async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["common", "manager"],
    resources: { de: { common: commonDe, manager: managerDe } },
  })
  setupDom()
  useManagerStore.setState({ role: "admin" })
  const Page = (Route as unknown as { component: () => React.ReactElement }).component
  render(<I18nextProvider i18n={i18n}><Page /></I18nextProvider>)
  await act(async () => {})

  expect(hasText("HTTP 404")).toBe(true)
  expect(hasText(commonDe.back)).toBe(true)
  expect(hasText("common.back")).toBe(false)
})
