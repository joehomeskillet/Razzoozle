import clsx from "clsx"
import { useTranslation } from "react-i18next"
import { seededShuffle } from "@razzoozle/common/utils/seededShuffle"
import { useStickyActions } from "@razzoozle/web/features/game/audience"
import { ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"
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
  const isSolo = testIdPrefix === "solo-"
  const suffix = segments?.[slotOptions.length] ?? ""
  const punctuation = /^\p{P}+$/u.test(suffix.trim())
  const hasPortal = useHasActionRowPortal()
  useStickyActions(!hasPortal)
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

  const optionOrder = (slotIdx: number, count: number) => {
    const indices = Array.from({ length: count }, (_, index) => index)
    return shuffleSeed === undefined ? indices : seededShuffle(indices, `${shuffleSeed}:${slotIdx}`)
  }

  const renderSelect = (slotIdx: number, options: string[], fillRow = false) => (
    <select
      key={`slot-${slotIdx}`}
      value={value[slotIdx] ?? ""}
      disabled={disabled}
      onChange={(e) => {
        const v = e.target.value
        if (v === "") return
        setSlot(slotIdx, Number(v))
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
        fillRow ? "min-w-0 flex-1" : "max-w-full min-w-[10rem]",
        "disabled:cursor-not-allowed disabled:bg-surface-3 disabled:text-ink-muted disabled:opacity-100",
        feedback && (feedback.correct ? "border-state-correct" : "border-state-wrong"),
      )}
      aria-label={
        labels?.[slotIdx] ??
        t(`game:${i18nPrefix}.selectOption`, {
          defaultValue: "Select option",
        })
      }
    >
      <option value="" disabled>
        {t(`game:${i18nPrefix}.selectOption`, {
          defaultValue: "Select option",
        })}
      </option>
      {optionOrder(slotIdx, options.length).map((optIdx) => (
        <option key={optIdx} value={optIdx}>
          {options[optIdx]}
        </option>
      ))}
    </select>
  )

  return (
    <div
      className={clsx(
        "mx-auto flex w-full max-w-4xl flex-col gap-2 px-4 sm:gap-[var(--game-space-3)]",
        hasPortal && "mb-2 sm:mb-4",
      )}
    >
      <div
        className={clsx(ANSWER_TILE_SURFACE, "flex flex-col gap-2 p-2.5 sm:gap-3 sm:p-4")}
        data-testid={isSolo ? "solo-slot-board" : "slot-board"}
      >
        {segments && segments.length > 0 ? (
          <p className="flex flex-wrap items-center gap-x-1 gap-y-2 text-base leading-relaxed text-game-fg md:text-lg lg:text-stage-label">
            {slotOptions.map((options, i) => (
              <span key={i} className="inline-flex max-w-full flex-wrap items-center gap-1">
                <span>{segments[i] ?? ""}</span>
                {punctuation && i === slotOptions.length - 1 ? (
                  <span className="inline-flex max-w-full items-center gap-1">
                    {renderSelect(i, options)}
                    <span>{suffix}</span>
                  </span>
                ) : renderSelect(i, options)}
              </span>
            ))}
            {!punctuation && suffix && <span>{suffix}</span>}
          </p>
        ) : (
          slotOptions.map((options, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-2 sm:gap-3"
            >
              {labels?.[i] != null && (
                <span className="min-w-[5.5rem] max-w-[45%] shrink-0 break-words text-sm font-semibold text-game-fg lg:text-stage-label">
                  {labels[i]}
                </span>
              )}
              {renderSelect(i, options, true)}
            </div>
          ))
        )}
      </div>

      {!allFilled && !disabled && (
        <p className="text-center text-sm text-game-fg/70 lg:text-stage-label">
          {t(`game:${i18nPrefix}.fillAllSlots`, {
            defaultValue: "Please fill all blanks",
          })}
        </p>
      )}

      <div
        data-testid="answer-actions"
        // Negative margins cancel the padding; below sm it also restores the 12px
        // gap to the board that the tighter gap-2 there takes away.
        className="sticky bottom-0 z-10 -mx-4 -mt-2 -mb-1 flex justify-center bg-field-cream px-4 pt-3 pb-1 empty:hidden sm:pt-2"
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
