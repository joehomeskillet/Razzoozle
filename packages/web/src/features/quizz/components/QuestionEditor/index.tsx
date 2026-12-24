import QuestionEditorDropPin from "./QuestionEditorDropPin"
import type { QuestionType } from "@razzoozle/common/types/game"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import QuestionEditorAcceptedAnswers from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorAcceptedAnswers"
import QuestionEditorAnswers from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorAnswers"
import QuestionEditorConfig from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig"
import QuestionEditorMedia from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia"
import QuestionEditorSentence from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorSentence"
import QuestionEditorFillBlank from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorFillBlank"
import QuestionEditorMatching from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMatching"
import QuestionEditorSequencing from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorSequencing"
import QuestionEditorTitle from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorTitle"
import QuestionEditorMathe from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMathe"
import QuestionEditorWortarten from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorWortarten"
import QuestionEditorVokabel from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorVokabel"
import { motion, useReducedMotion } from "motion/react"
import { type ReactNode, useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

const UNTITLED_SUBJECT = "Untitled Quizz"

/**
 * A brand-new quiz still carries the English seed from the editor context.
 * Replace it once, with the active locale, and only while nothing was saved.
 */
export function nextDefaultSubject(
  subject: string,
  quizzId: string | null,
  translated: string,
): string | null {
  if (quizzId != null) return null
  if (subject !== UNTITLED_SUBJECT) return null
  const title = translated.trim()
  if (!title || title === "defaultTitle" || title === UNTITLED_SUBJECT) return null
  return title
}

const PRISTINE_QUESTION = {
  question: "",
  answers: ["", "", "", ""],
  solutions: [0],
  cooldown: 5,
  time: 20,
}

/** True only for the untouched English seed the editor context creates. */
export function isPristineEnglishSeed(snapshot: string): boolean {
  try {
    const parsed = JSON.parse(snapshot) as {
      subject?: unknown
      themeId?: unknown
      questions?: unknown[]
    }
    return (
      parsed.subject === UNTITLED_SUBJECT &&
      parsed.themeId === "" &&
      Array.isArray(parsed.questions) &&
      parsed.questions.length === 1 &&
      JSON.stringify(parsed.questions[0]) === JSON.stringify(PRISTINE_QUESTION)
    )
  } catch {
    return false
  }
}

export type SeedTitlePlan =
  | { action: "wait" }
  | { action: "seal" }
  | { action: "localize"; title: string; snapshot: string }

/**
 * Localize the English seed once, and only while the quiz is still that seed.
 * A teacher edit or a saved quiz is sealed: the title and the saved baseline stay.
 * Waiting for a translation does not seal, so a later locale can still apply.
 */
export function planSeedTitle(
  snapshot: string,
  quizzId: string | null,
  translated: string,
): SeedTitlePlan {
  if (quizzId != null || !isPristineEnglishSeed(snapshot)) return { action: "seal" }
  const title = nextDefaultSubject(UNTITLED_SUBJECT, null, translated)
  if (!title) return { action: "wait" }
  const parsed = JSON.parse(snapshot) as { subject: string }
  parsed.subject = title
  return { action: "localize", title, snapshot: JSON.stringify(parsed) }
}

type QuestionTypeKey = QuestionType | "vokabelliste"

interface RevealProps {
  children: ReactNode
  index: number
}

/**
 * One subtle staggered fade/slide-up reveal on mount (matches /submit). GPU-only
 * (transform/opacity) and gated by `useReducedMotion()`.
 */
const Reveal = ({ children, index }: RevealProps) => {
  const reducedMotion = useReducedMotion()

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 16 }}
      animate={reducedMotion ? undefined : { opacity: 1, y: 0 }}
      transition={
        reducedMotion
          ? undefined
          : { duration: 0.32, ease: "easeOut", delay: index * 0.06 }
      }
    >
      {children}
    </motion.div>
  )
}

interface QuestionEditorProps {
  excludeTypes?: QuestionTypeKey[]
}

