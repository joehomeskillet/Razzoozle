import { RichText } from "@razzoozle/web/components/RichText"
import clsx from "clsx"
import { ANSWERS_COLORS, ANSWER_CHIP } from "@razzoozle/web/features/game/utils/answers"

export default function SentenceBuilderBoard({ chunks }: { chunks: string[] }) {
  return (
    <ul role="list" className="mx-auto flex w-full max-w-6xl flex-wrap justify-center gap-3 px-4 pb-8">
      {chunks.map((text, index) => (
        <li key={index} className={clsx(ANSWER_CHIP, "max-w-full text-center wrap-anywhere", ANSWERS_COLORS[index % ANSWERS_COLORS.length])}>
          {text.includes("\\(") ? <span><RichText text={text} /></span> : text}
        </li>
      ))}
    </ul>
  )
}
