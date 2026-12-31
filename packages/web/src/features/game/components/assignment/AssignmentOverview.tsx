import type { AssignmentOutcome, AssignmentStudentState } from "@razzoozle/common/validators/assignment"
import Button from "@razzoozle/web/components/Button"
import { PhoneFigure } from "@razzoozle/web/features/game/phone/PhoneFigure"
import { FIELD_ERROR } from "@razzoozle/web/features/game/utils/answers"
import { gameNumberFormat } from "@razzoozle/web/features/game/utils/score"
import type { TFunction } from "i18next"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import AssignmentCard, { ASSIGNMENT_ACTION, AssignmentDeadline } from "./AssignmentCard"

const bigNumber = "text-6xl leading-none font-extrabold tabular-nums [@media(min-height:700px)]:text-7xl"
const secondaryAction = `${ASSIGNMENT_ACTION} border-2 border-ink-subtle`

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
  const { t, i18n } = useTranslation()
  const format = gameNumberFormat(i18n.language)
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
    <AssignmentCard
      figure={<PhoneFigure name="assignment" />}
      above={
        <>
          <header className="relative mb-auto flex flex-wrap items-baseline justify-between gap-x-3">
            <h1 className="phone-question hyphens-auto">
              {t("game:assignments.hello", { name: session.student.displayName })}
            </h1>
            <Button size="sm" variant="ghost" className="min-w-11 px-0 text-base text-scene-fg underline decoration-2 underline-offset-4 hover:bg-transparent active:bg-transparent" onClick={onLogout}>
              {t("game:assignments.logout")}
            </Button>
          </header>
          <p data-field className="flex max-w-2/5 flex-col gap-1">
            <span className={bigNumber}>{format(questionCount)}</span>
            <span className="phone-text">{t("game:assignments.questionUnit", { count: questionCount })}</span>
          </p>
        </>
      }
      below={
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="phone-text hyphens-auto">{quizSubject}</p>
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
            {notice && <p className="text-sm text-ink-muted">{t(notice)}</p>}
          </div>

          {best && (
            <div className="space-y-1">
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
                    <li key={outcome.attemptId} className="flex flex-wrap gap-x-3 tabular-nums">
                      <span>{t("game:assignments.attemptNumber", { number: outcome.number })}</span>
                      <div>
                        <p>{outcomeText(outcome, t)}</p>
                        {outcome.partialCount > 0 && <p>{outcome.partialCount} · {t("game:partlyCorrect")}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      }
      bar={(action || review || error) && (
        <div className="flex w-full flex-col gap-2">
          <ErrorLine error={error} />
          {action && <Button size="lg" className={ASSIGNMENT_ACTION} onClick={run(onOpen)} {...state}>{t(action)}</Button>}
          {review && (
            <Button size="lg" variant={action ? "stage" : "primary"} className={action ? secondaryAction : ASSIGNMENT_ACTION} onClick={run(onReview)} {...state}>
              {t("game:assignments.showReview")}
            </Button>
          )}
        </div>
      )}
    />
  )
}

/** Right after handing in: only this attempt counts now. */
export const AssignmentResult = ({ session, error, onOpen, onReview, onLogout }: Props) => {
  const { t, i18n } = useTranslation()
  const format = gameNumberFormat(i18n.language)
  const { run, state } = useBusy()
  const { outcomes, attempts, canStart, blockedReason, review } = session
  const outcome = outcomes.at(-1)
  const scored = outcome && outcome.maxScore > 0
  const left = attempts.max === null ? null : attempts.max - attempts.used
  const notice = reviewNotice(session)

  return (
    <AssignmentCard
      figure={<PhoneFigure name="submitted" />}
      above={
        <>
          <div role="status" className="relative mb-auto"
            aria-describedby={scored ? "assignment-receipt-score assignment-receipt-summary" : "assignment-receipt-summary"}>
            <h1 className="phone-word">{t("game:assignments.submitted")}</h1>
          </div>
          {scored && (
            <p data-field id="assignment-receipt-score" className="flex max-w-2/5 flex-col gap-1">
              <span className={bigNumber}>{format(outcome.correctCount)}</span>
              <span className="phone-text">{t("game:phone.finish.right", {
                count: outcome.correctCount, total: format(outcome.scoredCount),
              })}</span>
            </p>
          )}
        </>
      }
      below={
        <div id="assignment-receipt-summary" className="space-y-1">
          {scored && (
            <p className="phone-text tabular-nums">
              {t("game:assignments.scorePercent", { percent: format(Math.round((outcome.score / outcome.maxScore) * 100)) })}
            </p>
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
          {notice && <p className="text-sm text-ink-muted">{t(notice)}</p>}
        </div>
      }
      bar={
        <div className="flex w-full flex-col gap-2">
          <ErrorLine error={error} />
          {canStart && <Button size="lg" className={ASSIGNMENT_ACTION} onClick={run(onOpen)} {...state}>{t("game:assignments.tryAgain")}</Button>}
          {review && (
            <Button size="lg" variant="stage" className={secondaryAction} onClick={run(onReview)} {...state}>{t("game:assignments.showReview")}</Button>
          )}
          <Button size="lg" variant={canStart ? "stage" : "primary"} className={canStart ? secondaryAction : ASSIGNMENT_ACTION} onClick={onLogout}>
            {t("game:assignments.done")}
          </Button>
        </div>
      }
    />
  )
}

export default AssignmentOverview
