import { motion, useReducedMotion } from "motion/react"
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
}

const SoloFooterControls = ({
  visible = true,
  autoAdvance,
  toggleAutoAdvance,
  nextQuestion,
  currentIndex,
  questions,
}: SoloFooterControlsProps) => {
  const { t } = useTranslation()
  const reduced = useReducedMotion() ?? false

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
              "absolute top-0.5 size-4 rounded-full transition-[left] " +
              (autoAdvance ? "bg-primary-contrast-text left-[18px]" : "bg-white left-0.5")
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
      <motion.div
        className="shrink-0"
        animate={reduced || !visible ? undefined : { scale: [1, 1.05, 1] }}
        transition={
          reduced
            ? undefined
            : { duration: 1.6, repeat: 2, ease: "easeInOut" }
        }
      >
        <Button
          type="button"
          onClick={nextQuestion}
          variant="primary"
          size="md"
        >
          {currentIndex + 1 < questions.length
            ? t("game:solo.next")
            : t("game:solo.finish")}
        </Button>
      </motion.div>
    </div>
  )
}

export default SoloFooterControls
