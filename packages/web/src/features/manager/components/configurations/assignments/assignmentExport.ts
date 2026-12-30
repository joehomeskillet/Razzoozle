import { mathToPlain } from "@razzoozle/common/utils/mathText"
import type { AssignmentOutcome, AssignmentReport, AssignmentSummary } from "@razzoozle/common/validators/assignment"
import { deadlineFields } from "@razzoozle/web/features/manager/utils/deadline"
import { csvField } from "@razzoozle/web/features/manager/utils/resultExport"
import type { TFunction } from "i18next"

type Student = AssignmentReport["students"][number]
type Attempt = Student["attempts"][number]

export const studentState = {
  not_started: "manager:assignments.notStarted",
  started: "manager:assignments.started",
  submitted: "manager:assignments.submitted",
}

export function bestAttempt(student: Student) {
  let best: Attempt | undefined
  for (const attempt of student.attempts) {
    if (!best || attempt.score > best.score || (attempt.score === best.score && attempt.number > best.number)) {
      best = attempt
    }
  }
  return best
}

// Spreadsheets read this form as a date, in the time zone of the teacher's device.
const localTime = (timestamp: number) => {
  const { date, time } = deadlineFields(timestamp)
  return `${date} ${time}`
}

export const percent = (attempt?: AssignmentOutcome) =>
  attempt?.maxScore ? Math.round(100 * attempt.score / attempt.maxScore) : null

export function buildAssignmentCsv({ assignment, questions, students }: AssignmentReport, t: TFunction) {
  const header = [
    t("manager:assignments.csvClass"), t("manager:assignments.csvName"),
    t("manager:assignments.csvState"), t("manager:assignments.csvAttempts"),
    t("manager:assignments.csvScore"), t("manager:assignments.csvMaximum"),
    t("manager:assignments.csvPercent"), t("manager:assignments.csvSubmittedAt"),
    ...questions.map(({ index }) => t("manager:assignments.csvQuestion", { number: index + 1 })),
  ]
  const rows = [header.map(csvField).join(",")]
  for (const student of students) {
    const best = bestAttempt(student)
    if (!best && (!student.active || !student.inClass || assignment.classId === null)) continue
    const points = new Map(best?.answers.map((a) => [a.questionIndex, a.points]))
    rows.push([
      assignment.className, student.displayName, t(studentState[student.state]), student.attemptsUsed,
      best?.score ?? "", best?.maxScore ?? "", percent(best) ?? "",
      best ? localTime(best.submittedAt) : "",
      ...questions.map(({ index, scored }) => scored ? points.get(index) ?? "" : ""),
    ].map(csvField).join(","))
  }
  return "\uFEFF" + rows.join("\r\n") + "\r\n"
}

export function assignmentFilename({ quizSubject, className }: AssignmentSummary, now = new Date()) {
  const slug = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "")
  return `auftrag-${slug(mathToPlain(quizSubject)) || "quiz"}-${slug(className) || "klasse"}-${deadlineFields(now.getTime()).date}.csv`
}

export function downloadAssignmentCsv(report: AssignmentReport, t: TFunction) {
  const blob = new Blob([buildAssignmentCsv(report, t)], { type: "text/csv;charset=utf-8" })
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = assignmentFilename(report.assignment)
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(link.href)
}
