import Markdown from "@razzoozle/web/components/Markdown"
import { stageReadingSize } from "@razzoozle/web/features/game/utils/answers"
import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { RichText } from "@razzoozle/web/components/RichText"
import SentenceBuilderBoard from "./SentenceBuilderBoard"

interface Props {
  sentence?: string
  tokens?: string[]
  posSet?: string[]
  disabledTokens?: number[]
  stage?: boolean
}

export default function WortartenPicker({ sentence, tokens, posSet, disabledTokens, stage }: Props) {
  const { t } = useTranslation()
  const text = sentence || tokens?.join(" ") || ""
  if (stage && tokens?.length) return (
    <>
      <p className="px-(--stage-pad) py-[2vh] leading-tight font-bold wrap-anywhere">
        {tokens.map((word, index) => (
          <span key={index}>{index > 0 && " "}
            <span className={disabledTokens?.includes(index) ? undefined : "underline decoration-(length:--stage-line) underline-offset-4"}>
              <RichText text={word} />
            </span>
          </span>
        ))}
      </p>
      {!!posSet?.length && <SentenceBuilderBoard stage chunks={posSet.map(pos => t(`quizz:wortarten.pos.${pos}`, pos))} />}
    </>
  )
  return (
    <p className={clsx("w-full font-semibold wrap-anywhere", stage ? "px-(--stage-pad) py-[2vh] text-ink" : "mx-auto max-w-6xl px-4 text-center text-game-fg", stageReadingSize(text))}>
      <Markdown>{text}</Markdown>
    </p>
  )
}
