import type { AssignmentPublic } from "@razzoozle/common/validators/assignment"
import Button from "@razzoozle/web/components/Button"
import { AssignmentApiError } from "@razzoozle/web/features/game/api/assignment"
import EmojiPinInput from "@razzoozle/web/features/game/components/join/EmojiPinInput"
import PlayerNameSelect from "@razzoozle/web/features/game/components/join/PlayerNameSelect"
import { assignmentErrorKey } from "@razzoozle/web/features/game/stores/solo"
import { FIELD_ERROR } from "@razzoozle/web/features/game/utils/answers"
import clsx from "clsx"
import { AlertTriangle } from "lucide-react"
import { type PropsWithChildren, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { useKeyboard } from "../../phone/useKeyboard"
import AssignmentCard, { ASSIGNMENT_ACTION, AssignmentDeadline } from "./AssignmentCard"

const SELECTED_NAME_ID = "assignment-selected-name"

interface Props {
  assignment: AssignmentPublic
  /** Why the child has to sign in again. */
  notice: string | null
  onLogin: (studentId: number, pin: string) => Promise<void>
}

const LoginAlert = ({ children }: PropsWithChildren) => (
  <p role="alert" className={FIELD_ERROR}>
    <AlertTriangle aria-hidden="true" className="size-4 shrink-0" strokeLinecap="square" strokeLinejoin="miter" strokeWidth={3} />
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
      <span className="sr-only">{t("errors:assignments.locked", { seconds, count: seconds })}</span>
      <span aria-hidden="true" className="tabular-nums">{t("errors:assignments.locked", { seconds: left, count: left })}</span>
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
  const [pinActive, setPinActive] = useState(false)
  const form = useRef<HTMLDivElement>(null)
  const restoreNameFocus = useRef(false)
  const { open: keyboard } = useKeyboard()
  const nameKeyboard = keyboard && !pinActive
  const roster = useMemo(
    () => assignment.roster
      .map((student) => ({ ...student, alreadyJoined: false }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, language)),
    [assignment.roster, language],
  )
  const selectedName = roster.find((student) => student.studentId === studentId)?.displayName

  useLayoutEffect(() => {
    if (!form.current) return
    if (!pinActive) {
      if (restoreNameFocus.current) {
        restoreNameFocus.current = false
        form.current.querySelector<HTMLInputElement>("#student-search")?.focus()
      }
      return
    }
    const lowerField = form.current.parentElement
    if (lowerField) lowerField.scrollTop = 0
    // Low windows scroll the whole board, including its heading.
    if (window.innerHeight < 480) form.current.scrollIntoView?.({ block: "start" })
  }, [pinActive, keyboard, errorKey, lockSeconds])

  const clearErrors = () => {
    setErrorKey(null)
    setLockSeconds(null)
  }

  const submit = async () => {
    if (busy || studentId === null) return
    // An alert is read out again only if it is mounted again.
    clearErrors()
    setPinActive(true)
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
    <AssignmentCard
      edge={33}
      typing
      above={
        <header className="mt-auto space-y-1">
          <h1 className="phone-question hyphens-auto">
            {t("game:assignments.quizAndClass", { quiz: assignment.quizSubject, className: assignment.className })}
          </h1>
          <AssignmentDeadline deadline={assignment.deadline} closed={assignment.state === "closed"} />
        </header>
      }
      below={
        <div ref={form} className="flex min-h-0 flex-1 flex-col gap-2 [@media(max-height:599px)]:gap-1">
          {pinActive && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="min-w-11 shrink-0 self-start justify-start rounded-sm px-0 text-left text-field-ink underline decoration-2 underline-offset-4 active:bg-transparent"
              disabled={busy}
              aria-label={selectedName && `${selectedName} · ${t("join:nameSelect.searchLabel")}`}
              onClick={() => {
                restoreNameFocus.current = true
                setPinActive(false)
              }}
            >
              <span id={SELECTED_NAME_ID}>{selectedName ?? t("game:assignments.chooseName")}</span>
            </Button>
          )}
          <div className={clsx(pinActive ? "hidden" : "flex flex-auto flex-col", nameKeyboard && "[&_[role=listbox]]:min-h-33")}>
            <h2 className="phone-text mb-2 shrink-0 [@media(max-width:359px)_and_(max-height:599px)]:sr-only">
              {t("game:assignments.chooseName")}
            </h2>
            <PlayerNameSelect
              assignment
              roster={roster}
              value={studentId}
              onChange={(id) => {
                // The next child must not send the PIN of the one before.
                if (studentId !== null && id !== studentId) setPin(["", "", "", ""])
                setStudentId(id)
                clearErrors()
                setPinActive(true)
                setPinFocusRequest((count) => count + 1)
              }}
              disabled={busy}
              selectedNameId={pinActive ? undefined : SELECTED_NAME_ID}
            />
            <details className={nameKeyboard ? "hidden" : "shrink-0 text-sm"}>
              <summary className="min-h-11 cursor-pointer py-3 font-semibold underline decoration-2 underline-offset-4">
                {t("game:assignments.nameMissing")}
              </summary>
              <p>{t("game:assignments.nameMissingHint")}</p>
            </details>
          </div>
          <div
            className={clsx(nameKeyboard ? "hidden" : "flex min-h-0 flex-col", pinActive ? "flex-1" : "shrink-0")}
            onFocus={() => setPinActive(true)}
          >
            <EmojiPinInput
              assignment
              onActivate={() => setPinActive(true)}
              focusRequest={pinFocusRequest}
              value={pin}
              onChange={(next) => {
                setPin(next)
                clearErrors()
              }}
              disabled={busy}
            />
          </div>
        </div>
      }
      bar={
        <div className="w-full space-y-2">
          {errorKey && <LoginAlert>{t(errorKey)}</LoginAlert>}
          {lockSeconds !== null && <LockAlert seconds={lockSeconds} />}
          <Button
            size="lg"
            className={ASSIGNMENT_ACTION}
            onClick={() => void submit()}
            disabled={busy || studentId === null || pin.some((symbol) => !symbol)}
            aria-busy={busy}
            aria-describedby={studentId !== null ? SELECTED_NAME_ID : undefined}
          >
            {t("game:assignments.login")}
          </Button>
          <p className="text-sm text-ink-muted">{t("game:assignments.forgotPin")}</p>
        </div>
      }
    />
  )
}

export default AssignmentLogin
