import { mathToPlain } from "@razzoozle/common/utils/mathText"
import { seededShuffle } from "@razzoozle/common/utils/seededShuffle"
import Button from "@razzoozle/web/components/Button"
import { RichText } from "@razzoozle/web/components/RichText"
import clsx from "clsx"
import { Check, Pencil, X } from "lucide-react"
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type JSX, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { answerColor } from "../../utils/answers"
import { monoNow } from "../../utils/monoNow"
import { AnswerBoard, AnswerHint, AnswerPlace } from "../PhoneQuestionBoard"
import type { DraftValue, PhoneAnswerProps } from "./types"

const DOUBLE_TAP_MS = 300

export type Choices = (number | null)[]

export const choicesOf = (value: DraftValue): Choices => Array.isArray(value) ? value : []

export const placesOf = (value: DraftValue) => choicesOf(value).filter(index => index !== null)

/** A quiet action in the last row. */
export const BarAction = (props: ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button
    type="button"
    className="min-h-11 min-w-11 text-left underline decoration-2 underline-offset-4 disabled:text-ink-muted disabled:no-underline"
    {...props}
  />
)

export function SubmitAnswer({ testId, ...props }: { testId: string; disabled: boolean; onClick(): void }) {
  const { t } = useTranslation()
  return (
    <Button
      type="button"
      className="phone-button ml-auto disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100"
      data-testid={testId}
      {...props}
    >
      {t("game:phone.steps.submit")}
    </Button>
  )
}

/** As large as its longest word allows. It can hold a formula, so FitText cannot measure it. */
export function BigTerm({ text }: { text: string }) {
  const plain = mathToPlain(text)
  const letters = Math.max(plain.length / 2, ...plain.split(/\s+/).map(word => word.length))
  return (
    <span
      className="block leading-[1.08] font-extrabold tracking-tight"
      style={{ fontSize: `clamp(1.375rem, min((100vw - 2.5rem) / ${letters * 0.66}, var(--term-max, 18vh)), 8rem)` }}
    >
      <RichText text={text} />
    </span>
  )
}

/** Whether a step was right. Nothing where the server does not tell. */
export const stepMark = (verdict: PhoneAnswerProps["verdict"], step: number) =>
  !verdict ? undefined
    : (verdict.right?.includes(step) ?? verdict.correct) ? "right"
    : verdict.right && !verdict.correct ? "wrong" : undefined

export function StepMark({ mark, size = "size-6" }: { mark: ReturnType<typeof stepMark>; size?: string }) {
  const { t } = useTranslation()
  if (!mark) return null
  const Icon = mark === "right" ? Check : X
  return (
    <span role="img" aria-label={t(mark === "right" ? "game:reveal.partCorrect" : "game:reveal.partWrong")} className="shrink-0">
      <Icon aria-hidden className={clsx(size, mark === "wrong" && "text-state-wrong")} />
    </span>
  )
}

type Tile = { text: string; state?: "chosen" | "used"; mark?: ReturnType<typeof stepMark> } & ButtonHTMLAttributes<HTMLButtonElement> & { "data-testid": string }

const longestText = (texts: string[]) => Math.max(0, ...texts.map(text => mathToPlain(text).length))

/** Rows need more room than the usual edge leaves, and so do long or many tiles. */
export const ROWS_EDGE = 33
export const tileEdge = (texts: string[]) => longestText(texts) > 11 || texts.length > 6 ? ROWS_EDGE : undefined

/** Stand in while a question that is still being written has no tiles, instead of the bare ink. */
const EMPTY_TILES = Array.from({ length: 4 }, (_, index): Tile =>
  ({ text: "", disabled: true, "aria-hidden": true, "data-testid": `empty-tile-${index}` }))

/** What is still missing, beside the button that waits for it, and below it a way back. */
export function Missing({ left, done, children }: { left: string | false; done: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col items-start [@media(max-height:479.9px)]:flex-row [@media(max-height:479.9px)]:items-center [@media(max-height:479.9px)]:gap-4">
      <span aria-live="polite" className="leading-5.5">{left || done}</span>
      {children}
    </div>
  )
}

