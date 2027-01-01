import { MEDIA_TYPES } from "@razzoozle/common/constants"
import type { QuestionMedia } from "@razzoozle/common/types/game"
import clsx from "clsx"
import { createContext, isValidElement, useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { motion } from "motion/react"
import Markdown from "@razzoozle/web/components/Markdown"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { useReveal } from "@razzoozle/web/features/game/animation/presets"
import { useMedia } from "@razzoozle/web/features/game/hooks/useMedia"
import { STAGE_TITLE, questionFillsStage, stageAnswerSize, stageBoardQuestionSize, stageQuestionSize } from "@razzoozle/web/features/game/utils/answers"
import { HudBesideContext } from "./GameHud"
import StageBoard from "./StageBoard"

const ActionRowContext = createContext<HTMLElement | null>(null)

export function useStageBoard(): boolean {
  const audience = useGameAudience()
  const wide = useMedia("(min-width: 48rem)")
  return audience !== "player" && wide
}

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
  beamertafel?: boolean
  tiles?: boolean
  panel?: "light" | "solution" | "options" | "map"
  confidence?: boolean
  resolving?: boolean
  ranked?: boolean
  byline?: ReactNode
  instruction?: ReactNode
  distribution?: ReactNode
}

const PHONE_LINE_CHARS = 25

