import { NoLandscape } from "@razzoozle/web/components/landscapeFit"
import Loader from "@razzoozle/web/components/Loader"
import { useCharactersOn } from "@razzoozle/web/features/characters/useCharacters"
import { StageFigure } from "@razzoozle/web/features/game/components/stage/StageFigure"
import clsx from "clsx"
import { useTranslation } from "react-i18next"

/** Shared idle board before a paired or satellite display receives game state. */
export function WaitingFigure({ bleed = true }: { bleed?: boolean }) {
  const { t } = useTranslation()
  const figures = useCharactersOn("lobby", "stage")

  return (
    <section role="status" className={clsx(
      "relative flex min-h-0 flex-1 items-end gap-[1vw] overflow-x-clip px-(--stage-pad) pt-[3vh] pb-[12vh] text-scene-fg",
      bleed ? "-mx-4 -mt-2 -mb-4" : "h-full",
    )}>
      <NoLandscape />
      <h1 className={clsx(
        "relative z-1 min-w-0 flex-1 text-stage-hero leading-[1.05] font-extrabold wrap-anywhere",
        // «den Spielstart …» is 8.4 em wide and stays on one line in what the figure leaves.
        figures !== "off" && "md:text-[length:min(var(--text-stage-hero),(95vw_-_min(76.3vh,49.9vw))/8.4)]",
      )}>
        {t("display:waitingForGame", { defaultValue: "Waiting for the game to start…" })}
      </h1>
      {figures === "off"
        ? <span aria-hidden="true" className="hidden shrink-0 md:block"><Loader className="h-[12vh]" /></span>
        : <StageFigure data-testid="stage-waiting-figure" pose="wait" moves={figures === "full"} />}
    </section>
  )
}
