import { RichText } from "@razzoozle/web/components/RichText"
import type { JSX } from "react"
import { useTranslation } from "react-i18next"
import { BigTerm, choicesOf, StepChoice, type Choices } from "./StepChoice"
import type { PhoneAnswerProps } from "./types"

export function WordClassSteps({ question, value, locked, verdict, prefix, ...answer }: PhoneAnswerProps): JSX.Element {
  const { t } = useTranslation()
  const { tokens = [], posSet = [], disabledTokens = [] } = question
  const choices = choicesOf(value)
  // A step per asked word. The draft keeps a place for every word of the sentence.
  const asked = tokens.flatMap((_, index) => disabledTokens.includes(index) ? [] : [index])
  const perToken = (picked: Choices): Choices => tokens.map((_, index) => picked[asked.indexOf(index)] ?? null)

  return (
    <StepChoice
      steps={asked.map(index => ({
        id: String(index),
        title: tokens[index],
        options: posSet.map(pos => t(`quizz:wortarten.pos.${pos}`, pos)),
      }))}
      value={asked.map(index => choices[index] ?? null)}
      onChange={picked => answer.onChange(perToken(picked))}
      onSubmit={picked => answer.onSubmit(perToken(picked))}
      labels={{ progress: (n, total) => t("game:phone.steps.word", { n, total }) }}
      hint={() => t("game:phone.steps.wordClass")}
      place
      locked={locked}
      verdict={verdict}
      edge={step => step !== undefined && (
        <>
          <span className="phone-text mb-1 block">
            <RichText text={tokens.slice(0, asked[step]).join(" ")} />{" "}
            <span className="border-b-2 border-current pb-px font-extrabold"><RichText text={tokens[asked[step]]} /></span>{" "}
            <RichText text={tokens.slice(asked[step] + 1).join(" ")} />
          </span>
          <BigTerm text={tokens[asked[step]]} />
        </>
      )}
      testIds={{
        option: (step, option) => `${prefix}wortarten-pos-${step}-${posSet[option]}`,
        row: step => `${prefix}wortarten-row-${step}`,
        submit: `${prefix}wortarten-submit`,
      }}
    />
  )
}
