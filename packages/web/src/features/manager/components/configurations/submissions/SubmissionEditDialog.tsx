import * as Dialog from "@radix-ui/react-dialog"
import { EVENTS, SUBMISSION_CATEGORIES, type SubmissionCategory } from "@razzoozle/common/constants"
import type { Submission } from "@razzoozle/common/types/submission"
import { storedNameValidator, trimWhiteSpace } from "@razzoozle/common/validators/auth"
import { useBlocker } from "@tanstack/react-router"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Select from "@razzoozle/web/components/Select"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { fieldLabel } from "@razzoozle/web/features/manager/components/console/formStyles"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import QuestionEditor from "@razzoozle/web/features/quizz/components/QuestionEditor"
import { issueTarget } from "@razzoozle/web/features/quizz/components/issueTarget"
import { QuizzEditorProvider, useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { adoptPendingEntry } from "@razzoozle/web/features/quizz/pendingEntry"
import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type SyntheticEvent } from "react"
import { useTranslation } from "react-i18next"
import { resetTriggerFromClick } from "../ConfigSkeleton"
import { prepareCatalogQuestion } from "../catalog/utils"
import { ApproveTarget, getApprovalTarget } from "./ApproveTarget"
import { useSubmissionActions } from "./useSubmissionActions"

interface SubmissionEditDialogProps {
  submission: Submission
  target: string
  onTarget: (_target: string, _createdTitle?: string) => void
  onClose: () => void
  onApproved?: (_version: number) => void
  opener: HTMLElement | null
}

const CHANGE_ERROR = "errors:submission.changed"
const NOT_PENDING = "errors:submission.notPending"
const versionOf = (submission: Submission) => submission.version ?? 0
const preventMediaInput = (event: SyntheticEvent) => {
  event.preventDefault()
  event.stopPropagation()
}