/**
 * The editor body: the question canvas (`<main>`) plus the per-question config.
 *
 * Layout is driven by the parent page shell. On desktop the parent lays
 * sidebar | this | (nothing else) out in a row and `main` + `config` sit
 * side-by-side here (`xl:flex-row`); on mobile (< 768px / < xl when the rail is
 * already cramped) `main` and the config rail STACK — the config flows
 * full-width below the canvas instead of squeezing into a tiny side column.
 *
 * The shared sub-components (Title/Type/Media/Answers/Config) are reused as-is —
 * /submit wraps the same components, so their markup stays untouched here.
 *
 * The `excludeTypes` prop is passed through to QuestionEditorConfig, which
 * delegates it to QuestionTypeSelector to filter unavailable question types
 * from selection (e.g., hide vokabelliste in catalog context).
 */
const QuestionEditor = ({ excludeTypes }: QuestionEditorProps) => {
  const { currentQuestion, quizzId, subject, setSubject, markSaved, createSnapshot } =
    useQuizzEditor()
  const { t } = useTranslation("quizz")
  const seedSealed = useRef(false)

  useEffect(() => {
    if (seedSealed.current) return
    const plan = planSeedTitle(
      createSnapshot(),
      quizzId,
      t("defaultTitle", { defaultValue: UNTITLED_SUBJECT }),
    )
    if (plan.action === "wait") return
    seedSealed.current = true
    if (plan.action === "seal") return
    setSubject(plan.title)
    markSaved({ snapshot: plan.snapshot })
  }, [subject, quizzId, t, setSubject, createSnapshot, markSaved])

  const isSlider = currentQuestion.type === "slider"
  const isTypeAnswer = currentQuestion.type === "type-answer"
  const isSentenceBuilder = currentQuestion.type === "sentence-builder"
  const isSequencing = currentQuestion.type === "sequencing"
  const isFillBlank = currentQuestion.type === "fill-blank"
  const isMatching = currentQuestion.type === "matching"
  const isDropPin = currentQuestion.type === "drop-pin"
  const isMathematik = currentQuestion.type === "mathematik"
  const isWortarten = currentQuestion.type === "wortarten"
  const isVokabelliste = (currentQuestion.type as string) === "vokabelliste"

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain console-scroll xl:flex-row xl:overflow-hidden">
      <main className="flex min-w-0 flex-1 flex-col gap-4 p-4 sm:p-6 xl:overflow-y-auto console-scroll">
        <Reveal index={0}>
          <QuestionEditorTitle />
        </Reveal>

        {!isVokabelliste && (
          <Reveal index={1}>
            <div className="overflow-hidden rounded-2xl bg-white shadow-sm [&_audio]:max-w-full [&_img]:max-w-full [&_video]:max-w-full">
              <QuestionEditorMedia />
            </div>
          </Reveal>
        )}

        {!isSlider &&
          !isTypeAnswer &&
          !isSentenceBuilder &&
          !isSequencing &&
          !isFillBlank &&
          !isMatching &&
          !isDropPin &&
          !isMathematik &&
          !isWortarten &&
          !isVokabelliste && (
            <Reveal index={2}>
              <QuestionEditorAnswers key={currentQuestion.id} />
            </Reveal>
          )}
        {isTypeAnswer && (
          <Reveal index={2}>
            <QuestionEditorAcceptedAnswers key={currentQuestion.id} />
          </Reveal>
        )}
        {isSentenceBuilder && (
          <Reveal index={2}>
            <QuestionEditorSentence key={currentQuestion.id} />
          </Reveal>
        )}
        {isFillBlank && (
          <Reveal index={2}>
            <QuestionEditorFillBlank key={currentQuestion.id} />
          </Reveal>
        )}
        {isDropPin && (
          <Reveal index={2}>
            <QuestionEditorDropPin key={currentQuestion.id} />
          </Reveal>
        )}
        {isMatching && (
          <Reveal index={2}>
            <QuestionEditorMatching key={currentQuestion.id} />
          </Reveal>
        )}
        {isSequencing && (
          <Reveal index={2}>
            <QuestionEditorSequencing key={currentQuestion.id} />
          </Reveal>
        )}
        {isMathematik && (
          <Reveal index={2}>
            <QuestionEditorMathe key={currentQuestion.id} />
          </Reveal>
        )}
        {isWortarten && (
          <Reveal index={2}>
            <QuestionEditorWortarten key={currentQuestion.id} />
          </Reveal>
        )}
        {isVokabelliste && (
          <Reveal index={2}>
            <QuestionEditorVokabel key={currentQuestion.id} />
          </Reveal>
        )}
      </main>

      <QuestionEditorConfig excludeTypes={excludeTypes} />
    </div>
  )
}

export default QuestionEditor
