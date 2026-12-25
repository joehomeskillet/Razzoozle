import { EVENTS, SUBMISSION_CATEGORIES } from "@razzoozle/common/constants"
import type { SubmissionCategory } from "@razzoozle/common/constants"
import { dropEmptyAnswers } from "@razzoozle/common/utils/dropEmptyAnswers"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import LanguageSwitcher from "@razzoozle/web/components/LanguageSwitcher"
import Loader from "@razzoozle/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import QuestionEditorAcceptedAnswers from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorAcceptedAnswers"
import QuestionEditorAnswers from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorAnswers"
import QuestionEditorConfig from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig"
import QuestionEditorMedia from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia"
import QuestionEditorSentence from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorSentence"
import QuestionEditorTitle from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorTitle"
import {
  QuizzEditorProvider,
  useQuizzEditor,
} from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { adoptPendingEntry } from "@razzoozle/web/features/quizz/pendingEntry"
import { TYPE_META, type QuestionTypeKey } from "@razzoozle/web/lib/questionTypeMeta"
import QuestionMarksField from "@razzoozle/web/features/submission/QuestionMarksField"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { Brand } from "@razzoozle/web/components/Background"
import { motion, useReducedMotion } from "motion/react"
import { type SyntheticEvent, useCallback, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import {
  newSubmissionId,
  prepareSubmission,
  SUBMISSION_ACK_MS,
} from "./submitAttempt"
import RevealSection from "./RevealSection"
import SubmitSuccessCard from "./SubmitSuccessCard"
import {
  ANSWERS_SECTION_ID,
  type InvalidTarget,
  NAME_ERROR_ID,
  NAME_INPUT_ID,
  QUESTION_SECTION_ID,
  resolveInvalidTarget,
  SETTINGS_SECTION_ID,
} from "./submitValidation"

// Types this page has inputs for. Everything else is hidden from the selector,
// including types added later.
const SUBMITTABLE_TYPES: readonly QuestionTypeKey[] = [
  "choice",
  "boolean",
  "multiple-select",
  "poll",
  "word-cloud",
  "brainstorm",
  "confidence",
  "micro-lesson",
  "slider",
  "type-answer",
  "sentence-builder",
]

const EXCLUDED_TYPES = TYPE_META.map((meta) => meta.id).filter(
  (id) => !SUBMITTABLE_TYPES.includes(id),
)

interface SubmitInnerProps {
  onReset: () => void
  /** Names the teacher who receives the question. Without it only admins see it. */
  token?: string
}

const SubmitInner = ({ onReset, token }: SubmitInnerProps) => {
  const { currentQuestion } = useQuizzEditor()
  const { theme } = useThemeStore()
  const { socket, isConnected } = useSocket()
  const { t } = useTranslation()
  const reducedMotion = useReducedMotion()
  const [submittedBy, setSubmittedBy] = useState("")
  // WP-17 — optional public topic category; sibling of the question (not nested
  // in it). "" means "no category" and is simply omitted from the payload.
  const [category, setCategory] = useState<SubmissionCategory | "">("")
  const [status, setStatus] = useState<"idle" | "awaiting" | "retry" | "acknowledged" | "success">("idle")
  const [fieldError, setFieldError] = useState<{
    message: string
    target: InvalidTarget
    field: string
  } | null>(null)
  const attempt = useRef<{ id: string; content: string } | null>(null)
  const awaiting = status === "awaiting" || status === "acknowledged"

  const prepareDraft = useCallback(() => {
    const { id: _id, ...edited } = currentQuestion
    const { question: rest, issue } = adoptPendingEntry(edited)
    if (issue) return { ok: false as const, message: issue.message, path: ["question", ...issue.path] }
    // Trim unfilled answer slots (the editor defaults to four) so a 2–3 answer
    // question doesn't fail validation on the empty trailing slots.
    const question = dropEmptyAnswers(rest)
    return prepareSubmission({ submittedBy, question, category })
  }, [submittedBy, category, currentQuestion])

  const isSlider = currentQuestion.type === "slider"
  const isTypeAnswer = currentQuestion.type === "type-answer"
  const isSentenceBuilder = currentQuestion.type === "sentence-builder"

  useEffect(() => {
    setFieldError((error) => (error?.target === "name" ? error : null))
  }, [currentQuestion])

  // Clear the missing-confirmation notice when the draft is edited.
  useEffect(() => {
    setStatus((current) => current === "retry" ? "idle" : current)
  }, [submittedBy, category, currentQuestion])

  useEvent(EVENTS.MANAGER.SUBMIT_SUCCESS, (reply) => {
    if (status === "awaiting" && attempt.current && reply?.id === attempt.current.id) {
      setStatus("acknowledged")
    }
  })

  // A pending upload can update the draft in the same render as the reply.
  useEffect(() => {
    if (status !== "acknowledged") return
    const prepared = prepareDraft()
    const matches = prepared.ok && JSON.stringify(prepared.body) === attempt.current?.content
    setStatus(matches ? "success" : "idle")
  }, [status, prepareDraft])

  useEvent(EVENTS.MANAGER.SUBMISSION_ERROR, (message: string, id?: string) => {
    if (status !== "awaiting" || !id || id !== attempt.current?.id) return
    setStatus("idle")
    toast.error(t(message))
  })

  // A dropped socket reply must not leave the form disabled.
  useEffect(() => {
    if (!awaiting) return
    const unconfirmed = () => setStatus((current) => current === "awaiting" ? "retry" : current)
    if (!isConnected) return unconfirmed()
    const timer = window.setTimeout(unconfirmed, SUBMISSION_ACK_MS)
    return () => window.clearTimeout(timer)
  }, [awaiting, isConnected])

  const handleSubmit = () => {
    if (awaiting) return
    const prepared = prepareDraft()

    if (!prepared.ok) {
      const target = resolveInvalidTarget(prepared.path, prepared.message)

      const field = String(prepared.path[1] ?? "")

      setFieldError({ message: prepared.message, target, field })
      const scrollOptions: ScrollIntoViewOptions = {
        behavior: reducedMotion ? "auto" : "smooth",
        block: "center",
      }

      // Scroll+focus the first invalid field so the user lands on it. The name
      // input can take focus directly; the editor sub-fields live in child
      // components we don't own, so we scroll their section into view and let
      // focus-within highlight the control inside.
      if (target === "name") {
        const nameInput = document.getElementById(NAME_INPUT_ID)
        nameInput?.scrollIntoView(scrollOptions)
        nameInput?.focus()
      } else if (target === "settings") {
        const input = document
          .getElementById(SETTINGS_SECTION_ID)
          ?.querySelector<HTMLElement>(`[name="${field}"]`)
        // Focus first and without its own scrolling, which would cut the smooth one short.
        input?.focus({ preventScroll: true })
        input?.scrollIntoView(scrollOptions)
      } else {
        const sectionId =
          target === "answers" ? ANSWERS_SECTION_ID : QUESTION_SECTION_ID
        const section = document.getElementById(sectionId)
        section?.scrollIntoView(scrollOptions)
        // Move focus to the first focusable control inside the section so
        // keyboard users land on the offending field, not just see it.
        section
          ?.querySelector<HTMLElement>(
            "input, textarea, [contenteditable='true']",
          )
          ?.focus()
      }

      return
    }

    setFieldError(null)
    if (!socket.connected) {
      setStatus("retry")
      return
    }
    const content = JSON.stringify(prepared.body)
    if (attempt.current?.content !== content) {
      attempt.current = { id: newSubmissionId(), content }
    }
    setStatus("awaiting")
    socket.emit(EVENTS.MANAGER.SUBMIT_QUESTION, {
      ...prepared.body,
      id: attempt.current.id,
      ...(token === undefined ? {} : { token }),
    })
  }

  const handleReset = () => {
    setSubmittedBy("")
    setCategory("")
    setStatus("idle")
    setFieldError(null)
    onReset()
  }

  // Clear a standing name error as soon as the user edits the field, mirroring
  // the subject-field pattern in QuizzEditorHeader.
  const handleNameChange = (value: string) => {
    setSubmittedBy(value)

    if (fieldError?.target === "name") {
      setFieldError(null)
    }
  }

  const nameInvalid = fieldError?.target === "name"
  const editorError = fieldError && !nameInvalid && (
    <p
      role="alert"
      className="rounded-lg bg-state-wrong-soft px-3 py-2 text-sm font-semibold text-field-ink"
    >
      {t(fieldError.message)}
    </p>
  )
  const blockInput = awaiting ? (event: SyntheticEvent) => event.stopPropagation() : undefined

  if (status === "success") {
    return (
      <SubmitSuccessCard
        reducedMotion={reducedMotion}
        t={t}
        handleReset={handleReset}
      />
    )
  }

  return (
    <motion.section
      initial={reducedMotion ? false : { opacity: 0, y: 16 }}
      animate={reducedMotion ? undefined : { opacity: 1, y: 0 }}
      transition={
        reducedMotion ? undefined : { duration: 0.32, ease: "easeOut" }
      }
      className="relative z-10 flex max-h-[92vh] min-h-0 w-full max-w-6xl flex-col overflow-hidden rounded-3xl bg-gray-50 shadow-2xl supports-[height:100svh]:max-h-[92svh]"
    >
      {/* Branded header band — same treatment as the /manager/config console. */}
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2 font-bold text-gray-900">
            <Brand theme={theme} compact />
          </div>
          <span aria-hidden className="hidden h-5 w-px bg-gray-300 sm:block" />
          <h1 className="hidden truncate text-lg font-semibold text-gray-700 sm:block">
            {t("submit:form.title")}
          </h1>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <LanguageSwitcher />
        </div>
        <h1 className="w-full truncate text-base font-semibold text-gray-700 sm:hidden">
          {t("submit:form.title")}
        </h1>
      </header>

      {/* Body wrapper — owns the flex sizing for the single scroll owner. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* Sunken gray surface so the white form cards read clearly. This is
            the single scroll owner. Extra pb keeps the last block clear of the
            sticky submit bar. */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-gray-50 p-4 pb-10 [scrollbar-width:none] sm:p-6 sm:pb-12 [&::-webkit-scrollbar]:hidden">
          <p className="mb-4 text-sm leading-6 text-gray-600">
            {t("submit:form.subtitle")}
          </p>

        {/*
          Two INDEPENDENT columns at xl (not a row-aligned grid): the old
          grid tied each row's height to the tallest cell, stranding the short
          "Name" card with a huge gap before "Media" and reflowing that shared
          row on every question-type switch. Independent flex columns size on
          their own content, so there is no cross-column gap and the secondary
          column never jumps when the answers reflow. Mobile stacks them in
          logical order: name, question type, question, answers, media, settings.
        */}
        <fieldset
          disabled={awaiting}
          inert={awaiting}
          onPointerDownCapture={blockInput}
          onKeyDownCapture={blockInput}
          className="flex min-w-0 shrink-0 flex-col gap-4 disabled:pointer-events-none disabled:opacity-50 xl:flex-row xl:items-start xl:gap-6"
        >
          {/* Primary column — the question itself. */}
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <RevealSection index={0} label={t("submit:form.section.name")}>
              <div className="rounded-2xl bg-white p-2 shadow-sm">
                <label htmlFor={NAME_INPUT_ID} className="sr-only">
                  {t("submit:form.namePlaceholder")}
                </label>
                <Input
                  id={NAME_INPUT_ID}
                  value={submittedBy}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder={t("submit:form.namePlaceholder")}
                  className="min-h-11 w-full rounded-xl"
                  autoComplete="name"
                  aria-invalid={nameInvalid ? true : undefined}
                  aria-describedby={nameInvalid ? NAME_ERROR_ID : undefined}
                />
                {nameInvalid && fieldError && (
                  <p
                    id={NAME_ERROR_ID}
                    role="alert"
                    className="mt-1.5 rounded-lg bg-state-wrong-soft px-3 py-2 text-xs font-semibold text-field-ink"
                  >
                    {t(fieldError.message)}
                  </p>
                )}
              </div>
            </RevealSection>

            <RevealSection index={1} label={t("quizz:question.config.questionType")}>
              <div className="rounded-2xl bg-surface p-4 shadow-sm">
                <QuestionEditorConfig section="type" excludeTypes={EXCLUDED_TYPES} />
              </div>
            </RevealSection>

            <RevealSection
              id={QUESTION_SECTION_ID}
              index={2}
              label={t("submit:form.section.question")}
            >
              {fieldError?.target === "question" && editorError}
              <QuestionEditorTitle />
            </RevealSection>

            {!isSlider && !isTypeAnswer && !isSentenceBuilder && (
              <RevealSection
                id={ANSWERS_SECTION_ID}
                index={3}
                label={t("submit:form.section.answers")}
              >
                {fieldError?.target === "answers" && editorError}
                <div className="w-full overflow-hidden [&>div>div:nth-child(2)]:grid-cols-1 sm:max-xl:[&>div>div:nth-child(2)]:grid-cols-2">
                  <QuestionEditorAnswers />
                </div>
              </RevealSection>
            )}

            {isTypeAnswer && (
              <RevealSection
                id={ANSWERS_SECTION_ID}
                index={3}
                label={t("submit:form.section.answers")}
              >
                {fieldError?.target === "answers" && editorError}
                <QuestionEditorAcceptedAnswers />
              </RevealSection>
            )}

            {isSentenceBuilder && (
              <RevealSection
                id={ANSWERS_SECTION_ID}
                index={3}
                label={t("submit:form.section.answers")}
              >
                {fieldError?.target === "answers" && editorError}
                <QuestionEditorSentence />
              </RevealSection>
            )}
          </div>

          {/* Secondary column — media + settings (stable across type switches). */}
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <RevealSection index={4} label={t("submit:form.section.media")}>
              <div className="overflow-hidden rounded-2xl bg-white shadow-sm [&_audio]:max-w-full [&_img]:max-w-full [&_video]:max-w-full [&>div]:min-h-0">
                <QuestionEditorMedia />
              </div>
            </RevealSection>

            <RevealSection
              id={SETTINGS_SECTION_ID}
              index={5}
              label={t("submit:form.section.settings")}
            >
              <div className="rounded-2xl bg-surface p-4 shadow-sm">
                <QuestionEditorConfig
                  section="details"
                  issue={fieldError?.target === "settings" ? fieldError : undefined}
                />
              </div>
            </RevealSection>

            {/* WP-17 — optional public topic category. A sibling of the
                question, rides the submission payload (not the question). */}
            <RevealSection
              index={6}
              label={t("submit:category.label", {
                defaultValue: "Kategorie (optional)",
              })}
            >
              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <label htmlFor="submit-category" className="sr-only">
                  {t("submit:category.label", {
                    defaultValue: "Kategorie (optional)",
                  })}
                </label>
                <select
                  id="submit-category"
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as SubmissionCategory | "")
                  }
                  className="focus-visible:outline-primary min-h-11 w-full rounded-xl bg-white px-3 py-2 text-gray-900 outline-1 -outline-offset-1 outline-gray-200 focus-visible:outline-2 focus-visible:-outline-offset-2"
                >
                  <option value="">—</option>
                  {SUBMISSION_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {t(`submit:category.${cat}`, { defaultValue: cat })}
                    </option>
                  ))}
                </select>
              </div>
            </RevealSection>
          </div>
        </fieldset>
        </div>

      </div>

      {/* Footer submit bar — pinned to the panel bottom. */}
      <div className="shrink-0 border-t border-gray-200 bg-white px-4 py-3 sm:px-6">
        {status === "retry" && (
          <p role="alert" className="mb-2 text-center text-sm font-semibold text-ink">
            {t("submit:form.unconfirmed")}
          </p>
        )}
        <Button
          onClick={handleSubmit}
          disabled={awaiting}
          aria-busy={awaiting}
          className="min-h-11 w-full rounded-xl xl:mx-auto xl:block xl:max-w-lg"
          size="md"
        >
          {awaiting && <Loader className="size-5" />}
          <span>
            {awaiting
              ? t("submit:form.submitting")
              : status === "retry" ? t("submit:form.retryButton") : t("submit:form.submitButton")}
          </span>
        </Button>
      </div>
    </motion.section>
  )
}

const SubmitPage = ({ token }: { token?: string }) => {
  const [formKey, setFormKey] = useState(0)

  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center overflow-hidden p-3 sm:p-5">
      {/* Warm cream front-of-house field behind everything — the /submit page
          is part of the pre-game ENTRY, so it shares the same `.cream-field`
          surface (cream background + soft glows) as the rest of the game.
          The white form cards sit on top unchanged. */}
      <div className="cream-field absolute inset-0 -z-10 overflow-hidden" />

      {/* Playful field of popping "?" glyphs — sits behind the form surface. */}
      <QuestionMarksField />

      <QuizzEditorProvider key={formKey} isManager={false}>
        <SubmitInner token={token} onReset={() => setFormKey((k) => k + 1)} />
      </QuizzEditorProvider>
    </div>
  )
}

export default SubmitPage
