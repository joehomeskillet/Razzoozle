import type { QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import { ANSWERS_LABELS } from "@razzoozle/web/features/game/utils/constants"
import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"

interface Props {
  question: QuestionWithId
}

/** The solution in one line. Where the answers are out of view, their letters say nothing. */
export const solutionLine = (question: Question, t: TFunction<"quizz">, letters = false) => {
  const { type = "choice", answers = [], solutions = [], hotspots = [] } = question
  switch (type) {
    case "choice":
    case "multiple-select": {
      const label = answers.flatMap((answer, i) =>
        answer.trim() && solutions.includes(i) ? [letters ? ANSWERS_LABELS[i] : answer] : [],
      ).join(", ")
      return label && letters ? t("quizz:editor.correctLabels", { label }) : label
    }
    case "boolean":
      return answers[solutions[0]]?.trim()
    case "slider":
      return question.correct != null ? `${question.correct} ${question.unit ?? ""}`.trim() : ""
    case "mathematik":
      return question.correct != null
        ? `${question.correct}${question.tolerance ? ` ± ${question.tolerance}` : ""}`
        : ""
    case "type-answer":
      return question.acceptedAnswers?.find((answer) => answer.trim())
    case "sequencing":
      return question.correctOrder?.map((id) => question.items?.find((item) => item.id === id)?.label).join(", ")
    case "sentence-builder":
      return question.chunks?.join(" ")
    case "matching":
      return question.leftItems?.map((item) => item.options[item.correctIndex]).filter(Boolean).join(", ")
    case "fill-blank":
      return question.slots?.map((slot) => slot.options[slot.correctIndex]).filter(Boolean).join(", ")
    case "wortarten":
      return solutions.flatMap((i, position) =>
        question.disabledTokens?.includes(position) ? [] : [question.posSet?.[i]],
      ).filter(Boolean).join(", ")
    case "drop-pin":
      return t("quizz:preview.zoneCount", { count: hotspots.length })
    case "poll":
      return `${answers.filter((a) => a.trim()).length}${t("quizz:answersCountSuffix")}`
    default:
      return answers.find((answer) => answer.trim())
  }
}

/** Compact answer key, using the editor's original slots even while some are empty. */
export default function QuestionPreview({ question }: Props) {
  const { t } = useTranslation("quizz")
  const { type = "choice", media, hotspots = [] } = question
  const points = isUnscoredQuestionType(type) ? "" : question.practice
    ? t("quizz:question.config.pointsNone")
    : question.bonus ? t("quizz:question.config.pointsDouble") : ""
  const answer = solutionLine(question, t, true)
  const summary = [
    t(TYPE_META_BY_ID[type]?.labelKey ?? "quizz:type.unknown"),
    t("game:recap.myCard.seconds", { value: question.time }),
  ].join(" · ")

  // Drop-pin: Bild + Hotspot-Markierungen
  const thumbnail = () => {
    if (media?.type !== "image" || !media.url) return null
    if (type !== "drop-pin") {
      return <img src={media.url} alt="" className="size-10 rounded-lg object-cover" />
    }

    const pinSpace = question.hotspotSpace === "image" ? "image" : "frame"
    const dots = hotspots.map((hs, i) => (
      <div
        key={i}
        className="pointer-events-none absolute size-2 rounded-full border border-surface bg-brand-primary"
        style={{
          left: `${(hs.x + hs.w / 2) * 100}%`,
          top: `${(hs.y + hs.h / 2) * 100}%`,
          transform: "translate(-50%, -50%)",
        }}
      />
    ))

    return (
      <div data-pin-space={pinSpace} className={pinSpace === "image"
        ? "relative w-fit"
        : "relative aspect-video h-9 overflow-hidden rounded-lg bg-surface-2"}>
        <img
          key={media.url}
          src={media.url}
          alt=""
          className={pinSpace === "image" ? "max-h-10 max-w-16 rounded-lg" : "size-full object-contain"}
          onError={(e) => { e.currentTarget.style.display = "none" }}
        />
        {dots}
      </div>
    )
  }

  return (
    <>
      <div className="absolute top-1 right-2">{thumbnail()}</div>
      <div className="flex min-w-0 pl-6 text-xs text-ink-muted tabular-nums" title={answer || undefined}>
        <span className="truncate">{summary}{answer && <> · <span>{answer}</span></>}</span>
        {points && <span className="shrink-0 whitespace-pre"> · {points}</span>}
      </div>
    </>
  )
}
