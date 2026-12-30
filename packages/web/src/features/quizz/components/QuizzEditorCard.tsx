import type { DraggableProvidedDragHandleProps } from "@hello-pangea/dnd"
import Button from "@razzoozle/web/components/Button"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import { type QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import QuestionPreview from "@razzoozle/web/features/quizz/components/QuestionPreview"
import clsx from "clsx"
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookmarkPlus,
  Check,
  CircleAlert,
  Copy,
  GripVertical,
  Trash2,
} from "lucide-react"
import {
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
} from "react"
import { useTranslation } from "react-i18next"
// Follow the same 768px breakpoint as the sidebar's drag direction.
let desktopRail: MediaQueryList | undefined
const getDesktopRail = () =>
  (desktopRail ??= globalThis.matchMedia?.("(min-width: 768px)"))
const getRailSnapshot = () => getDesktopRail()?.matches ?? true
const subscribeToRail = (onChange: () => void) => {
  const query = getDesktopRail()
  query?.addEventListener("change", onChange)
  return () => query?.removeEventListener("change", onChange)
}

/** DOM id of a slide's select button, used to move the focus there. */
export const slideElementId = (questionId: string) => `slide-${questionId}`

export const slideMoveElementId = (questionId: string, step: -1 | 1) =>
  `${slideElementId(questionId)}-move-${step}`

interface Props {
  question: QuestionWithId
  index: number
  isActive: boolean
  canDelete: boolean
  canMoveDown: boolean
  /** True when this card is part of the multi-select set. */
  selected?: boolean
  /**
   * Click on the card body. Receives the raw event so the sidebar can branch on
   * Ctrl/Cmd (toggle) / Shift (range) vs. a plain click (single-select).
   */
  onClick: (_event: MouseEvent<HTMLDivElement>) => void
  /** Toggle this card in/out of the selection (checkbox affordance). */
  onToggleSelect: () => void
  onDuplicate: () => void
  onDelete: () => void
  onMove: (_step: -1 | 1) => void
  /** Wires the library's pointer, touch and keyboard sensors to the handle. */
  dragHandleProps?: DraggableProvidedDragHandleProps | null
  incomplete?: boolean
  saving: boolean
  onSaveToCatalog: () => void
}

