import { MEDIA_TYPES } from "@razzoozle/common/constants"
import type { QuestionMedia } from "@razzoozle/common/types/game"
import clsx from "clsx"
import { createContext, isValidElement, useContext, useEffect, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { motion } from "motion/react"
import Markdown from "@razzoozle/web/components/Markdown"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { STAGE_TITLE, questionFillsStage, stageAnswerSize, stageQuestionSize } from "@razzoozle/web/features/game/utils/answers"
import { HudBesideContext } from "./GameHud"

const ActionRowContext = createContext<HTMLElement | null>(null)

export function useHasActionRowPortal(): boolean {
  return Boolean(useContext(ActionRowContext))
}

/**
 * Submit row of an answer board. A stage with `fitContent` shows it in its fixed
 * action row, below the scrolling content; elsewhere it stays inside the board.
 */
export function StageAction({ children }: { children: ReactNode }): ReactNode {
  const row = useContext(ActionRowContext)
  const audience = useGameAudience()
  if (audience !== "player") return null
  return row
    ? createPortal(<div className="mx-auto flex w-full max-w-xl flex-col px-4">{children}</div>, row)
    : children
}

export interface QuestionStageProps {
  question: string
  media?: ReactNode
  timeBar?: ReactNode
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
  /** Kind of `media`: pictures and videos fill the height that is left, audio keeps its own. */
  mediaType?: string
  /** The HUD shows more than the clock. It gets its own row while there is enough height. */
  wideHud?: boolean
  /** Question and media rise in. Only for the screen that shows them first. */
  animateQuestion?: boolean
  /** Texts of the answer tiles, which decide on the size of their letters. */
  answers?: string[]
  /**
   * Place of a board without tiles on the stage, in the middle of the free room: a
   * short one between the clock and the count, a wide one below them.
   */
  board?: "beside" | "below"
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
  timeBar,
  hud,
  actions,
  children,
  fitContent = false,
  mediaType,
  wideHud = false,
  animateQuestion = false,
  answers,
  board,
}: QuestionStageProps): ReactNode {
  const audience = useGameAudience()
  const reveal = useReveal()
  const [actionRow, setActionRow] = useState<HTMLElement | null>(null)

  // Audience-aware typography: presenter/display scales larger for distance,
  // player keeps compact mobile-first scaling.
  const headingClass =
    audience === "player"
      ? "max-w-full text-center text-2xl font-bold wrap-anywhere hyphens-auto text-balance text-game-fg md:text-4xl"
      : STAGE_TITLE

  const sharedRow = fitContent && media && !wideHud
  // The live player layout shares rows on low screens to leave room for answers.
  const lowSharedRow = media && audience === "player" && (!fitContent || wideHud)
  // On low phones without media, question and timer share the top row so answers keep room.
  const compactNoMedia = fitContent && !media && audience === "player" && !wideHud
  const compactWideHud = fitContent && !media && audience === "player" && wideHud
  // Sideways a phone has no height for a row of its own per part: question | HUD, answers.
  const sideways = fitContent && !media && audience === "player"
  // Only the live scroller has horizontal padding inside its scrollport.
  const paddedScroller = audience === "player" && wideHud
  const [scrollBody, setScrollBody] = useState<HTMLDivElement | null>(null)
  const [moreBelow, setMoreBelow] = useState(false)

  useEffect(() => {
    if (!fitContent || !scrollBody || typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
      setMoreBelow(false)
      return
    }
    const findScroller = (): HTMLElement | null => {
      const bodyOverflow = window.getComputedStyle(scrollBody).overflowY
      if (bodyOverflow && bodyOverflow !== "visible" && scrollBody.scrollHeight > scrollBody.clientHeight + 2) {
        return scrollBody
      }
      for (let node = scrollBody.parentElement; node; node = node.parentElement) {
        const oy = window.getComputedStyle(node).overflowY
        if (oy === "auto" || oy === "scroll") return node
      }
      return null
    }
    let currentScroller: HTMLElement | null = null
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => update()) : null
    const update = () => {
      const nextScroller = findScroller()
      if (nextScroller !== currentScroller) {
        currentScroller?.removeEventListener("scroll", update)
        currentScroller = nextScroller
        currentScroller?.addEventListener("scroll", update, { passive: true })
        if (currentScroller && currentScroller !== scrollBody) ro?.observe(currentScroller)
      }
      if (!currentScroller) {
        setMoreBelow(false)
        return
      }
      setMoreBelow(
        currentScroller.scrollTop + currentScroller.clientHeight < currentScroller.scrollHeight - 2,
      )
    }
    update()
    // Tiles slide in by transform. That counts as overflow while they move, and no
    // observer reports the end of it.
    const settled = [500, 1500].map((delay) => setTimeout(update, delay))
    ro?.observe(scrollBody)
    if (scrollBody.firstElementChild) ro?.observe(scrollBody.firstElementChild)
    window.addEventListener("resize", update)
    return () => {
      settled.forEach((timer) => clearTimeout(timer))
      currentScroller?.removeEventListener("scroll", update)
      ro?.disconnect()
      window.removeEventListener("resize", update)
    }
  }, [fitContent, scrollBody])
  // A class per kind instead of :has(), which Chrome 100 does not know.
  const resolvedMediaType = mediaType ?? (isValidElement<{ media?: QuestionMedia }>(media)
    ? media.props.media?.type ?? media.type
    : undefined)
  const video = resolvedMediaType === MEDIA_TYPES.VIDEO
  const visual = video || resolvedMediaType === MEDIA_TYPES.IMAGE || resolvedMediaType === "img"
  const onStage = fitContent && audience !== "player"
  const tightStage = onStage && timeBar && (visual || questionFillsStage(question))
  // Between the clock and the count a picture has the whole height down to the tiles.
  const pictureBeside = onStage && Boolean(media) && visual
  const boardBeside = onStage && !media && board === "beside"
  const boardBelow = onStage && !pictureBeside && !boardBeside && board !== undefined

  // Three lines stay visible for a question that wraps or breaks past two on a phone.
  const reservedLines =
    estimatePhoneQuestionLines(question) > 2 ? "min-h-24 md:min-h-30" : "min-h-16 md:min-h-24"

  return (
    <div className={clsx(
      "flex flex-1 flex-col justify-between",
      tightStage ? "gap-(--game-space-1)" : "gap-(--game-space-4)",
      onStage && timeBar && "[@media(height<40rem)]:gap-(--game-space-1)",
      stageAnswerSize(question, Boolean(media), answers),
      !fitContent ? "min-h-full" : media ? "min-h-min" : "min-h-0 [@media(height<40rem)]:min-h-min",
      compactNoMedia && "max-sm:[@media(height<42rem)]:min-h-min",
    )}>
      {timeBar && <div className="mx-auto w-full max-w-7xl shrink-0 lg:max-w-[85vw]">{timeBar}</div>}
      {/* No box of its own, except on phones with media: question, media | HUD, answers.
          Low landscape screens have no height for three rows: question | HUD, media | answers. */}
      <div className={clsx(sideways && `phone-sideways:grid phone-sideways:flex-1 phone-sideways:grid-cols-stage-media
          phone-sideways:grid-rows-stage-media phone-sideways:items-center phone-sideways:gap-(--game-space-2)`,
        (pictureBeside || boardBeside) && `md:mx-auto md:grid md:w-full md:max-w-7xl md:flex-1 md:grid-cols-[1fr_minmax(0,3fr)_1fr]
          md:gap-x-(--game-space-5) md:gap-y-(--game-space-3) md:px-2 lg:max-w-[85vw]`,
        pictureBeside && "md:grid-rows-[auto_minmax(min-content,1fr)_auto]",
        boardBeside && "md:grid-rows-[minmax(min-content,1fr)_minmax(min-content,2fr)]",
        sharedRow
        ? `contents max-sm:grid max-sm:min-h-min max-sm:flex-1 max-sm:grid-cols-stage-media
           max-sm:grid-rows-stage-media max-sm:items-start max-sm:gap-(--game-space-2)
           max-sm:[@media(height<42rem)]:gap-(--game-space-1)`
        : lowSharedRow
          ? `contents [@media(height<40rem)]:grid [@media(height<40rem)]:items-start [@media(height<40rem)]:gap-(--game-space-2)
             [@media(height<40rem)]:max-sm:grid-cols-stage-media-low [@media(height<40rem)]:sm:grid-cols-stage-media-landscape`
          : compactNoMedia
            ? `contents max-sm:[@media(height<42rem)]:grid
               max-sm:[@media(height<42rem)]:flex-1 max-sm:[@media(height<42rem)]:grid-cols-stage-media
               max-sm:[@media(height<42rem)]:grid-rows-stage-media
               max-sm:[@media(height<42rem)]:items-start max-sm:[@media(height<42rem)]:gap-(--game-space-2)`
            : "contents")}>
      {/* Question + optional media. The player has already read the question when the
          answers open, so it only animates where `animateQuestion` is set. */}
      <motion.div
        key={`question-reveal-${question}`}
        variants={reveal.container()}
        initial={animateQuestion ? "hidden" : false}
        animate="visible"
        className={clsx(
          "mx-auto inline-flex w-full max-w-7xl flex-col items-center gap-(--game-space-5) lg:max-w-[85vw]",
          // Question and board share what is left after both have their height.
          boardBelow ? "flex-auto" : "flex-1",
          pictureBeside && "md:contents md:[&>h2]:col-span-3 md:[&>h2]:justify-self-center",
          boardBeside && "md:col-span-3",
          audience !== "player" && stageQuestionSize(question, Boolean(media)),
          !fitContent
            ? "min-h-0 justify-center"
            : media
              ? clsx(
                  "min-h-min justify-center [&>*]:shrink-0",
                  // The larger letters of the stage reach further below their line.
                  audience === "player" ? "gap-2" : "gap-3",
                  // A phone scrolls a long question in place. Nobody scrolls the beamer.
                  audience === "player" &&
                    `[&>h2]:max-h-[calc(4em+0.25rem)] supports-[height:1lh]:[&>h2]:max-h-[calc(3lh+0.25rem)]
                     [&>h2]:overflow-y-auto [&>h2]:pb-1
                     max-sm:portrait:[&>h2]:leading-tight max-sm:portrait:[&>h2]:max-h-[calc(6.875em+0.25rem)]
                     supports-[height:1lh]:max-sm:portrait:[&>h2]:max-h-[calc(5.5lh+0.25rem)]`,
                  sharedRow && "max-sm:contents max-sm:[&>h2]:col-span-2 max-sm:[@media(height<42rem)]:[&>h2]:text-xl",
                )
              : clsx(
                  `${reservedLines} overflow-y-auto [&>*]:shrink-0 [&>h2]:my-auto
                   [@media(height<40rem)]:min-h-min [@media(height<40rem)]:overflow-visible`,
                  // On a phone the whole stage scrolls, with a hint. A cap would end the question
                  // unnoticed there, and on the beamer nobody could scroll to the rest.
                  audience === "presenter" &&
                    `[@media(height<40rem)]:[&>h2]:max-h-[7em]
                     supports-[height:1lh]:[@media(height<40rem)]:[&>h2]:max-h-[5lh] [@media(height<40rem)]:[&>h2]:overflow-y-auto`,
                ),
          lowSharedRow && `[@media(height<40rem)]:contents [@media(height<40rem)]:[&>h2]:text-xl
                             [@media(height<40rem)]:[&>h2]:col-span-2 [@media(height<40rem)]:[&>h2]:self-center`,
          compactNoMedia && `max-sm:[@media(height<42rem)]:overflow-visible max-sm:[@media(height<42rem)]:flex-none
                             max-sm:[@media(height<42rem)]:min-h-0 max-sm:[@media(height<42rem)]:self-center
                             max-sm:[@media(height<42rem)]:[&>h2]:my-0 max-sm:[@media(height<42rem)]:[&>h2]:text-left
                             max-sm:[@media(height<42rem)]:[&>h2]:text-xl`,
          compactWideHud && `max-sm:[@media(height<42rem)]:min-h-0 max-sm:[@media(height<42rem)]:[&>h2]:text-xl`,
          sideways && "phone-sideways:min-h-0 phone-sideways:flex-none phone-sideways:[&>h2]:my-0 phone-sideways:[&>h2]:text-xl",
        )}
      >
        <motion.h2
          variants={reveal.item()}
          transition={reveal.spring}
          data-testid="question-text"
          className={`min-w-0 ${headingClass}`}
        >
          <Markdown>{question}</Markdown>
        </motion.h2>

        {media && (
          <motion.div
            variants={reveal.item()}
            transition={reveal.spring}
            className={clsx(
              "w-full",
              lowSharedRow && "[@media(height<40rem)]:sm:row-start-2",
              pictureBeside && "md:col-start-2 md:row-start-2 md:max-h-none! md:[&>:is(img,video)]:max-h-none",
              fitContent && (visual
                ? [
                    `relative max-h-60 min-h-24 flex-1 sm:max-h-100
                     [&>:is(img,video)]:absolute [&>:is(img,video)]:inset-0 [&>:is(img,video)]:m-auto
                     [&>:is(img,video)]:h-full [&>:is(img,video)]:max-w-full [&>:is(img,video)]:object-contain
                     [&>video]:p-0`,
                    video && "[@media(height>=36rem)]:max-sm:min-h-32",
                    // The stage keeps the answers in view, so the picture gives way first.
                    audience === "player"
                      ? wideHud
                        ? `[@media(height>=34rem)]:sm:min-h-[clamp(6rem,calc(140vh-52rem),15rem)]
                           supports-[height:100dvh]:[@media(height>=34rem)]:sm:min-h-[clamp(6rem,calc(140dvh-52rem),15rem)]`
                        : `[@media(height>=34rem)]:sm:min-h-[clamp(6rem,calc(140vh-45.5rem),15rem)]
                           supports-[height:100dvh]:[@media(height>=34rem)]:sm:min-h-[clamp(6rem,calc(140dvh-45.5rem),15rem)]`
                      : "sm:min-h-40",
                    sharedRow && "max-sm:h-full",
                  ]
                : "flex-none [&>audio]:mx-auto [&>audio]:my-0 [&>audio]:block [&>audio]:w-full [&>audio]:max-w-75"),
            )}
          >
            {media}
          </motion.div>
        )}
      </motion.div>

      {/* HUD + interaction + actions */}
      <div className={clsx(
        fitContent ? "flex flex-col" : "space-y-(--game-space-5)",
        fitContent && (tightStage ? "gap-(--game-space-1)" : "gap-(--game-space-3)"),
        onStage && timeBar && "[@media(height<40rem)]:gap-(--game-space-1)",
        fitContent && (media ? "shrink-0" : "min-h-0"),
        (pictureBeside || boardBeside) && "md:contents",
        boardBelow && "shrink-0 grow",
        audience === "display" && fitContent && !timeBar && "[@media(height<40rem)]:-mt-(--game-space-2)",
        sharedRow && "max-sm:contents",
        lowSharedRow && "[@media(height<40rem)]:contents [@media(height<40rem)]:space-y-0",
        compactNoMedia && "max-sm:[@media(height<42rem)]:contents",
        compactWideHud && "max-sm:[@media(height<42rem)]:gap-(--game-space-2)",
        sideways && "phone-sideways:contents",
      )}>
        {hud && (
          <HudBesideContext value={pictureBeside ? "end" : boardBeside && "center"}>
              {compactNoMedia ? (
                <div className="contents max-sm:[@media(height<42rem)]:block max-sm:[@media(height<42rem)]:shrink-0 max-sm:[@media(height<42rem)]:self-center">
                  {hud}
                </div>
              ) : hud}
          </HudBesideContext>
        )}

        {/* No overscroll-contain: a swipe on answers that fit has to scroll the whole stage. */}
        {children && (
          <div
            ref={setScrollBody}
            className={clsx(
              // The board brings the side padding of the row above along itself.
              pictureBeside && "md:col-span-3 md:row-start-3 md:-mx-2 md:w-auto!",
              boardBeside && "md:col-start-2 md:row-start-2 md:self-center",
              boardBelow && "flex grow flex-col justify-center",
              fitContent && !media
              ? clsx(
                  "-mt-1 w-full overflow-y-auto pt-1 [@media(height<40rem)]:mt-0 [@media(height<40rem)]:overflow-visible [@media(height<40rem)]:pt-0",
                  compactNoMedia && "max-sm:[@media(height<42rem)]:col-span-2 max-sm:[@media(height<42rem)]:overflow-visible max-sm:[@media(height<42rem)]:self-end",
                  sideways && "phone-sideways:col-span-2 phone-sideways:self-end",
                )
              : `w-full ${sharedRow ? "max-sm:col-span-2" : ""} ${lowSharedRow
                  ? "[@media(height<40rem)]:col-span-2 [@media(height<40rem)]:[&>*]:mb-0"
                  : ""}`)}>
            <ActionRowContext value={actionRow}>{children}</ActionRowContext>
          </div>
        )}

        {actions && <div className={`w-full ${sharedRow ? "max-sm:col-span-2" : ""} ${lowSharedRow ? "[@media(height<40rem)]:col-span-full" : ""} ${compactNoMedia ? "max-sm:[@media(height<42rem)]:col-span-2" : ""} ${sideways ? "phone-sideways:col-span-2" : ""}`}>{actions}</div>}
      </div>
      </div>

      {/* Direct child of the stage, so it sticks to the bottom at every scroll position. */}
      {fitContent && (
        <div className={clsx(
          "sticky bottom-0 z-10 -mt-(--game-space-4) shrink-0",
          paddedScroller && "-mx-4",
        )}>
          {moreBelow && (
            <div
              aria-hidden="true"
              data-testid="stage-scroll-hint"
              className="pointer-events-none absolute inset-x-0 bottom-full h-6"
              style={{ background: "linear-gradient(to bottom, transparent, var(--scene-bg))" }}
            />
          )}
          <div
            ref={setActionRow}
            data-testid="stage-action-row"
            className={clsx("bg-scene-bg py-1 empty:hidden", paddedScroller && "px-4")}
          />
        </div>
      )}
    </div>
  )
}
