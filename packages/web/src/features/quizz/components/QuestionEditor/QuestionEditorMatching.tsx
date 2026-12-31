import type { MatchingItem } from "@razzoozle/common/types/game"
import { mathToPlain } from "@razzoozle/common/utils/mathText"
import Button from "@razzoozle/web/components/Button"
import Select from "@razzoozle/web/components/Select"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { useId, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { useTranslation } from "react-i18next"
import { addPair, editablePairs, MAX_OPTIONS, MAX_PAIRS, removePair, setDistractor, setMatch, sharesOptions, withoutOption } from "../../pairs"
import { AddButton, EditorCard, FieldIssue, insertAt, RemoveButton, UndoNotice } from "./editorParts"
import { MathInput } from "./MathInput"

type Removed = { pair: number; item: MatchingItem; shared: boolean; droppedAnswer: boolean }
  | { pair: number | null; index: number; text: string }

const QuestionEditorMatching = () => {
  const { currentQuestion, currentIndex, updateQuestion } = useQuizzEditor()
  const { t } = useTranslation("quizz")

  const id = useId()
  const add = useRef<HTMLButtonElement>(null)
  const editedMatch = useRef<number | null>(null)
  const [removed, setRemoved] = useState<Removed | null>(null)
  const items = editablePairs(currentQuestion.leftItems?.length ? currentQuestion.leftItems : addPair([]))
  const shared = sharesOptions(items)

  const persist = (leftItems: MatchingItem[]) => updateQuestion(currentIndex, { leftItems })

  const remove = (pair: number) => {
    const item = items[pair]
    const next = removePair(items, pair)
    const droppedAnswer = shared && next[0].options.length < item.options.length
    setRemoved(item.label || item.options.length ? { pair, item, shared, droppedAnswer } : null)
    persist(next)
    window.requestAnimationFrame?.(() => add.current?.focus())
  }

  const undo = (entry: Removed) => {
    const restoreOption = (item: MatchingItem, index: number, text: string) => ({
      ...item, options: insertAt(item.options, index, text),
      correctIndex: item.correctIndex >= index ? item.correctIndex + 1 : item.correctIndex,
    })
    if ("item" in entry) {
      const { item, pair, droppedAnswer } = entry
      const answer = item.options[item.correctIndex]
      const existing = droppedAnswer && answer.trim()
        ? items[0].options.findIndex(text => text.trim() === answer.trim())
        : -1
      const next = droppedAnswer && existing < 0
        ? items.map(row => restoreOption(row, item.correctIndex, answer))
        : items.slice()
      const restored = entry.shared
        ? { ...item, options: next[0].options, correctIndex: existing < 0 ? item.correctIndex : existing }
        : item
      persist(insertAt(next, pair, restored))
    } else {
      persist(items.map((row, i) => entry.pair === null || entry.pair === i
        ? restoreOption(row, entry.index, entry.text) : row))
    }
    setRemoved(null)
  }

  const distractors = (pair: number | null) => {
    const i = pair ?? 0
    const item = items[i]
    const indices = item.options.flatMap((_, index) =>
      (shared ? items.some(row => row.correctIndex === index) : item.correctIndex === index) ? [] : [index])
    return (
      <fieldset className="flex min-w-0 flex-col gap-2">
        {pair !== null && (
          <legend className="mb-2 font-medium wrap-anywhere text-ink-muted">
            {t("quizz:matching.distractorsFor", { term: mathToPlain(item.label) })}
          </legend>
        )}
        {indices.map((index, n) => {
          const message = `${id}-${i}-${index}`
          const path = ["leftItems", i, "options", index]
          return (
            <div className="flex items-start gap-2" key={index}>
              <div className="min-w-0 flex-1">
                <MathInput
                  text={item.options[index]}
                  onText={text => persist(setDistractor(items, { pair, index }, text))}
                  aria-label={t("quizz:matching.distractor", { index: n + 1 })}
                  data-issue-path={path.join(".")}
                  data-field-message={message}
                  data-testid={`matching-item-${i}-opt-${index}`}
                />
                <FieldIssue id={message} path={path} />
              </div>
              <RemoveButton label={t("quizz:matching.removeOption", { index: n + 1 })} onClick={() => {
                const text = item.options[index]
                setRemoved(text ? { pair, index, text } : null)
                persist(items.map((row, j) => pair === null || pair === j ? withoutOption(row, index) : row))
              }} />
            </div>
          )
        })}
        {item.options.length < MAX_OPTIONS && (
          <AddButton className="w-full text-base" label={t("quizz:matching.addDistractor")} onClick={() => {
            setRemoved(null)
            persist(setDistractor(items, { pair, index: item.options.length }, ""))
          }} />
        )}
      </fieldset>
    )
  }

  return (
    <EditorCard title={t("quizz:type.matching")}>
      <div className="flex gap-2 font-medium text-ink-muted" aria-hidden>
        <span className="min-w-0 flex-1 wrap-anywhere">{t("quizz:matching.term")}</span>
        <span className="min-w-0 flex-1 wrap-anywhere">{t("quizz:matching.match")}</span>
        {items.length > 1 && <span className="hidden w-36 lg:block" />}
      </div>
      {items.map((item, i) => {
        const labelPath = ["leftItems", i, "label"]
        const matchPath = ["leftItems", i, "correctIndex"]
        const attrs = {
          "aria-label": t("quizz:matching.match"),
          "data-testid": `matching-match-${i}`,
          "data-issue-path": matchPath.join("."),
          "data-field-message": `${id}-match-${i}`,
        }
        const match = item.options[item.correctIndex] ?? ""
        const finishMatch = () => setMatch(items, i, match, true)
        const full = item.options.length >= MAX_OPTIONS && (item.correctIndex < 0 ||
          shared && items.some((row, j) => j !== i && row.correctIndex === item.correctIndex))
        return (
          <div key={i} role="group" aria-label={t("quizz:matching.groupLegend", { index: i + 1 })} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-start gap-2">
              <div className="min-w-0 flex-1">
                <MathInput
                  text={item.label}
                  onText={label => persist(items.map((row, j) => i === j ? { ...row, label } : row))}
                  aria-label={t("quizz:matching.term")}
                  data-testid={`matching-label-${i}`}
                  data-issue-path={labelPath.join(".")}
                  data-field-message={`${id}-label-${i}`}
                />
                <FieldIssue id={`${id}-label-${i}`} path={labelPath} />
              </div>
              <div className="min-w-0 flex-1">
                {full ? (
                  <Select {...attrs} value={item.correctIndex} onChange={e => {
                    setRemoved(null)
                    persist(setMatch(items, i, item.options[Number(e.target.value)], true))
                  }}>
                    <option value={-1} disabled>{t("quizz:matching.match")}</option>
                    {item.options.map((text, index) => <option key={index} value={index}>{mathToPlain(text)}</option>)}
                  </Select>
                ) : (
                  <MathInput
                    {...attrs}
                    text={match}
                    onText={text => {
                      editedMatch.current = i
                      setRemoved(null)
                      persist(setMatch(items, i, text))
                    }}
                    onBlur={() => {
                      if (editedMatch.current !== i) return
                      editedMatch.current = null
                      const next = finishMatch()
                      if (next[i] !== item) persist(next)
                    }}
                    onKeyDown={event => {
                      const addPairButton = event.key === "Enter" && i === items.length - 1 ? add.current : null
                      const saving = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s"
                      if ((addPairButton || saving) && editedMatch.current === i && finishMatch()[i] !== item) {
                        // Commit before the add or save handler reads the editor state.
                        flushSync(() => event.currentTarget.blur())
                      }
                      if (addPairButton) {
                        event.preventDefault()
                        addPairButton.click()
                      }
                    }}
                  />
                )}
                <FieldIssue id={attrs["data-field-message"]} path={matchPath} />
              </div>
              {items.length > 1 && (
                <Button variant="ghost" className="w-full lg:w-36" aria-label={t("quizz:matching.removeItem")}
                  onClick={() => remove(i)}>
                  {t("quizz:matching.removeItem")}
                </Button>
              )}
            </div>
            {!shared && distractors(i)}
          </div>
        )
      })}
      {items.length < MAX_PAIRS && (
        <AddButton ref={add} className="w-full text-base" label={t("quizz:matching.addItem")} data-testid="matching-add-item" onClick={() => {
          setRemoved(null)
          persist(addPair(items))
        }} />
      )}
      {shared && distractors(null)}
      {removed && <UndoNotice onUndo={() => undo(removed)} />}
    </EditorCard>
  )
}

export default QuestionEditorMatching
