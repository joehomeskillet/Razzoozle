import { assignmentReportValidator, type AssignmentReport } from "@razzoozle/common/validators/assignment"
import manager from "@razzoozle/web/locales/de/manager.json"
import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { beforeAll, expect, it, vi } from "vitest"
import examples from "../../../../../../../common/src/contracts/assignment-examples.json"
import AssignmentDetail from "./AssignmentDetail"

vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ klassenEnabled: false }),
}))
vi.mock("@razzoozle/web/features/manager/contexts/select-console-tab", () => ({
  useSelectConsoleTab: () => vi.fn(),
}))

const i18n = createInstance()
beforeAll(async () => {
  await i18n.init({ lng: "de", resources: { de: { manager } } })
})
const report = assignmentReportValidator.parse(examples.results.success[0].body)
const [mia] = report.students
const [first] = mia.attempts
const render = (data: AssignmentReport) => renderToStaticMarkup(
  <I18nextProvider i18n={i18n}>
    <AssignmentDetail report={data} pending={false} onUnlock={vi.fn()} />
  </I18nextProvider>,
)

it("puts children without submissions first and counts verdicts only from the later best attempt", () => {
  const later = { ...first, number: 2, score: 650, answers: [{ questionIndex: 0, correct: true, points: 650 }] }
  const earlier = { ...first, score: 650, answers: [{ questionIndex: 0, correct: false, points: 650 }, first.answers[1]] }
  const html = render({
    ...report,
    students: [
      { ...mia, attempts: [later, earlier], attemptsUsed: 2 },
      { ...mia, studentId: 8, displayName: "Zoe", state: "started", attempts: [], attemptsUsed: 0 },
      { ...mia, studentId: 9, displayName: "Urs", state: "not_started", attempts: [], attemptsUsed: 0 },
      { ...mia, studentId: 10, displayName: "Ben", inClass: false, attempts: [earlier] },
    ],
  })
  for (const name of ["Zoe", "Urs"]) {
    expect(html).toContain(name)
    expect(html.indexOf(name)).toBeLessThan(html.indexOf("Mia Keller"))
  }
  expect(html).toContain("1 von 2 richtig")
  expect(html).toContain("1 beantwortet")
  expect(html).toContain("65 %")
  expect(html).toContain("nicht mehr in der Klasse")
})

it("shows submitted without a percentage for an unscored snapshot", () => {
  const outcome = { ...first, maxScore: 0, score: 0, answers: [first.answers[1]] }
  const html = render({
    ...report, questions: [report.questions[1]], students: [{ ...mia, attempts: [outcome] }],
  })
  expect(html).toContain("Abgegeben")
  expect(html).not.toContain("%")
  expect(html).toContain("1 beantwortet")
})
