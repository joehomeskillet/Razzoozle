import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { QuestionMedia as Media } from "@razzoozle/common/types/game"
import type { AssignmentReview as Review } from "@razzoozle/common/validators/assignment"
import Button from "@razzoozle/web/components/Button"
import Markdown from "@razzoozle/web/components/Markdown"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { posLabel } from "@razzoozle/web/features/game/components/stage/AnswerRevealPanel"
import { DropPinReveal } from "@razzoozle/web/features/game/components/stage/DropPinReveal"
import type { TFunction } from "i18next"
import { Fragment, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

type ReviewQuestion = Review["questions"][number]
type ReviewAnswer = Review["answers"][number]

const NOTHING = "–"

/** Positions, ids, word classes or a pin, which the answer carries as JSON. */
function parseEntry(text: string | undefined): unknown {
  try {
    return text ? JSON.parse(text) : null
  } catch {
    return null
  }
}

const options = ({ answers }: ReviewQuestion, indexes: number[]) =>
  indexes.flatMap((index) => {
    const answer = answers?.[index]
    return answer ? [<Markdown key={index}>{answer}</Markdown>] : []
  })

const withUnit = (value: string, unit?: string) => (unit ? `${value} ${unit}` : value)

const slotTexts = ({ slots, leftItems }: ReviewQuestion, picked: (index: number) => number | null | undefined) =>
  leftItems
    ? leftItems.map((item, index) => `${item.label} → ${item.options[picked(index) ?? -1] ?? NOTHING}`)
    : (slots ?? []).map((slot, index) => slot.options[picked(index) ?? -1] ?? NOTHING)

const itemLabels = ({ items }: ReviewQuestion, ids: unknown[]) =>
  ids.flatMap((id) => items?.find((item) => item.id === id)?.label ?? [])

const wordClasses = (question: ReviewQuestion, posOf: (index: number) => string | undefined, t: TFunction) =>
  (question.tokens ?? []).flatMap((token, index) => {
    if (question.disabledTokens?.includes(index)) return []
    const pos = posOf(index)
    return [`${token}: ${pos ? posLabel(pos, t) : NOTHING}`]
  })

/** The own answer in readable parts. Empty if the question was left out. */
function givenAnswer(question: ReviewQuestion, { answerId, answerIds, answerText }: ReviewAnswer["answer"], t: TFunction): ReactNode[] {
  switch (question.type) {
    case "slider":
      return answerId === undefined ? [] : [withUnit(String(answerId), question.unit)]
    case "confidence": {
      const level = (["high", "medium", "low"] as const)[answerId ?? -1]
      return level ? [t(`game:confidence.${level}`)] : []
    }
    // Without its picture a pin says nothing.
    case "drop-pin":
      return []
    case "fill-blank":
    case "matching": {
      const picked = parseEntry(answerText)
      return Array.isArray(picked) ? slotTexts(question, (index) => picked[index]) : []
    }
    case "sequencing": {
      const ids = parseEntry(answerText)
      return Array.isArray(ids) ? itemLabels(question, ids) : []
    }
    case "wortarten": {
      const classes = parseEntry(answerText)
      return Array.isArray(classes) ? wordClasses(question, (index) => classes[index], t) : []
    }
    case "mathematik":
      return answerText ? [withUnit(answerText, question.unit)] : []
  }
  if (answerText) return [answerText]
  return options(question, answerIds ?? (answerId === undefined ? [] : [answerId]))
}

/** The solution in the same form, or nothing for a question without one. */
function correctAnswer(question: ReviewQuestion, t: TFunction): ReactNode[] {
  if (isUnscoredQuestionType(question.type)) return []
  switch (question.type) {
    case "fill-blank":
    case "matching":
      return slotTexts(question, (index) => (question.leftItems ?? question.slots)?.[index].correctIndex)
    case "sequencing":
      return itemLabels(question, question.correctOrder ?? [])
    case "wortarten":
      return wordClasses(question, (index) => question.posSet?.[question.solutions?.[index] ?? -1], t)
  }
  if (question.acceptedAnswers?.length) return [question.acceptedAnswers.join(" / ")]
  if (question.correct !== undefined) return [withUnit(String(question.correct), question.unit)]
  if (question.chunks?.length) return [question.chunks.join(" ")]
  return options(question, question.solutions ?? [])
}

function verdictOf({ correct, points }: ReviewAnswer) {
  if (correct === null) return null
  if (correct) return { key: "correct", tone: "bg-state-correct text-state-correct-text" }
  return points
    ? { key: "partial", tone: "border border-hairline bg-surface text-field-ink" }
    : { key: "wrong", tone: "bg-state-wrong text-state-wrong-text" }
}

/** The label ends with its value in all six languages. */
const Labelled = ({ label, parts }: { label: "yourAnswer" | "correctAnswer"; parts: ReactNode[] }) => {
  const { t } = useTranslation()
  return (
    <p>
      <span className="font-semibold">{t(`game:assignments.${label}`, { answer: "" })}</span>
      {parts.map((part, index) => <Fragment key={index}>{index > 0 && ", "}{part}</Fragment>)}
    </p>
  )
}

const ReviewCard = ({ question, answer }: { question: ReviewQuestion; answer?: ReviewAnswer }) => {
  const { t } = useTranslation()
  const verdict = answer && verdictOf(answer)
  const given = answer ? givenAnswer(question, answer.answer, t) : []
  const solution = correctAnswer(question, t)
  // The picture then shows the own pin and the right zones.
  const reveal = question.type === "drop-pin" && question.media && question.hotspots ? {
    imageUrl: question.media.url,
    hotspots: question.hotspots,
    hotspotSpace: question.hotspotSpace === "image" ? "image" as const : "frame" as const,
    playerPin: (parseEntry(answer?.answer.answerText) ?? undefined) as { x: number; y: number } | undefined,
  } : null

  return (
    <li className="flex flex-col gap-3 rounded-theme border border-hairline bg-surface p-4 shadow-flat">
      <h2 className="text-lg font-bold hyphens-auto"><Markdown>{question.question}</Markdown></h2>
      {question.type === "wortarten" && question.sentence && <p><Markdown>{question.sentence}</Markdown></p>}
      {question.media && !reveal && <QuestionMedia media={question.media as Media} alt={question.question} autoPlayAudio={false} />}
      {verdict && (
        <p className={`self-start rounded-lg px-3 py-1 text-sm font-semibold ${verdict.tone}`}>
          {t(`game:assignments.${verdict.key}`)}
        </p>
      )}
      {/* A lesson asks nothing. */}
      {question.type !== "micro-lesson" && !reveal?.playerPin && (
        <Labelled label="yourAnswer" parts={given.length > 0 ? given : [t("game:reveal.noAnswer")]} />
      )}
      {reveal && <DropPinReveal {...reveal} />}
      {solution.length > 0 && <Labelled label="correctAnswer" parts={solution} />}
    </li>
  )
}

/** Own answers beside the solutions, once the server hands them out. */
const AssignmentReview = ({ review, onBack }: { review: Review; onBack: () => void }) => {
  const { t } = useTranslation()
  return (
    <section
      data-testid="assignment-review"
      // relative keeps the sr-only texts inside the scroller, or the page would scroll as well.
      className="relative flex h-dvh touch-pan-y touch-pinch-zoom flex-col overflow-y-auto wrap-anywhere text-field-ink *:shrink-0"
    >
      <ol className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4">
        {review.questions.map((question, index) => (
          <ReviewCard
            key={index}
            question={question}
            answer={review.answers.find(({ questionIndex }) => questionIndex === index)}
          />
        ))}
      </ol>
      {/* In reach without scrolling through a long quiz. Same bar as below the questions. */}
      <div className="sticky bottom-0 z-10 mt-auto flex justify-center border-t border-hairline bg-surface px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <Button size="lg" className="w-full max-w-2xl" onClick={onBack}>{t("game:assignments.back")}</Button>
      </div>
    </section>
  )
}

export default AssignmentReview
