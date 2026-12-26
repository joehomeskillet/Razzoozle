import {
  DragDropContext,
  Draggable,
  Droppable,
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
import QuizzEditorCard, {
  slideElementId,
  slideMoveElementId,
} from "@razzoozle/web/features/quizz/components/QuizzEditorCard"
import {
  useQuizzEditor,
  type QuestionWithId,
} from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { adoptPendingEntry } from "@razzoozle/web/features/quizz/pendingEntry"
import { projectQuestionForSave } from "@razzoozle/web/features/quizz/questionTypeTransition"
import useScreenSize from "@razzoozle/web/hooks/useScreenSize"
import clsx from "clsx"
import { BookmarkPlus, BookOpen, Plus, Trash2, X } from "lucide-react"
import {
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const QuizzEditorSidebar = ({ errors }: { errors?: ReadonlySet<string> }) => {
  const {
    questions,
    currentIndex,
    currentQuestion,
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
  const { width } = useScreenSize()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const adding = useRef(false)
  const lastOpen = useRef(currentQuestion.id)
  useLayoutEffect(() => {
    // Scrolling on mount would start Tab navigation after the skip link and header.
    if (lastOpen.current === currentQuestion.id) return
    lastOpen.current = currentQuestion.id
    const card = document.getElementById(slideElementId(currentQuestion.id))
    card?.parentElement?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
    if (adding.current) {
      adding.current = false
      card?.closest("fieldset")?.querySelector("textarea")?.focus()
    }
  }, [currentQuestion.id])
  const [moveFeedback, setMoveFeedback] = useState<{
    focusId: string
    position: number
    sequence: number
  } | null>(null)

  useLayoutEffect(() => {
    if (moveFeedback) {
      document.getElementById(moveFeedback.focusId)?.focus()
    }
  }, [moveFeedback])

  // Multi-select state, keyed by question id so it survives deleting, inserting
  // and reordering. `anchor` is the pivot for Shift+click range selection (set
  // on the last ctrl click). Ids of deleted questions simply match nothing.
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const selectedQuestions = questions.filter((q) => selected.has(q.id))
  const selectionActive = selectedQuestions.length > 0

  // A deleted card takes the focused button with it, and a copy opens beside the
  // original. The focus follows to the open card: focused elsewhere, a second card
  // would stay unfolded, and folding it on the next press moves the list away.
  const focusOpenRef = useRef(false)

  useEffect(() => {
    if (!focusOpenRef.current) {
      return
    }

    focusOpenRef.current = false
    document.getElementById(slideElementId(currentQuestion.id))?.focus()
  }, [questions, currentQuestion.id])

  // < md (768px): the rail collapses to a horizontal slide scroller above the
  // canvas; ≥ md it's a vertical rail beside it. The DnD `direction` follows so
  // drag math stays correct in both orientations.
  const isHorizontal = width < 768

  const isDragging = useRef(false)

  const allSelected = selectedQuestions.length === questions.length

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
    (index: number) => (event: MouseEvent<HTMLDivElement>) => {
      if (isDragging.current) {
        return
      }

      // Ctrl (Win/Linux) / Cmd (macOS) → toggle membership, keep the rest.
      if (event.ctrlKey || event.metaKey) {
        toggleSelect(questions[index].id)

        return
      }

      // Shift → contiguous range from the anchor (or this card if no anchor).
      if (event.shiftKey) {
        const anchorIndex = questions.findIndex((q) => q.id === anchor)
        selectRange(anchorIndex === -1 ? index : anchorIndex, index)
        setCurrentIndex(index)

        return
      }

      // Plain click → single-select (clears any multi-selection) and focuses
      // the slide in the canvas, exactly as before.
      clearSelection()
      setCurrentIndex(index)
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

  const handleMove = (from: number, step: -1 | 1) => {
    const to = from + step

    if (isDragging.current || to < 0 || to >= questions.length) {
      return
    }

    const focusStep = to === 0 ? 1 : to === questions.length - 1 ? -1 : step
    reorderSlide(from, to, true)
    setMoveFeedback((previous) => ({
      focusId: slideMoveElementId(questions[from].id, focusStep),
      position: to + 1,
      sequence: (previous?.sequence ?? 0) + 1,
    }))
  }

  const handleDragEnd = (
    { source, destination, mode }: DropResult,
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

    reorderSlide(from, to, mode === "SNAP")
  }

  const handlePick = (question: Question) => {
    const picked = [projectQuestionForSave(question)]
    if (isStartQuestion) replaceQuestionWithMany(currentQuestion.id, picked)
    else insertQuestions(currentIndex + 1, picked)
    toast.success(t("manager:catalog.insertSuccess"))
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
    if (allSelected || !selectionActive) return
    const indices = selectedQuestions.map((q) => questions.indexOf(q))
    focusOpenRef.current = true
    removeQuestions(indices)
    clearSelection()
    setBulkDeleteOpen(false)
  }

  return (
    <>
      <aside className="z-10 mx-2 mt-2 flex shrink-0 flex-col gap-2 rounded-theme border border-hairline bg-surface p-2 shadow-flat md:mx-4 md:mt-6 md:mb-4 md:min-h-0 md:w-84">
        {selectionActive && (
          <div
            role="toolbar"
            aria-label={t("quizz:bulkSelected", { count: selectedQuestions.length })}
            className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line pb-2"
          >
            <span className="flex-1 text-sm font-medium text-ink">
              {t("quizz:bulkSelected", { count: selectedQuestions.length })}
            </span>
            <Button
              variant="ghost"
              size="icon"
              onClick={clearSelection}
              aria-label={t("common:cancel")}
            >
              <X aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="secondary"
              disabled={saving}
              onClick={() => saveToCatalog(selectedQuestions)}
              aria-label={t("quizz:bulkToCatalog")}
              title={t("quizz:bulkToCatalog")}
            >
              <BookmarkPlus aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="danger"
              disabled={allSelected}
              aria-describedby={allSelected ? "keep-one-question" : undefined}
              aria-label={t("quizz:bulkDelete")}
              title={t("quizz:bulkDelete")}
              onClick={() => setBulkDeleteOpen(true)}
            >
              <Trash2 aria-hidden />
            </Button>
            {allSelected && (
              <p id="keep-one-question" role="status" className="basis-full text-sm text-ink-muted">
                {t("quizz:editor.keepOneQuestion")}
              </p>
            )}
          </div>
        )}

        <DragDropContext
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
          <Droppable
            droppableId="questions"
            direction={isHorizontal ? "horizontal" : "vertical"}
          >
            {(provided) => (
              <div
                ref={provided.innerRef}
                {...provided.droppableProps}
                className="console-scroll flex min-h-0 gap-2 overflow-x-auto p-1 md:flex-1 md:flex-col md:overflow-x-hidden md:overflow-y-auto"
              >
                {questions.map((q, index) => (
                  // The handle is a <button>, which the library would otherwise
                  // refuse as a drag start.
                  <Draggable
                    key={q.id}
                    draggableId={q.id}
                    index={index}
                    disableInteractiveElementBlocking
                  >
                    {(draggableProvided, snapshot) => (
                      <div
                        ref={draggableProvided.innerRef}
                        {...draggableProvided.draggableProps}
                        className={clsx(
                          "w-78 shrink-0 md:w-auto",
                          snapshot.isDragging && "shadow-lg",
                        )}
                      >
                        <QuizzEditorCard
                          question={q}
                          index={index}
                          isActive={currentIndex === index}
                          canDelete={questions.length > 1}
                          canMoveDown={index < questions.length - 1}
                          selected={selected.has(q.id)}
                          onClick={handleSlideClick(index)}
                          onToggleSelect={() => toggleSelect(q.id)}
                          onDuplicate={handleDuplicate(q.id)}
                          onDelete={handleDelete(index)}
                          onMove={(step) => handleMove(index, step)}
                          dragHandleProps={draggableProvided.dragHandleProps}
                          saving={saving}
                          onSaveToCatalog={() => saveToCatalog([q])}
                          incomplete={errors?.has(q.id)}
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

        <div className="flex shrink-0 gap-2 md:flex-col">
          <Button
            size="sm"
            className="flex-1 md:w-full"
            onClick={() => {
              adding.current = true
              addQuestion()
            }}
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
            <BookOpen aria-hidden />
            {t("manager:catalog.openPicker")}
          </Button>
        </div>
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
      />

      <CatalogPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={handlePick}
      />
    </>
  )
}

export default QuizzEditorSidebar