const QuizzEditorCard = ({
  question,
  index,
  isActive,
  canDelete,
  canMoveDown,
  selected = false,
  onClick,
  onToggleSelect,
  onDuplicate,
  onDelete,
  onMove,
  dragHandleProps,
  incomplete,
  saving,
  onSaveToCatalog,
}: Props) => {
  const { t } = useTranslation("quizz")
  const questionText = question.question?.trim() ?? ""
  const questionCharacters = Array.from(questionText)
  const questionStart = questionCharacters.length > 60
    ? `${questionCharacters.slice(0, 60).join("").trimEnd()}…`
    : questionText
  const isVertical = useSyncExternalStore(subscribeToRail, getRailSnapshot, () => true)
  const moveBackLabel = t(
    isVertical ? "quizz:sequencing.moveUp" : "quizz:sequencing.moveLeft",
  )
  const moveForwardLabel = t(
    isVertical ? "quizz:sequencing.moveDown" : "quizz:sequencing.moveRight",
  )
  const MoveBackIcon = isVertical ? ArrowUp : ArrowLeft
  const MoveForwardIcon = isVertical ? ArrowDown : ArrowRight
  const catalogLabel = t("manager:catalog.saveQuestionToCatalog", { index: index + 1 })
  const descriptionId = `${slideElementId(question.id)}-description`
  const activation = useRef<{ x: number; y: number; time: number } | null>(null)

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      onClick(e as unknown as MouseEvent<HTMLDivElement>)
    }
  }

  return (
    <div
      className={clsx(
        "group rounded-lg border bg-surface",
        isActive ? "border-brand-primary outline-1 outline-brand-primary" : "border-hairline",
      )}
    >
      <div
        id={slideElementId(question.id)}
        role="button"
        tabIndex={0}
        aria-current={isActive ? "true" : undefined}
        aria-pressed={selected ? "true" : undefined}
        aria-label={t("quizz:slideLabel", { index: index + 1 })}
        aria-describedby={descriptionId}
        onClick={(event) => {
          if (!isActive && !event.ctrlKey && !event.metaKey) {
            activation.current = { x: event.clientX, y: event.clientY, time: event.timeStamp }
          }
          onClick(event)
        }}
        onMouseDown={(e) => {
          // Moving the focus folds the actions of the last card. The list would then
          // slide away under the pointer and the click of a multi-selection be lost.
          if (e.ctrlKey || e.metaKey || e.shiftKey) e.preventDefault()
        }}
        onKeyDown={handleKeyDown}
        className={clsx(
          "relative flex h-17 cursor-pointer flex-col justify-center rounded-lg px-2 py-1 transition-colors duration-150",
          selected ? "bg-accent-tint" : "hover:bg-surface-2",
        )}
      >
        <div id={descriptionId} className="flex flex-col gap-1">
          <div className={clsx("flex gap-2 text-sm leading-5", question.media?.type === "image" && "pr-16")}>
            <span className="relative w-4 shrink-0 text-center font-semibold text-ink-muted tabular-nums">
              {index + 1}
              {incomplete && <CircleAlert className="absolute left-0 top-5 size-4 text-status-offline-text" aria-hidden />}
              {selected && !incomplete && <Check className="absolute left-0 top-5 size-4 text-primary-readable" aria-hidden />}
            </span>
            <p className="line-clamp-2 min-w-0 wrap-anywhere font-semibold text-ink hyphens-auto">
              {questionText || t("quizz:question.placeholder")}
            </p>
          </div>
          <QuestionPreview question={question} />
          {incomplete && <span className="sr-only">{t("quizz:editor.incomplete")}</span>}
        </div>
      </div>

      <div
        className={clsx(
          "items-center justify-between border-t border-line",
          isActive ? "flex" : "hidden group-focus-within:flex",
        )}
        onClickCapture={(event) => {
          // The toolbar can slide under a second tap, which may have a click count of one.
          const first = activation.current
          activation.current = null
          if (
            first && (event.detail > 1 || event.timeStamp - first.time < 500) &&
            Math.hypot(event.clientX - first.x, event.clientY - first.y) < 20
          ) {
            event.preventDefault()
            event.stopPropagation()
          }
        }}
      >
        <Button
          variant="ghost"
          size="icon"
          type="button"
          {...dragHandleProps}
          aria-label={t("quizz:reorderSlideLabel", { index: index + 1 })}
          title={t("quizz:reorderSlideLabel", { index: index + 1 })}
        >
          <GripVertical aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={t("quizz:selectSlideLabel", { index: index + 1 })}
          title={t("quizz:selectSlideLabel", { index: index + 1 })}
          onClick={onToggleSelect}
        >
          <span
            aria-hidden
            className={clsx(
              "flex size-5 items-center justify-center rounded-lg border-2",
              selected ? "border-brand-primary bg-brand-primary text-primary-contrast-text" : "border-ink-subtle",
            )}
          >
            {selected && <Check className="size-4" />}
          </span>
        </Button>
        <Button
          variant="ghost"
          size="icon"
          id={slideMoveElementId(question.id, -1)}
          type="button"
          disabled={index === 0}
          onClick={() => onMove(-1)}
          aria-label={moveBackLabel}
          title={moveBackLabel}
          aria-describedby={slideElementId(question.id)}
        >
          <MoveBackIcon aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          id={slideMoveElementId(question.id, 1)}
          type="button"
          disabled={!canMoveDown}
          onClick={() => onMove(1)}
          aria-label={moveForwardLabel}
          title={moveForwardLabel}
          aria-describedby={slideElementId(question.id)}
        >
          <MoveForwardIcon aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          type="button"
          onClick={onDuplicate}
          aria-label={t("quizz:question.duplicateQuestion")}
          title={t("quizz:question.duplicateQuestion")}
          aria-describedby={slideElementId(question.id)}
        >
          <Copy aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          type="button"
          disabled={saving}
          onClick={onSaveToCatalog}
          aria-label={catalogLabel}
          title={catalogLabel}
        >
          <BookmarkPlus aria-hidden />
        </Button>
        {canDelete ? (
          <AlertDialog
            trigger={
              <Button
                variant="danger"
                size="icon"
                type="button"
                aria-label={t("quizz:question.deleteQuestion")}
                title={t("quizz:question.deleteQuestion")}
                aria-describedby={slideElementId(question.id)}
              >
                <Trash2 aria-hidden />
              </Button>
            }
            title={t("quizz:question.deleteQuestion")}
            description={questionStart
              ? t("quizz:question.deleteQuestionConfirm", { index: index + 1, question: questionStart })
              : t("quizz:question.deleteQuestionConfirmEmpty", { index: index + 1 })}
            confirmLabel={t("common:delete")}
            onConfirm={onDelete}
          />
        ) : (
          <Button
            variant="danger"
            size="icon"
            type="button"
            disabled
            aria-label={t("quizz:question.deleteQuestion")}
            title={t("quizz:editor.keepOneQuestion")}
          >
            <Trash2 aria-hidden />
          </Button>
        )}
      </div>
    </div>
  )
}

export default QuizzEditorCard
