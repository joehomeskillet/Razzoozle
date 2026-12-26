import {
  DragDropContext,
  Draggable,
  Droppable,
  type DropResult,
  type ResponderProvided,
} from "@hello-pangea/dnd"
import { EVENTS } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import type { ThemeTemplate } from "@razzoozle/common/types/theme"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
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
import { projectQuestionForSave } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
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

const actionButtonClass =
  "focus-visible:outline-primary flex min-h-11 w-36 shrink-0 items-center justify-center gap-1 self-center bg-gray-100 font-semibold text-gray-700 hover:bg-gray-200 md:mt-1 md:w-full"

const QuizzEditorSidebar = () => {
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
    themeId,
  } = useQuizzEditor()
  const { socket } = useSocket()
  const { t } = useTranslation("quizz")
  const { width } = useScreenSize()
  const globalTheme = useThemeStore((s) => s.theme)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const [templates, setTemplates] = useState<ThemeTemplate[]>([])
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

  // Position whose card gets the focus once a deletion has been rendered: the
  // deleted card takes the focused button with it.
  const focusIndexRef = useRef<number | null>(null)

  useEffect(() => {
    if (focusIndexRef.current === null) {
      return
    }

    const target =
      questions[Math.min(focusIndexRef.current, questions.length - 1)]
    focusIndexRef.current = null
    document.getElementById(slideElementId(target.id))?.focus()
  }, [questions])

  // < md (768px): the rail collapses to a horizontal slide scroller above the
  // canvas; ≥ md it's a vertical rail beside it. The DnD `direction` follows so
  // drag math stays correct in both orientations.
  const isHorizontal = width < 768

  const isDragging = useRef(false)

  // Request the saved templates once on mount.
  useEffect(() => {
    socket.emit(EVENTS.THEME_TEMPLATE.LIST)
  }, [socket])

  // Listen for template data from the server.
  useEvent(EVENTS.THEME_TEMPLATE.DATA, setTemplates)

  // Resolve the effective theme: if themeId is set and a matching template exists,
  // use its theme; otherwise fall back to the global theme.
  const effectiveTheme =
    (themeId && templates.find((tpl) => tpl.id === themeId)?.theme) || globalTheme

  // Derive background assets: image for the card and a gradient for color-only themes.
  const bgImage = effectiveTheme.backgrounds.managerGame
  const bgGradient = `linear-gradient(90deg, ${effectiveTheme.colorPrimary}, ${effectiveTheme.colorSecondary})`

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
    focusIndexRef.current = index
    removeQuestion(index)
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
    insertQuestions(questions.length, [projectQuestionForSave(question)])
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

    for (const target of targets) {
      const index = questions.indexOf(target)
      const label = t("quizz:slideLabel", { index: index + 1 })
      const { question, error } = prepareCatalogQuestion(target)

      if (error !== undefined) {
        setCurrentIndex(index)
        toast.error(`${label}: ${t(error)}`)

        return
      }

      items.push({ id: target.id, label, question })
    }

    save(items)
  }

  const handleBulkDelete = () => {
    const indices = selectedQuestions.map((q) => questions.indexOf(q))

    // The last remaining question is never deleted, so no card would change.
    if (questions.length > 1) {
      focusIndexRef.current = Math.min(...indices)
    }

    removeQuestions(indices)
    clearSelection()
    setBulkDeleteOpen(false)
  }

  return (
    <>
      <aside className="z-10 m-4 flex shrink-0 flex-row gap-2 overflow-x-auto overflow-y-hidden rounded-2xl bg-white p-3 shadow-sm md:max-h-[unset] md:w-72 md:flex-col md:overflow-x-hidden md:overflow-y-auto console-scroll">
        {selectionActive && (
          <div
            role="toolbar"
            aria-label={t("quizz:bulkSelected", {
              count: selectedQuestions.length,
            })}
            className="order-first flex shrink-0 flex-col gap-2 rounded-xl bg-gray-50 p-2 md:sticky md:top-0 md:z-30"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-gray-700">
                {t("quizz:bulkSelected", { count: selectedQuestions.length })}
              </span>
              <button
                type="button"
                onClick={clearSelection}
                aria-label={t("common:cancel")}
                className="flex size-11 shrink-0 items-center justify-center rounded-lg text-[var(--ink-subtle)] hover:bg-[var(--surface-4)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <Button
              size="sm"
              variant="secondary"
              className="min-h-11"
              disabled={saving}
              onClick={() => saveToCatalog(selectedQuestions)}
              classNameContent="min-w-0 gap-1"
            >
              <BookmarkPlus className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">
                {t("quizz:bulkToCatalog")}
              </span>
            </Button>
            <Button
              size="sm"
              variant="danger"
              className="min-h-11"
              onClick={() => setBulkDeleteOpen(true)}
              classNameContent="min-w-0 gap-1"
            >
              <Trash2 className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">{t("quizz:bulkDelete")}</span>
            </Button>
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
                className="flex flex-row gap-2 md:flex-col"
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
                          "w-48 shrink-0 md:w-auto",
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
                          onDuplicate={() => duplicateQuestion(q.id)}
                          onDelete={handleDelete(index)}
                          onMove={(step) => handleMove(index, step)}
                          dragHandleProps={draggableProvided.dragHandleProps}
                          backgroundImage={bgImage}
                          backgroundGradient={bgGradient}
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

        <Button
          size="sm"
          onClick={addQuestion}
          className={clsx(actionButtonClass, "md:mb-2")}
          classNameContent="min-w-0 gap-1"
        >
          <Plus className="size-5 shrink-0" aria-hidden />
          <span className="min-w-0 whitespace-normal text-center leading-tight">
            {t("quizz:addQuestion")}
          </span>
        </Button>
        <Button
          id="catalog-picker-trigger"
          size="sm"
          onClick={() => setPickerOpen(true)}
          className={actionButtonClass}
          classNameContent="min-w-0 gap-1"
        >
          <BookOpen className="size-5 shrink-0" aria-hidden />
          <span className="min-w-0 whitespace-normal text-center leading-tight">
            {t("manager:catalog.openPicker")}
          </span>
        </Button>
        <Button
          size="sm"
          disabled={saving}
          onClick={() => saveToCatalog([currentQuestion])}
          aria-label={t("manager:catalog.saveQuestionToCatalog", { index: currentIndex + 1 })}
          className={clsx(actionButtonClass, "md:mb-2")}
          classNameContent="min-w-0 gap-1"
        >
          <BookmarkPlus className="size-5 shrink-0" aria-hidden />
          <span className="min-w-0 whitespace-normal text-center leading-tight">
            {t("manager:catalog.saveToCatalog")}
          </span>
        </Button>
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
