import type { DraggableProvidedDragHandleProps } from "@hello-pangea/dnd"
import { MEDIA_TYPES } from "@razzoozle/common/constants"
import type { QuestionMedia } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import { type QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import QuestionPreview from "@razzoozle/web/features/quizz/components/QuestionPreview"
import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import clsx from "clsx"
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Copy,
  GripVertical,
  Music,
  Trash2,
  Video,
} from "lucide-react"
import {
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
} from "react"
import { useTranslation } from "react-i18next"
import { twMerge } from "@razzoozle/web/utils/twMerge"

const SlideMedia = ({ media }: { media?: QuestionMedia }) => {
  if (media?.type === MEDIA_TYPES.IMAGE) {
    return (
      <img
        src={media.url}
        alt=""
        className="mx-auto max-h-10 w-auto rounded-md md:max-h-14"
      />
    )
  }

  if (media?.type === MEDIA_TYPES.VIDEO) {
    return <Video className="mx-auto size-10 text-gray-400" />
  }

  if (media?.type === MEDIA_TYPES.AUDIO) {
    return <Music className="mx-auto size-10 text-gray-400" />
  }

  return null
}

// Always visible with a 44px target: touch devices have no hover (design.md D8).
const actionBase =
  "flex min-h-11 min-w-11 flex-1 items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
const actionClass = `${actionBase} text-ink-subtle hover:bg-surface-3 hover:text-ink`
const moveActionClass = `${actionClass} disabled:pointer-events-none disabled:opacity-40`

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
  /** Background image asset ref (from the quiz's theme). */
  backgroundImage?: string | null
  /** Background gradient for color-only themes. */
  backgroundGradient?: string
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
  backgroundImage,
  backgroundGradient,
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
  // The theme may point to a background file that no longer exists. Fall back
  // to the gradient instead of the browser's broken-image icon.
  const [failedBackground, setFailedBackground] = useState<string | null>(null)
  const showBackground =
    !!backgroundImage && backgroundImage !== failedBackground

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      onClick(e as unknown as MouseEvent<HTMLDivElement>)
    }
  }

  return (
    <div
      className={twMerge(
        clsx(
          "relative flex flex-col rounded-lg border-2 border-gray-200 bg-surface transition-colors",
          {
            "border-primary": isActive,
            "border-primary ring-primary ring-2 ring-offset-1": selected,
          },
        ),
      )}
    >
      <div
        id={slideElementId(question.id)}
        role="button"
        tabIndex={0}
        aria-current={isActive ? "true" : undefined}
        aria-pressed={selected ? "true" : undefined}
        aria-label={t("quizz:slideLabel", { index: index + 1 })}
        onClick={onClick}
        onKeyDown={handleKeyDown}
        className={clsx(
          "relative flex h-28 cursor-pointer flex-col justify-between gap-1 overflow-hidden rounded-t-lg py-2 pr-2 pl-12 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
          (question.media || question.type === "drop-pin") && "md:h-36",
          selected ? "bg-accent-tint" : "hover:bg-surface-2",
        )}
      >
        {showBackground ? (
          <img
            src={backgroundImage}
            alt=""
            aria-hidden
            onError={() => setFailedBackground(backgroundImage)}
            className="pointer-events-none absolute inset-0 size-full object-cover opacity-20 select-none"
          />
        ) : (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-1.5"
            style={{ background: backgroundGradient }}
          />
        )}

        <div className="relative z-10 flex shrink-0 items-baseline gap-1">
          <span className="text-xs font-semibold text-ink">{index + 1}</span>
          <p className="min-w-0 flex-1 truncate text-left text-xs font-semibold text-gray-700">
            {question.question || t(TYPE_META_BY_ID[question.type ?? "choice"]?.labelKey ?? "quizz:type.unknown")}
          </p>
        </div>

        {/* The drop-pin preview shows the picture itself, with its zones. */}
        {question.type !== "drop-pin" && (
          <div className="relative z-10">
            <SlideMedia media={question.media} />
          </div>
        )}

        <QuestionPreview question={question} />
      </div>

      <div className="absolute top-0 left-0 z-20 flex flex-col">
        <button
          type="button"
          {...dragHandleProps}
          aria-label={t("quizz:reorderSlideLabel", { index: index + 1 })}
          className={actionClass}
        >
          <GripVertical className="size-4" aria-hidden />
        </button>

        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={t("quizz:selectSlideLabel", { index: index + 1 })}
          onClick={onToggleSelect}
          className={actionClass}
        >
          <span
            aria-hidden
            className={clsx(
              "flex size-5 items-center justify-center rounded-md border-2",
              selected
                ? "border-primary bg-accent-contrast text-white"
                : "border-ink-subtle bg-surface text-transparent",
            )}
          >
            <Check className="size-3.5" />
          </span>
        </button>
      </div>

      <div className="flex border-t border-line">
        <button
          id={slideMoveElementId(question.id, -1)}
          type="button"
          disabled={index === 0}
          onClick={() => onMove(-1)}
          aria-label={moveBackLabel}
          title={moveBackLabel}
          aria-describedby={slideElementId(question.id)}
          className={moveActionClass}
        >
          <MoveBackIcon className="size-4" aria-hidden />
        </button>
        <button
          id={slideMoveElementId(question.id, 1)}
          type="button"
          disabled={!canMoveDown}
          onClick={() => onMove(1)}
          aria-label={moveForwardLabel}
          title={moveForwardLabel}
          aria-describedby={slideElementId(question.id)}
          className={moveActionClass}
        >
          <MoveForwardIcon className="size-4" aria-hidden />
        </button>

        <button
          type="button"
          onClick={onDuplicate}
          aria-label={t("quizz:question.duplicateQuestion")}
          title={t("quizz:question.duplicateQuestion")}
          className={actionClass}
        >
          <Copy className="size-4" aria-hidden />
        </button>

        {canDelete && (
          <AlertDialog
            trigger={
              <button
                type="button"
                aria-label={t("quizz:question.deleteQuestion")}
                title={t("quizz:question.deleteQuestion")}
                className={clsx(
                  actionBase,
                  "bg-status-offline-bg text-status-offline-text hover:bg-danger-hover",
                )}
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            }
            title={t("quizz:question.deleteQuestion")}
            description={questionStart
              ? t("quizz:question.deleteQuestionConfirm", { index: index + 1, question: questionStart })
              : t("quizz:question.deleteQuestionConfirmEmpty", { index: index + 1 })}
            confirmLabel={t("common:delete")}
            onConfirm={onDelete}
          />
        )}
      </div>
    </div>
  )
}

export default QuizzEditorCard
