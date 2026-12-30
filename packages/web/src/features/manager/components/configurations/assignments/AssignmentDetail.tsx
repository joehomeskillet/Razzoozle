import type { AssignmentReport, AssignmentVerdict } from "@razzoozle/common/validators/assignment"
import Button from "@razzoozle/web/components/Button"
import StatusBadge from "@razzoozle/web/components/StatusBadge"
import { ListRow, SectionCard, rowListClass } from "@razzoozle/web/features/manager/components/console"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useSelectConsoleTab } from "@razzoozle/web/features/manager/contexts/select-console-tab"
import { formatDeadline } from "@razzoozle/web/features/manager/utils/deadline"
import { ChevronDown, ChevronRight, ListChecks, LockOpen, Users } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { bestAttempt, percent, studentState } from "./assignmentExport"

interface AssignmentDetailProps {
  report: AssignmentReport
  pending: boolean
  onUnlock: (studentId: number) => void
}

const verdict = ({ correct, points }: AssignmentVerdict) => {
  if (correct === null) return "manager:assignments.answered"
  if (correct) return "manager:assignments.correct"
  return points ? "manager:assignments.partial" : "manager:assignments.wrong"
}

export default function AssignmentDetail({ report, pending, onUnlock }: AssignmentDetailProps) {
  const { t, i18n } = useTranslation()
  const { klassenEnabled } = useConfig()
  const selectTab = useSelectConsoleTab()
  const [expanded, setExpanded] = useState<number | null>(null)
  const { assignment, questions } = report
  const locale = i18n.resolvedLanguage ?? i18n.language
  const students = report.students.map((student) => ({ student, best: bestAttempt(student) }))
    .sort((a, b) => Number(!!a.best) - Number(!!b.best))
  const answered = new Map<number, number>()
  const correct = new Map<number, number>()
  let submitted = 0
  for (const { best } of students) {
    if (!best) continue
    submitted++
    for (const answer of best.answers) {
      const index = answer.questionIndex
      answered.set(index, (answered.get(index) ?? 0) + 1)
      if (answer.correct) correct.set(index, (correct.get(index) ?? 0) + 1)
    }
  }

  return (
    <>
      <SectionCard
        icon={<Users className="size-5" />}
        title={t("manager:assignments.students")}
        description={t("manager:assignments.submittedCount", { count: assignment.submittedCount, total: assignment.rosterCount })}
      >
        <div className={rowListClass}>
          {students.map(({ student, best }) => {
            const { studentId, displayName, attempts, attemptsUsed, lockedUntil } = student
            const open = expanded === studentId
            const score = percent(best)
            const canExpand = !!best || klassenEnabled
            const Chevron = open ? ChevronDown : ChevronRight
            return (
              <ListRow
                key={studentId}
                title={
                  <>
                    {canExpand && <Chevron aria-hidden className="mr-3 inline size-5 text-ink-muted" />}
                    {displayName}
                  </>
                }
                expanded={canExpand ? open : undefined}
                onClick={canExpand ? () => setExpanded(open ? null : studentId) : undefined}
                meta={
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                    <span>{t(studentState[student.state])}</span>
                    {score !== null && <strong className="text-ink">{score} %</strong>}
                    <span>{t("manager:assignments.csvAttempts")} {attemptsUsed} / {assignment.maxAttempts ?? t("manager:assignments.unlimited")}</span>
                    {!student.inClass && <span>{t("manager:assignments.notInClass")}</span>}
                    {!student.active && <span>{t("manager:schueler.statusInactive")}</span>}
                  </span>
                }
                footer={lockedUntil !== null && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusBadge status="pending">
                      {t("manager:assignments.lockedUntil", {
                        time: new Date(lockedUntil).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }),
                      })}
                    </StatusBadge>
                    <Button variant="secondary" size="sm" disabled={pending} onClick={() => onUnlock(studentId)}>
                      <LockOpen aria-hidden />{t("manager:assignments.unlock")}
                    </Button>
                  </div>
                )}
                details={open && (
                  <div className="space-y-3 text-sm text-ink">
                    {attempts.map((attempt) => {
                      const answers = new Map(attempt.answers.map((a) => [a.questionIndex, a]))
                      return (
                        <div key={attempt.attemptId} className="rounded-lg bg-surface-2 p-3">
                          <h3 className="font-semibold tabular-nums">
                            {t(attempt.maxScore ? "manager:assignments.attemptDetails" : "manager:assignments.attemptDetailsUnscored", {
                              number: attempt.number, date: formatDeadline(attempt.submittedAt, locale),
                              count: attempt.correctCount, total: attempt.scoredCount, percent: percent(attempt),
                            })}
                            {attempt.endedByDeadline && ` · ${t("manager:assignments.endedByDeadline")}`}
                          </h3>
                          {attempt.partialCount > 0 && (
                            <p className="tabular-nums">{attempt.partialCount} · {t("game:partlyCorrect")}</p>
                          )}
                          {attempt.maxScore > 0 && (
                            <p className="tabular-nums text-ink-muted">{t("manager:assignments.csvScore")} {attempt.score} / {attempt.maxScore}</p>
                          )}
                          <ol className="mt-3 space-y-3">
                            {questions.map(({ index, title }) => {
                              const answer = answers.get(index)
                              return (
                                <li key={index} className="flex justify-between gap-2">
                                  <span className="wrap-anywhere hyphens-auto">{index + 1}. {title}</span>
                                  <span className="shrink-0 font-medium">{answer ? t(verdict(answer)) : "—"}</span>
                                </li>
                              )
                            })}
                          </ol>
                        </div>
                      )
                    })}
                    {klassenEnabled && (
                      <Button variant="ghost" size="sm" onClick={() => selectTab("students")}>{t("manager:assignments.viewPin")}</Button>
                    )}
                  </div>
                )}
              />
            )
          })}
        </div>
      </SectionCard>
      <SectionCard icon={<ListChecks className="size-5" />} title={t("manager:assignments.questions")}>
        <div className={rowListClass}>
          {questions.map(({ index, title, scored }) => (
            <ListRow
              key={index}
              title={`${index + 1}. ${title}`}
              meta={
                <span className="tabular-nums">
                  {scored
                    ? t("manager:assignments.correctCount", { count: correct.get(index) ?? 0, total: submitted })
                    : t("manager:assignments.answeredCount", { count: answered.get(index) ?? 0 })}
                </span>
              }
            />
          ))}
        </div>
      </SectionCard>
    </>
  )
}
