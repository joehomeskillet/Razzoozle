import { TYPE_ANSWER_MAX_CHARS } from "@razzoozle/common/constants"
import { AlertTriangle } from "lucide-react"
import { type ComponentPropsWithRef, type ReactNode, useId } from "react"
import { useTranslation } from "react-i18next"
import { StageAction } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import type { AnswerViewProps } from "./types"
import SubmitButton from "./SubmitButton"
import { ANSWER_TILE_SURFACE, FIELD_ERROR } from "@razzoozle/web/features/game/utils/answers"
import { isComposingKey } from "@razzoozle/web/features/game/utils/isComposingKey"
import { twMerge } from "@razzoozle/web/utils/twMerge"

/**
 * TypeAnswerInput — Pure props component for free-text answer input.
 *
 * Extracted from Answers.tsx (MP mode) and SoloAnswers.tsx (Solo mode).
 * Renders a text input + submit button. Solo-specific feedback via optional
 * `feedback` prop (inert in MP). No socket/store/timer/motion imports.
 */
export interface TextAnswerFieldProps extends Pick<AnswerViewProps<string>, "value" | "onChange"> {
  inputProps?: Pick<ComponentPropsWithRef<"input">, "ref" | "aria-invalid" | "aria-describedby">
  error?: ReactNode
}

export interface SubmitLockProps {
  /** Blocks only the submission, as without a connection: the field keeps its focus and the draft. */
  submitLocked?: boolean
}

interface TypeAnswerInputProps extends AnswerViewProps<string>, TextAnswerFieldProps, SubmitLockProps {
  /** Solo-specific feedback (correct/wrong indicator). MP ignores this. */
  feedback?: { correct: boolean }
  /** Test ID prefix ('' for MP, 'solo-' for Solo). Defaults to ''. */
  testIdPrefix?: '' | 'solo-'
}

export default function TypeAnswerInput({
  value,
  onChange,
  onSubmit,
  disabled,
  submitLocked,
  feedback,
  inputProps,
  error,
  testIdPrefix = '',
}: TypeAnswerInputProps) {
  const { t } = useTranslation()
  const errorId = useId()
  const trimmed = value.trim()
  const tooLong = Array.from(trimmed).length > TYPE_ANSWER_MAX_CHARS
  const cannotSubmit = disabled || submitLocked || !trimmed || tooLong

  // Determine if feedback styling should apply (Solo mode only, when result is ready).
  const hasFeedback = feedback !== undefined
  const showFeedback = hasFeedback

  return (
    <div className="mx-auto mb-4 flex w-full max-w-xl flex-col gap-4 px-4 pt-1">
      <input
        data-testid={`${testIdPrefix}type-answer-input`}
        type="text"
        maxLength={TYPE_ANSWER_MAX_CHARS * 2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !isComposingKey(e) && !cannotSubmit) {
            onSubmit()
          }
        }}
        disabled={disabled}
        placeholder={t("game:typeAnswerPlaceholder")}
        aria-label={t("game:typeAnswerPlaceholder")}
        autoFocus
        autoComplete="off"
        autoCorrect="off"
        {...inputProps}
        aria-invalid={tooLong || inputProps?.["aria-invalid"]}
        aria-describedby={tooLong ? errorId : inputProps?.["aria-describedby"]}
        className={twMerge(
          ANSWER_TILE_SURFACE,
          "h-14 w-full px-5 py-4 text-center text-lg text-game-fg placeholder:text-ink-subtle disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100 disabled:placeholder:text-ink-muted md:text-xl",
          showFeedback
            ? (feedback.correct
              ? "shadow-none ring-2 ring-state-correct"
              : "shadow-none ring-2 ring-state-wrong")
            : "focus:ring-0",
        )}
      />
      {tooLong && (
        <p id={errorId} role="alert" className={FIELD_ERROR}>
          <AlertTriangle aria-hidden className="size-4 shrink-0" />
          {t("errors:game.answerTextTooLong")}
        </p>
      )}
      {error}
      <StageAction>
        <SubmitButton
          onClick={onSubmit}
          disabled={cannotSubmit}
          testId={`${testIdPrefix}type-answer-submit`}
        >
          {t("game:submitAnswer")}
        </SubmitButton>
      </StageAction>
    </div>
  )
}
