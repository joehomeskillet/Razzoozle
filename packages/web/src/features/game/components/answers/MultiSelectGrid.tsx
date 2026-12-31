import Markdown from "@razzoozle/web/components/Markdown"
import AnswerButton from "@razzoozle/web/features/game/components/AnswerButton"
import { ANSWERS_LABELS } from "@razzoozle/web/features/game/utils/answers"
import clsx from "clsx"
import { useTranslation } from "react-i18next"
import ChoiceGrid from "./ChoiceGrid"

export default function MultiSelectGrid({ answers, stage, large }: { answers: (string | null)[]; stage?: boolean; large?: boolean }) {
  const { t } = useTranslation()
  const isBoolean = answers.length === 2

  if (stage) return <ChoiceGrid answers={answers} stage passive large={large} />

  return (
    <div className="mx-auto mb-2 flex w-full max-w-7xl flex-col gap-2 px-2 sm:mb-4 sm:gap-4 phone-sideways:gap-1 lg:max-w-[85vw]">
      <p className="text-center text-sm font-medium text-scene-fg-muted lg:text-stage-label">
        {t("quizz:multipleSelect.selectHint", { defaultValue: "Select all that apply" })}
      </p>
      <div className="grid w-full grid-cols-2 gap-2 font-bold">
        {answers.map((answer, key) => {
          return (
            <AnswerButton
              data-testid={`answer-btn-${key}`}
              key={key}
              colorIndex={key}
              className={clsx(
                isBoolean ? "min-h-20" : "min-h-14 md:min-h-16",
                answers.length === 3 && key === 2 && "col-span-2",
                "break-words hyphens-auto",
              )}
              label={ANSWERS_LABELS[key]}
            >
              <Markdown>{answer || ""}</Markdown>
            </AnswerButton>
          )
        })}
      </div>
    </div>
  )
}
