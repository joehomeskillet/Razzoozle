import { AI } from "@razzoozle/common/constants"
import { Link } from "@tanstack/react-router"
import Button, { buttonClass } from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Badge from "@razzoozle/web/components/manager/Badge"
import { SectionCard } from "@razzoozle/web/features/manager/components/console"
import { LabelRow } from "@razzoozle/web/components/ui"
import { CheckCircle2, Sparkles } from "lucide-react"
import type { TFunction } from "i18next"
import type { Dispatch, SetStateAction } from "react"
import { clampQuizCount } from "./helpers"

interface QuizGenSectionProps {
  t: TFunction
  topic: string
  count: number
  generating: boolean
  generatedQuizId: string | null
  textConfigured: boolean
  setTopic: Dispatch<SetStateAction<string>>
  setCount: Dispatch<SetStateAction<number>>
  generateQuiz: () => void
  /** Inside the quiz dialog, which already carries the title. */
  bare?: boolean
}

const QuizGenSection = ({
  t,
  topic,
  count,
  generating,
  generatedQuizId,
  textConfigured,
  setTopic,
  setCount,
  generateQuiz,
  bare,
}: QuizGenSectionProps) => {
  const layout = bare ? "stacked" : "side"
  const body = (
    <>
      <div className="space-y-4">
        <LabelRow
          label={t("manager:ai.generate.topic")}
          htmlFor="ai-quiz-topic"
          layout={layout}
        >
          <Input
            id="ai-quiz-topic"
            value={topic}
            maxLength={AI.TOPIC_MAX_LEN}
            placeholder={t("manager:ai.generate.topicPlaceholder")}
            onChange={(event) => setTopic(event.target.value)}
            className="w-full"
          />
        </LabelRow>

        <LabelRow
          label={t("manager:ai.generate.countValue", { count })}
          htmlFor="ai-quiz-count"
          layout={layout}
        >
          <input
            id="ai-quiz-count"
            type="range"
            min={AI.QUIZ_MIN_QUESTIONS}
            max={AI.QUIZ_MAX_QUESTIONS}
            step={1}
            value={count}
            aria-valuetext={t("manager:ai.generate.countValue", { count })}
            onChange={(event) =>
              setCount(clampQuizCount(Number(event.target.value)))
            }
            className="h-11 w-full cursor-pointer accent-brand-primary"
          />
        </LabelRow>
      </div>

      <Button
        type="button"
        onClick={generateQuiz}
        disabled={!topic.trim() || generating || !textConfigured}
        title={!textConfigured ? t("manager:ai.generate.notConfigured") : undefined}
      >
        {generating
          ? t("manager:ai.generate.generating")
          : t("manager:ai.generate.quiz")}
      </Button>

      <div aria-live="polite" className="min-h-5">
        {generating && (
          <p className="text-sm text-ink-subtle">
            {t("manager:ai.generate.generating")}
          </p>
        )}
        {!generating && !textConfigured && (
          <p className="text-sm text-ink-subtle">
            {t("manager:ai.generate.notConfigured")}
          </p>
        )}
        {!generating && generatedQuizId && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="success" className="gap-1.5">
              <CheckCircle2 className="size-3.5" aria-hidden />
              {t("manager:ai.generate.generated")}
            </Badge>
            <Link
              to="/manager/quizz/$quizzId"
              params={{ quizzId: generatedQuizId }}
              className={buttonClass("ghost", "sm")}
            >
              {t("manager:ai.generate.openInEditor")}
            </Link>
          </div>
        )}
      </div>
    </>
  )

  if (bare) return <div className="space-y-4">{body}</div>

  return (
    <SectionCard
      icon={<Sparkles className="size-5" aria-hidden />}
      title={t("manager:ai.generate.quizTitle")}
    >
      {body}
    </SectionCard>
  )
}

export default QuizGenSection
