import Markdown from "@razzoozle/web/components/Markdown"
import AnswerButton from "@razzoozle/web/features/game/components/AnswerButton"
import { ANSWERS_LABELS } from "@razzoozle/web/features/game/utils/answers"
import clsx from "clsx"

export default function ChoiceGrid({ answers = [] }: { answers?: (string | null)[] }) {
  const isBoolean = answers.length === 2

  return (
    <div className="mx-auto mb-3 grid w-full max-w-7xl grid-cols-2 gap-2 px-2 pt-1 font-bold md:gap-3 lg:max-w-[85vw]">
      {answers.map((answer, key) => {
        return (
          <AnswerButton
            data-testid={`answer-btn-${key}`}
            key={key}
            colorIndex={key}
            aria-pressed={false}
            onClick={() => {}}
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
  )
}
