import { useTranslation } from "react-i18next"
import Button from "@razzoozle/web/components/Button"

// ---------------------------------------------------------------------------
// Result-phase footer controls: auto-advance toggle + next/finish button
// ---------------------------------------------------------------------------

interface SoloFooterControlsProps {
  visible?: boolean
  autoAdvance: boolean
  toggleAutoAdvance: () => void
  nextQuestion: () => void
  currentIndex: number
  questions: readonly unknown[]
  /** The last step hands in an assignment instead of only showing the result. */
  assignment?: boolean
}

const SoloFooterControls = ({
  visible = true,
  autoAdvance,
  toggleAutoAdvance,
  nextQuestion,
  currentIndex,
  questions,
  assignment = false,
}: SoloFooterControlsProps) => {
  const { t } = useTranslation()

  return (
    <div className={`flex items-center justify-between gap-3${visible ? "" : " invisible"}`}>
      <button
        type="button"
        aria-pressed={autoAdvance}
        onClick={toggleAutoAdvance}
        title={t("game:solo.autoNextTitle", {
          defaultValue: "Automatisch zur nächsten Frage",
        })}
        className="flex min-h-11 min-w-11 items-center gap-2 rounded-lg px-2 py-1 text-left text-sm font-semibold text-field-ink transition-colors duration-150 hover:bg-field-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <span
          aria-hidden="true"
          className={
            "relative h-5 w-9 shrink-0 rounded-full transition-colors " +
            (autoAdvance ? "bg-primary" : "bg-surface-5 supports-[color:color-mix(in_oklab,black,white)]:bg-[color:var(--color-field-ink)]/20")
          }
        >
          <span
            className={
              "absolute top-0.5 left-0.5 size-4 rounded-full motion-safe:transition-transform " +
              (autoAdvance ? "translate-x-4 bg-primary-contrast-text" : "translate-x-0 bg-white")
            }
          />
        </span>
        <span>
          {t("game:solo.autoNext")}{" "}
          <span aria-hidden="true">
            {autoAdvance ? t("game:controls.autoOn") : t("game:controls.autoOff")}
          </span>
        </span>
      </button>
      <div className="shrink-0">
        <Button
          type="button"
          onClick={nextQuestion}
          variant="primary"
          size="md"
        >
          {currentIndex + 1 < questions.length
            ? t("game:solo.next")
            : t(assignment ? "game:solo.finishAssignment" : "game:solo.finish")}
        </Button>
      </div>
    </div>
  )
}

export default SoloFooterControls
