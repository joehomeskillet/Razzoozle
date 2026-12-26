import type { AssignmentPublic } from "@razzoozle/common/validators/assignment"
import Button from "@razzoozle/web/components/Button"
import { AssignmentApiError } from "@razzoozle/web/features/game/api/assignment"
import EmojiPinInput from "@razzoozle/web/features/game/components/join/EmojiPinInput"
import PlayerNameSelect from "@razzoozle/web/features/game/components/join/PlayerNameSelect"
import { assignmentErrorKey } from "@razzoozle/web/features/game/stores/solo"
import { FIELD_ERROR } from "@razzoozle/web/features/game/utils/answers"
import { AlertTriangle } from "lucide-react"
import { type PropsWithChildren, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import AssignmentCard, { AssignmentDeadline } from "./AssignmentCard"

const SELECTED_NAME_ID = "assignment-selected-name"

interface Props {
  assignment: AssignmentPublic
  /** Why the child has to sign in again. */
  notice: string | null
  onLogin: (studentId: number, pin: string) => Promise<void>
}

const LoginAlert = ({ children }: PropsWithChildren) => (
  <p role="alert" className={FIELD_ERROR}>
    <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
    <span>{children}</span>
  </p>
)

/** The seconds count down for the eyes only. A screen reader hears the text once. */
const LockAlert = ({ seconds }: { seconds: number }) => {
  const { t } = useTranslation()
  const [endsAt] = useState(() => Date.now() + seconds * 1000)
  const [left, setLeft] = useState(seconds)

  useEffect(() => {
    const id = setInterval(() => setLeft(Math.ceil((endsAt - Date.now()) / 1000)), 1000)
    return () => clearInterval(id)
  }, [endsAt])

  if (left <= 0) return null
  return (
    <LoginAlert>
      <span className="sr-only">{t("errors:assignments.locked", { seconds })}</span>
      <span aria-hidden="true" className="tabular-nums">{t("errors:assignments.locked", { seconds: left })}</span>
    </LoginAlert>
  )
}

const AssignmentLogin = ({ assignment, notice, onLogin }: Props) => {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? i18n.language
  const [studentId, setStudentId] = useState<number | null>(null)
  const [pin, setPin] = useState(["", "", "", ""])
  const [pinFocusRequest, setPinFocusRequest] = useState(0)
  const [busy, setBusy] = useState(false)
  const [errorKey, setErrorKey] = useState(notice)
  const [lockSeconds, setLockSeconds] = useState<number | null>(null)
  const roster = useMemo(
    () => assignment.roster
      .map((student) => ({ ...student, alreadyJoined: false }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, language)),
    [assignment.roster, language],
  )

  const clearErrors = () => {
    setErrorKey(null)
    setLockSeconds(null)
  }

  const submit = async () => {
    if (busy || studentId === null) return
    // An alert is read out again only if it is mounted again.
    clearErrors()
    setBusy(true)
    try {
      await onLogin(studentId, pin.join(""))
    } catch (error) {
      if (error instanceof AssignmentApiError && error.body.error === "locked") {
        setLockSeconds(error.body.retryAfterSeconds)
      } else {
        setErrorKey(assignmentErrorKey(error))
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <AssignmentCard>
      <header>
        <h1 className="text-xl font-bold text-balance hyphens-auto">
          {t("game:assignments.quizAndClass", { quiz: assignment.quizSubject, className: assignment.className })}
        </h1>
        <div className="mt-1 text-base text-field-ink/70">
          <AssignmentDeadline deadline={assignment.deadline} closed={assignment.state === "closed"} />
        </div>
      </header>

      <div>
        <h2 className="mb-2 text-lg font-bold">{t("game:assignments.chooseName")}</h2>
        <PlayerNameSelect
          roster={roster}
          value={studentId}
          onChange={(id) => {
            // The next child must not send the PIN of the one before.
            if (studentId !== null && id !== studentId) setPin(["", "", "", ""])
            setStudentId(id)
            clearErrors()
            setPinFocusRequest((count) => count + 1)
          }}
          disabled={busy}
          selectedNameId={SELECTED_NAME_ID}
        />
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">{t("game:assignments.nameMissing")}</summary>
          <p>{t("game:assignments.nameMissingHint")}</p>
        </details>
      </div>

      <EmojiPinInput
        focusRequest={pinFocusRequest}
        value={pin}
        onChange={(next) => {
          setPin(next)
          clearErrors()
        }}
        disabled={busy}
      />

      <div>
        {errorKey && <LoginAlert>{t(errorKey)}</LoginAlert>}
        {lockSeconds !== null && <LockAlert seconds={lockSeconds} />}
        <Button
          size="lg"
          className="mt-2 w-full"
          onClick={() => void submit()}
          disabled={busy || studentId === null || pin.some((symbol) => !symbol)}
          aria-busy={busy}
          aria-describedby={studentId !== null ? SELECTED_NAME_ID : undefined}
        >
          {t("game:assignments.login")}
        </Button>
        <p className="mt-2 text-center text-sm text-field-ink/70">{t("game:assignments.forgotPin")}</p>
      </div>
    </AssignmentCard>
  )
}

export default AssignmentLogin
