import { RichText } from "@razzoozle/web/components/RichText"
import clsx from "clsx"
import { Fragment, type JSX } from "react"
import { useTranslation } from "react-i18next"
import { EMPTY_PLACE } from "../PhoneQuestionBoard"
import { choicesOf, StepChoice } from "./StepChoice"
import type { PhoneAnswerProps } from "./types"

const LONG_SENTENCE = 80

export function BlankSteps({ question, value, locked, verdict, prefix, ...answer }: PhoneAnswerProps): JSX.Element {
  const { t } = useTranslation()
  const { slotOptions = [], segments = [] } = question
  const choices = choicesOf(value)
  const name = (index: number) => t("game:phone.steps.blankName", { n: index + 1 })

  const sentence = (active: number | undefined) => (
    <span className={segments.join("").length > LONG_SENTENCE ? "phone-text" : "phone-question"}>
      <span className={clsx("block leading-snug whitespace-pre-wrap", verdict && "pb-4")}>
        {slotOptions.map((options, index) => {
          const chosen = options[choices[index] ?? -1]
          const state = index === active ? "active" : chosen === undefined ? "open" : "filled"
          return (
            <Fragment key={index}>
              <RichText text={segments[index] ?? ""} />
              <span
                data-gap={index}
                data-state={state}
                className={clsx(
                  "inline-block max-w-full min-w-12 text-center",
                  state === "active" ? `px-1.75 py-px ${EMPTY_PLACE}`
                    : state === "open" ? "border-2 border-dashed border-current p-px" : "border-b-2 border-current pb-px",
                )}
              >
                {chosen === undefined
                  ? <><span className="sr-only">{name(index)}</span><span aria-hidden="true">{state === "active" ? "?" : "\u00a0"}</span></>
                  : <RichText text={chosen} />}
              </span>
            </Fragment>
          )
        })}
        <RichText text={segments[slotOptions.length] ?? ""} />
      </span>
    </span>
  )

  return (
    <StepChoice
      steps={slotOptions.map((options, index) => ({ id: String(index), title: name(index), options }))}
      value={choices}
      onChange={picked => answer.onChange(picked)}
      onSubmit={picked => answer.onSubmit(picked)}
      seed={question.slotSeed}
      labels={{ progress: (n, total) => t("game:phone.steps.blank", { n, total }) }}
      hint={() => t("game:phone.steps.fillBlank")}
      locked={locked}
      verdict={verdict}
      edge={sentence}
      testIds={{
        option: (step, option) => `${prefix}slot-option-${step}-${option}`,
        row: step => `${prefix}slot-row-${step}`,
        submit: `${prefix}slot-submit`,
      }}
    />
  )
}
