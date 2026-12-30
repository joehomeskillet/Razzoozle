import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { mathToPlain } from "@razzoozle/common/utils/mathText"
import { seededShuffle } from "@razzoozle/common/utils/seededShuffle"
import { RichText } from "@razzoozle/web/components/RichText"
import { useGameAudience, useStickyActions } from "@razzoozle/web/features/game/audience"
import { ANSWER_TILE_SURFACE, STAGE_READING, stageWordsFit } from "@razzoozle/web/features/game/utils/answers"
import {
  StageAction,
  useHasActionRowPortal,
} from "@razzoozle/web/features/game/components/stage/QuestionStage"
import SubmitButton from "./SubmitButton"
import type { AnswerViewProps } from "./types"

/** Per-slot selection; null means not yet chosen. */
export type SlotSelections = Array<number | null>

export type SlotDropdownBoardProps = AnswerViewProps<SlotSelections> & {
  /** Option lists per slot (play-time; no correctIndex). */
  slotOptions: string[][]
  /** Stable per player and question. The presenter keeps the authored order. */
  shuffleSeed?: string
  /** Optional labels above each dropdown (matching left labels). */
  labels?: string[]
  /**
   * Fill-blank: interleave text segments with dropdowns.
   * When set, length should be slotOptions.length + 1.
   */
  segments?: string[]
  /** i18n namespace key prefix: game:fillBlank | game:matching */
  i18nPrefix?: "fillBlank" | "matching"
}

/**
 * Shared answer UI for fill-blank + matching: one native <select> per slot.
 * Submit stays disabled until every slot has a selection.
 */
