import type { AssignmentOutcome, AssignmentStudentState } from "@razzoozle/common/validators/assignment"
import Button from "@razzoozle/web/components/Button"
import { FIELD_ERROR } from "@razzoozle/web/features/game/utils/answers"
import type { TFunction } from "i18next"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import AssignmentCard, { AssignmentDeadline } from "./AssignmentCard"

interface Props {
  session: AssignmentStudentState
  /** Why the last action did not work. */
  error: string | null
  onOpen: () => Promise<void>
  onReview: () => Promise<void>
  onLogout: () => void
}

/** "7 of 9 correct", or only "submitted" if no question is scored. */
function outcomeText({ correctCount, scoredCount, score, maxScore }: AssignmentOutcome, t: TFunction) {
  if (maxScore === 0) return t("game:assignments.submitted")
  return t("game:assignments.result", {
    count: correctCount, total: scoredCount, percent: Math.round((score / maxScore) * 100),
  })
}

/** Same rule as the server: the best attempt counts, the later one on a tie. */
const bestOf = (outcomes: AssignmentOutcome[]) =>
  outcomes.reduce((best, next) =>
    next.score > best.score || (next.score === best.score && next.number > best.number) ? next : best)

function reviewNotice({ state, showSolutions, deadline }: AssignmentStudentState) {
  if (state !== "open" || !showSolutions) return null
  return deadline === null ? "game:assignments.reviewAfterClose" : "game:assignments.reviewAfterDeadline"
}

/** One request at a time: both ways on ask the server first. */
function useBusy() {
  const [busy, setBusy] = useState(false)
  const run = (action: () => Promise<void>) => () => {
    setBusy(true)
    void action().finally(() => setBusy(false))
  }
  return { run, state: { disabled: busy, "aria-busy": busy } }
}

const ErrorLine = ({ error }: { error: string | null }) => {
  const { t } = useTranslation()
  return error && <p role="alert" className={FIELD_ERROR}>{t(error)}</p>
}

