import { RichText } from "@razzoozle/web/components/RichText"
import clsx from "clsx"
import type { JSX } from "react"
import { useTranslation } from "react-i18next"
import { AnswerBoard } from "../PhoneQuestionBoard"
import { BarAction, placesOf, ROWS_EDGE, stepMark, StepMark, SubmitAnswer } from "./StepChoice"
import type { PhoneAnswerProps } from "./types"

/** The number on a tile is its place. The draft holds the shown tiles in the order they were tapped. */
export function OrderTiles({ question, value, locked, verdict, prefix, ...answer }: PhoneAnswerProps): JSX.Element {
  const { t } = useTranslation()
  const items = question.shuffledItems ?? []
  const order = placesOf(value)

  return (
    <AnswerBoard
      edge={ROWS_EDGE}
      above={(!verdict || !order.length) && (
        <p className="phone-text pb-3">{t(verdict ? "game:reveal.noAnswer" : "game:phone.steps.inOrder")}</p>
      )}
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
                  className="flex min-h-11 w-full min-w-0 items-center gap-4 bg-surface pr-5 text-left text-ink focus-visible:-outline-offset-8 enabled:active:brightness-95 disabled:cursor-not-allowed"
                  data-testid={prefix ? `solo-sequencing-bank-${id}` : `sequencing-item-${index}`}
                  data-mark={mark}
                  aria-pressed={placed}
                  disabled={locked}
                  onClick={() => answer.onChange(placed ? order.filter(other => other !== index) : [...order, index])}
                >
                  <span
                    className={clsx(
                      "grid w-16 shrink-0 place-items-center self-stretch text-4xl font-extrabold tabular-nums",
                      placed ? "bg-brand-primary text-primary-contrast-text" : "bg-surface-3",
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
          <BarAction disabled={locked || !order.length} onClick={() => answer.onChange([])}>{t("game:phone.steps.restart")}</BarAction>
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
