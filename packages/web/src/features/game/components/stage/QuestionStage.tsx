import type { ReactNode } from "react"
import { motion } from "motion/react"
import Markdown from "@razzoozle/web/components/Markdown"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"

export interface QuestionStageProps {
  question: string
  media?: ReactNode
  hud?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  /**
   * Fit the available stage height: question and answers scroll separately.
   * With media, or on low screens, the caller's container scrolls the whole stage
   * instead, so the answers keep their full height.
   */
  fitContent?: boolean
}

export function QuestionStage({
  question,
  media,
  hud,
  actions,
  children,
  fitContent = false,
}: QuestionStageProps): ReactNode {
  const audience = useGameAudience()
  const reveal = useReveal()

  // Audience-aware typography: presenter/display scales larger for distance,
  // player keeps compact mobile-first scaling.
  const headingClass =
    audience === "player"
      ? "text-2xl font-bold md:text-4xl"
      : "text-3xl font-bold md:text-5xl lg:text-[clamp(2.5rem,6vh,6rem)]"

  // Three lines stay visible for a question that wraps past two on a phone.
  const reservedLines = question.length > 50 ? "min-h-24 md:min-h-30" : "min-h-16 md:min-h-24"

  return (
    <div className={`flex flex-1 flex-col justify-between gap-(--game-space-4) ${
      !fitContent ? "min-h-full" : media ? "min-h-min" : "min-h-0 [@media(height<40rem)]:min-h-min"
    }`}>
      {/* Question + optional media — reveal container animates on question change */}
      <motion.div
        key={`question-reveal-${question}`}
        variants={reveal.container()}
        initial="hidden"
        animate="visible"
        transition={reveal.spring}
        className={`mx-auto inline-flex w-full max-w-7xl flex-1 flex-col items-center gap-(--game-space-5) lg:max-w-[85vw] ${
          !fitContent
            ? "min-h-0 justify-center"
            : media
              ? "min-h-min justify-center gap-2 [&>*]:shrink-0 [&>h2]:max-h-[calc(3lh+0.25rem)] [&>h2]:overflow-y-auto [&>h2]:pb-1 [@media(height>=40rem)]:max-sm:[&>h2]:max-h-[calc(5lh+0.25rem)]"
              : `${reservedLines} justify-center-safe overflow-y-auto overscroll-contain [&>*]:shrink-0
                 [@media(height<40rem)]:min-h-min [@media(height<40rem)]:overflow-visible
                 [@media(height<40rem)]:[&>h2]:max-h-[5lh] [@media(height<40rem)]:[&>h2]:overflow-y-auto`
        }`}
      >
        <motion.h2
          variants={reveal.item()}
          data-testid="question-text"
          className={`text-center text-[color:var(--game-fg)] ${headingClass}`}
        >
          <Markdown>{question}</Markdown>
        </motion.h2>

        {media && (
          <motion.div
            variants={reveal.item()}
            className={fitContent
              ? `relative w-full has-[>:is(img,video)]:min-h-24 [@media(height>=36rem)]:max-sm:has-[>video]:min-h-32
                 has-[>:is(img,video)]:max-h-60 has-[>:is(img,video)]:flex-1
                 sm:has-[>:is(img,video)]:max-h-100
                 [@media(height>=34rem)]:sm:has-[>:is(img,video)]:min-h-[clamp(6rem,calc(140dvh-45.5rem),15rem)]
                 [&>:is(img,video)]:absolute [&>:is(img,video)]:inset-0 [&>:is(img,video)]:m-auto
                 [&>:is(img,video)]:h-full [&>:is(img,video)]:max-w-full [&>:is(img,video)]:object-contain
                 [&>video]:p-0 [&>audio]:mx-auto [&>audio]:my-0 [&>audio]:block [&>audio]:w-full [&>audio]:max-w-75`
              : "w-full"}
          >
            {media}
          </motion.div>
        )}
      </motion.div>

      {/* HUD + interaction + actions */}
      <div className={!fitContent
        ? "space-y-(--game-space-5)"
        : `flex flex-col gap-(--game-space-3) ${media ? "shrink-0" : "min-h-0"}`}>
        {hud}

        {children && (
          <div className={fitContent && !media
            ? "w-full overflow-y-auto overscroll-contain [@media(height<40rem)]:overflow-visible"
            : "w-full"}>
            {children}
          </div>
        )}

        {actions && <div className="w-full">{actions}</div>}
      </div>
    </div>
  )
}