/** What the child finds after signing in: the state of the assignment and the one way on. */
const AssignmentOverview = ({
  quizSubject, questionCount, session, error, onOpen, onReview, onLogout,
}: Props & { quizSubject: string; questionCount: number }) => {
  const { t } = useTranslation()
  const { run, state } = useBusy()
  const { open, outcomes, attempts, canStart, blockedReason, review } = session
  const closed = blockedReason === "closed"
  const answered = open?.answers.length ?? 0
  const number = attempts.used + 1
  const best = outcomes.length > 0 ? bestOf(outcomes) : null
  const notice = reviewNotice(session)

  const action = open && answered > 0
    ? answered < open.questions.length ? "game:assignments.resume" : "game:assignments.submit"
    : open || (canStart && !best) ? "game:assignments.start"
      : canStart ? "game:assignments.tryAgain" : null

  return (
    <AssignmentCard>
      <header className="flex items-start justify-between gap-2">
        <h1 className="min-w-0 self-center text-xl font-bold text-balance hyphens-auto">
          {t("game:assignments.hello", { name: session.student.displayName })}
        </h1>
        <Button size="sm" variant="stage" className="shrink-0" onClick={onLogout}>{t("game:assignments.logout")}</Button>
      </header>

      <div className="space-y-1">
        <p className="font-semibold">
          {t("game:assignments.quizQuestionCount", { quiz: quizSubject, count: questionCount })}
        </p>
        <AssignmentDeadline deadline={session.deadline} closed={closed} />
        {closed && outcomes.some((outcome) => outcome.endedByDeadline) && (
          <p>{t("game:assignments.deadlineAnswersCount")}</p>
        )}
        {blockedReason === "attempt_limit" && <p>{t("errors:assignments.attempt_limit")}</p>}
        {action && (
          // A limit that was lowered later does not end an open attempt.
          <p>
            {attempts.max === null || number > attempts.max
              ? t("game:assignments.attemptNumber", { number })
              : t("game:assignments.attemptNumberOf", { number, total: attempts.max })}
          </p>
        )}
        {open && answered > 0 && (
          <p>
            {t("game:assignments.progress", {
              number: Math.min(answered + 1, open.questions.length), total: open.questions.length,
            })}
          </p>
        )}
        {notice && <p className="text-sm text-field-ink/80">{t(notice)}</p>}
      </div>

      {best && (
        <div className="rounded-lg border border-hairline p-3">
          <p className="font-semibold">
            {best.maxScore === 0
              ? t("game:assignments.submitted")
              : t("game:assignments.bestResult", { result: outcomeText(best, t) })}
          </p>
          {best.partialCount > 0 && (
            <p className="text-sm tabular-nums">{best.partialCount} · {t("game:partlyCorrect")}</p>
          )}
          {outcomes.length > 1 && (
            <ul className="mt-2 space-y-1 text-sm">
              {[...outcomes].sort((a, b) => a.number - b.number).map((outcome) => (
                <li key={outcome.attemptId} className="flex flex-wrap justify-between gap-x-3 tabular-nums">
                  <span>{t("game:assignments.attemptNumber", { number: outcome.number })}</span>
                  <div className="text-end">
                    <p>{outcomeText(outcome, t)}</p>
                    {outcome.partialCount > 0 && <p>{outcome.partialCount} · {t("game:partlyCorrect")}</p>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {(action || review || error) && (
        <div className="flex flex-col gap-2">
          <ErrorLine error={error} />
          {action && <Button size="lg" onClick={run(onOpen)} {...state}>{t(action)}</Button>}
          {review && (
            <Button size="lg" variant={action ? "stage" : "primary"} onClick={run(onReview)} {...state}>
              {t("game:assignments.showReview")}
            </Button>
          )}
        </div>
      )}
    </AssignmentCard>
  )
}

/** Right after handing in: only this attempt counts now. */
export const AssignmentResult = ({ session, error, onOpen, onReview, onLogout }: Props) => {
  const { t } = useTranslation()
  const { run, state } = useBusy()
  const { outcomes, attempts, canStart, blockedReason, review } = session
  const outcome = outcomes.at(-1)
  const left = attempts.max === null ? null : attempts.max - attempts.used
  const notice = reviewNotice(session)

  return (
    <AssignmentCard>
      <div role="status" className="space-y-1 text-center">
        <h1 className="text-xl font-bold">{t("game:assignments.submitted")}</h1>
        {outcome && outcome.maxScore > 0 && (
          <p className="text-lg font-semibold tabular-nums">{outcomeText(outcome, t)}</p>
        )}
        {outcome && outcome.partialCount > 0 && (
          <p className="text-sm tabular-nums">{outcome.partialCount} · {t("game:partlyCorrect")}</p>
        )}
        <p>
          {blockedReason === "closed"
            ? t("game:assignments.pastDeadline")
            : blockedReason === "attempt_limit"
              ? t("errors:assignments.attempt_limit")
              : left === null
                ? t("game:assignments.unlimitedAttempts")
                : t(left === 1 ? "game:assignments.remainingAttempt" : "game:assignments.remainingAttempts", { count: left })}
        </p>
        {session.state === "open" && session.deadline !== null && <AssignmentDeadline deadline={session.deadline} closed={false} />}
        {notice && <p className="text-sm text-field-ink/80">{t(notice)}</p>}
      </div>
      <div className="flex flex-col gap-2">
        <ErrorLine error={error} />
        {canStart && <Button size="lg" onClick={run(onOpen)} {...state}>{t("game:assignments.tryAgain")}</Button>}
        {review && (
          <Button size="lg" variant="stage" onClick={run(onReview)} {...state}>{t("game:assignments.showReview")}</Button>
        )}
        <Button size="lg" variant={canStart ? "stage" : "primary"} onClick={onLogout}>{t("game:assignments.done")}</Button>
      </div>
    </AssignmentCard>
  )
}

export default AssignmentOverview
