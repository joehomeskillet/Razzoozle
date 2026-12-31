import { SUBMISSION_CATEGORIES } from "@razzoozle/common/constants"
import { autoGenerateChunks } from "@razzoozle/common/utils/chunks"
import { sliderToleranceRange } from "@razzoozle/common/utils/slider"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Select from "@razzoozle/web/components/Select"
import { RichText } from "@razzoozle/web/components/RichText"
import { EditorFeedbackContext } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import { focusNextField } from "@razzoozle/web/features/quizz/components/QuestionEditor/editorParts"
import { FormulaHelp } from "@razzoozle/web/features/quizz/components/QuestionEditor/FormulaHelp"
import { MathInput } from "@razzoozle/web/features/quizz/components/QuestionEditor/MathInput"
import QuestionEditorAnswers, { applyAnswerDraft } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorAnswers"
import type { useMediaGeneration } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/useMediaGeneration"
import QuestionEditorTitle from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorTitle"
import { useDecimalInput } from "@razzoozle/web/features/quizz/components/QuestionEditor/useDecimalInput"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { type ChangeEvent, useContext, useRef } from "react"
import { useTranslation } from "react-i18next"
import type { SubmitIssue } from "./submitAttempt"
import { suggestScale, type SubmitStep } from "./submitSteps"
import { NAME_INPUT_ID } from "./submitValidation"

interface Props {
  mediaTools: ReturnType<typeof useMediaGeneration>
  step?: SubmitStep
  issues: Map<string, SubmitIssue>
  name: string
  category: string
  onName: (name: string) => void
  onCategory: (category: string) => void
  onBoolean: (index: number) => void
}