// Measure the actual lines, including translated words, after the font and toolbar settle.
function fitStageField(field: HTMLDivElement | null) {
  const board = field?.closest<HTMLElement>(".stage-board")
  const question = board?.querySelector("h2")
  if (!field || !board || !question || typeof ResizeObserver === "undefined") return
  const setRows = (rows: string) => board.style.setProperty("grid-template-rows", rows, "important")
  const reset = () => {
    board.style.removeProperty("grid-template-rows")
    question.style.removeProperty("font-size")
  }
  // Takes the missing height from the question. `frame` is the part of the field that cuts its content.
  const grow = (frame: HTMLElement, fits: () => boolean) => {
    board.style.removeProperty("grid-template-rows")
    const missing = frame === field ? 0 : frame.scrollHeight - frame.clientHeight
    setRows(`minmax(min-content, 1fr) calc(${field.scrollHeight + missing}px + var(--stage-line))`)
    return fits()
  }
  const fitLesson = (lesson: HTMLElement) => {
    const fits = () => field.scrollHeight <= field.clientHeight && board.scrollHeight <= board.clientHeight + 1
    // False when a formula is wider than its column and would cover the next one.
    const setColumns = (n: number) => {
      lesson.style.columnCount = n > 1 ? String(n) : ""
      const gap = parseFloat(getComputedStyle(lesson).columnGap) || 0
      const width = (lesson.clientWidth + gap) / n - gap
      return n === 1 || [...lesson.children].every(line => [...line.getClientRects()].every(rect => rect.width <= width + 1))
    }
    lesson.style.fontSize = ""
    const largest = getComputedStyle(lesson).fontSize
    for (const size of ["", "value", "label"]) {
      lesson.style.fontSize = size && `min(${largest}, var(--text-stage-${size}))`
      for (const n of [1, 2, 3, 4]) if (setColumns(n) && fits()) return
    }
    for (const size of ["", "var(--text-stage-label)"]) {
      question.style.fontSize = size
      for (const n of [1, 2, 3, 4]) if (setColumns(n) && grow(field, fits)) return
    }
    // The question stays whole, and the host scrolls a single column.
    setColumns(1)
    setRows("auto minmax(0, 1fr)")
  }
  const fitPairs = (pairs: HTMLElement, frame: HTMLElement) => {
    // The padding below the pairs takes the pixel that rounding can cost.
    const fits = () => frame.scrollHeight <= frame.clientHeight + 1 && board.scrollHeight <= board.clientHeight + 1
    for (const property of ["font-size", "row-gap", "line-height"]) pairs.style.removeProperty(property)
    if (fits()) return
    pairs.style.fontSize = "var(--text-stage-label)"
    if (fits() || grow(frame, fits)) return
    pairs.style.rowGap = "0"
    pairs.style.lineHeight = "1.2"
    if (grow(frame, fits)) return
    question.style.fontSize = "var(--text-stage-label)"
    if (grow(frame, fits)) return
    // The panel shows as many whole rows as fit and counts the rest.
    setRows("auto minmax(0, 1fr)")
  }
  // A long unit or the average can end up below the screen. Then the number gives up height until everything fits.
  const fitNumber = (number: HTMLElement) => {
    number.style.removeProperty("--solution-limit")
    const size = () => parseFloat(getComputedStyle(number).fontSize)
    const bottom = field.getBoundingClientRect().bottom + 1 - field.scrollTop
    const letters = document.createRange()
    const inView = (text: Element) => {
      letters.selectNodeContents(text)
      return letters.getBoundingClientRect().bottom <= bottom
    }
    const labels = number.parentElement?.querySelectorAll("span, p") ?? []
    // On a short host stage the unit can fit above the bottom of the larger digits.
    const checkNumber = !number.nextElementSibling && number.querySelector("span.text-stage-value")
      && board.closest('[data-audience="presenter"]') && window.matchMedia("(max-height: 40rem)").matches
    if ([...labels].every(inView) && (!checkNumber || inView(number))) return
    // The smallest size of the number ends the search.
    for (let limit = size(); field.scrollHeight > field.clientHeight && size() <= limit + 1;) {
      limit *= 0.95
      number.style.setProperty("--solution-limit", `${limit}px`)
    }
  }
  const fit = () => {
    reset()
    const number = field.querySelector<HTMLElement>("[data-stage-number]")
    if (number) return fitNumber(number)
    const lesson = field.querySelector<HTMLElement>("[data-stage-lesson]")
    if (lesson) return fitLesson(lesson)
    const pairs = field.querySelector<HTMLElement>("[data-stage-pairs]")
    if (pairs?.parentElement) {
      // The count of the missing words must not cost the words their room.
      const frame = pairs.parentElement
      const more = frame.nextElementSibling
      const { scrollTop } = frame
      if (more instanceof HTMLElement) more.hidden = true
      fitPairs(pairs, frame)
      if (more instanceof HTMLElement) more.hidden = false
      // While it measures, the frame is higher and forgets how far the host has scrolled.
      frame.scrollTop = scrollTop
      return
    }
    // Only a bank of words has the hint that takes its place.
    const hint = field.querySelector("fieldset + p")
    const options = hint && field.querySelector("fieldset")
    const solution = field.querySelector<HTMLElement>("ol[data-stage-bank]")
    if (!options && !solution) return
    const banks = field.querySelectorAll<HTMLElement>("[data-stage-bank]")
    const slots = field.querySelectorAll<HTMLElement>("ul:not([data-stage-bank])")
    const text = solution ?? field
    options?.style.removeProperty("display")
    if (hint instanceof HTMLElement) hint.hidden = true
    const setColumns = (n: number) => banks.forEach(bank => {
      bank.style.gridTemplateColumns = n ? `repeat(${n}, minmax(0, 1fr))` : ""
      // The last tile fills the row, including an uneven three- or four-column bank.
      const last = bank.lastElementChild
      if (options && last instanceof HTMLElement) {
        last.style.gridColumn = n ? `span ${n - (bank.childElementCount - 1) % n}` : ""
      }
    })
    setColumns(0)
    text.style.removeProperty("font-size")
    // Keep the half (or the quarter below a picture) until the smallest readable type.
    // Browser zoom can round the board up by 1px. The field gets no such allowance: words would leave the screen.
    const fits = () => field.scrollHeight <= field.clientHeight && board.scrollHeight <= board.clientHeight + 1
    for (const size of solution ? ["label"] : ["answer", "value", "label"]) {
      if (fits() && [...slots].every(slot =>
        slot.firstElementChild?.getBoundingClientRect().top === slot.lastElementChild?.getBoundingClientRect().top,
      )) return
      text.style.fontSize = `var(--text-stage-${size})`
    }
    if (fits()) return
    // More columns can cost lines too. Keep the shortest arrangement if none fits yet.
    if (banks[0]) {
      let shortest = field.scrollHeight
      let columns = 0
      for (let n = Number(banks[0].dataset.stageBank) + 1; n * banks.length <= 4; n++) {
        setColumns(n)
        if (fits()) return
        if (field.scrollHeight < shortest) {
          shortest = field.scrollHeight
          columns = n
        }
      }
      setColumns(columns)
    }
    // Give up question height before taking space from a centred picture.
    setRows(`minmax(min-content, 1fr) calc(${field.scrollHeight}px + var(--stage-line))`)
    if (!fits() || board.querySelector("img, video")) question.style.fontSize = "var(--text-stage-label)"
    if (fits() || !options || !(hint instanceof HTMLElement)) return
    reset()
    options.style.display = "none"
    hint.hidden = false
  }
  fit()
  const observer = new ResizeObserver(fit)
  observer.observe(board)
  const updates = new MutationObserver(fit)
  updates.observe(field, { childList: true, characterData: true, subtree: true })
  document.fonts?.addEventListener("loadingdone", fit)
  return () => {
    observer.disconnect()
    updates.disconnect()
    reset()
    document.fonts?.removeEventListener("loadingdone", fit)
  }
}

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
  beamertafel,
  tiles,
  panel,
  confidence,
  resolving,
  ranked,
  byline,
  instruction,
  distribution,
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

  if (beamertafel) {
    const withMedia = Boolean(resolvedMediaType)
    const dense = questionFillsStage(question)
    const beside = distribution && !withMedia && question.length <= 64 && !question.includes("\n")
    const longAnswers = stageAnswerSize(question, withMedia, answers) !== ""
    return (
      <div data-testid={distribution || resolving ? "responses-view" : undefined} style={{ "--text-stage-label": "max(1rem, 1.91vw)" } as CSSProperties} className={clsx(
        "-mx-4 -mt-2 -mb-4 flex min-h-0 flex-1 flex-col [&>.stage-board]:before:hidden [&>.stage-board>.stage-board-field]:p-0",
        panel === "options" && !visual && "[&>.stage-board]:grid-rows-[minmax(min-content,1fr)_minmax(0,1fr)]!",
        visual && panel !== "map" && (panel === "options"
          ? "[&>.stage-board]:grid-rows-[minmax(min-content,3fr)_minmax(0,1fr)]!"
          : "[&>.stage-board]:grid-rows-[minmax(min-content,3fr)_minmax(min-content,1fr)]!"),
        panel === "map" && (resolving
          ? "[&>.stage-board]:grid-rows-[auto_minmax(0,1fr)]!"
          : "[&>.stage-board]:grid-rows-[1fr_var(--stage-line)]!"),
        confidence && "[&_[data-tile]]:gap-2 [&_[data-tile]]:px-[2vw] [&_[data-tile-text]]:hyphens-none",
        resolving && panel && panel !== "map" && (ranked
          ? "[&>.stage-board]:grid-rows-[minmax(min-content,1fr)_minmax(0,3fr)]!"
          : "[&>.stage-board]:grid-rows-[minmax(min-content,3fr)_minmax(0,7fr)]!"),
        longAnswers && "[&_[data-tile]]:text-[length:max(var(--text-stage-label),var(--text-stage-answer-long))] [@media(height<40rem)]:[&_[data-tile]]:py-1.5",
        dense && `[@media(height<42rem)]:[&_[data-tile]]:gap-2 [@media(height<42rem)]:[&_[data-tile]]:py-0!
          [@media(height<42rem)]:[&_[data-tile]]:pl-4 [@media(height<42rem)]:[&_[data-tile]]:text-stage-label!
          [@media(height<42rem)]:[&_[data-tile-text]]:leading-[1.12]!`,
      )}>
        <StageBoard
          bleed={false}
          tone={panel === "solution" ? "solution" : panel || tiles ? "light" : "split"}
          above={<div className="flex min-h-0 flex-1 flex-col bg-scene-bg text-scene-fg">
            {timeBar}
            <div className={clsx(
              "min-h-0 flex-1 px-(--stage-pad)",
              beside ? "grid grid-cols-2 gap-(--stage-pad)" : "flex flex-col",
              withMedia || dense ? "gap-1" : "gap-2",
              (withMedia ? !distribution : dense) ? "pt-1" : "pt-[3vh]",
              dense ? "[&>h2]:text-stage-label" : distribution || resolving
                ? stageQuestionSize(question, withMedia)
                : stageBoardQuestionSize(question, withMedia) || "[&>h2]:text-[6.4vh]",
              dense && "[@media(height<42rem)]:[&>h2]:leading-[1.15]",
              !dense && question.length > 180 && question.length <= 300 && "[@media(height<40rem)]:[&>h2]:text-[length:max(var(--text-stage-label),4.2vh)]!",
            )}>
              <h2 data-testid="question-text" className="min-w-0 shrink-0 text-stage-title leading-[1.2] font-bold wrap-anywhere hyphens-manual">
                <Markdown>{question}</Markdown>
              </h2>
              {media && <div className={visual
                ? "relative min-h-12 flex-1 [&>:is(img,video)]:absolute [&>:is(img,video)]:inset-0 [&>:is(img,video)]:m-auto [&>:is(img,video)]:size-full [&>:is(img,video)]:max-h-none [&>:is(img,video)]:max-w-full [&>:is(img,video)]:object-contain [&>video]:p-0"
                : "shrink-0 [&>audio]:mx-auto [&>audio]:my-0"}>{media}</div>}
              {byline && <p className="shrink-0 py-1 text-stage-label font-medium text-scene-fg-muted">{byline}</p>}
              {instruction && <p className="mt-auto shrink-0 pb-1 text-stage-label font-medium">{instruction}</p>}
              {distribution}
            </div>
          </div>}
          below={panel === "map" && !resolving ? null : panel ? (
            <div key={question} ref={panel === "map" ? undefined : fitStageField} className={clsx(
              "flex min-h-0 flex-1 flex-col",
              ranked ? "overflow-hidden" : panel === "options" ? ["overflow-hidden", visual ? "text-stage-answer" : "text-stage-row"]
                : "overflow-y-auto px-(--stage-pad) py-[2vh]",
            )}>
              {children}
            </div>
          ) : children}
        />
      </div>
    )
  }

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
