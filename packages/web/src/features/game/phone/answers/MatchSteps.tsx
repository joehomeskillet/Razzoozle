import type { JSX } from "react"
import { useTranslation } from "react-i18next"
import { choicesOf, StepChoice } from "./StepChoice"
import type { PhoneAnswerProps } from "./types"

export function MatchSteps({ question, value, locked, verdict, prefix, ...answer }: PhoneAnswerProps): JSX.Element {
  const { t } = useTranslation()
  return (
    <StepChoice
      steps={(question.matchItems ?? []).map(({ label, options }, index) => ({ id: String(index), title: label, options }))}
      value={choicesOf(value)}
      onChange={picked => answer.onChange(picked)}
      onSubmit={picked => answer.onSubmit(picked)}
      seed={question.slotSeed}
      labels={{ progress: (n, total) => t("game:phone.steps.pair", { n, total }) }}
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
