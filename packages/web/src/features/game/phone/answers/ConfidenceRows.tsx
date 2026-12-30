import clsx from "clsx"
import { Check } from "lucide-react"
import type { JSX } from "react"
import { useTranslation } from "react-i18next"
import { answerColor } from "../../utils/answers"
import { AnswerBoard, AnswerHint } from "../PhoneQuestionBoard"
import type { PhoneAnswerProps } from "./types"

// The place in the list is the answer the server counts.
const LEVELS = ["high", "medium", "low"] as const

/** How sure someone is. One tap sends it. */
export function ConfidenceRows(props: PhoneAnswerProps): JSX.Element {
  const { value, locked, verdict } = props
  const { t } = useTranslation()
  return (
    <AnswerBoard
      large
      above={!verdict && <AnswerHint>{t("game:phone.question.confidence.hint")}</AnswerHint>}
      below={
        <div className="phone-bleed grid auto-rows-fr gap-0.5 bg-ink pt-0.5">
          {LEVELS.map((level, index) => (
            <button
              key={level}
              type="button"
              data-testid={`confidence-option-${level}`}
              aria-pressed={value === index}
              disabled={locked}
              onClick={() => {
                props.onChange(index)
                props.onSubmit(index)
              }}
              className={clsx(
                "phone-row flex min-h-12 items-center justify-between gap-3 px-5 py-2 text-left",
                "focus-visible:-outline-offset-8 enabled:active:brightness-95",
                // Once it is sent, the others step back as in a choice.
                locked && value !== null && value !== index ? "bg-surface text-ink-muted" : answerColor(index),
              )}
            >
              {t(`game:phone.question.confidence.${level}`)}
              {/* Without a solution to show, a tick would look like one. */}
              {value === index && !verdict?.right && <Check aria-hidden className="size-7 shrink-0 stroke-4" />}
            </button>
          ))}
        </div>
      }
      bar={!verdict && <span>{t("game:phone.question.confidence.unscored")}</span>}
    />
  )
}
