import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import type { AnswerViewProps } from "./types"
import Markdown from "@razzoozle/web/components/Markdown"
import AnswerButton from "@razzoozle/web/features/game/components/AnswerButton"
import SubmitButton from "./SubmitButton"
import {
  tilePopped,
  useReveal,
} from "@razzoozle/web/features/game/animation/presets"
import { ANSWERS_LABELS, answerOrder } from "@razzoozle/web/features/game/utils/answers"
import clsx from "clsx"
import { Check } from "lucide-react"
import { motion } from "motion/react"
import { useTranslation } from "react-i18next"

const PRESS_FEEDBACK =
  "transition-transform duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"

interface Props extends AnswerViewProps<number[]> {
  /** Available answer options (keyed by index) */
  answers: (string | null)[]
  /** Display order permutation (canonical if undefined) */
  displayOrder?: number[]
}

/**
 * MultiSelectGrid — MP path (`testIdPrefix` unset) renders NO motion elements,
 * same CSS-only press feedback as before. Solo path (`testIdPrefix: "solo-"`)
 * wraps each tile in a `motion.div` for the lock-in pop + result-feedback
 * overlay, mirroring the pre-extraction SoloAnswers.tsx multi-select block
 * byte-for-byte (same pattern as ChoiceGrid's isSolo branch).
 */
export default function MultiSelectGrid({
  value,
  onChange,
  onSubmit,
  disabled,
  feedback,
  testIdPrefix = "",
  answers,
  displayOrder,
}: Props) {
  const { t } = useTranslation()
  const reveal = useReveal()
  const renderOrder = answerOrder(answers.length, displayOrder)

  const handleToggle = (key: number) => () => {
    if (disabled) return
    onChange(
      value.includes(key)
        ? value.filter((k) => k !== key)
        : [...value, key],
    )
  }

  // Testid patterns: MP and Solo use different base names (byte-identical to existing)
  const isSolo = testIdPrefix === "solo-"
  const getTileTestId = (key: number) =>
    isSolo ? `solo-multiple-select-tile-${key}` : `answer-btn-${key}`
  const submitTestId = isSolo ? "solo-multiple-select-submit" : "multi-select-submit"

  const isBoolean = renderOrder.length === 2

  return (
    <div className="mx-auto mb-4 flex w-full max-w-7xl flex-col gap-4 px-2 lg:max-w-[85vw]">
      <p className="text-center text-sm font-medium text-[color:var(--game-fg)]/80">
        {t("quizz:multipleSelect.selectHint")}
      </p>
      <div className="grid w-full grid-cols-2 gap-(--game-space-2) text-lg font-bold md:text-xl lg:text-[clamp(1.25rem,3vh,2.5rem)]">
        {renderOrder.map((key: number, index: number) => {
          const answer = answers[key]
          const isPicked = value.includes(key)
          const selectionRing = isPicked && "ring-2 ring-(--game-fg)"
          const tileLayout = clsx(
            isBoolean ? "min-h-20" : "min-h-14 md:min-h-16",
            renderOrder.length === 3 && index === 2 && "col-span-2",
          )
          if (isSolo) {
            return (
              <motion.div
                key={key}
                data-testid={getTileTestId(key)}
                variants={{
                  ...reveal.item(50),
                  popped: reveal.reduced ? { opacity: 1, y: 0 } : tilePopped,
                }}
                initial="hidden"
                animate={feedback && isPicked ? "popped" : "visible"}
                transition={{ ...reveal.spring, delay: reveal.reduced ? 0 : index * 0.04 }}
                className={clsx("relative flex", tileLayout)}
              >
                <AnswerButton
                  colorIndex={key}
                  // The verdict covers the whole choice: when it is wrong, single tiles may still be right.
                  correct={feedback?.correct && isPicked ? true : undefined}
                  muted={disabled && !isPicked}
                  reserveFeedback
                  aria-pressed={isPicked}
                  className={clsx(
                    "w-full break-words hyphens-auto",
                    !disabled && PRESS_FEEDBACK,
                    !reveal.reduced && !disabled && "hover:scale-[1.02]",
                    selectionRing,
                    // Next to a wrong verdict a check mark would read as "this one was right".
                    feedback && !feedback.correct && "[&>svg]:invisible",
                  )}
                  label={ANSWERS_LABELS[key]}
                  disabled={disabled}
                  onClick={handleToggle(key)}
                >
                  <Markdown>{answer || ""}</Markdown>
                </AnswerButton>
              </motion.div>
            )
          }

          return (
            <AnswerButton
              data-testid={getTileTestId(key)}
              key={key}
              colorIndex={key}
              aria-pressed={isPicked}
              className={clsx(
                tileLayout,
                "break-words hyphens-auto",
                !disabled && PRESS_FEEDBACK,
                disabled && !isPicked && "opacity-40",
                selectionRing,
              )}
              label={ANSWERS_LABELS[key]}
              disabled={disabled}
              onClick={handleToggle(key)}
            >
              <Markdown>{answer || ""}</Markdown>
              {isPicked && (
                <Check
                  aria-hidden="true"
                  className="ml-2 inline-block size-5 align-middle"
                  strokeWidth={3}
                />
              )}
            </AnswerButton>
          )
        })}
      </div>
      <StageAction className="max-w-7xl flex-col px-2 lg:max-w-[85vw]">
        <SubmitButton
          testId={submitTestId}
          onClick={onSubmit}
          disabled={disabled || value.length === 0}
        >
          {t("quizz:multipleSelect.submitButton")}
        </SubmitButton>
      </StageAction>
    </div>
  )
}
