import { ShapeIcon } from "@razzoozle/web/features/game/components/AnswerButton"
import ChoiceGrid from "./ChoiceGrid"
import { answerColor } from "@razzoozle/web/features/game/utils/answers"
import clsx from "clsx"
import { useTranslation } from "react-i18next"

export type ConfidenceLevel = "high" | "medium" | "low"

export function ConfidenceSelector({ stage, large }: { stage?: boolean; large?: boolean }) {
  const { t } = useTranslation()
  const levels: Array<{ id: ConfidenceLevel; label: string }> = [
    {
      id: "high",
      label: t("game:confidence.high", { defaultValue: "100% sicher" }),
    },
    {
      id: "medium",
      label: t("game:confidence.medium", { defaultValue: "Unsicher" }),
    },
    {
      id: "low",
      label: t("game:confidence.low", { defaultValue: "Geraten" }),
    },
  ]

  if (stage) return <ChoiceGrid answers={levels.map(({ label }) => label)} optionIds={levels.map(({ id }) => id)} stage passive large={large} />

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-2 lg:max-w-[85vw]" data-testid="confidence-container">
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {levels.map((item, index) => {
          return (
            <div key={item.id}
              className={clsx(
                "flex min-w-0 items-center justify-center rounded-theme px-2 py-2 font-bold wrap-anywhere hyphens-auto",
                "min-h-[16vh] gap-[1vw] border-2 border-ink text-stage-answer leading-tight",
                answerColor(index),
              )}
              data-testid={`confidence-option-${item.id}`}
            >
              <ShapeIcon colorIndex={index} className="size-[2.85vw] shrink-0" />
              <span className="min-w-0">{item.label}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
