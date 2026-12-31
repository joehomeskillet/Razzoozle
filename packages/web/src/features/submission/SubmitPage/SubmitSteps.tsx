import type { Question } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import { Brand } from "@razzoozle/web/components/Background"
import Button from "@razzoozle/web/components/Button"
import LanguageSwitcher from "@razzoozle/web/components/LanguageSwitcher"
import { RichText } from "@razzoozle/web/components/RichText"
import { Board } from "@razzoozle/web/features/game/phone/Board"
import { rowBodyFocusState, rowSelectedState, rowShellPadding } from "@razzoozle/web/features/manager/components/console/rowStyles"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { PhonePreview } from "@razzoozle/web/features/quizz/preview/PhonePreview"
import { buildTypePatch, getClearedNonEmptyFields } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { TYPE_GROUPS, TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import clsx from "clsx"
import { ChevronRight } from "lucide-react"
import { useMemo, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { previewPayload } from "./localPreview"
import { isSubmitType, splitAnswers, submitSteps, type SubmitStep, type SubmitType } from "./submitSteps"
import { filledQuestion } from "./submitValidation"

const types = TYPE_GROUPS.flatMap(column => column.flatMap(group => group.types)).filter(isSubmitType)

interface Props {
  step?: SubmitStep
  success: boolean
  editing: boolean
  menu: boolean
  children: ReactNode
  notice: ReactNode
  send: ReactNode
  onChoose: (type: SubmitType, patch: Partial<Question>) => void
  onNext: () => void
  onBack: () => void
  onEdit: (part?: SubmitStep) => void
}

export function SubmitSteps({ step, success, editing, menu, children, send, notice, onChoose, onNext, onBack, onEdit }: Props) {
  const { currentQuestion: q } = useQuizzEditor()
  const { theme } = useThemeStore()
  const { t } = useTranslation()
  const [pending, setPending] = useState<SubmitType>()
  const type = q.type ?? "choice"
  const steps = submitSteps(type)
  const preview = !success && (!step || step === "preview" && !menu)
  const payload = useMemo(() => preview ? previewPayload(filledQuestion(q)) : null, [preview, q])
  const answers = splitAnswers(q)
  const title = (part: SubmitStep) => {
    if (part === "question" && type === "boolean") return t("submit:form.statement")
    if (part === "question" && type === "micro-lesson") return t("submit:form.topic")
    if (part === "content" && type === "sentence-builder") return t("quizz:sentenceBuilder.sentenceLabel")
    if (part === "content" && type === "poll") return t("quizz:canvas.answers")
    if (part === "right" && type === "boolean") return t("submit:form.boolean")
    if (part === "right" && type === "slider") return t("quizz:slider.correct")
    return t("submit:form." + part)
  }

  const choose = (next: SubmitType, confirmed = false) => {
    const options = { booleanAnswers: [t("quizz:boolean.true"), t("quizz:boolean.false")] as [string, string] }
    const patch = buildTypePatch(q, next, options)
    if (next !== type) {
      if (next === "word-cloud" || next === "brainstorm") patch.answers = undefined
      if (next === "micro-lesson" && !patch.answers?.some(a => a.trim())) patch.answers = []
      if (next === "sentence-builder") {
        patch.chunks = []
        if (!q.question.trim()) patch.question = t("submit:form.build")
      }
      if (!confirmed && getClearedNonEmptyFields(q, patch, options).length) {
        setPending(next)
        return
      }
    }
    setPending(undefined)
    onChoose(next, patch)
  }
  const list = (
    <nav aria-label={t("quizz:question.config.questionType")} className="flex min-w-0 flex-col border-t-2 border-ink max-md:-mx-5">
      {types.map((id) => {
        const active = !step && id === type
        return (
          <Button key={id} variant="ghost" type="button" data-testid={`question-type-option-${id}`}
            aria-current={active || undefined} onClick={() => choose(id)}
            classNameContent="w-full text-left"
            className={clsx(rowShellPadding, rowBodyFocusState, active ? [rowSelectedState, "hover:bg-accent-tint!"] : "hover:bg-surface-3",
              "rounded-none border-b-2 border-ink leading-tight font-medium text-ink no-underline max-md:px-5")}>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{t(TYPE_META_BY_ID[id].labelKey)}</span>
              <span className="block text-ink-medium md:text-sm">{t(TYPE_META_BY_ID[id].descKey)}</span>
            </span>
            {/* Only a phone leads on to the next screen. */}
            <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-muted md:hidden" />
          </Button>
        )
      })}
      {pending && <AlertDialog open onOpenChange={open => { if (!open) setPending(undefined) }}
        title={t("quizz:typechange.confirmTitle")} description={t("quizz:typechange.genericWarning")}
        confirmLabel={t("quizz:typechange.confirmButton")} onConfirm={() => choose(pending, true)} />}
    </nav>
  )
  const phone = payload && (
    <div className="mx-auto w-fit max-w-full">
      <PhonePreview payload={payload} title={title("preview")} />
    </div>
  )
  if (!step) return (
    <>
      <header className="flex shrink-0 items-center gap-4 border-b-2 border-ink bg-surface px-5 py-2">
        <Brand theme={theme} compact />
        <h1 className="mr-auto text-xl font-semibold">{t("submit:form.title")}</h1>
        <LanguageSwitcher />
      </header>
      <div className="mx-auto flex min-h-0 w-full max-w-7xl flex-1 gap-3 p-3 lg:gap-5">
        {!success && <aside className="console-scroll w-44 shrink-0 overflow-y-auto lg:w-70 xl:w-78">
          <h2 className="mb-1 px-4 text-lg font-semibold">{t("quizz:question.config.questionType")}</h2>
          {list}
        </aside>}
        <main className="console-scroll min-w-0 flex-1 overflow-y-auto rounded-theme bg-surface px-3 py-2">
          {notice}
          {children}
          {!success && <div className="mt-2 flex flex-wrap items-center gap-3">{send}</div>}
        </main>
        {!success && <aside className="console-scroll w-61 shrink-0 overflow-y-auto lg:w-70">
          <h2 className="mb-3 text-lg font-semibold">{title("preview")}</h2>
          {phone}
        </aside>}
      </div>
    </>
  )

  const first = step === "type"
  const summary: Partial<Record<SubmitStep, string>> = {
    type: t(TYPE_META_BY_ID[type].labelKey), question: q.question,
    right: q.acceptedAnswers?.join(", ") ?? (q.correct != null ? `${q.correct} ${q.unit ?? ""}` : answers.right.join(", ")),
    wrong: answers.wrong.join(", "), content: q.chunks?.join(" ") ?? q.answers?.join(", "),
    scale: `${q.min} – ${q.max}`,
  }
  const header = (
    <header className="flex min-h-11 items-center justify-between gap-2">
      {first ? <><span className="font-semibold">{t("submit:form.title")}</span><LanguageSwitcher /></> : <>
        <Button variant="ghost" onClick={onBack}>{t("common:back")}</Button>
        <span>{steps.indexOf(step)} / {steps.length - 1}</span>
      </>}
    </header>
  )
  const overview = menu && steps.slice(0, -2).filter(part => part !== "wrong" || answers.right.length < 4).map(part => (
    <Button key={part} variant="secondary" data-testid={"edit-" + part} onClick={() => onEdit(part)}
      className="w-full justify-start text-left">
      <span className="block min-w-0 wrap-anywhere">{title(part)} <RichText text={summary[part] ?? ""} /></span>
    </Button>
  ))
  return (
    <Board tone="scene" typing={!first && !preview && !menu} edge={33}
      above={<div className="mb-auto flex min-w-0 flex-col gap-3">
        {header}
        {notice}
        {["right", "wrong", "scale"].includes(step) && <p className="phone-text wrap-anywhere"><RichText text={q.question} /></p>}
        <h1 className="phone-question" tabIndex={-1}>{menu ? t("submit:form.edit") : title(step)}</h1>
        {first ? list : menu ? overview : preview ? phone : children}
      </div>}
      bar={!first && !menu && (
        step === "name" ? send : <>
          {preview && <Button variant="secondary" data-testid="submit-edit" onClick={() => onEdit()}>{t("submit:form.edit")}</Button>}
          {!(step === "right" && type === "boolean") && (
            <Button className="ml-auto" data-testid="submit-next" onClick={onNext}>
              {editing ? title("preview") : t("common:next")}
            </Button>
          )}
        </>
      )}
    />
  )
}