/**
 * Two columns, or one as soon as a text does not fit on one line of a half. The colour
 * belongs to the place a tile is shown at, so it tells nothing about the answer.
 */
export function TileGrid({ tiles }: { tiles: Tile[] }) {
  const longest = longestText(tiles.map(tile => tile.text))
  return (
    <div
      className={clsx("phone-bleed grid auto-rows-fr gap-0.5 bg-ink pt-0.5", longest > 24 ? "phone-text" : "phone-row")}
      style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, max(50% - 2px, ${longest * 0.85}ch + 2.5rem)), 1fr))` }}
    >
      {(tiles.length ? tiles : EMPTY_TILES).map(({ text, state, mark, ...button }, place) => (
        <button
          key={button["data-testid"]}
          type="button"
          className={clsx(
            "min-h-12 min-w-0 px-5 py-1.5 text-left last:odd:col-[1/-1] focus-visible:-outline-offset-8 enabled:active:brightness-95 disabled:cursor-not-allowed",
            state === "used" ? "bg-surface-3 font-medium text-ink-muted"
              : mark === "wrong" ? "bg-surface text-ink" : tiles.length ? answerColor(place) : "bg-surface",
            state === "chosen" && "inset-ring-4 inset-ring-ink",
            // The word was grey and medium until now, and stays where it was.
            mark && "relative pr-7.5 font-medium",
          )}
          data-mark={mark}
          {...button}
        >
          <RichText text={text} />
          {mark && <span className="absolute inset-y-0 right-2 grid place-items-center"><StepMark mark={mark} size="size-5" /></span>}
        </button>
      ))}
    </div>
  )
}

export interface StepChoiceProps {
  steps: { id: string; title: string; options: string[] }[]
  value: Choices
  onChange: (value: Choices) => void
  onSubmit: (value: Choices) => void
  /** Mixes the tiles of every step. Without it they keep the authored order. */
  seed?: string
  labels: { progress(n: number, total: number): string }
  locked: boolean
  verdict?: PhoneAnswerProps["verdict"]
  /** Says what to do in a step. */
  hint: (step: number) => string
  /** What stands on the edge. Without it the title of the step. No step means the review. */
  edge?: (step: number | undefined) => ReactNode
  /** Shows the place of the answer with the title. Gaps in a sentence are such places themselves. */
  place?: boolean
  /** Greys out what another step already uses. */
  dimUsed?: boolean
  testIds: { option(step: string, option: number): string; row(step: string): string; submit: string }
}

/** One choice after the other, then all of them once more before they are sent. */
export function StepChoice({
  steps, value, onChange, onSubmit, seed, labels, hint, locked, verdict, edge, place, dimUsed, testIds,
}: StepChoiceProps): JSX.Element {
  const { t } = useTranslation()
  const [revisited, setRevisited] = useState<number | null>(null)
  const blockedUntil = useRef(0)
  const heading = useRef<HTMLElement | null>(null)
  const setHeading = (node: HTMLElement | null) => { heading.current = node }
  const hintId = useId()

  const firstOpen = steps.findIndex((_, index) => value[index] == null)
  const next = firstOpen === -1 ? steps.length : firstOpen
  // Only steps before the first open one can be revisited, so a new question starts at its first step.
  const active = verdict ? steps.length : revisited !== null && revisited < next ? revisited : next
  const step = steps.at(active)

  const shown = useRef(active)
  useEffect(() => {
    if (shown.current === active) return
    shown.current = active
    // A new step starts at its first tile.
    heading.current?.closest("[data-phone-board]")?.querySelector(".phone-board-below")?.scrollTo(0, 0)
    heading.current?.focus()
  }, [active])

  // The second tap of a double tap already meets the next step.
  const once = (run: () => void) => () => {
    const now = monoNow()
    if (locked || now < blockedUntil.current) return
    blockedUntil.current = now + DOUBLE_TAP_MS
    run()
  }

  if (!step) {
    return (
      <AnswerBoard
        title={verdict ? undefined : <span ref={setHeading} tabIndex={-1}>{t("game:phone.steps.review")}</span>}
        edge={ROWS_EDGE}
        above={(
          <>
            {edge?.(undefined)}
            {!verdict && <AnswerHint>{t("game:phone.steps.reviewHint")}</AnswerHint>}
          </>
        )}
        below={(
          <ul className="phone-bleed phone-row flex flex-col gap-0.5 bg-ink pt-0.5">
            {steps.map(({ id, title, options }, index) => {
              const mark = stepMark(verdict, index)
              return (
                <li key={id} className="flex flex-1">
                  <button
                    type="button"
                    className={clsx(
                      "flex min-h-11 w-full min-w-0 flex-wrap items-center justify-between gap-x-4 px-5 py-1.5 text-left focus-visible:-outline-offset-8 enabled:active:brightness-95 disabled:cursor-not-allowed",
                      verdict && mark !== "right" ? "bg-surface text-ink" : answerColor(index),
                    )}
                    data-testid={testIds.row(id)}
                    data-mark={mark}
                    disabled={locked}
                    onClick={once(() => setRevisited(index))}
                  >
                    <span className="max-w-full font-medium"><RichText text={title} /></span>
                    <span className="ml-auto flex max-w-full items-center gap-3 text-right">
                      <span className="min-w-0">
                        <RichText text={options[value[index] ?? -1] ?? t("game:reveal.noAnswer")} />
                      </span>
                      {verdict
                        ? <StepMark mark={mark} />
                        : <Pencil role="img" aria-label={t("game:phone.steps.change")} className="size-5 shrink-0" />}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        bar={!verdict && (
          <>
            <span>{t("game:phone.steps.done", { n: steps.length, total: steps.length })}</span>
            <SubmitAnswer testId={testIds.submit} disabled={locked || !steps.length} onClick={once(() => onSubmit(value))} />
          </>
        )}
      />
    )
  }

  const authored = step.options.map((_, option) => option)
  const used = steps.map(({ options }, index) => index === active ? undefined : options[value[index] ?? -1])
  const goBack = active > 0 || next === steps.length
  const chosen = step.options[value[active] ?? -1]
  return (
    <AnswerBoard
      edge={tileEdge(step.options)}
      above={(
        <>
          <div className="phone-term">
            <h2 key={active} ref={setHeading} tabIndex={-1} aria-describedby={hintId}>
              {edge ? edge(active) : <BigTerm text={step.title} />}
            </h2>
            {place && (
              <AnswerPlace className="phone-row px-3.25 py-1.25">{chosen !== undefined && <RichText text={chosen} />}</AnswerPlace>
            )}
          </div>
          <AnswerHint id={hintId}>{hint(active)}</AnswerHint>
        </>
      )}
      below={(
        <TileGrid
          tiles={(seed === undefined ? authored : seededShuffle(authored, `${seed}:${active}`)).map((option, position) => ({
            text: step.options[option],
            state: value[active] === option ? "chosen" : dimUsed && used.includes(step.options[option]) ? "used" : undefined,
            "aria-pressed": value[active] === option,
            "data-testid": testIds.option(step.id, position),
            disabled: locked,
            onClick: once(() => {
              setRevisited(null)
              onChange(steps.map((_, index) => index === active ? option : value[index] ?? null))
            }),
          }))}
        />
      )}
      bar={(
        <>
          {goBack && (
            // From the review it leads back there.
            <BarAction disabled={locked} onClick={once(() => setRevisited(next === steps.length ? null : active - 1))}>
              {t("common:back")}
            </BarAction>
          )}
          <span className="ml-auto">{labels.progress(active + 1, steps.length)}</span>
        </>
      )}
    />
  )
}
