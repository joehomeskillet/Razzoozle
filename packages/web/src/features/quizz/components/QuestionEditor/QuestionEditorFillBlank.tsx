import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { useTranslation } from "react-i18next"
import { AddButton, EditorCard, EntryInput, insertAt, RemoveButton, UndoNotice, useRemoved } from "./editorParts"
import QuestionEditorSlotOptions, {
  type SlotDraft,
} from "./QuestionEditorSlotOptions"

const MAX_SLOTS = 8

const defaultSlot = (): SlotDraft => ({ options: ["", ""], correctIndex: 0 })

const QuestionEditorFillBlank = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")

  const slots: SlotDraft[] =
    currentQuestion.slots?.length
      ? currentQuestion.slots
      : [defaultSlot()]
  const segments =
    currentQuestion.segments?.length === slots.length + 1
      ? currentQuestion.segments
      : Array.from({ length: slots.length + 1 }, () => "")
  const [removed, setRemoved] = useRemoved<{ index: number; slot: SlotDraft; textAfter: string }>(slots.length)

  const persist = (nextSlots: SlotDraft[], nextSegments: string[]) => {
    updateQuestion(currentIndex, {
      type: "fill-blank",
      slots: nextSlots,
      segments: nextSegments,
      answers: undefined,
      solutions: undefined,
    })
  }

  const setSegment = (idx: number, value: string) => {
    const next = segments.slice()
    next[idx] = value
    persist(slots, next)
  }

  const setSlot = (idx: number, slot: SlotDraft) => {
    const next = slots.slice()
    next[idx] = slot
    persist(next, segments)
  }

  const addSlot = () => {
    const nextSlots = [...slots, defaultSlot()]
    // insert empty segment before trailing
    const nextSegments = [
      ...segments.slice(0, -1),
      "",
      segments[segments.length - 1] ?? "",
    ]
    persist(nextSlots, nextSegments)
  }

  const removeSlot = (idx: number) => {
    const slot = slots[idx]
    const textAfter = segments[idx + 1]
    setRemoved([...slot.options, textAfter].some((text) => text.trim()) ? { index: idx, slot, textAfter } : null)
    const nextSlots = slots.filter((_, i) => i !== idx)
    // drop segment after removed slot (keep leading text of that slot)
    const nextSegments = segments.filter((_, i) => i !== idx + 1)
    // ensure length = slots + 1
    while (nextSegments.length < nextSlots.length + 1) nextSegments.push("")
    persist(nextSlots, nextSegments.slice(0, nextSlots.length + 1))
  }

  return (
    <EditorCard title={t("quizz:type.fillBlank")} hint={t("quizz:fillBlank.placeholder")}>
      {slots.map((slot, i) => (
        <div key={i} className="flex flex-col gap-3 rounded-lg border border-line p-3">
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium text-ink-muted">
              {t("quizz:fillBlank.textBefore", { index: i + 1 })}
            </p>
            <div className="flex items-start gap-2">
              <EntryInput
                path={["segments", i]}
                value={segments[i] ?? ""}
                onChange={(e) => setSegment(i, e.target.value)}
                placeholder={t("quizz:fillBlank.textBefore", { index: i + 1 })}
                data-testid={`fillblank-segment-${i}`}
              />
              {slots.length > 1 && (
                <RemoveButton label={t("quizz:fillBlank.removeSlot")} onClick={() => removeSlot(i)} />
              )}
            </div>
          </div>
          <QuestionEditorSlotOptions
            // An option removed here must not come back in the blank that moves up.
            key={slots.length}
            slot={slot}
            groupIndex={i}
            onChange={(s) => setSlot(i, s)}
            i18nPrefix="fillBlank"
            testIdPrefix={`fillblank-slot-${i}`}
          />
        </div>
      ))}

      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium text-ink-muted">{t("quizz:fillBlank.textAfter")}</p>
        <EntryInput
          path={["segments", slots.length]}
          value={segments[slots.length] ?? ""}
          onChange={(e) => setSegment(slots.length, e.target.value)}
          placeholder={t("quizz:fillBlank.textAfter")}
          data-testid="fillblank-segment-trailing"
        />
      </div>

      {removed && (
        <UndoNotice
          onUndo={() => {
            persist(
              insertAt(slots, removed.index, removed.slot),
              insertAt(segments, removed.index + 1, removed.textAfter),
            )
            setRemoved(null)
          }}
        />
      )}
      {slots.length < MAX_SLOTS && (
        <AddButton label={t("quizz:fillBlank.addSlot")} onClick={addSlot} data-testid="fillblank-add-slot" />
      )}
    </EditorCard>
  )
}

export default QuestionEditorFillBlank