export function SlotDropdownBoard({
  value,
  onChange,
  onSubmit,
  disabled,
  feedback,
  testIdPrefix = "",
  slotOptions,
  shuffleSeed,
  labels,
  segments,
  i18nPrefix = "fillBlank",
}: SlotDropdownBoardProps) {
  const { t } = useTranslation()
  const player = useGameAudience() === "player"
  const isSolo = testIdPrefix === "solo-"
  const suffix = segments?.[slotOptions.length] ?? ""
  const punctuation = /^\p{P}+$/u.test(suffix.trim())
  const hasPortal = useHasActionRowPortal()
  useStickyActions(player && !hasPortal)

  if (!player) {
    const choices = t("game:stage.choices")
    if (i18nPrefix === "matching") {
      const options = [...new Set(slotOptions.flat())]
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
              <li key={option} className="max-w-full rounded-theme border border-hairline bg-surface px-3 py-1 wrap-anywhere text-field-ink">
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
      <div data-testid="slot-board" className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 text-game-fg">
        {segments?.length ? (
          <p className={clsx("text-center leading-tight font-semibold whitespace-pre-wrap wrap-anywhere", short ? STAGE_READING : "text-stage-value")}>
            {slotOptions.map((_, i) => (
              <span key={i}>
                <RichText text={segments[i] ?? ""} />
                <span className="inline-block min-w-12 border-b-2 border-current text-center">{i + 1}</span>
              </span>
            ))}
            <RichText text={suffix} />
          </p>
        ) : null}
        {slotOptions.length > 0 && (
          <div>
            <p className="mb-1 text-stage-label font-semibold text-scene-fg-muted">{choices}</p>
            <ol role="list" className={clsx("leading-tight", short ? "text-stage-value" : "text-stage-label")}>
              {slotOptions.map((options, i) => (
                <li key={i} className="flex flex-wrap items-baseline gap-x-5 gap-y-1 border-t border-hairline py-0.5 wrap-anywhere">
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
  const allFilled =
    slotOptions.length > 0 &&
    value.length === slotOptions.length &&
    value.every((v) => v !== null && v !== undefined)

  const setSlot = (slotIdx: number, optionIdx: number) => {
    if (disabled) return
    const next = value.slice()
    while (next.length < slotOptions.length) next.push(null)
    next[slotIdx] = optionIdx
    onChange(next)
  }

  const renderSelect = (slotIdx: number, options: string[], fillRow = false) => {
    const indices = options.map((_, index) => index)
    const order = shuffleSeed === undefined ? indices : seededShuffle(indices, `${shuffleSeed}:${slotIdx}`)
    const position = order.indexOf(value[slotIdx] ?? -1)
    return <select
      key={`slot-${slotIdx}`}
      value={position < 0 ? "" : position}
      disabled={disabled}
      onChange={(e) => {
        const v = e.target.value
        if (v === "") return
        const option = order[Number(v)]
        if (option !== undefined) setSlot(slotIdx, option)
      }}
      data-testid={
        isSolo
          ? `solo-slot-select-${slotIdx}`
          : `slot-select-${slotIdx}`
      }
      className={clsx(
        ANSWER_TILE_SURFACE,
        // Without focus:ring-0 the shadow utility shows the blue ring of the forms plugin.
        "min-h-11 py-2 pr-10 pl-3 text-base font-medium text-game-fg focus:ring-0 lg:text-stage-label",
        fillRow ? "min-w-0 flex-1 lg:py-1.5" : "max-w-full min-w-[10rem]",
        "disabled:cursor-not-allowed disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100",
        feedback && (feedback.correct ? "border-state-correct" : "border-state-wrong"),
      )}
      aria-label={mathToPlain(
        labels?.[slotIdx] ??
        t(`game:${i18nPrefix}.selectOption`, {
          defaultValue: "Select option",
        })
      )}
    >
      <option value="" disabled>
        {t(`game:${i18nPrefix}.selectOption`, {
          defaultValue: "Select option",
        })}
      </option>
      {order.map((optIdx, position) => (
        <option key={optIdx} value={position}>
          {mathToPlain(options[optIdx] ?? "")}
        </option>
      ))}
    </select>
  }

  return (
    <div
      className={clsx(
        "mx-auto flex w-full max-w-4xl flex-col gap-2 px-4 sm:gap-[var(--game-space-3)]",
        hasPortal && "mb-2 sm:mb-4",
        i18nPrefix === "matching" && "lg:mb-0 lg:gap-2",
      )}
    >
      <div
        className={clsx(ANSWER_TILE_SURFACE, "flex flex-col gap-2 p-2.5 sm:gap-3 sm:p-4",
          i18nPrefix === "matching" && "lg:gap-1 lg:p-3",
        )}
        data-testid={isSolo ? "solo-slot-board" : "slot-board"}
      >
        {segments && segments.length > 0 ? (
          <p className="flex flex-wrap items-center gap-x-1 gap-y-2 text-base leading-relaxed text-game-fg md:text-lg lg:text-stage-label">
            {slotOptions.map((options, i) => (
              <span key={i} className="inline-flex max-w-full flex-wrap items-center gap-1">
                <span><RichText text={segments[i] ?? ""} /></span>
                {punctuation && i === slotOptions.length - 1 ? (
                  <span className="inline-flex max-w-full items-center gap-1">
                    {renderSelect(i, options)}
                    <span>{suffix}</span>
                  </span>
                ) : renderSelect(i, options)}
              </span>
            ))}
            {!punctuation && suffix && <span><RichText text={suffix} /></span>}
          </p>
        ) : (
          slotOptions.map((options, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-2 sm:gap-3"
            >
              {labels?.[i] != null && (
                <span className="min-w-[5.5rem] max-w-[45%] shrink-0 break-words text-sm font-semibold text-game-fg lg:text-stage-label">
                  <RichText text={labels[i] ?? ""} />
                </span>
              )}
              {renderSelect(i, options, true)}
            </div>
          ))
        )}
      </div>

      {!allFilled && !disabled && (
        <p className="text-center text-sm text-scene-fg-muted lg:text-stage-label">
          {t(`game:${i18nPrefix}.fillAllSlots`, {
            defaultValue: "Please fill all blanks",
          })}
        </p>
      )}

      <div
        data-testid="answer-actions"
        // Negative margins cancel the padding; below sm it also restores the 12px
        // gap to the board that the tighter gap-2 there takes away.
        className="sticky bottom-0 z-10 -mx-4 -mt-2 -mb-1 flex justify-center bg-scene-bg px-4 pt-3 pb-1 empty:hidden sm:pt-2"
      >
        <StageAction>
          <SubmitButton
            onClick={onSubmit}
            disabled={disabled || !allFilled}
            testId={isSolo ? "solo-slot-submit" : "slot-submit"}
          >
            {t("game:submitAnswer", { defaultValue: "Submit" })}
          </SubmitButton>
        </StageAction>
      </div>
    </div>
  )
}

export default SlotDropdownBoard
