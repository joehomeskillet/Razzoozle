import { mathToPlain } from "@razzoozle/common/utils/mathText"
import type { JSX } from "react"
import { useTranslation } from "react-i18next"
import { choicesOf, StepChoice } from "./StepChoice"
import type { PhoneAnswerProps } from "./types"

// A longer term is not said again below itself.
const LONG_TERM = 24

export function MatchSteps({ question, value, locked, verdict, prefix, ...answer }: PhoneAnswerProps): JSX.Element {
  const { t } = useTranslation()
  const items = question.matchItems ?? []
  return (
    <StepChoice
      steps={items.map(({ label, options }, index) => ({ id: String(index), title: label, options }))}
      value={choicesOf(value)}
      onChange={picked => answer.onChange(picked)}
      onSubmit={picked => answer.onSubmit(picked)}
      seed={question.slotSeed}
      labels={{ progress: (n, total) => t("game:phone.steps.pair", { n, total }) }}
      hint={step => {
        const term = mathToPlain(items[step].label)
        return term.length > LONG_TERM ? t("game:phone.steps.matchLong") : t("game:phone.steps.match", { term })
      }}
      place
      locked={locked}
      verdict={verdict}
      dimUsed
      testIds={{
        option: (step, option) => `${prefix}slot-option-${step}-${option}`,
        row: step => `${prefix}slot-row-${step}`,
        submit: `${prefix}slot-submit`,
      }}
    />
  )
}
