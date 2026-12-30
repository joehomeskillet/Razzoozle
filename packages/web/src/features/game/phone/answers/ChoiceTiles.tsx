import Markdown from "@razzoozle/web/components/Markdown"
import clsx from "clsx"
import { Check, X } from "lucide-react"
import { useLayoutEffect, useRef, useState, type JSX, type RefObject } from "react"
import { ShapeIcon } from "../../components/AnswerButton"
import { answerColor, answerLabel, answerOrder } from "../../utils/answers"
import { FitText } from "../FitText"
import { AnswerBoard } from "../PhoneQuestionBoard"
import type { PhoneAnswerProps } from "./types"

/** Whether an answer needs a second line beside another one. Then each gets a row of its own. */
export function useStacked(answers: string[] | undefined) {
  const grid = useRef<HTMLDivElement>(null)
  const [stacked, setStacked] = useState(false)

  useLayoutEffect(() => {
    const box = grid.current
    if (!box) return
    let active = true
    // Shape, text, mark.
    const texts = () => Array.from(box.children, tile => tile.children[1] as HTMLElement)
    const measure = () => {
      if (!active) return
      // Always side by side: a row has more room and smaller letters.
      box.removeAttribute("data-stacked")
      const wide = texts().some(text => {
        const { whiteSpace, fontSize } = text.style
        text.style.whiteSpace = "nowrap"
        text.style.fontSize = "inherit"
        const over = text.scrollWidth > text.clientWidth
        text.style.whiteSpace = whiteSpace
        text.style.fontSize = fontSize
        return over
      })
      if (wide) box.setAttribute("data-stacked", "true")
      setStacked(wide)
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    // A formula changes its size once it is set.
    texts().forEach(text => observer.observe(text))
    void document.fonts.ready.then(measure)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [answers, stacked])

  return { grid, stacked }
}

interface AnswerTilesProps extends Pick<PhoneAnswerProps, "question" | "locked" | "verdict"> {
  grid: RefObject<HTMLDivElement | null>
  stacked: boolean
  picked: number[]
  /** Several can be chosen: a chosen tile is marked before it is sent. */
  multi?: boolean
  /** A verdict will mark tiles. Its room is kept from the start, so that no mark moves the answers. */
  marked?: boolean
  testId: string
  onTap: (key: number) => void
}

/** The coloured answers of ChoiceTiles and MultiTiles, in the colour and shape of the stage. */
export function AnswerTiles({
  grid, stacked, question: { answers = [], displayOrder }, picked, multi, marked = multi, locked, verdict, testId, onTap,
}: AnswerTilesProps): JSX.Element {
  // A question that is still being written has none: four quiet fields instead of the bare ink.
  const empty = !answers.length
  return (
    <div
      ref={grid}
      data-stacked={stacked || undefined}
      className={clsx(
        "group/tiles phone-bleed grid auto-rows-fr grid-cols-2 gap-0.5 bg-ink pt-0.5 font-semibold",
        marked ? "phone-text leading-tight" : "text-xl/tight [@media(min-height:700px)]:text-2xl/tight",
        "data-stacked:text-lg/tight [@media(min-height:700px)]:data-stacked:text-xl/tight",
      )}
    >
      {answerOrder(answers.length || 4, displayOrder).map((key) => {
        const own = picked.includes(key)
        const right = verdict && (verdict.right?.includes(key) ?? (verdict.correct && own))
        // Without the solution a wrong choice of several can still hold a right one.
        const wrong = verdict && !verdict.correct && own && !right && (!multi || verdict.right !== null)
        const Mark = wrong ? X : right ? Check : null
        const quiet = empty || (verdict ? !right && !(verdict.correct && own) : locked && picked.length > 0 && !own)
        return (
          <button
            key={key}
            type="button"
            data-testid={`${testId}${key}`}
            data-mark={verdict && (wrong ? "wrong" : right ? "right" : undefined)}
            aria-pressed={own}
            aria-hidden={empty || undefined}
            disabled={locked || empty}
            onClick={() => onTap(key)}
            className={clsx(
              "relative flex min-h-12 min-w-0 items-center gap-2.5 px-3 py-2 text-left last:odd:col-span-2",
              "group-data-stacked/tiles:col-span-2 group-data-stacked/tiles:gap-3 group-data-stacked/tiles:px-5",
              "focus-visible:-outline-offset-8 enabled:active:brightness-95",
              marked && "pr-7.5 group-data-stacked/tiles:pr-14",
              quiet ? "bg-surface" : answerColor(key),
              quiet && (own ? "text-ink" : "text-ink-muted"),
              multi && own && "inset-ring-4 inset-ring-ink",
            )}
          >
            <span role="img" aria-label={answerLabel(key)} className="shrink-0">
              <ShapeIcon colorIndex={key} className="size-5.5 [@media(min-height:700px)]:size-6.5" />
            </span>
            {stacked ? <FitText markdown text={answers[key] ?? ""} max={20} className="flex-1" /> : (
              <span className="min-w-0 flex-1 hyphens-none">
                <Markdown>{answers[key] ?? ""}</Markdown>
              </span>
            )}
            {multi && !verdict && !empty ? (
              <span
                data-box={own ? "checked" : "empty"}
                className={clsx(
                  "absolute inset-y-0 right-2 my-auto grid size-5 place-items-center border-2 border-current group-data-stacked/tiles:right-5 group-data-stacked/tiles:size-6.5",
                  own && "bg-ink",
                )}
              >
                {own && <Check aria-hidden className="size-full stroke-4 text-surface" />}
              </span>
            ) : Mark && (
              <Mark
                aria-hidden
                className={clsx(
                  "absolute inset-y-0 right-2 my-auto size-5 stroke-4 group-data-stacked/tiles:right-5 group-data-stacked/tiles:size-6.5",
                  wrong && "text-state-wrong",
                )}
              />
            )}
          </button>
        )
      })}
    </div>
  )
}

/** One tap sends the answer. */
export function ChoiceTiles(props: PhoneAnswerProps): JSX.Element {
  const { question, value, locked, verdict, prefix } = props
  const tiles = useStacked(question.answers)
  return (
    <AnswerBoard
      edge={tiles.stacked ? 33 : undefined}
      below={
        <AnswerTiles
          {...tiles}
          question={question}
          picked={typeof value === "number" ? [value] : []}
          marked={prefix !== "" || Boolean(verdict)}
          locked={locked}
          verdict={verdict}
          testId={prefix ? "solo-choice-tile-" : "answer-btn-"}
          onTap={(key) => {
            props.onChange(key)
            props.onSubmit(key)
          }}
        />
      }
    />
  )
}