/** The same draft drives the laptop fields and each phone step. */
export function SubmitForm({ mediaTools, step, issues, name, category, onName, onCategory, onBoolean }: Props) {
  const { t } = useTranslation()
  const { currentQuestion: q, updateQuestion, currentIndex } = useQuizzEditor()
  const feedback = useContext(EditorFeedbackContext)
  const { setMedia, uploadFile, uploading } = mediaTools
  const file = useRef<HTMLInputElement>(null)
  const previousCorrect = useRef<{ scope: string; value: number }>(undefined)
  const { type = "choice", answers = [], solutions = [], min, max, correct, unit, media } = q
  const update = (patch: Partial<typeof q>) => updateQuestion(currentIndex, patch)
  const scope = `${q.id}:${type}`
  const increment = q.step != null && q.step > 0 ? q.step : 1
  const changeCorrect = (value: number | undefined) => {
    if (value === undefined) {
      if (correct !== undefined) previousCorrect.current = { scope, value: correct }
      update({ correct: undefined })
      return
    }
    const last = correct ?? (previousCorrect.current?.scope === scope ? previousCorrect.current.value : undefined)
    previousCorrect.current = undefined
    const previous = last === undefined ? undefined : suggestScale(last)
    const manual = previous && (min !== previous.min || max !== previous.max)
    const scale = suggestScale(value)
    update({ correct: value, ...(manual ? { step: scale.step } : scale) })
  }
  const numbers = {
    correct: useDecimalInput(correct, changeCorrect, { allowNegative: true, increment, scope }),
    min: useDecimalInput(min, value => update({ min: value }), { allowNegative: true, increment, scope }),
    max: useDecimalInput(max, value => update({ max: value }), { allowNegative: true, increment, scope }),
  }
  const show = (part: SubmitStep) => !step || part === step
  const sentence = type === "sentence-builder"
  const question = sentence ? show("content") : show("question")
  const choices = type === "multiple-select" || type === "choice"
  const lesson = type === "micro-lesson"
  const error = (path: string, message = issues.get(path)?.message) => {
    return message && (
      <p id={`error-${path}`} role="alert" className="font-medium text-status-offline-text md:text-sm">
        {t(message)}
      </p>
    )
  }
  const props = (path: string, invalid = issues.has(path)) => ({
    "data-issue-path": path,
    "aria-invalid": invalid || undefined,
    "aria-describedby": invalid ? "error-" + path : undefined,
  })

  const numberField = (key: "correct" | "unit" | "min" | "max") => {
    const field = key === "unit" ? undefined : numbers[key]
    const message = field?.invalid ? "errors:quizz.sliderMissing" : issues.get(key)?.message
    return (
      <div className="min-w-0">
        <label className="flex flex-col gap-1">
          <span className="font-medium text-ink-muted md:text-sm">{t("quizz:slider." + key)}</span>
          <Input {...props(key, !!message)} name={key} {...(field?.input ?? {
            placeholder: t("quizz:slider.unitPlaceholder"),
            value: unit ?? "",
            onChange: ({ target }: ChangeEvent<HTMLInputElement>) => update({ unit: target.value }),
          })} />
        </label>
        {error(key, message)}
      </div>
    )
  }
  const range = min != null && max != null && correct != null && sliderToleranceRange(min, max, correct, q.step)
  const accepted = q.acceptedAnswers ?? []
  const variants = Math.min(20, Math.max(2, accepted.length + (accepted.at(-1)?.trim() ? 1 : 0)))

  const phoneAnswers = () => {
    const right = step === "right"
    const slots = Array.from({ length: 4 }, (_, i) => i)
    const marked = slots.filter(i => solutions.includes(i))
    const others = slots.filter(i => !solutions.includes(i))
    // A correction edits the original slot, including after the first shuffle.
    const available = right ? slots.filter(i => marked.includes(i) || !answers[i]?.trim()) : others
    const rows = right && type === "choice" ? (marked.length ? marked : available.slice(0, 1)) : available
    // On rotation the laptop may have filled every slot without marking a solution.
    const needsMark = right && rows.length < (type === "choice" ? 1 : 2)
    return (
      <div className="flex flex-col gap-2" onKeyDown={focusNextField}>
        {choices && (type !== "choice" || !right) && <p>{t(type === "choice" ? "submit:form.oneWrong" : right ? "submit:form.several" : "submit:form.optional")}</p>}
        {needsMark && others.filter(i => answers[i]?.trim()).map(i => (
          <Button key={i} variant="secondary" data-issue-path={`solutions.${i}`}
            aria-label={t("quizz:markAnswerCorrectLabel", { label: answers[i] })}
            onClick={() => update({ solutions: [...marked, i] })}>
            <RichText text={answers[i]!} />
          </Button>
        ))}
        {rows.map((index, row) => (
          <div key={index}>
            <MathInput {...props("answers." + index)} data-testid={`answer-input-${index}`}
              aria-label={t("quizz:answerInputLabel", { label: row + 1 })}
              placeholder={t("quizz:addAnswerPlaceholder")} text={answers[index] ?? ""}
              onText={text => {
                const next = applyAnswerDraft(slots.map(i => answers[i] ?? ""), index, text)
                const selected = right ? slots.filter(i => (marked.includes(i) || i === index) && (type === "choice" || next[i]?.trim())) : marked
                update({ answers: next, solutions: selected })
              }} />
            {error("answers." + index)}
          </div>
        ))}
        {error("solutions")}
        <FormulaHelp />
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-3 text-ink md:gap-2">
      {sentence && show("content") && (
        <div>
          <label className="sr-only md:not-sr-only md:mb-1 md:block md:text-sm md:font-medium" htmlFor="submit-sentence">{t("quizz:sentenceBuilder.sentenceLabel")}</label>
          <MathInput id="submit-sentence" {...props("sentenceDraft")} data-testid="sentence-builder-sentence"
            placeholder={t("quizz:sentenceBuilder.sentencePlaceholder")}
            text={q.sentenceDraft ?? q.chunks?.join(" ") ?? ""}
            onText={text => update({ sentenceDraft: text, chunks: autoGenerateChunks(text) })} />
          {error("sentenceDraft")}
          <div className="mt-2 flex flex-wrap gap-2">
            {q.chunks?.map((chunk, index) => chunk && <span key={index} className="max-w-full rounded-lg bg-surface-3 px-2 py-1 wrap-anywhere"><RichText text={chunk} /></span>)}
          </div>
        </div>
      )}
      {question && (
        <div id="submit-section-question">
          <QuestionEditorTitle label={step && !sentence ? undefined : t("quizz:question.inputLabel")} />
          {error("question")}
        </div>
      )}
      {!step && (choices || type === "poll") && (
        <div id="submit-section-answers">
          <EditorFeedbackContext.Provider value={{ ...feedback, issue: issues.has("solutions") ? {
            questionId: q.id, path: ["solutions"], message: t(issues.get("solutions")!.message),
          } : null }}>
            <QuestionEditorAnswers />
          </EditorFeedbackContext.Provider>
          {[...issues.keys()].filter(key => key.startsWith("answers.")).map(key => <div key={key}>{error(key)}</div>)}
        </div>
      )}
      {((choices && (step === "right" || step === "wrong")) || (step === "content" && type === "poll")) && phoneAnswers()}
      {type === "boolean" && show("right") && (
        <div className="flex flex-col gap-2">
          {!step && <p>{t("submit:form.boolean")}</p>}
          <div className="grid grid-cols-2 gap-2">
            {answers.map((answer, index) => (
              <Button key={index} variant="secondary" data-issue-path={`solutions.${index}`}
                aria-pressed={solutions.includes(index)} className="aria-pressed:border-ink aria-pressed:bg-surface-3"
                onClick={() => onBoolean(index)}>{answer}</Button>
            ))}
          </div>
          {error("solutions")}
        </div>
      )}
      {type === "type-answer" && show("right") && (
        <div onKeyDown={focusNextField}>
          <div className="grid gap-2 md:grid-cols-2">
            {Array.from({ length: variants }, (_, i) => (
              <div key={i}>
                <label className="flex flex-col gap-1 font-medium md:text-sm">
                  {t(i ? "quizz:typeAnswer.addAcceptedAnswer" : "submit:form.right")}
                  <Input {...props("acceptedAnswers." + i)} value={accepted[i] ?? ""}
                    onChange={e => update({ acceptedAnswers: applyAnswerDraft(Array.from({ length: variants }, (_, j) => accepted[j] ?? ""), i, e.target.value) })} />
                </label>
                {error("acceptedAnswers." + i)}
              </div>
            ))}
          </div>
          <p className="mt-1 md:text-sm">{t("submit:form.case")}</p>
        </div>
      )}
      {type === "slider" && (
        <div onKeyDown={focusNextField} className="grid grid-cols-2 gap-2">
          {show("right") && <>{numberField("correct")}{numberField("unit")}</>}
          {show("scale") && <>
            {numberField("min")}{numberField("max")}
            {range && <p className="col-span-2 md:text-sm">{t("quizz:slider.acceptedRange", range)} {unit}</p>}
          </>}
        </div>
      )}
      {lesson && show("content") && (
        <div>
          <MathInput {...props("answers.0")} multiline rows={5} aria-label={t("submit:form.content")}
            text={answers.join("\n\n")} onText={text => update({ answers: text.split("\n\n") })} />
          {error("answers.0")}
          <p className="md:text-sm">{t("submit:form.paragraph")}</p>
          {step && <FormulaHelp />}
        </div>
      )}
      {question && (
        <div className="flex flex-wrap items-center gap-2" onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.preventDefault()
            const image = event.dataTransfer.files[0]
            if (image && !uploading) uploadFile(image)
          }}>
          <input hidden type="file" ref={file} accept="image/jpeg,image/png,image/webp" onChange={({ target }) => {
            const image = target.files?.[0]
            if (image) uploadFile(image)
            target.value = ""
          }} />
          {media && <img className="size-12 rounded-lg object-contain" alt={t("quizz:question.media.alt")} src={media.url} />}
          <Button variant="secondary" data-testid="media-upload" data-issue-path="media" disabled={uploading}
            onClick={() => file.current?.click()}>
            {t(uploading ? "quizz:question.media.uploading" : media ? "quizz:media.replace" : "submit:form.picture")}
          </Button>
          {media && <Button variant="ghost" disabled={uploading} onClick={() => setMedia()}>{t("quizz:media.remove")}</Button>}
          {error("media")}
        </div>
      )}
      {show("name") && (
        <div className="grid gap-x-3 gap-y-2 md:grid-cols-2">
          <div>
            <label htmlFor={NAME_INPUT_ID} className="mb-1 block font-medium md:text-sm">{t("submit:form.namePlaceholder")}</label>
            <Input {...props("submittedBy")} id={NAME_INPUT_ID} value={name} autoComplete="name"
              aria-describedby={issues.has("submittedBy") ? "error-submittedBy" : "submit-name-hint"}
              onChange={e => onName(e.target.value)} className="w-full" />
            {error("submittedBy")}
          </div>
          <p id="submit-name-hint" className="md:order-last md:col-span-2 md:text-sm">{t("submit:form.nameHint")}</p>
          <label className="flex min-w-0 flex-col gap-1 font-medium md:text-sm">
            {t("submit:category.label")}
            <Select id="submit-category" value={category} onChange={e => onCategory(e.target.value)} className="w-full">
              <option value="">—</option>
              {SUBMISSION_CATEGORIES.map(cat => <option key={cat} value={cat}>{t("submit:category." + cat)}</option>)}
            </Select>
          </label>
        </div>
      )}
    </div>
  )
}
