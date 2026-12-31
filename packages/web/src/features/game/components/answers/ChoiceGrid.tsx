import Markdown from "@razzoozle/web/components/Markdown"
import AnswerButton from "@razzoozle/web/features/game/components/AnswerButton"
import { ANSWERS_LABELS } from "@razzoozle/web/features/game/utils/answers"
import clsx from "clsx"

interface Props {
  answers?: (string | null)[]
  stage?: boolean
  passive?: boolean
  optionIds?: string[]
  solutions?: number[]
  large?: boolean
}

export default function ChoiceGrid({ answers = [], stage, passive, optionIds, solutions, large }: Props) {
  const isBoolean = answers.length === 2
  const revealed = solutions !== undefined

  return (
    <div
      data-testid={revealed ? "response-tiles" : optionIds && "confidence-container"}
      className={clsx("grid w-full font-bold", optionIds ? "grid-cols-3" : "grid-cols-2",
        stage ? "flex-1 auto-rows-fr gap-(--stage-line) bg-ink" : "mx-auto mb-3 max-w-7xl gap-2 px-2 pt-1 md:gap-3 lg:max-w-[85vw]",
        stage && large && !optionIds && answers.every(answer => (answer?.length ?? 0) <= 18) && "[&_[data-tile]]:text-stage-row",
      )}
    >
      {answers.map((answer, key) => {
        const correct = solutions?.includes(key)
        const letter = ANSWERS_LABELS[key]
        return (
          <AnswerButton
            data-testid={optionIds ? `confidence-option-${optionIds[key]}` : `answer-btn-${key}`}
            key={key}
            colorIndex={key}
            aria-pressed={passive || revealed ? undefined : false}
            onClick={passive || revealed ? undefined : () => {}}
            correct={correct || undefined}
            muted={Boolean(solutions?.length) && !correct}
            stageTile={stage}
            className={clsx(
              !stage && (isBoolean ? "min-h-20" : "min-h-14 md:min-h-16"),
              !optionIds && answers.length === 3 && key === 2 && "col-span-2",
              "break-words",
              !stage && "hyphens-auto",
            )}
            label={letter}
          >
            <Markdown>{answer || ""}</Markdown>
          </AnswerButton>
        )
      })}
    </div>
  )
}
