import { button, cleanup, click, findAll, hasText, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import common from "@razzoozle/web/locales/de/common.json"
import errors from "@razzoozle/web/locales/de/errors.json"
import { createInstance } from "i18next"
import { act } from "react"
import { I18nextProvider } from "react-i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import AnimatedErrorPage from "./AnimatedErrorPage"
import ErrorPage from "./ErrorPage"
import NotFound from "./NotFound"

const navigate = vi.fn()
let pathname = ""
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  useRouterState: ({ select }: { select: (state: { location: { pathname: string } }) => unknown }) =>
    select({ location: { pathname } }),
}))

const i18n = createInstance()
void i18n.init({ lng: "de", defaultNS: "common", initAsync: false, resources: { de: { common, errors } } })

beforeEach(() => {
  setupDom()
  vi.stubGlobal("__APP_VERSION__", "test")
  navigate.mockClear()
})

afterEach(cleanup)

it.each([<NotFound key="missing" />, <ErrorPage key="error" error={new Error("test")} />])(
  "not_found_on_console_stays ($key)", (view) => {
    pathname = "/manager/missing"
    render(<I18nextProvider i18n={i18n}>{view}</I18nextProvider>)
    click(button(common.entry.teachers))
    expect(navigate).toHaveBeenCalledWith({ to: "/manager" })
  },
)

it("keeps theme preview errors in the console", () => {
  pathname = "/theme-preview"
  render(<I18nextProvider i18n={i18n}><ErrorPage error={new Error("test")} /></I18nextProvider>)
  click(button(common.entry.teachers))
  expect(navigate).toHaveBeenCalledWith({ to: "/manager" })
})

it.each(["/manager", "/manager/"])("reloads a failed sign-in route at %s", (path) => {
  pathname = path
  render(<I18nextProvider i18n={i18n}><ErrorPage error={new Error("test")} /></I18nextProvider>)
  click(button(common.entry.teachers))
  expect(navigate).toHaveBeenCalledWith({ to: "/manager", reloadDocument: true })
})

it("keeps the public error actions visible while the phone notice loads", () => {
  pathname = "/missing"
  const html = renderToStaticMarkup(<I18nextProvider i18n={i18n}>
    <NotFound />
    <ErrorPage error={new Error("test")} />
  </I18nextProvider>)
  expect(html).toContain('role="status"')
  expect(html).toContain("PIN eingeben")
  expect(html).toContain('role="alert"')
  expect(html).toContain("Neu laden")
})

it("uses the fallback sentences while the notice loads without the common namespace", async () => {
  pathname = "/missing"
  const bare = createInstance()
  await bare.init({ lng: "de", fallbackLng: false, initAsync: false, resources: { de: { errors } } })
  const html = renderToStaticMarkup(<I18nextProvider i18n={bare}>
    <NotFound />
    <ErrorPage error={new Error("test")} />
  </I18nextProvider>)
  expect(html).toContain("Diese Seite gibt es nicht.")
  expect(html).toContain("PIN eingeben")
  expect(html).toContain("Hier ist etwas schiefgegangen.")
  expect(html).toContain("Neu laden")
  expect(html).not.toContain("phone.notices")
})

it("shows the loaded phone notice with its role, text and button", async () => {
  pathname = "/missing"
  vi.stubGlobal("getComputedStyle", () => ({ paddingLeft: "0", paddingRight: "0", width: "100", fontSize: "16" }))
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} })
  Object.assign(document, { fonts: { ready: Promise.resolve() } })
  const bare = createInstance()
  await bare.init({ lng: "de", fallbackLng: false, initAsync: false, resources: { de: { errors } } })
  render(<I18nextProvider i18n={bare}><NotFound /></I18nextProvider>)
  await act(async () => { await vi.dynamicImportSettled() })
  expect(findAll((props) => props["data-phone-board"] === true)).toHaveLength(1)
  expect(findAll((props) => props.role === "status")).toHaveLength(1)
  expect(hasText("Diese Seite gibt es")).toBe(true)
  expect(hasText("nicht.")).toBe(true)
  expect(hasText("Der Link ist alt oder falsch abgetippt.")).toBe(true)
  expect(hasText("common:phone")).toBe(false)
  click(button("PIN eingeben"))
  expect(navigate).toHaveBeenCalledWith({ to: "/" })
})

it.each(["notFound", "generic"] as const)("renders readable illustrations for %s errors", (variant) => {
  const html = renderToStaticMarkup(<I18nextProvider i18n={i18n}>
    <AnimatedErrorPage variant={variant} />
  </I18nextProvider>)
  expect(html).toContain("size-14 text-primary-readable")
})

it("keeps its picture free of letters that fade in and out", () => {
  const picture = /<div[^>]*aria-hidden="true">(.*?)<h1/s.exec(renderToStaticMarkup(<AnimatedErrorPage variant="notFound" />))![1]!
  expect(picture.replace(/<[^>]*>/g, "")).toBe("")
})
