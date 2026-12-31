import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { RichText } from "@razzoozle/web/components/RichText"
import { STAGE_READING, stageWordsFit } from "@razzoozle/web/features/game/utils/answers"
import { seededShuffle } from "@razzoozle/common/utils/seededShuffle"
import SentenceBuilderBoard from "./SentenceBuilderBoard"


interface SlotDropdownBoardProps {
  /** Option lists per slot (play-time; no correctIndex). */
  slotOptions: string[][]
  /** Optional labels above each dropdown (matching left labels). */
  labels?: string[]
  /**
   * Fill-blank: interleave text segments with dropdowns.
   * When set, length should be slotOptions.length + 1.
   */
  segments?: string[]
  /** i18n namespace key prefix: game:fillBlank | game:matching */
  i18nPrefix?: "fillBlank" | "matching"
  stageSeed?: string
}

export function SlotDropdownBoard({
  slotOptions,
  labels,
  segments,
  i18nPrefix = "fillBlank",
  stageSeed,
}: SlotDropdownBoardProps) {
  const { t } = useTranslation()
  const suffix = segments?.[slotOptions.length] ?? ""
  const choices = t("game:stage.choices")
  const stage = stageSeed !== undefined
  if (i18nPrefix === "matching") {
    const options = [...new Set(slotOptions.flat())]
    // Each phone has its own seed. The two shared screens need one stable, independent bank.
    if (stage) return (
      <div data-testid="slot-board" className="grid flex-auto grid-cols-2 gap-(--stage-line) bg-ink">
        <ul role="list" data-stage-bank={1} className="grid auto-rows-fr gap-(--stage-line)">
          {labels?.map((label, i) => (
            <li key={i} className="flex items-center bg-surface px-(--stage-pad) leading-tight font-bold wrap-anywhere">
              <span><RichText text={label} /></span>
            </li>
          ))}
        </ul>
        <SentenceBuilderBoard stage rows chunks={seededShuffle(options, stageSeed)} />
      </div>
    )
    // Four pairs fill the room below the clock in the large letters, more take smaller ones.
    const short = slotOptions.length <= 4 && options.length <= 8 && stageWordsFit([...labels ?? [], ...options].join(" "), 20)
    const size = short ? STAGE_READING : `${slotOptions.length <= 6 ? "text-stage-value" : "text-stage-label"} leading-tight`
    return (
      <div data-testid="slot-board" className={clsx("mx-auto grid w-full max-w-6xl grid-cols-2 gap-x-6 gap-y-2 px-4 text-game-fg", size)}>
        <p className="col-start-2 text-stage-label font-semibold text-scene-fg-muted">{choices}</p>
        <ul role="list" className={clsx("col-start-1 row-start-2 flex flex-col font-semibold wrap-anywhere", short ? "gap-2" : "gap-1")}>
          {/* The first one as high as the options beside it. */}
          {labels?.map((label, i) => <li key={i} className={short ? "border border-transparent py-1" : undefined}><RichText text={label} /></li>)}
        </ul>
        <ul role="list" className="col-start-2 row-start-2 flex content-start flex-wrap gap-2">
          {options.map((option) => (
            <li key={option} className="max-w-full rounded-theme border-2 border-hairline bg-surface px-2.75 py-0.75 wrap-anywhere text-field-ink">
              <RichText text={option} />
            </li>
          ))}
        </ul>
      </div>
    )
  }

  // With more blanks the options need the height.
  const short = slotOptions.length <= 3
  return (
    <div data-testid="slot-board" className={clsx("flex w-full flex-col", stage ? "flex-auto" : "mx-auto max-w-6xl gap-3 px-4 text-game-fg")}>
      {segments?.length ? (
        <p className={clsx("leading-tight whitespace-pre-wrap wrap-anywhere", stage ? "px-(--stage-pad) py-[2vh] font-bold" : ["text-center font-semibold", short ? STAGE_READING : "text-stage-value"])}>
          {slotOptions.map((_, i) => (
            <span key={i}>
              <RichText text={segments[i] ?? ""} />
              {stage ? (
                <span className="inline-block border-(length:--stage-line) border-dashed border-ink bg-brand-accent px-4 text-accent-contrast-text">
                  {slotOptions.length > 1 && `${i + 1} `}?
                </span>
              ) : <span className="inline-block min-w-12 border-b-2 border-current text-center">{i + 1}</span>}
            </span>
          ))}
          <RichText text={suffix} />
        </p>
      ) : null}
      {stage ? slotOptions.map((options, i) => (
        <div key={i} className="flex flex-auto border-t-(length:--stage-line) border-ink">
          {slotOptions.length > 1 && <span className="my-auto shrink-0 px-[0.35em] pr-3 leading-tight font-bold tabular-nums">{i + 1}</span>}
          <SentenceBuilderBoard stage inline={slotOptions.length > 1} chunks={seededShuffle(options, `${stageSeed}:${i}`)} />
        </div>
      )) : slotOptions.length > 0 && (
        <div>
          <p className="mb-1 text-stage-label font-semibold text-scene-fg-muted">{choices}</p>
          <ol role="list" className={clsx("leading-tight", short ? "text-stage-value" : "text-stage-label")}>
            {slotOptions.map((options, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-5 gap-y-1 border-t-2 border-hairline pt-0.25 pb-0.5 wrap-anywhere">
                <span className="w-8 shrink-0 font-semibold tabular-nums">{i + 1}</span>
                {options.map((option, j) => <span key={j}><RichText text={option} /></span>)}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  )
}

export default SlotDropdownBoard
