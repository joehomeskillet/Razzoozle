import clsx from "clsx"
import { createContext, useContext, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { motion } from "motion/react"
import Markdown from "@razzoozle/web/components/Markdown"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"

const ActionRowContext = createContext<HTMLElement | null>(null)

/**
 * Submit row of an answer board. A stage with `fitContent` shows it in its fixed
 * action row, below the scrolling content; elsewhere it stays inside the board.
 */
export function StageAction({ className, children }: { className?: string; children: ReactNode }): ReactNode {
  const row = useContext(ActionRowContext)
  return row
    ? createPortal(<div className={clsx("mx-auto flex w-full", className)}>{children}</div>, row)
    : children
}

export interface QuestionStageProps {
  question: string
  media?: ReactNode
  hud?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  /**
   * Fit the available stage height: question and answers scroll separately.
   * With media, or on low screens, the caller's container scrolls the whole stage
   * instead, so the answers keep their full height. The action row stays in view.
   * On phones the media shares one row with the HUD to leave the height to the answers.
   */
  fitContent?: boolean
  /** Question and media rise in. Only for the screen that shows them first. */
  animateQuestion?: boolean
}

const PHONE_LINE_CHARS = 25

function estimatePhoneQuestionLines(question: string): number {
  const lines = question.trimEnd().split(/\r?\n/)
  return lines.reduce((total, line) => {
    const visibleLength = line.replace(/\\$/, "").trimEnd().length
    return total + Math.max(1, Math.ceil(visibleLength / PHONE_LINE_CHARS))
  }, 0)
}

export function QuestionStage({
  question,
  media,
  hud,
  actions,
  children,
  fitContent = false,
  animateQuestion = false,
}: QuestionStageProps): ReactNode {
  const audience = useGameAudience()
  const reveal = useReveal()
  const [actionRow, setActionRow] = useState<HTMLElement | null>(null)

  // Audience-aware typography: presenter/display scales larger for distance,
  // player keeps compact mobile-first scaling.
  const headingClass =
    audience === "player"
      ? "text-2xl font-bold md:text-4xl"
      : "text-3xl font-bold md:text-5xl lg:text-[clamp(2.5rem,6vh,6rem)]"

  const sharedRow = fitContent && media

  // Three lines stay visible for a question that wraps or breaks past two on a phone.
  const reservedLines =
    estimatePhoneQuestionLines(question) > 2 ? "min-h-24 md:min-h-30" : "min-h-16 md:min-h-24"

  return (
    <div className={`flex flex-1 flex-col justify-between gap-(--game-space-4) ${
      !fitContent ? "min-h-full" : media ? "min-h-min" : "min-h-0 [@media(height<40rem)]:min-h-min"
    }`}>
      {/* No box of its own, except on phones with media: question, media | HUD, answers. */}
      <div className={sharedRow
        ? `contents max-sm:grid max-sm:min-h-min max-sm:flex-1 max-sm:grid-cols-stage-media
           max-sm:grid-rows-stage-media max-sm:items-start max-sm:gap-(--game-space-2)`
        : "contents"}>
      {/* Question + optional media. The player has already read the question when the
          answers open, so it only animates where `animateQuestion` is set. */}
      <motion.div
        key={`question-reveal-${question}`}
        variants={reveal.container()}
        initial={animateQuestion ? "hidden" : false}
        animate="visible"
        className={`mx-auto inline-flex w-full max-w-7xl flex-1 flex-col items-center gap-(--game-space-5) lg:max-w-[85vw] ${
          !fitContent
            ? "min-h-0 justify-center"
            : media
              ? "min-h-min justify-center gap-2 max-sm:contents max-sm:[&>h2]:col-span-2 [&>*]:shrink-0 [&>h2]:max-h-[calc(3lh+0.25rem)] [&>h2]:overflow-y-auto [&>h2]:pb-1 [@media(height>=40rem)]:max-sm:[&>h2]:max-h-[calc(5lh+0.25rem)]"
              : `${reservedLines} justify-center-safe overflow-y-auto overscroll-contain [&>*]:shrink-0
                 [@media(height<40rem)]:min-h-min [@media(height<40rem)]:overflow-visible
                 [@media(height<40rem)]:[&>h2]:max-h-[5lh] [@media(height<40rem)]:[&>h2]:overflow-y-auto`
        }`}
      >
        <motion.h2
          variants={reveal.item()}
          transition={reveal.spring}
          data-testid="question-text"
          className={`text-center text-[color:var(--game-fg)] ${headingClass}`}
        >
          <Markdown>{question}</Markdown>
        </motion.h2>

        {media && (
          <motion.div
            variants={reveal.item()}
            transition={reveal.spring}
            className={fitContent
              ? `relative w-full has-[>:is(img,video)]:min-h-24 [@media(height>=36rem)]:max-sm:has-[>video]:min-h-32
                 has-[>:is(img,video)]:max-h-60 has-[>:is(img,video)]:flex-1
                 sm:has-[>:is(img,video)]:max-h-100
                 [@media(height>=34rem)]:sm:has-[>:is(img,video)]:min-h-[clamp(6rem,calc(140dvh-45.5rem),15rem)]
                 [&>:is(img,video)]:absolute [&>:is(img,video)]:inset-0 [&>:is(img,video)]:m-auto
                 [&>:is(img,video)]:h-full [&>:is(img,video)]:max-w-full [&>:is(img,video)]:object-contain
                 max-sm:has-[>:is(img,video)]:h-full                 [&>video]:p-0 [&>audio]:mx-auto [&>audio]:my-0 [&>audio]:block [&>audio]:w-full [&>audio]:max-w-75`
              : "w-full"}
          >
            {media}
          </motion.div>
        )}
      </motion.div>

      {/* HUD + interaction + actions */}
      <div className={!fitContent
        ? "space-y-(--game-space-5)"
        : `flex flex-col gap-(--game-space-3) ${media ? "shrink-0 max-sm:contents" : "min-h-0"}`}>
        {hud}

        {children && (
          <div className={fitContent && !media
            ? "w-full overflow-y-auto overscroll-contain [@media(height<40rem)]:overflow-visible"
            : `w-full ${sharedRow ? "max-sm:col-span-2" : ""}`}>
            <ActionRowContext value={actionRow}>{children}</ActionRowContext>
          </div>
        )}

        {actions && <div className={`w-full ${sharedRow ? "max-sm:col-span-2" : ""}`}>{actions}</div>}
      </div>
      </div>

      {/* Direct child of the stage, so it sticks to the bottom at every scroll position. */}
      {fitContent && (
        <div
          ref={setActionRow}
          data-testid="stage-action-row"
          className="sticky bottom-0 z-10 -mt-(--game-space-4) shrink-0 bg-field-cream py-1 empty:hidden"
        />
      )}
    </div>
  )
}
