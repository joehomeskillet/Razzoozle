import type { Team } from "@razzoozle/common/constants"
import Markdown from "@razzoozle/web/components/Markdown"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import clsx from "clsx"
import { createContext, useContext, useLayoutEffect, useMemo, useRef, type JSX, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import type { TimeBarClock } from "../components/display/TimeBar"
import type { PhoneQuestion } from "./answers/types"
import { Board, type BoardProps } from "./Board"
import { ConnectionLost } from "./ConnectionNotice"
import { PhoneTime } from "./PhoneHead"

interface QuestionParts {
  question: PhoneQuestion
  /** null = without a time limit. */
  clock: TimeBarClock | null
  /** How many have answered. Left out while unknown. */
  progress?: { current: number; total: number }
  band?: Team
  /** How the question counts, if not like the others. */
  counts?: string
  /** A row of its own in the bar, such as an item to use. */
  extra?: ReactNode
  /** A message on the edge, such as that an answer did not arrive. */
  note?: ReactNode
  /** The verdict, where it stands on the question itself. The field can then send nothing more. */
  outcome?: { tone: BoardProps["tone"]; text: ReactNode; figure?: ReactNode }
}

const QuestionContext = createContext<QuestionParts | null>(null)

/** What can be tapped has an answer colour, so the empty place of an answer has the accent colour and a broken frame. */
export const EMPTY_PLACE = "border-2 border-dashed border-current bg-brand-accent text-accent-contrast-text"

/** Where the answer goes: a frame with a «?» until something stands in it. */
export const AnswerPlace = ({ children, className }: { children?: ReactNode; className?: string }) => (
  <span data-place={children ? "filled" : "empty"} className={clsx("p-px text-center", children ? "border-2 border-current" : EMPTY_PLACE, className)}>
    {children || <span aria-hidden="true">?</span>}
  </span>
)

/** The one sentence that says what to do, directly above the tiles or the field. Beside a verdict there is nothing left to do. */
export function AnswerHint({ id, children }: { id?: string; children: ReactNode }) {
  const outcome = useContext(QuestionContext)?.outcome
  return outcome ? null : <p id={id} data-hint className="phone-text phone-hint text-balance">{children}</p>
}

/** The question around an answer field. The field in `children` draws the board (AnswerBoard). */
export function PhoneQuestionBoard({ question, clock, progress, band, counts, extra, note, outcome, children }: QuestionParts & {
  children: ReactNode
}): JSX.Element {
  const parts = useMemo(
    () => ({ question, clock, progress, band, counts, extra, note, outcome }),
    [question, clock, progress, band, counts, extra, note, outcome],
  )
  return <QuestionContext value={parts}>{children}</QuestionContext>
}

// From here on the question takes the smaller letters, so that the answers stay in view.
const LONG_QUESTION = 110

// Below this height the board rolls as a whole and the picture stands beside the question (phone.css).
const LOW_WINDOW = 480

/** Whether the second row of answers, or a field without rows, ends below the bar. */
function isCrowded(fields: Element, typing?: boolean) {
  // A text field rolls itself into view: the space above the question may go, the question may not.
  const top = typing
    ? fields.querySelector("h1")!.getBoundingClientRect().top
    : fields.getBoundingClientRect().top - fields.scrollTop
  const bottom = (element: Element) => element.getBoundingClientRect().bottom - top
  const rows = new Set([...fields.querySelectorAll(".phone-board-below > .phone-bleed > *")].map(tile => Math.round(bottom(tile))))
  const needed = [...rows].sort((a, b) => a - b).slice(0, 2).pop() ??
    bottom(fields.querySelector(".phone-board-below") ?? fields.querySelector(".phone-board-above")!)
  const bar = fields.querySelector("[data-phone-bar]")?.getBoundingClientRect().height ?? 0
  return needed + bar > fields.clientHeight + 1
}

/** In a low window the picture goes when it leaves no room for two rows of answers. */
function usePictureRoom(pictured: boolean, typing?: boolean) {
  const ask = useRef<HTMLDivElement>(null)
  const measure = () => {
    const fields = ask.current?.closest(".phone-board-fields")
    if (!ask.current || !fields) return
    // Always with the picture. React does not know the attribute and leaves it alone.
    ask.current.removeAttribute("data-crowded")
    if (window.innerHeight < LOW_WINDOW && isCrowded(fields, typing)) ask.current.setAttribute("data-crowded", "")
  }

  // After every render: the next step has other tiles.
  useLayoutEffect(() => { if (pictured) measure() })
  useLayoutEffect(() => {
    const fields = ask.current?.closest(".phone-board-fields")
    if (!pictured || !fields) return
    const observer = new ResizeObserver(measure)
    for (const part of [fields, ...fields.children]) observer.observe(part)
    return () => observer.disconnect()
  }, [pictured, typing])

  return ask
}

/**
 * The board of an answer field. The field says what stands on the edge, below it and in the
 * bar; question, picture, clock and band come from PhoneQuestionBoard.
 */
export function AnswerBoard({ title, above, large, below, bar, edge, typing }: Pick<
  BoardProps, "below" | "bar" | "edge" | "typing"
> & {
  /** Stands in for the question, such as «Stimmt alles?» before sending. */
  title?: ReactNode
  above?: ReactNode
  /** Keeps the large question although something stands on the edge. */
  large?: boolean
}): JSX.Element {
  const parts = useContext(QuestionContext)
  const lost = useContext(ConnectionLost)
  const { question, clock, progress, band, counts, extra, note, outcome } = parts ?? {}
  // The map of a pin question is the answer field itself, and a title takes the place of all of the question.
  const media = title || question?.type === "drop-pin" ? undefined : question?.media
  const long = !title && (question?.question.length ?? 0) > LONG_QUESTION
  // A field that takes its hint away with the verdict keeps the size of the question.
  const small = Boolean((above !== undefined && !large) || media || edge || typing || long)
  const ask = usePictureRoom(media?.type === "image", typing)

  const board = (
    <Board
      tone={outcome?.tone ?? "scene"}
      figure={outcome?.figure}
      band={band}
      edge={edge}
      typing={typing && !outcome}
      above={
        <div ref={ask} className="phone-ask" data-media={media ? true : undefined} data-typing={typing || undefined}>
          {(title || question) && (
            <div className="phone-ask-head mb-auto flex flex-wrap items-start gap-x-4 gap-y-2">
              <h1
                data-testid={title ? undefined : "question-text"}
                className={clsx(
                  "min-w-0 flex-[1_1_60%]",
                  long ? "phone-text" : !small && "phone-question",
                  small && !long && "text-2xl/tight font-semibold [@media(min-height:700px)]:text-[1.75rem]/tight",
                )}
              >
                {/* phone-text brings its own weight. */}
                {title || <Markdown className={long ? "font-semibold" : undefined}>{question?.question ?? ""}</Markdown>}
              </h1>
              {small && !clock && progress && <Answered {...progress} small />}
              {counts && !title && <p className="w-full text-lg/snug font-medium">{counts}</p>}
            </div>
          )}
          {media && (
            media.type === "audio" ? <div className="phone-ask-media"><QuestionMedia media={media} /></div> : (
              // Takes the room between question and edge, so the edge stays when the file arrives.
              <div className={clsx("phone-ask-media relative -mx-5 max-h-[40vh] flex-1 basis-0 *:absolute *:inset-0 *:m-0 *:aspect-auto *:size-full *:max-h-none *:max-w-none *:rounded-none *:object-contain *:object-bottom", typing ? "min-h-16" : "min-h-[22vh]")}>
                <QuestionMedia media={media} alt={question?.question} />
              </div>
            )
          )}
          {question && !small && !clock && progress && <Answered {...progress} />}
          <div className="phone-ask-edge" hidden={lost}>{above}{note}{outcome?.text}</div>
        </div>
      }
      below={below}
      bar={(extra || (bar && !outcome)) && (
        <>
          {extra && <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 *:max-w-full">{extra}</div>}
          {!outcome && bar}
        </>
      )}
    />
  )
  return <>{clock && <PhoneTime clock={clock} />}{board}</>
}

function Answered({ current, total, small }: { current: number; total: number; small?: boolean }) {
  const { t } = useTranslation()
  return (
    <p className={small ? "w-full text-lg/snug font-medium" : "mb-4"}>
      <span className={small ? undefined : "phone-score block"}>{t("game:phone.question.answeredCount", { current, total })}</span>
      {" "}
      <span className={small ? undefined : "phone-text block"}>{t("game:phone.question.answered", { count: current })}</span>
    </p>
  )
}