function SubmissionEditor({ submission, target, onTarget, onClose, onApproved, opener }: SubmissionEditDialogProps) {
  const { t } = useTranslation()
  const { socket } = useSocket()
  const { quizz } = useConfig()
  const { edit, approve } = useSubmissionActions()
  const { currentQuestion, createSnapshot, isDirty, markSaved, updateQuestionById } = useQuizzEditor()
  const [saved, setSaved] = useState(() => ({
    version: versionOf(submission), category: submission.category ?? ("" as const), name: submission.submittedBy,
  }))
  const [author] = useState(submission.submittedBy)
  const [category, setCategory] = useState<SubmissionCategory | "">(saved.category)
  const [name, setName] = useState(saved.name)
  const [phase, setPhase] = useState<"saving" | "approving">()
  const [savedOnce, setSavedOnce] = useState(false)
  const [error, setError] = useState<string>()
  const [conflict, setConflict] = useState<number>()
  const [refreshed, setRefreshed] = useState<Submission | null>()
  const [preview, setPreview] = useState<Submission | "loading">()
  const [viewedVersion, setViewedVersion] = useState<number>()
  const [mediaBusy, setMediaBusy] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const closeRequest = useRef<HTMLElement | null>(null)
  const frame = useRef<HTMLDivElement>(null)
  const running = useRef(false)
  const mounted = useRef(false)
  const fieldsId = useId()
  const destination = getApprovalTarget(target, quizz)
  const current = { snapshot: createSnapshot(), category, name, target, destination, mediaBusy }
  const draft = useRef(current)
  useLayoutEffect(() => {
    draft.current = current
  })
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const dirty = isDirty || category !== saved.category || name !== saved.name
  const unsaved = dirty || mediaBusy || conflict !== undefined
  const rememberCloseRequest = (event?: MouseEvent<HTMLButtonElement>) => {
    const active = document.activeElement
    closeRequest.current = resetTriggerFromClick(event) ?? (active instanceof HTMLElement ? active : null)
  }
  const leaveBlocker = useBlocker({
    shouldBlockFn: () => {
      if (unsaved) rememberCloseRequest()
      return unsaved
    },
    enableBeforeUnload: unsaved,
    withResolver: true,
  })
  const deleted = refreshed === null
  const notice = deleted ? "manager:submissions.editor.deleted" : error
  const latest = refreshed && versionOf(refreshed) >= versionOf(submission) ? refreshed : submission
  const newer = !deleted && conflict !== undefined && versionOf(latest) > conflict
  const viewing = typeof preview === "object" ? preview : undefined
  if (preview === "loading") {
    if (deleted) setPreview(undefined)
    else if (newer && !mediaBusy) setPreview(latest)
  }
  const overwriteVersion = newer && latest.status === "pending" && viewedVersion === versionOf(latest)
    ? viewedVersion : undefined

  useEvent(EVENTS.MANAGER.SUBMISSIONS_DATA, (submissions) => {
    const entry = submissions.find(({ id }) => id === submission.id)
    if (entry) setRefreshed((old) => !old || versionOf(entry) >= versionOf(old) ? entry : old)
    else setRefreshed(null)
  })

  const report = (message: string, version: number) => {
    setError(message)
    if (message === CHANGE_ERROR) {
      setConflict(version)
      socket.emit(EVENTS.MANAGER.LIST_SUBMISSIONS)
    }
  }

  const invalid = (message: string, path: PropertyKey[]) => {
    setError(message)
    const control = frame.current && issueTarget(frame.current, path)
    if (control) {
      const disclosure = control.closest("details")
      if (disclosure) disclosure.open = true
      control.focus()
    }
  }

  const run = async (takeOver: boolean, overwrite?: number) => {
    if (running.current || viewing || (conflict !== undefined && overwrite === undefined)) return
    if (takeOver && (!destination || mediaBusy)) return
    if (overwrite !== undefined && overwrite !== overwriteVersion) return

    const force = overwrite !== undefined
    let version = overwrite ?? saved.version
    let snapshot = current.snapshot
    let question
    if (isDirty || force) {
      const entry = adoptPendingEntry(currentQuestion)
      if (entry.issue) return invalid(entry.issue.message, entry.issue.path)
      const result = prepareCatalogQuestion(entry.question)
      if (result.error !== undefined) return invalid(result.error, result.path)
      question = result.question
      if (entry.question !== currentQuestion) {
        snapshot = createSnapshot([entry.question])
        updateQuestionById(currentQuestion.id, entry.question)
      }
    }
    const changedName = force || name !== saved.name
    const changedCategory = force || category !== saved.category
    let submittedBy: string | null = null
    if (changedName && trimWhiteSpace(name)) {
      const result = storedNameValidator.safeParse(name)
      if (!result.success) return invalid(result.error.issues[0].message, ["submittedBy"])
      submittedBy = result.data
    }

    running.current = true
    setError(undefined)
    const sameDraft = () => draft.current.snapshot === snapshot
      && draft.current.category === category && draft.current.name === name
    try {
      if (dirty || force) {
        setPhase("saving")
        const result = await edit({
          id: submission.id,
          version,
          ...(question && { question }),
          ...(changedCategory && { category: category || null }),
          ...(changedName && { submittedBy }),
        })
        if (!mounted.current) return
        if ("error" in result) return report(result.error, version)
        version = result.version
        // Only the sent snapshot becomes clean. Inputs can change while this write waits.
        markSaved({ snapshot, questionIds: [currentQuestion.id] })
        setSaved({ version, category, name })
        setSavedOnce(true)
        setConflict(undefined)
        setViewedVersion(undefined)
      }
      if (!takeOver || draft.current.mediaBusy || !sameDraft() || draft.current.target !== target || !draft.current.destination) return
      setPhase("approving")
      const result = await approve({ id: submission.id, version, ...destination })
      if (!mounted.current) return
      if ("error" in result) return report(result.error, version)
      if (result.quizId && destination?.newQuizTitle && draft.current.target === target) {
        onTarget(result.quizId, destination.newQuizTitle)
      }
      onApproved?.(result.version)
      if (sameDraft()) onClose()
      else report(NOT_PENDING, result.version)
    } finally {
      running.current = false
      if (mounted.current) setPhase(undefined)
    }
  }

  const leavePreview = () => {
    if (viewing) setViewedVersion(versionOf(viewing))
    setPreview(undefined)
  }

  const requestClose = (event?: MouseEvent<HTMLButtonElement>) => {
    if (running.current) return
    if (viewing) {
      leavePreview()
      return
    }
    if (unsaved) {
      rememberCloseRequest(event)
      setDiscardOpen(true)
      return
    }
    onClose()
  }

  const settings = (fieldCategory: string, fieldName: string) => (
    <>
      <div className="flex flex-col gap-1">
        <label className={fieldLabel} htmlFor={`${fieldsId}-category`}>{t("manager:submissions.category.label")}</label>
        <Select id={`${fieldsId}-category`} className="w-full" value={fieldCategory} data-issue-path="category"
          onChange={(event) => setCategory(event.target.value as SubmissionCategory | "")}>
          <option value="">{t("manager:submissions.editor.noCategory")}</option>
          {fieldCategory && !SUBMISSION_CATEGORIES.some((key) => key === fieldCategory) && (
            <option value={fieldCategory}>{fieldCategory}</option>
          )}
          {SUBMISSION_CATEGORIES.map((key) => (
            <option key={key} value={key}>{t(`manager:submissions.category.${key}`)}</option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <label className={fieldLabel} htmlFor={`${fieldsId}-name`}>{t("manager:submissions.editor.gameName")}</label>
        <Input id={`${fieldsId}-name`} aria-describedby={`${fieldsId}-name-hint`} data-issue-path="submittedBy"
          value={fieldName} onChange={(event) => setName(event.target.value)} />
        <p id={`${fieldsId}-name-hint`} className="text-sm text-ink-subtle">{t("manager:submissions.editor.gameNameHint")}</p>
      </div>
    </>
  )
  const locked = !!viewing || phase === "approving"

  return (
    <Dialog.Root open onOpenChange={(next) => { if (!next) requestClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-overlay" />
        <Dialog.Content
          className="console-shell fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden bg-surface shadow-flat"
          aria-describedby={undefined}
          onInteractOutside={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            opener?.focus()
          }}
        >
          <header className="relative z-10 flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-3">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-lg font-semibold wrap-anywhere text-ink">
                {author ? t("manager:submissions.editor.by", { name: author }) : t("manager:submissions.editor.title")}
              </Dialog.Title>
              <p role="status" className="text-sm text-ink-subtle">
                {t(phase === "saving" ? "common:saving"
                  : phase === "approving" ? "manager:submissions.editor.approving"
                    : unsaved ? "manager:editor.unsavedChanges"
                      : savedOnce ? "manager:submissions.edited" : "quizz:status.saved")}
              </p>
            </div>
            {viewing ? (
              <Button type="button" variant="secondary" onClick={leavePreview}>{t("common:back")}</Button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="ghost" disabled={!!phase} onClick={requestClose}>{t("common:close")}</Button>
                {/* Add EditorPreview between Close and Save when E024 is available. */}
                <Button type="button" variant="secondary" disabled={!dirty || !!phase || conflict !== undefined}
                  onClick={() => void run(false)}>{t("common:save")}</Button>
                <fieldset className="contents" disabled={phase === "approving"}>
                  <ApproveTarget value={target} onChange={onTarget} />
                </fieldset>
                <Button type="button" disabled={!destination || !!phase || mediaBusy || conflict !== undefined}
                  onClick={() => void run(true)}>{t("manager:submissions.editor.approve")}</Button>
              </div>
            )}
          </header>
          {(notice || conflict !== undefined) && (
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-4 py-2">
              {notice && <p role="alert" className="text-status-offline-text">{t(notice)}</p>}
              {conflict !== undefined && !viewing && (
                <>
                  <Button type="button" variant="secondary" size="sm" disabled={!!phase || mediaBusy || deleted} onClick={() => {
                    if (mediaBusy || deleted) return
                    setPreview(newer ? latest : "loading")
                    if (!newer) socket.emit(EVENTS.MANAGER.LIST_SUBMISSIONS)
                  }}>{t("manager:submissions.editor.viewLatest")}</Button>
                  <Button type="button" variant="secondary" size="sm" disabled={overwriteVersion === undefined || !!phase}
                    onClick={() => void run(false, overwriteVersion)}>{t("manager:submissions.editor.saveMine")}</Button>
                </>
              )}
              {preview === "loading" && <p role="status">{t("manager:submissions.editor.loadingLatest")}</p>}
            </div>
          )}
          <div ref={frame} className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <fieldset className="contents" disabled={locked}
              onPointerDownCapture={locked ? (event) => event.stopPropagation() : undefined}
              onKeyDownCapture={locked ? (event) => event.stopPropagation() : undefined}
              onDropCapture={locked ? preventMediaInput : undefined}
              onPasteCapture={locked ? preventMediaInput : undefined}>
              {viewing ? (
                <QuizzEditorProvider key={versionOf(viewing)} initialData={{ id: viewing.id, subject: "", questions: [viewing.question] }}>
                  <QuestionEditor excludeTypes={["vokabelliste"]} settings={settings(viewing.category ?? "", viewing.submittedBy)} />
                </QuizzEditorProvider>
              ) : (
                <QuestionEditor excludeTypes={["vokabelliste"]} settings={settings(category, name)} onMediaBusyChange={setMediaBusy} />
              )}
            </fieldset>
          </div>
          <AlertDialog
            open={discardOpen || leaveBlocker.status === "blocked"}
            onOpenChange={(open) => {
              setDiscardOpen(open)
              if (!open) leaveBlocker.reset?.()
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              closeRequest.current?.focus()
            }}
            title={t("manager:editor.leaveTitle")}
            description={t("manager:catalog.discardDescription")}
            confirmLabel={t("manager:editor.discard")}
            onConfirm={leaveBlocker.proceed ?? onClose}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function SubmissionEditDialog(props: SubmissionEditDialogProps) {
  const { submission } = props
  return (
    <QuizzEditorProvider key={submission.id} initialData={{ id: submission.id, subject: "", questions: [submission.question] }}>
      <SubmissionEditor {...props} />
    </QuizzEditorProvider>
  )
}
