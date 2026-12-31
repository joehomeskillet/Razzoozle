import { mathToPlain } from "@razzoozle/common/utils/mathText"
import { RichText } from "@razzoozle/web/components/RichText"
import clsx from "clsx"
import { answerColor, ANSWER_CHIP } from "@razzoozle/web/features/game/utils/answers"

export default function SentenceBuilderBoard({ chunks, stage, rows, inline }: { chunks: string[]; stage?: boolean; rows?: boolean; inline?: boolean }) {
  if (stage && !chunks.length) return null
  const single = rows || (stage && chunks.some(text => mathToPlain(text).length > 18))
  return (
    <ul role="list" data-stage-bank={stage && !inline ? (single ? 1 : 2) : undefined}
      className={clsx("w-full", stage
      ? ["flex-auto gap-(--stage-line) bg-ink", inline ? "flex min-w-0 flex-wrap" : ["grid", chunks.length <= 8 && "auto-rows-fr", single ? "grid-cols-1" : "grid-cols-2"]]
      : "mx-auto flex max-w-6xl flex-wrap justify-center gap-3 px-4 pb-8")}>
      {chunks.map((text, index) => (
        <li key={index} className={clsx(
          "max-w-full wrap-anywhere",
          answerColor(index),
          stage ? ["flex min-w-0 items-center leading-tight font-bold", inline ? "flex-auto px-[0.35em]" : [chunks.length > 8 ? "px-2" : "px-(--stage-pad)", "last:odd:col-span-full"]]
            : [ANSWER_CHIP, "text-center"],
        )}>
          {text.includes("\\(") ? <span><RichText text={text} /></span> : text}
        </li>
      ))}
    </ul>
  )
}
