import {
  DragDropContext,
  Draggable,
  Droppable,
  useMouseSensor,
  useTouchSensor,
  type DropResult,
  type ResponderProvided,
} from "@hello-pangea/dnd"
import type { Question } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import CatalogPickerModal from "@razzoozle/web/features/quizz/components/CatalogPickerModal"
import {
  useCatalogSave,
  type CatalogSaveItem,
} from "@razzoozle/web/features/manager/components/configurations/catalog/useCatalogSave"
import { prepareCatalogQuestion } from "@razzoozle/web/features/manager/components/configurations/catalog/utils"
import QuizzEditorCard, { slideElementId } from "@razzoozle/web/features/quizz/components/QuizzEditorCard"
import {
  useQuizzEditor,
  type QuestionWithId,
} from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { adoptPendingEntry } from "@razzoozle/web/features/quizz/pendingEntry"
import { projectQuestionForSave } from "@razzoozle/web/features/quizz/questionTypeTransition"
import clsx from "clsx"
import { Plus } from "lucide-react"
import {
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { BulkSettingsDialog } from "./BulkSettingsDialog"
import { MoveQuestionDialog } from "./MoveQuestionDialog"
import { QUESTION_TEXT_ID } from "./QuestionEditor/editorParts"
import { QuestionTypePicker } from "./QuestionTypePicker"
import { validateEditorQuiz } from "./QuizzEditorHeader"

const pointerSensors = [useMouseSensor, useTouchSensor]

/** The last change to the list or a type, with the way back. Takes room only while there is one. */
export const UndoLine = ({ onUndo }: { onUndo: () => void }) => {
  const { undo, undoKind, undoIndex = 0 } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const message = undoKind && {
    type: t("quizz:editor.slideError", { index: undoIndex + 1, message: t("quizz:editor.typeChanged") }),
    delete: t("quizz:editor.questionDeleted"),
    deleteMany: t("quizz:editor.questionsDeleted"),
    move: t("quizz:reorderSlide.moved", { index: undoIndex + 1 }),
    duplicate: t("quizz:list.duplicated"),
    settings: t("quizz:bulk.settingsChanged"),
    cover: t("quizz:cover.changed"),
  }[undoKind]

  return (
    <div className={clsx("min-h-11 shrink-0 items-center justify-between gap-1", message ? "flex" : "hidden")}>
      <span role="status" className="text-sm text-ink">{message}</span>
      {message && (
        <Button size="sm" variant="secondary" onClick={() => {
          onUndo()
          undo()
        }}>
          {t("quizz:editor.undo")}
        </Button>
      )}
    </div>
  )
}

/**
 * The question list. From 768px on it is the left column. On a phone it is a page
 * of its own: `onClose` leaves it, and choosing a question does so as well.
 */
const QuizzEditorSidebar = ({ errors, addTriggerRef, open = false, saveSlot, onClose }: {
  errors?: ReadonlySet<string>
  addTriggerRef?: Ref<HTMLButtonElement>
  open?: boolean
  /** The header puts its save button here while the list covers it. */
  saveSlot?: Ref<HTMLDivElement>
  onClose?: () => void
}) => {
  const {
    quizzId,
    questions,
    currentIndex,
    currentQuestion,
    subject,
    themeId,
    setCurrentIndex,
    addQuestion,
    insertQuestions,
    removeQuestion,
    removeQuestions,
    reorderQuestions,
    duplicateQuestion,
    updateQuestionById,
    isStartQuestion,
    replaceQuestionWithMany,
  } = useQuizzEditor()
  const { t } = useTranslation("quizz")
  const [pickerOpen, setPickerOpen] = useState(false)
  const [typePickerOpen, setTypePickerOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [moveId, setMoveId] = useState<string | null>(null)
  const moveIndex = questions.findIndex((q) => q.id === moveId)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const bulkDeleteTrigger = useRef<HTMLButtonElement>(null)
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set())
  const [focusedId, setFocusedId] = useState<string>()
  const tabStop = questions.some((question) => question.id === focusedId) ? focusedId : currentQuestion.id
  const adding = useRef(false)
  const lastOpen = useRef(currentQuestion.id)
  useLayoutEffect(() => {
    // Scrolling on mount would start Tab navigation after the skip link and header.
    if (lastOpen.current === currentQuestion.id) return
    const left = lastOpen.current
    setVisited((prev) => prev.has(left) ? prev : new Set(prev).add(left))
    lastOpen.current = currentQuestion.id
    const card = document.getElementById(slideElementId(currentQuestion.id))
    card?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
    if (adding.current) {
      adding.current = false
      document.getElementById(QUESTION_TEXT_ID)?.focus()
    }
  }, [currentQuestion.id])
  const unfinished = useMemo(() => {
    const checked = questions.filter((question) => visited.has(question.id))
    if (!checked.length) return new Set<string>()
    const { errors } = validateEditorQuiz({ subject, themeId, questions: checked })
    return new Set(Array.from(errors.keys(), (index) => checked[index].id))
  }, [questions, subject, themeId, visited])
  const [moveFeedback, setMoveFeedback] = useState<{
    position: number
    sequence: number
    focusId?: string
  } | null>(null)

  useLayoutEffect(() => {
    if (moveFeedback?.focusId) document.getElementById(moveFeedback.focusId)?.focus()
  }, [moveFeedback])

  // Multi-select state, keyed by question id so it survives deleting, inserting
  // and reordering. `anchor` is the pivot for Shift+click range selection (set
  // on the last ctrl click). Ids of deleted questions simply match nothing.
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const [selectionMode, setSelectionMode] = useState(false)
  const selectedQuestions = questions.filter((q) => selected.has(q.id))

  // When a question is removed or a copy opens, return focus to the open row.
  const focusOpenRef = useRef(false)

  useEffect(() => {
    if (!focusOpenRef.current) {
      return
    }

    focusOpenRef.current = false
    document.getElementById(slideElementId(currentQuestion.id))?.focus()
  }, [questions, currentQuestion.id])

  // On a phone the page starts at the open question.
  useEffect(() => {
    if (open) document.getElementById(slideElementId(lastOpen.current))?.focus()
  }, [open])

  const isDragging = useRef(false)

  const allSelected = selectedQuestions.length === questions.length
  const selectAllRef = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = !allSelected && selectedQuestions.length > 0
    }
  }, [allSelected, selectedQuestions.length, selectionMode])

  const clearSelection = () => {
    setSelected(new Set())
    setAnchor(null)
  }

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)

      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }

      return next
    })
    setAnchor(id)
  }

  const selectRange = (from: number, to: number) => {
    const lo = Math.min(from, to)
    const hi = Math.max(from, to)

    setSelected(new Set(questions.slice(lo, hi + 1).map((q) => q.id)))
  }

  const handleSlideClick =
    (index: number) => (event: MouseEvent<HTMLDivElement> | KeyboardEvent<HTMLDivElement>) => {
      if (isDragging.current || event.defaultPrevented) {
        return
      }

      // Ctrl (Win/Linux) / Cmd (macOS) → toggle membership, keep the rest.
      if (event.ctrlKey || event.metaKey) {
        setSelectionMode(true)
        toggleSelect(questions[index].id)

        return
      }

      // Shift → contiguous range from the anchor (or this card if no anchor).
      if (event.shiftKey) {
        setSelectionMode(true)
        const pivot = anchor ?? currentQuestion.id
        const anchorIndex = questions.findIndex((q) => q.id === pivot)
        setAnchor(pivot)
        selectRange(anchorIndex === -1 ? index : anchorIndex, index)
        setCurrentIndex(index)

        return
      }

      setCurrentIndex(index)
      if (!selectionMode) onClose?.()
    }

  const handleDelete = (index: number) => () => {
    focusOpenRef.current = true
    removeQuestion(index)
  }

  const handleDuplicate = (id: string) => () => {
    focusOpenRef.current = true
    duplicateQuestion(id)
  }

  const reorderSlide = (from: number, to: number, keepSelection: boolean) => {
    reorderQuestions(from, to)

    // The context selects the moved slide. Keep the canvas selection for actions
    // that can move a slide without first selecting it.
    if (keepSelection && currentIndex !== from) {
      const indexAfterRemoval = currentIndex - Number(from < currentIndex)
      setCurrentIndex(indexAfterRemoval + Number(to <= indexAfterRemoval))
    }
  }

  const handleMove = (from: number, to: number, focusId?: string) => {
    if (isDragging.current || from === to || to < 0 || to >= questions.length) return
    reorderSlide(from, to, true)
    setMoveFeedback((previous) => ({
      position: to + 1,
      sequence: (previous?.sequence ?? 0) + 1,
      focusId,
    }))
  }

  const handleRowKeys = (index: number, event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0
    if (step) {
      event.preventDefault()
      const to = Math.max(0, Math.min(index + step, questions.length - 1))
      if (event.altKey) handleMove(index, to, slideElementId(questions[index].id))
      else document.getElementById(slideElementId(questions[to].id))?.focus()
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault()
      const to = event.key === "Home" ? 0 : questions.length - 1
      document.getElementById(slideElementId(questions[to].id))?.focus()
    } else if (event.key === "Enter" || event.key === " ") {
      if (event.key === " " && selectionMode) toggleSelect(questions[index].id)
      else handleSlideClick(index)(event)
      event.preventDefault()
    }
  }

  const handleDragEnd = (
    { source, destination }: DropResult,
    provided: ResponderProvided,
  ) => {
    isDragging.current = false

    if (!destination) {
      provided?.announce(
        t("quizz:reorderSlide.cancelled", { index: source.index + 1 }),
      )

      return
    }

    const from = source.index
    const to = destination.index
    provided?.announce(t("quizz:reorderSlide.dropped", { index: to + 1 }))

    if (from === to) {
      return
    }

    reorderSlide(from, to, false)
  }

  const handlePick = (added: Question[]) => {
    const picked = added.map((question) => projectQuestionForSave(question))
    if (isStartQuestion) replaceQuestionWithMany(currentQuestion.id, picked)
    else insertQuestions(currentIndex + 1, picked)
    toast.success(t("quizz:source.inserted", { count: picked.length }))
  }

  const { save, saving } = useCatalogSave((id) =>
    setSelected((prev) => {
      const next = new Set(prev)
      next.delete(id)

      return next
    }),
  )

  // Check everything before sending anything: the first incomplete question is
  // opened, so the teacher can fix it and repeat without creating duplicates.
  const saveToCatalog = (targets: QuestionWithId[]) => {
    const items: CatalogSaveItem[] = []
    const saved: QuestionWithId[] = []

    for (const target of targets) {
      const index = questions.indexOf(target)
      const label = t("quizz:slideLabel", { index: index + 1 })
      const entry = adoptPendingEntry(target)
      const { question, error } = entry.issue
        ? { error: entry.issue.message }
        : prepareCatalogQuestion(entry.question)

      if (error !== undefined) {
        setCurrentIndex(index)
        onClose?.()
        toast.error(`${label}: ${t(error)}`)

        return
      }

      items.push({ id: target.id, label, question })
      saved.push(entry.question)
    }

    // The editor shows what is being saved.
    saved.forEach((question, i) => {
      if (question !== targets[i]) updateQuestionById(question.id, question)
    })

    save(items)
  }

  const handleBulkDelete = () => {
    if (allSelected || !selectedQuestions.length) return
    const indices = selectedQuestions.map((q) => questions.indexOf(q))
    focusOpenRef.current = true
    removeQuestions(indices)
    clearSelection()
    setBulkDeleteOpen(false)
  }

  const mac = typeof navigator !== "undefined" && /Mac|iPad|iPhone/.test(navigator.platform)

  return (
    <>
      <aside
        aria-label={t("quizz:list.title")}
        className={clsx(
          "min-h-0 flex-1 flex-col gap-2 p-3 md:flex md:w-56.25 md:flex-none md:px-0 lg:w-75",
          open ? "flex" : "hidden",
        )}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.defaultPrevented) return
          onClose?.()
        }}
      >
        {open && (
          <div className="flex shrink-0 items-center gap-1">
            <h2 className="mr-auto text-xl font-semibold text-ink">{t("quizz:list.title")}</h2>
            <div ref={saveSlot} className="contents" />
            <Button size="sm" variant="ghost" onClick={onClose}>{t("quizz:editor.close")}</Button>
          </div>
        )}
        <div className="flex shrink-0 flex-wrap gap-1">
          <Button
            ref={addTriggerRef}
            size="sm"
            variant="secondary"
            aria-keyshortcuts="Control+Enter Meta+Enter"
            title={t("quizz:list.addKey", { key: mac ? "⌘+Enter" : t("quizz:list.controlEnter") })}
            onClick={() => setTypePickerOpen(true)}
          >
            <Plus aria-hidden />
            {t("quizz:addQuestion")}
          </Button>
          <Button
            id="catalog-picker-trigger"
            size="sm"
            variant="secondary"
            onClick={() => setPickerOpen(true)}
          >
            {t("manager:catalog.openPicker")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={selectionMode}
            onClick={() => {
              setSelectionMode(!selectionMode)
              if (selectionMode) clearSelection()
            }}
          >
            {t(selectionMode ? "quizz:list.selectDone" : "quizz:list.selectMany")}
          </Button>
        </div>

        {selectionMode && (
          <div
            role="toolbar"
            aria-label={t("quizz:bulkSelected", { count: selectedQuestions.length })}
            className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line pb-2"
          >
            <label className="flex min-h-11 cursor-pointer items-center gap-2 px-1 text-sm text-ink">
              <input
                ref={selectAllRef}
                type="checkbox"
                className="size-5 rounded border-2 border-hairline text-brand-primary accent-brand-primary focus:ring-0 focus:ring-offset-0"
                aria-label={t("quizz:list.selectAll")}
                checked={allSelected}
                onChange={() => {
                  if (allSelected) clearSelection()
                  else setSelected(new Set(questions.map((question) => question.id)))
                }}
              />
              {t("quizz:list.selectAll")}
            </label>
            <span role="status" className="text-sm font-medium text-ink">
              {t("quizz:bulkSelected", { count: selectedQuestions.length })}
            </span>
            <Button
              id="bulk-question-settings-trigger"
              size="sm"
              variant="secondary"
              disabled={!selectedQuestions.length}
              onClick={() => setSettingsOpen(true)}
            >
              {t("quizz:bulk.open")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={saving || !selectedQuestions.length}
              onClick={() => saveToCatalog(selectedQuestions)}
            >
              {t("quizz:list.toCatalog")}
            </Button>
            <Button
              ref={bulkDeleteTrigger}
              size="sm"
              variant="danger"
              disabled={allSelected || !selectedQuestions.length}
              aria-describedby={allSelected ? "keep-one-question" : undefined}
              onClick={() => setBulkDeleteOpen(true)}
            >
              {t("quizz:list.remove")}
            </Button>
            {allSelected && (
              <p id="keep-one-question" role="status" className="basis-full text-sm text-ink-muted">
                {t("quizz:editor.keepOneQuestion")}
              </p>
            )}
          </div>
        )}

        <UndoLine onUndo={() => { focusOpenRef.current = true }} />

        <DragDropContext
          sensors={pointerSensors}
          enableDefaultSensors={false}
          dragHandleUsageInstructions={t("quizz:reorderSlide.instructions")}
          onDragStart={({ source }, { announce }) => {
            isDragging.current = true
            announce(t("quizz:reorderSlide.pickedUp", { index: source.index + 1 }))
          }}
          onDragUpdate={({ destination }, { announce }) => {
            announce(
              destination
                ? t("quizz:reorderSlide.moved", { index: destination.index + 1 })
                : t("quizz:reorderSlide.outside"),
            )
          }}
          onDragEnd={handleDragEnd}
        >
          <Droppable droppableId="questions">
            {(provided) => (
              <div
                ref={provided.innerRef}
                {...provided.droppableProps}
                className="console-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-x-hidden overflow-y-auto p-1"
              >
                {questions.map((q, index) => (
                  <Draggable key={q.id} draggableId={q.id} index={index}>
                    {(draggableProvided, snapshot) => (
                      <div
                        ref={draggableProvided.innerRef}
                        {...draggableProvided.draggableProps}
                        {...draggableProvided.dragHandleProps}
                        role={undefined}
                        tabIndex={undefined}
                        aria-describedby={undefined}
                        className={clsx("shrink-0", snapshot.isDragging && "rounded-sm outline-2 outline-ink")}
                      >
                        <QuizzEditorCard
                          question={q}
                          index={index}
                          isActive={currentIndex === index}
                          tabStop={tabStop === q.id}
                          canDelete={questions.length > 1}
                          selectionMode={selectionMode}
                          selected={selected.has(q.id)}
                          onClick={handleSlideClick(index)}
                          onFocus={() => setFocusedId(q.id)}
                          onKeyDown={(event) => handleRowKeys(index, event)}
                          onToggleSelect={() => toggleSelect(q.id)}
                          onDuplicate={handleDuplicate(q.id)}
                          onDelete={handleDelete(index)}
                          onMove={() => setMoveId(q.id)}
                          instructionsId={draggableProvided.dragHandleProps?.["aria-describedby"]}
                          saving={saving}
                          onSaveToCatalog={() => saveToCatalog([q])}
                          incomplete={unfinished.has(q.id) || errors?.has(q.id) === true}
                        />
                      </div>
                    )}
                  </Draggable>
                ))}
                {provided.placeholder}
              </div>
            )}
          </Droppable>
        </DragDropContext>
      </aside>

      <div role="status" aria-atomic="true" className="sr-only">
        {moveFeedback && (
          <span key={moveFeedback.sequence}>
            {t("quizz:reorderSlide.moved", { index: moveFeedback.position })}
          </span>
        )}
      </div>

      <AlertDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title={t("quizz:bulkDelete")}
        description={t("quizz:bulkDeleteConfirm")}
        confirmLabel={t("common:delete")}
        onConfirm={handleBulkDelete}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const trigger = bulkDeleteTrigger.current
          if (trigger && !trigger.disabled) trigger.focus()
          else document.getElementById(slideElementId(currentQuestion.id))?.focus()
        }}
      />

      <QuestionTypePicker
        open={typePickerOpen}
        onOpenChange={setTypePickerOpen}
        onPick={(type) => {
          adding.current = true
          addQuestion(type)
          onClose?.()
        }}
      />
      <BulkSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        ids={selectedQuestions.map((question) => question.id)}
      />
      {moveIndex >= 0 && (
        <MoveQuestionDialog
          key={moveId}
          index={moveIndex}
          count={questions.length}
          onClose={() => setMoveId(null)}
          onMove={(to) => handleMove(moveIndex, to)}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            document.getElementById(slideElementId(questions[moveIndex].id))?.focus()
          }}
        />
      )}

      <CatalogPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={handlePick}
        existing={questions}
        openQuizId={quizzId}
      />
    </>
  )
}

export default QuizzEditorSidebar
