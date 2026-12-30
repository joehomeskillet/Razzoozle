import Markdown from "@razzoozle/web/components/Markdown"
import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { ShapeIcon } from "../../../components/AnswerButton"
import { answerColor } from "../../../utils/answers"
import { gameNumberFormat } from "../../../utils/score"

export function GroupChoice({ labels, responses, own, shapes }: {
  labels: readonly string[]
  responses: readonly number[]
  own?: number
  shapes?: boolean
}) {
  const { t, i18n } = useTranslation()
  const format = gameNumberFormat(i18n.language)
  const max = Math.max(1, ...responses)
  return (
    <ul className="flex flex-col gap-3">
      {labels.map((label, index) => (
        <li key={index} className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 wrap-anywhere">
            {shapes && <ShapeIcon colorIndex={index} className="size-5 shrink-0" />}
            <Markdown className="phone-text min-w-0 flex-1">{label}</Markdown>
            {own === index && <span className="font-semibold">{t("game:phone.result.yourChoice")}</span>}
            <strong className="phone-text">{format(responses[index])}</strong>
          </div>
          <div aria-hidden className="mt-1 h-2 overflow-hidden rounded-full bg-surface-3">
            <div className={clsx("h-full", shapes ? answerColor(index) : "bg-brand-primary")}
              style={{ width: `${responses[index] / max * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}
