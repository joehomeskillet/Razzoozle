import { EVENTS } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Loader from "@razzoozle/web/components/Loader"
import { RichText } from "@razzoozle/web/components/RichText"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { Board } from "@razzoozle/web/features/game/phone/Board"
import { issueTarget } from "@razzoozle/web/features/quizz/components/issueTarget"
import { useMediaGeneration } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/useMediaGeneration"
import { QuizzEditorProvider, useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { isBlankQuestion } from "@razzoozle/web/features/quizz/questionTypeTransition"
import useScreenSize from "@razzoozle/web/hooks/useScreenSize"
import type { RouterHistory } from "@tanstack/react-router"
import { type SyntheticEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { flushSync } from "react-dom"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { newSubmissionId, prepareSubmission, SUBMISSION_ACK_MS } from "./submitAttempt"
import { clearSubmitDraft, readSubmitDraft, writeSubmitDraft } from "./submitDraft"
import { SubmitForm } from "./SubmitForm"
import { stepOfIssue, submitSteps, type SubmitType } from "./submitSteps"
import { SubmitSteps } from "./SubmitSteps"
import SubmitSuccessCard from "./SubmitSuccessCard"
import { fieldIssues, filledQuestion, mixAnswers } from "./submitValidation"

interface Props {
  token?: string
  history?: RouterHistory
}

type Status = "idle" | "offline" | "awaiting" | "retry" | "acknowledged" | "success"
interface Attempt {
  content?: string
  id: string
}

function SubmitInner({ token, history }: Props) {
  const [name, setName] = useState("")
  const { currentQuestion: q, updateQuestion, currentIndex, restoreQuestions } = useQuizzEditor()
  const [initial] = useState(q)
  const { socket, isConnected } = useSocket()
  const { t } = useTranslation(["submit", "quizz", "errors", "game"])
  const phone = useScreenSize().width < 768
  const steps = submitSteps(q.type ?? "choice")
  const [index, setIndex] = useState(0)
  const menu = index === -1
  const step = phone ? menu ? "preview" : steps[index] ?? "type" : undefined
  const [editing, setEditing] = useState(false)
  const mixed = useRef(false)
  const sentencePrompt = useRef<string>(undefined)
  const isAutoSentencePrompt = q.type === "sentence-builder" && q.question === sentencePrompt.current
  const [category, setCategory] = useState("")
  const [draft, setDraft] = useState(readSubmitDraft)
  const [notSaved, setNotSaved] = useState(false)
  const [invalidLink, setInvalidLink] = useState(false)
  const [status, setStatus] = useState<Status>("idle")
  const attempt = useRef<Attempt | null>(null)
  const resumedId = useRef<string | undefined>(undefined)
  const awaiting = status === "awaiting" || status === "acknowledged"
  const locked = awaiting || status === "offline"
  // An upload can finish after changing steps or rotating the device.
  const mediaTools = useMediaGeneration()
  const frame = useRef<HTMLFieldSetElement>(null)
  const [validationAttempt, setValidationAttempt] = useState(0)
  const validate = validationAttempt > 0

  const prepared = useMemo(() => prepareSubmission({
    submittedBy: name, question: filledQuestion(q), category,
  }), [q, category, name])
  const issues = useMemo(() => fieldIssues(prepared.ok ? [] : prepared.issues, q, phone), [prepared, q, phone])
  const visible = useMemo(() => new Map(
    [...issues].filter(([, issue]) => validate && (!step || stepOfIssue(issue, q) === step)),
  ), [issues, validate, q, step])

  useEffect(() => {
    if (token === undefined || !isConnected || !socket.connected) return
    let active = true
    socket.timeout(SUBMISSION_ACK_MS).emit(EVENTS.MANAGER.CHECK_SUBMIT_LINK, { token }, (err, result) => {
      if (active && !err && result && "ok" in result) setInvalidLink(!result.ok)
    })
    return () => { active = false }
  }, [token, isConnected, socket])

  function saveDraft(id?: string) {
    setNotSaved(!writeSubmitDraft({ question: q, category, id, mixed: mixed.current, autoSentencePrompt: isAutoSentencePrompt || undefined }))
  }

  useEffect(() => {
    if (draft || status === "success") return
    // Restoring the editor changes q once. Subsequent edits retire the submitted id.
    if (resumedId.current) {
      attempt.current = { id: resumedId.current }
      resumedId.current = undefined
      return
    }
    attempt.current = null
    const question = isAutoSentencePrompt ? "" : q.question
    if (isBlankQuestion({ ...q, question, solutions: undefined }, {
      booleanAnswers: [t("quizz:boolean.true"), t("quizz:boolean.false")],
    })) {
      clearSubmitDraft()
      setNotSaved(false)
      return
    }
    saveDraft()
  }, [q, category, draft, status === "success"])

  useEffect(() => {
    setStatus(current => current === "retry" ? "idle" : current)
  }, [name, category, q])

  useEvent(EVENTS.MANAGER.SUBMIT_SUCCESS, reply => {
    if (status === "awaiting" && attempt.current && reply?.id === attempt.current.id) setStatus("acknowledged")
  })

  function resetStep() {
    setIndex(0)
    history?.replace("/submit", { submitToken: token, submitStep: 0 })
  }

  // A pending upload can update the draft in the same render as the reply.
  useEffect(() => {
    if (status !== "acknowledged") return
    if (!prepared.ok || JSON.stringify(prepared.body) !== attempt.current?.content) {
      setStatus("idle")
      return
    }
    clearSubmitDraft()
    attempt.current = null
    setNotSaved(false)
    mixed.current = false
    sentencePrompt.current = undefined
    resetStep()
    setEditing(false)
    setValidationAttempt(0)
    setCategory("")
    restoreQuestions([initial])
    setStatus("success")
  }, [status, prepared])

  useEvent(EVENTS.MANAGER.SUBMISSION_ERROR, (message: string, id?: string) => {
    if (status !== "awaiting" || !id || id !== attempt.current?.id) return
    setStatus("idle")
    if (message === "errors:submission.unknownLink") setInvalidLink(true)
    else toast.error(t(message))
  })

  // A dropped socket reply must not leave the form disabled.
  useEffect(() => {
    if (status !== "awaiting") return
    const unconfirmed = () => setStatus(current => current === "awaiting" ? "retry" : current)
    if (!isConnected) return unconfirmed()
    const timer = window.setTimeout(unconfirmed, SUBMISSION_ACK_MS)
    return () => window.clearTimeout(timer)
  }, [status, isConnected])

  function send() {
    if (!prepared.ok || invalidLink || mediaTools.uploading) return
    const content = JSON.stringify(prepared.body)
    const previous = attempt.current
    const id = previous && (!previous.content || previous.content === content) ? previous.id : newSubmissionId()
    attempt.current = { id, content }
    saveDraft(id)
    if (!socket.connected) {
      setStatus("offline")
      return
    }
    setStatus("awaiting")
    socket.emit(EVENTS.MANAGER.SUBMIT_QUESTION, {
      ...prepared.body, id, ...(token === undefined ? {} : { token }),
    })
  }

  useEffect(() => {
    if (status === "offline" && isConnected && socket.connected && !invalidLink) send()
  }, [status, isConnected, socket, invalidLink])

  useEffect(() => history?.subscribe(({ action, location }) => {
    if (action.type === "PUSH" || action.type === "REPLACE" || location.state.submitToken !== token) return
    setStatus(current => current === "offline" ? "idle" : current)
    setValidationAttempt(0)
    setEditing(false)
    setIndex(q.question.trim() ? location.state.submitStep ?? 0 : 0)
  }), [history, token, q.question])

  const go = (to: number, edit = false) => {
    setIndex(to)
    setEditing(edit)
    setValidationAttempt(0)
    history?.push("/submit", { submitToken: token, submitStep: to })
  }

  const focus = () => {
    const root = frame.current
    if (!root) return
    const input = root.querySelector<HTMLElement>("textarea, input:not([type=file]), [data-issue-path]")
    const target = input ?? root.querySelector<HTMLElement>("h1[tabindex]")
    target?.focus()
  }

  function choose(type: SubmitType, patch: Partial<Question>) {
    flushSync(() => {
      setStatus("idle")
      if (type !== (q.type ?? "choice")) {
        if (isAutoSentencePrompt) patch.question = ""
        sentencePrompt.current = type === "sentence-builder" && !q.question.trim() ? t("submit:form.build") : undefined
        if (sentencePrompt.current !== undefined) patch.question = sentencePrompt.current
        updateQuestion(currentIndex, { ...patch, sentenceDraft: undefined })
        mixed.current = false
      }
      if (phone) go(editing && type === (q.type ?? "choice") ? steps.indexOf("preview") : 1)
      else {
        setIndex(0)
        setValidationAttempt(0)
      }
    })
    focus()
  }

  function next(booleanIndex?: number) {
    if (!step || locked) return
    const hasError = [...issues.values()].some(issue => stepOfIssue(issue, q) === step)
    if (hasError && booleanIndex === undefined) {
      showErrors()
      return
    }
    const allRight = step === "right" && q.type === "multiple-select" && q.solutions?.length === 4
    const to = editing || allRight ? steps.indexOf("preview") : index + 1
    if (steps[to] === "preview") {
      const invalid = steps.find(part => part !== "name" && [...issues.values()].some(issue => stepOfIssue(issue, q) === part))
      if (invalid && booleanIndex === undefined) {
        go(steps.indexOf(invalid), editing)
        showErrors()
        return
      }
    }
    // Focus while the tap is still active. Safari will not open a keyboard later.
    flushSync(() => {
      if (booleanIndex !== undefined && q.solutions?.[0] !== booleanIndex) {
        updateQuestion(currentIndex, { solutions: [booleanIndex] })
      }
      // A retry must also keep the order of answers first submitted on a laptop.
      if (steps[to] === "preview" && !attempt.current && !mixed.current && (!q.type || q.type === "choice" || q.type === "multiple-select")) {
        updateQuestion(currentIndex, mixAnswers(q))
        mixed.current = true
      }
      go(to)
    })
    focus()
  }

  function showErrors() {
    setValidationAttempt(count => count + 1)
  }

  useLayoutEffect(() => {
    const root = frame.current
    if (!root || !validate) return
    const pending = new Map<HTMLElement, string | null>()
    for (const [key] of visible) {
      const control = issueTarget(root, key.split("."))
      if (!control || control.getAttribute("aria-invalid") === "true") continue
      pending.set(control, control.getAttribute("aria-describedby"))
      control.setAttribute("aria-invalid", "true")
      const message = key === "solutions" && q.type !== "boolean" && !phone
        ? control.getAttribute("data-field-message") : "error-" + key
      if (message) control.setAttribute("aria-describedby", message)
    }
    return () => {
      for (const [control, description] of pending) {
        control.removeAttribute("aria-invalid")
        if (description) control.setAttribute("aria-describedby", description)
        else control.removeAttribute("aria-describedby")
      }
    }
  }, [visible, phone, validate, q.type])

  useLayoutEffect(() => {
    if (!validationAttempt) return
    const first = frame.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    first?.focus()
    first?.scrollIntoView({ block: "nearest" })
  }, [validationAttempt, step])

  const success = status === "success"
  const thanks = <SubmitSuccessCard name={name} onReset={() => setStatus("idle")} phone={phone} />
  if (success && phone) return thanks

  const notice = <>
    {invalidLink && <p role="alert" className="font-semibold text-status-offline-text">{t("errors:submission.unknownLink")}</p>}
    {notSaved && <p role="alert">{t("submit:form.notSaved")}</p>}
  </>
  if (draft) {
    const resume = () => {
      resetStep()
      resumedId.current = draft.id
      mixed.current = draft.mixed ?? false
      sentencePrompt.current = draft.autoSentencePrompt ? draft.question.question : undefined
      restoreQuestions([draft.question])
      setCategory(draft.category)
      setDraft(null)
      if (phone && draft.question.question.trim()) {
        // TanStack batches replace and push in the same tick.
        history?.flush()
        go(1)
      }
    }
    const content = <div className="mx-auto flex w-full max-w-md flex-col gap-4 p-4 text-ink">
      {notice}
      <h1 className="text-2xl font-semibold">{t("submit:form.started")}</h1>
      <p className="wrap-anywhere"><RichText text={draft.question.question} /></p>
      <Button onClick={resume}>{t("quizz:draft.resume")}</Button>
      <Button variant="secondary" onClick={() => { resetStep(); clearSubmitDraft(); setDraft(null) }}>{t("submit:form.fresh")}</Button>
    </div>
    return phone ? <div className="flex h-dvh flex-col"><Board tone="scene" above={content} /></div> : content
  }

  const blockInput = locked ? (event: SyntheticEvent) => event.stopPropagation() : undefined
  const sendButton = <>
    {status === "retry" && <p role="alert">{t("submit:form.unconfirmed")}</p>}
    <Button data-testid="submit-send" disabled={locked || invalidLink || mediaTools.uploading} aria-busy={awaiting}
      className="w-full md:w-auto" onClick={() => {
        if (locked) return
        if (!prepared.ok) {
          if (phone) {
            const part = steps.find(part => [...issues.values()].some(issue => stepOfIssue(issue, q) === part))
            if (part && part !== step) go(steps.indexOf(part))
          }
          showErrors()
        } else send()
      }}>
      {awaiting && <Loader className="size-5" />}
      <span>{t(awaiting ? "submit:form.submitting" : status === "retry" ? "submit:form.retryButton" : "submit:form.submitButton")}</span>
    </Button>
  </>

  return (
    <div className="relative flex min-h-0 flex-col overflow-hidden text-ink h-dvh">
      <fieldset ref={frame} disabled={locked} inert={locked}
        onPointerDownCapture={blockInput} onKeyDownCapture={blockInput}
        className="flex min-h-0 min-w-0 flex-1 flex-col disabled:pointer-events-none disabled:opacity-50">
        <SubmitSteps step={step} success={success} editing={editing} menu={menu} notice={notice} send={sendButton}
          onChoose={choose} onNext={() => next()}
          onBack={() => history ? history.back() : setIndex(menu ? steps.indexOf("preview") : index - 1)}
          onEdit={part => {
            flushSync(() => go(part ? steps.indexOf(part) : -1, !!part))
            if (part && part !== "type") focus()
          }}>
          {success ? thanks : <SubmitForm step={step} issues={visible} name={name} onName={setName} mediaTools={mediaTools}
            category={category} onCategory={setCategory}
            onBoolean={i => phone ? next(i) : updateQuestion(currentIndex, { solutions: [i] })} />}
        </SubmitSteps>
      </fieldset>
      {status === "offline" && <div className="flex flex-wrap items-center justify-center gap-3 bg-surface p-3">
        <p role="alert">{t("submit:form.offline")}</p>
        <Button onClick={() => setStatus("idle")}>{t("submit:form.cancelOffline")}</Button>
      </div>}
    </div>
  )
}

export default function SubmitPage(props: Props) {
  return (
    <QuizzEditorProvider isManager={false}>
      <SubmitInner {...props} />
    </QuizzEditorProvider>
  )
}
