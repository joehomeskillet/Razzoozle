import { useTranslation } from "react-i18next"
import Button from "@razzoozle/web/components/Button"

// ---------------------------------------------------------------------------
// The last row of a result: auto-advance toggle + next/finish button
// ---------------------------------------------------------------------------

interface SoloFooterControlsProps {
  /** Hidden it still takes its room. */
  visible?: boolean
  autoAdvance: boolean
  toggleAutoAdvance: () => void
  nextQuestion: () => void
  currentIndex: number
  questions: readonly unknown[]
  /** The last step hands in an assignment instead of only showing the result. */
  assignment?: boolean
  /** Practice can stop after any question. This takes the place of the toggle. */
  onEnd?: () => void
}

const QUIET = "min-h-11 min-w-11 text-left underline decoration-2 underline-offset-4"

const SoloFooterControls = ({
  visible = true,
  autoAdvance,
  toggleAutoAdvance,
  nextQuestion,
  currentIndex,
  questions,
  assignment = false,
  onEnd,
}: SoloFooterControlsProps) => {
  const { t } = useTranslation()

  return (
    <div className={`flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2${visible ? "" : " invisible"}`}>
      {onEnd ? (
        <button type="button" className={QUIET} onClick={onEnd}>{t("game:phone.solo.end")}</button>
      ) : (
        <button
          type="button"
          aria-pressed={autoAdvance}
          onClick={toggleAutoAdvance}
          title={t("game:solo.autoNextTitle")}
          className={QUIET}
        >
          {t("game:solo.autoNext")}{" "}
          <span aria-hidden="true">{t(autoAdvance ? "game:controls.autoOn" : "game:controls.autoOff")}</span>
        </button>
      )}
      <Button type="button" onClick={nextQuestion} className="phone-button ml-auto">
        {currentIndex + 1 < questions.length
          ? t("game:solo.next")
          : t(assignment ? "game:solo.finishAssignment" : "game:solo.finish")}
      </Button>
    </div>
  )
}

export default SoloFooterControls
