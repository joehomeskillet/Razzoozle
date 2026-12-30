import { RichText } from "@razzoozle/web/components/RichText"
import clsx from "clsx"
import type { JSX } from "react"
import { useTranslation } from "react-i18next"
import { answerColor } from "../../utils/answers"
import { AnswerBoard, AnswerHint } from "../PhoneQuestionBoard"
import { BarAction, Missing, placesOf, ROWS_EDGE, stepMark, StepMark, SubmitAnswer } from "./StepChoice"
import type { PhoneAnswerProps } from "./types"

/** The number on a tile is its place. The draft holds the shown tiles in the order they were tapped. */
export function OrderTiles({ question, value, locked, verdict, prefix, ...answer }: PhoneAnswerProps): JSX.Element {
  const { t } = useTranslation()
  const items = question.shuffledItems ?? []
  const order = placesOf(value)
  const left = items.length - order.length

  return (
    <AnswerBoard
      edge={ROWS_EDGE}
      above={!verdict
        ? <AnswerHint>{t("game:phone.steps.inOrder")}</AnswerHint>
        : !order.length && <p className="phone-text pb-3">{t("game:reveal.noAnswer")}</p>}
      below={(
        <ul className="phone-bleed phone-row flex flex-col gap-0.5 bg-ink pt-0.5">
          {items.map(({ id, label }, index) => {
            const place = order.indexOf(index)
            const placed = place !== -1
            const mark = placed ? stepMark(verdict, index) : undefined
            return (
              <li key={id} className="flex flex-1">
                <button
                  type="button"
                  className={clsx(
                    "flex min-h-11 w-full min-w-0 items-center gap-4 pr-5 text-left focus-visible:-outline-offset-8 enabled:active:brightness-95 disabled:cursor-not-allowed",
                    !verdict || mark === "right" ? answerColor(index) : clsx("bg-surface", placed ? "text-ink" : "text-ink-muted"),
                  )}
                  data-testid={prefix ? `solo-sequencing-bank-${id}` : `sequencing-item-${index}`}
                  data-mark={mark}
                  aria-pressed={placed}
                  disabled={locked}
                  onClick={() => answer.onChange(placed ? order.filter(other => other !== index) : [...order, index])}
                >
                  <span
                    data-place={placed ? "filled" : "empty"}
                    className={clsx(
                      "my-1 ml-1 grid w-15 shrink-0 place-items-center self-stretch text-4xl/none font-extrabold tabular-nums",
                      placed ? "bg-brand-primary text-primary-contrast-text" : !verdict && "border-3 border-dashed border-current",
                    )}
                  >
                    {placed && place + 1}
                  </span>
                  <span className="min-w-0 flex-1 py-1.5 font-semibold"><RichText text={label} /></span>
                  <StepMark mark={mark} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      bar={!verdict && (
        <>
          <Missing
            left={left > 0 && t("game:phone.steps.rowsLeft", { count: left })}
            done={t("game:phone.steps.done", { n: order.length, total: items.length })}
          >
            <BarAction disabled={locked || !order.length} onClick={() => answer.onChange([])}>{t("game:phone.steps.restart")}</BarAction>
          </Missing>
          <SubmitAnswer
            testId={`${prefix}sequencing-submit`}
            disabled={locked || !items.length || order.length !== items.length}
            onClick={() => answer.onSubmit(order)}
          />
        </>
      )}
    />
  )
}
