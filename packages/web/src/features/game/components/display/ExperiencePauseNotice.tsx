import Button from "@razzoozle/web/components/Button"
import { NoLandscape } from "@razzoozle/web/components/landscapeFit"
import { useCharactersOn } from "@razzoozle/web/features/characters/useCharacters"
import { StageFigure } from "@razzoozle/web/features/game/components/stage/StageFigure"
import { isPauseWitnessed } from "@razzoozle/web/features/game/utils/pauseWitness"
import clsx from "clsx"
import { useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  /** Host only. Displays show the notice without a button. */
  onResume?: () => Promise<unknown>
  /** The notice is the whole screen: in the flow it ends above the landscape and can scroll. */
  inline?: boolean
  /** Keep the running scene mounted beneath the whole pause board. */
  overScene?: boolean
}

/**
 * The pause over a running experience scene, and the paused screen of a classic
 * game (states/Paused.tsx for displays). The scene stays mounted below
 * it, and the host toolbar stays within reach.
 */
export function ExperiencePauseNotice({ onResume, inline = false, overScene = false }: Props) {
  const { t } = useTranslation()
  const figures = useCharactersOn("pause")
  const [witnessed] = useState(isPauseWitnessed)
  const [pending, setPending] = useState(false)

  const resume = async () => {
    if (pending) return
    setPending(true)
    try {
      await onResume?.()
    } finally {
      setPending(false)
    }
  }

  return (
    <section className={clsx(
      "flex flex-1 items-end gap-[1vw] overflow-x-clip px-(--stage-pad) pt-[3vh] pb-[12vh] text-scene-fg",
      overScene ? "absolute inset-0 z-10 bg-scene-bg" : "relative -mx-4 -mt-2 -mb-4",
    )}>
      <NoLandscape />
      <div className="relative z-1 flex min-w-0 flex-1 flex-col items-start gap-[3vh]">
        <div role={inline ? undefined : "status"} className="flex flex-col gap-[1.6vh]">
          <h2 className="text-stage-hero leading-[1.05] wrap-anywhere font-extrabold">{t("game:pause.paused")}</h2>
          {!onResume && (
            <p className="text-[length:max(var(--text-stage-value),1.91vw)] font-semibold md:max-w-[48vw]">
              {t("game:pause.resumeHint")}
            </p>
          )}
        </div>
        {onResume && (
          <Button
            data-testid="resume-game"
            variant="ghost"
            className="min-h-[max(3.5rem,9vh)] rounded-sm bg-(--sonne) no-underline px-[1.2em] text-[length:max(var(--text-stage-value),1.91vw)] text-ink active:bg-(--sonne) active:brightness-95 focus-visible:outline-surface"
            aria-disabled={pending}
            onClick={resume}
          >
            {t("game:pause.resumeGame")}
          </Button>
        )}
      </div>
      {figures !== "off" && (
        <StageFigure data-testid="stage-pause-figure" pose="pause" moves={figures === "full" && witnessed} />
      )}
    </section>
  )
}
