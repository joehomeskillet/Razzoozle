import type { DialogPanelProps } from "@razzoozle/web/components/manager/DialogPanel"
import common from "@razzoozle/web/locales/de/common.json"
import manager from "@razzoozle/web/locales/de/manager.json"
import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, expect, it, vi } from "vitest"
import examples from "../../../../../../../common/src/contracts/assignment-examples.json"
import AssignmentShareDialog from "./AssignmentShareDialog"

vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ children, footer, open }: DialogPanelProps) => open && <>{children}{footer}</>,
}))

afterEach(() => vi.unstubAllGlobals())

it("renders the full child URL and visibility notice from a summary alone", async () => {
  const origin = "https://quiz.example.test"
  vi.stubGlobal("window", { location: { origin } })
  const i18n = createInstance()
  await i18n.init({ lng: "de", ns: ["manager", "common"], resources: { de: { manager, common } } })
  const assignment = { ...examples.create.success[0].body, state: "open" as const, deadline: null }
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <AssignmentShareDialog assignment={assignment} open onOpenChange={vi.fn()} />
    </I18nextProvider>,
  )
  expect(html).toContain(`${origin}/quizz/bruchrechnen-1/assignment/${assignment.id}`)
  expect(html).toContain("Wer ihn hat, sieht die Namen der Kinder.")
  expect(html).toContain(manager.assignments.noDeadline)
})
