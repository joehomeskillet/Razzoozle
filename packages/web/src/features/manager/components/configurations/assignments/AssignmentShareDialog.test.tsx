import type { DialogPanelProps } from "@razzoozle/web/components/manager/DialogPanel"
import {
  button,
  cleanup,
  click,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import common from "@razzoozle/web/locales/de/common.json"
import manager from "@razzoozle/web/locales/de/manager.json"
import { createInstance } from "i18next"
import { act } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, expect, it, vi } from "vitest"
import examples from "../../../../../../../common/src/contracts/assignment-examples.json"
import AssignmentShareDialog from "./AssignmentShareDialog"

vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ children, footer, open }: DialogPanelProps) => open && <>{children}{footer}</>,
}))
const qr = vi.hoisted(() => ({ report: undefined as ((drawn: boolean) => void) | undefined }))
vi.mock("@razzoozle/web/components/QRCode", () => ({
  default: ({ onDraw }: { onDraw?: (drawn: boolean) => void }) => {
    qr.report = onDraw
    return null
  },
}))

afterEach(() => vi.unstubAllGlobals())

const german = async () => {
  const i18n = createInstance()
  await i18n.init({ lng: "de", ns: ["manager", "common"], resources: { de: { manager, common } } })
  return i18n
}

it("renders the full child URL and visibility notice from a summary alone", async () => {
  const origin = "https://quiz.example.test"
  vi.stubGlobal("window", { location: { origin } })
  const i18n = await german()
  const assignment = { ...examples.create.success[0].body, state: "open" as const, deadline: null }
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <AssignmentShareDialog assignment={assignment} open onOpenChange={vi.fn()} />
    </I18nextProvider>,
  )
  expect(html).toContain(`${origin}/quizz/bruchrechnen-1/assignment/${assignment.id}`)
  expect(html).toContain("Wer ihn hat, sieht die Namen der Lernenden.")
  expect(html).toContain(manager.assignments.noDeadline)
})

it("w0_dialog_implicit_size_and_print_are_unchanged: «Drucken» prints once", async () => {
  const i18n = await german()
  setupDom()
  const print = vi.fn()
  Object.assign(window, { location: { origin: "https://quiz.example.test" }, print })
  document.body.setAttribute = vi.fn()
  document.body.removeAttribute = vi.fn()
  render(
    <I18nextProvider i18n={i18n}>
      <AssignmentShareDialog assignment={{ ...examples.create.success[0].body, state: "open", deadline: null }} open onOpenChange={vi.fn()} />
    </I18nextProvider>,
  )
  act(() => qr.report!(true))
  click(button("Drucken"))
  expect(print).toHaveBeenCalledOnce()
  cleanup()
})

it.each([true, false])("n306: waits for the QR code before it prints (drawn: %s)", async (drawn) => {
  const i18n = await german()
  setupDom()
  const print = vi.fn()
  Object.assign(window, { location: { origin: "https://quiz.example.test" }, print })
  document.body.setAttribute = vi.fn()
  document.body.removeAttribute = vi.fn()
  render(
    <I18nextProvider i18n={i18n}>
      <AssignmentShareDialog assignment={{ ...examples.create.success[0].body, state: "open", deadline: null }} open onOpenChange={vi.fn()} />
    </I18nextProvider>,
  )
  click(button("Drucken"))
  expect(print).not.toHaveBeenCalled()
  act(() => qr.report!(drawn))
  click(button("Drucken"))
  expect(print).toHaveBeenCalledOnce()
  cleanup()
})
