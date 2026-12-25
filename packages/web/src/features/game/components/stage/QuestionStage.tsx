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
  /** Bound the question and answer scroll areas to the available stage height. */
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

  return (
    <div className={`flex flex-1 flex-col justify-between gap-(--game-space-4) ${
      fitContent ? "min-h-0 [@media(height<34rem)]:min-h-min" : "min-h-full"
    }`}>
      {/* Question + optional media — reveal container animates on question change */}
      <motion.div
        key={`question-reveal-${question}`}
        variants={reveal.container()}
        initial="hidden"
        animate="visible"
        transition={reveal.spring}
        className={`mx-auto inline-flex w-full max-w-7xl flex-1 flex-col items-center gap-(--game-space-5) lg:max-w-[85vw] ${
          fitContent
            ? `min-h-16 justify-center-safe overflow-y-auto overscroll-contain [&>*]:shrink-0
               has-[>div>img]:min-h-36 has-[>div>img]:gap-2 has-[>div>img]:[&>h2]:min-h-9
               has-[>div>img]:[&>h2]:shrink has-[>div>img]:[&>h2]:overflow-y-auto
               [@media(height<34rem)]:min-h-min [@media(height<34rem)]:overflow-visible`
            : "min-h-0 justify-center"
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
              ? `w-full has-[>img]:min-h-24 has-[>img]:max-h-60 has-[>img]:flex-1
                 sm:has-[>img]:max-h-100 [&>img]:h-full [&>img]:max-h-full [&>img]:w-full [&>img]:object-contain`
              : "w-full"}
          >
            {media}
          </motion.div>
        )}
      </motion.div>

      {/* HUD + interaction + actions */}
      <div className={fitContent ? "flex min-h-0 flex-col gap-(--game-space-3)" : "space-y-(--game-space-5)"}>
        {hud}

        {children && (
          <div className={fitContent
            ? "w-full overflow-y-auto overscroll-contain [@media(height<34rem)]:overflow-visible [@media(height<34rem)]:[&_.sticky]:static"
            : "w-full"}>
            {children}
          </div>
        )}

        {actions && <div className="w-full">{actions}</div>}
      </div>
    </div>
  )
}
