import Markdown from "@razzoozle/web/components/Markdown"
import { stageReadingSize } from "@razzoozle/web/features/game/utils/answers"
import clsx from "clsx"

export default function WortartenPicker({ sentence, tokens }: { sentence?: string; tokens?: string[] }) {
  const text = sentence || tokens?.join(" ") || ""
  return (
    <p className={clsx("mx-auto w-full max-w-6xl px-4 text-center font-semibold wrap-anywhere text-game-fg", stageReadingSize(text))}>
      <Markdown>{text}</Markdown>
    </p>
  )
}
