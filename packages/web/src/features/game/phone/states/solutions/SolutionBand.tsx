import clsx from "clsx"
import { Check } from "lucide-react"
import { ShapeIcon } from "../../../components/AnswerButton"
import { answerColor } from "../../../utils/answers"
import { FitText } from "../../FitText"

/** A tile only when the authored answer index is known. */
export function SolutionBand({ text, index }: { text: string; index?: number }) {
  return (
    <div className={clsx(
      "phone-strip flex min-w-0 items-center gap-3 px-5 py-3 wrap-anywhere",
      index === undefined ? "bg-surface text-ink" : answerColor(index),
    )}>
      {index !== undefined && <ShapeIcon colorIndex={index} className="size-7 shrink-0" />}
      <FitText markdown text={text} max={40} className="flex-1" />
      {index !== undefined && <Check aria-hidden className="size-7 shrink-0 stroke-4" />}
    </div>
  )
}
