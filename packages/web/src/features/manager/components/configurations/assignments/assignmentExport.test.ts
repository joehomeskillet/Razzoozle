import { assignmentReportValidator } from "@razzoozle/common/validators/assignment"
import manager from "@razzoozle/web/locales/de/manager.json"
import { createInstance } from "i18next"
import { afterAll, beforeAll, expect, it, vi } from "vitest"
import examples from "../../../../../../../common/src/contracts/assignment-examples.json"
import { assignmentFilename, buildAssignmentCsv } from "./assignmentExport"

const i18n = createInstance()
beforeAll(async () => {
  vi.stubEnv("TZ", "Europe/Zurich")
  await i18n.init({ lng: "de", resources: { de: { manager } } })
})
afterAll(() => { vi.unstubAllEnvs() })
const report = assignmentReportValidator.parse(examples.results.success[0].body)
const { assignment, students: [mia] } = report
const first = mia.attempts[0]
const header = '\uFEFF"Klasse","Name","Zustand","Versuche","Punkte","Maximum","Prozent","Abgegeben am","F1","F2"\r\n'

it("uses plain math in the assignment CSV filename", () => {
  const quizSubject = String.raw`Bruch \(\frac{3}{4}\)`
  expect(assignmentFilename({ ...assignment, quizSubject }, new Date(2027, 0, 9)))
    .toBe("auftrag-bruch-3-4-klasse-4b-2027-01-09.csv")
})

it("exports the later best attempt, with columns by question index and no identifiers or PINs", () => {
  const second = {
    ...first, attemptId: 56123, number: 2, submittedAt: Date.UTC(2027, 0, 18, 17),
    answers: [first.answers[1], { ...first.answers[0], points: 750 }],
    score: 750,
  }
  const attempts = [second, { ...first, score: 750 }, { ...first, number: 3, score: 50 }]
  const student = { ...mia, studentId: 4321, pin: "private", attemptsUsed: 3, attempts }
  const missing = { ...mia, displayName: "Ann", state: "not_started" as const, attemptsUsed: 0, attempts: [] }
  const csv = buildAssignmentCsv({ ...report, students: [student, missing] }, i18n.t)
  expect(csv).toBe(header +
    '"Klasse 4b","Mia Keller","Abgegeben","3","750","1000","75","2027-01-18 18:00","750",""\r\n' +
    '"Klasse 4b","Ann","Nicht begonnen","0","","","","","",""\r\n')
  expect(csv).not.toContain(assignment.id)
  expect(assignmentFilename(assignment, new Date(2027, 0, 9))).toBe("auftrag-bruchrechnen-1-klasse-4b-2027-01-09.csv")
})

it.each([
  ["=A1", "'=A1"], ["+A", "'+A"], ["-3", "'-3"], ["@A", "'@A"],
  ["\tA", "'\tA"], ["\rA", "'\rA"], ["a,b", "a,b"], ['a"b', 'a""b'],
  ["a\nb", "a\nb"], ["Müller", "Müller"],
])("quotes and protects %j in both text columns and sanitizes both filename parts", (name, escaped) => {
  const renamed = { ...assignment, className: name, quizSubject: name }
  const csv = buildAssignmentCsv({ ...report, assignment: renamed, students: [{ ...mia, displayName: name }] }, i18n.t)
  expect(csv.startsWith(header + '"' + escaped + '","' + escaped + '","Abgegeben"')).toBe(true)
  const filename = assignmentFilename(renamed, new Date(2027, 0, 9))
  expect(filename).toMatch(/^auftrag-[\p{L}\p{N}-]+-[\p{L}\p{N}-]+-2027-01-09\.csv$/u)
})

it.each([assignment.classId, null])("includes only submitted former members, class %s", (classId) => {
  const former = { ...mia, inClass: false }
  const started = { ...mia, displayName: "Ben", state: "started" as const, attemptsUsed: 0, attempts: [] }
  const students = [former, { ...started, inClass: false }, { ...started, active: false }]
  if (classId === null) students.push(started)
  const csv = buildAssignmentCsv({ ...report, assignment: { ...assignment, classId }, students }, i18n.t)
  expect(csv.split("\r\n")).toHaveLength(3)
  expect(csv).toContain('"Klasse 4b","Mia Keller","Abgegeben"')
})

it("leaves percent and question cells blank when nothing is scored", () => {
  const outcome = { ...first, submittedAt: Date.UTC(2027, 5, 1, 6, 5), score: 0, maxScore: 0, answers: [first.answers[1]] }
  const csv = buildAssignmentCsv({ ...report, questions: [report.questions[1]], students: [{ ...mia, attempts: [outcome] }] }, i18n.t)
  expect(csv).toContain('"Abgegeben","1","0","0","","2027-06-01 08:05",""\r\n')
})
