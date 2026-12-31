import type { Slot } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Markdown from "@razzoozle/web/components/Markdown"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { useContext, useId, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { v7 as uuid } from "uuid"
import { fromGaps, readGaps, toGaps } from "../../gaps"
import { activeField, fromField, type FieldState } from "../../markedField"
import { MAX_OPTIONS, withoutOption } from "../../pairs"
import { EditorFeedbackContext } from "../QuizzEditorHeader"
import { AddButton, EditorCard, FieldIssue, RemoveButton, UndoNotice } from "./editorParts"
import { MarkedInput } from "./MarkedInput"
import { MathInput } from "./MathInput"

const MAX_SLOTS = 8

const QuestionEditorFillBlank = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")

  const message = useId()
  const sentence = useRef<HTMLTextAreaElement>(null)
  const { issue } = useContext(EditorFeedbackContext)
  const [selectFirst, setSelectFirst] = useState(false)
  const [removed, setRemoved] = useState<FieldState | { id: string; slot: Slot } | null>(null)
  const [{ state, choices }, setDraft] = useState(() => {
    const { segments = [], slots = [] } = currentQuestion
    // An untouched type-picker template has no marked word yet.
    const empty = slots.length === 1 && segments.every(s => !s) && slots[0].options.every(s => !s)
    const saved = empty ? [] : slots
    const ids = saved.map(() => uuid())
    return {
      state: toGaps(segments, ids, saved),
      choices: new Map(saved.map((slot, i) => [ids[i], slot])),
    }
  })

  const gaps = state.marks.filter(mark => mark.kind === "gap")
  // Derive choices while typing so undo can restore the saved distractors.
  const visibleChoices = readGaps(state, choices).choices
  const persist = (next: FieldState, options = choices) => {
    setDraft({ state: next, choices: options })
    updateQuestion(currentIndex, fromGaps(next, options))
  }
  const setSlot = (id: string, slot: Slot) => {
    const draftChoices = new Map([...choices, ...visibleChoices]).set(id, slot)
    for (const [gapId, visible] of visibleChoices) {
      if (visible.options[visible.correctIndex]?.trim()) continue
      const previous = choices.get(gapId)
      if (!previous) continue
      // A temporarily empty gap still needs its former wording for a later rename.
      const next = draftChoices.get(gapId)!
      const options = next.options.slice()
      options[next.correctIndex] = previous.options[previous.correctIndex]
      draftChoices.set(gapId, { ...next, options })
    }
    persist(state, draftChoices)
  }

  const markSelection = () => {
    const field = sentence.current!
    const { selectionStart: start, selectionEnd: end } = field
    if (!state.value.slice(start, end).trim() || gaps.some(g => g.start < end && start < g.end)) {
      setSelectFirst(true)
      field.focus()
      return
    }
    field.focus()
    field.setSelectionRange(start, end)
    activeField.current?.begin().markGap(uuid())
  }

  const path = issue?.path ?? []
  const gap = gaps[Number(path[1])]
  const correctIndex = gap ? visibleChoices.get(gap.id)?.correctIndex ?? 0 : 0
  const sentenceError = path[0] === "segments" || (path[0] === "slots" &&
    (path[3] === undefined || path[3] === correctIndex))

  return (
    <EditorCard title={t("quizz:type.fillBlank")}>
      <div className="flex flex-col gap-2">
        <label className="font-medium text-ink" htmlFor={message + "-sentence"}>{t("quizz:fillBlank.sentence")}</label>
        <MarkedInput
          ref={sentence}
          multiline
          rows={3}
          id={message + "-sentence"}
          aria-label={t("quizz:fillBlank.sentence")}
          aria-describedby={message + "-hint"}
          data-issue-path={sentenceError ? path.join(".") : "slots"}
          data-field-message={message}
          state={state}
          onState={next => {
            setSelectFirst(false)
            if (next.marks.filter(m => m.kind === "gap").length < gaps.length) setRemoved(state)
            else if (removed && !("slot" in removed)) setRemoved(null)
            persist(next)
          }}
          preview={<Markdown editor largeFractions>{fromField(state)}</Markdown>}
        />
        {sentenceError && <p id={message} className="font-medium text-status-offline-text">{issue?.message}</p>}
        <p id={message + "-hint"} className="text-ink-muted">{t("quizz:fillBlank.gapHint")}</p>
        {gaps.length < MAX_SLOTS && (
          <Button variant="secondary" onClick={markSelection}>{t("quizz:fillBlank.makeGap")}</Button>
        )}
        {selectFirst && <p role="status" className="text-status-offline-text">{t("quizz:fillBlank.selectFirst")}</p>}
      </div>
      {gaps.map(({ id, start, end }, i) => {
        const word = state.value.slice(start + 1, end - 1)
        const slot = visibleChoices.get(id)!
        const setOption = (index: number, text: string) => {
          const options = slot.options.slice()
          options[index] = text
          setRemoved(null)
          setSlot(id, { ...slot, options })
        }
        return (
          <fieldset key={id} className="flex min-w-0 flex-col gap-2">
            <legend className="mb-2 max-w-full font-medium wrap-anywhere text-ink-muted">
              {t("quizz:fillBlank.wrong", { word })}
            </legend>
            {slot.options.map((text, index) => {
              if (index === slot.correctIndex) return null
              const number = index < slot.correctIndex ? index + 1 : index
              const errorId = `${message}-${i}-${index}`
              const optionPath = ["slots", i, "options", index]
              return (
                <div className="flex items-start gap-2" key={index}>
                  <div className="min-w-0 flex-1">
                    <MathInput
                      text={text}
                      onText={value => setOption(index, value)}
                      aria-label={t("quizz:matching.distractor", { index: number })}
                      data-testid={`fillblank-slot-${i}-opt-${index}`}
                      data-issue-path={optionPath.join(".")}
                      data-field-message={errorId}
                    />
                    <FieldIssue id={errorId} path={optionPath} />
                  </div>
                  <RemoveButton label={t("quizz:fillBlank.removeOption", { index: number })} onClick={() => {
                    setRemoved(text ? { id, slot } : null)
                    setSlot(id, withoutOption(slot, index))
                  }} />
                </div>
              )
            })}
            {slot.options.length < MAX_OPTIONS && (
              <AddButton className="w-full text-base" label={t("quizz:fillBlank.addWrong")} onClick={() => setOption(slot.options.length, "")} />
            )}
            <Button variant="ghost" onClick={() => {
              const field = sentence.current!
              field.focus()
              field.setSelectionRange(start, end)
              activeField.current?.begin().remove()
            }}>
              {t("quizz:fillBlank.removeGap")}
            </Button>
          </fieldset>
        )
      })}
      {removed && (
        <UndoNotice onUndo={() => {
          if ("slot" in removed) setSlot(removed.id, removed.slot)
          else persist(removed)
          setRemoved(null)
        }} />
      )}
    </EditorCard>
  )
}

export default QuestionEditorFillBlank
