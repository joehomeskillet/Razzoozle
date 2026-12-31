/**
 * ExperienceDisplay — Content-free Display shell for Experience modes.
 *
 * Renders a static placeholder showing the progress counters {answered, total}
 * only. No question text, answers, media, or animations—pure display info for the
 * beamer/kiosk, divorced from player knowledge.
 *
 * Mounted by three consumers (pages/display/play.tsx, pages/satellite/$gameId.tsx,
 * pages/party/manager/$gameId.tsx) — the mode branch below is the single place
 * that fans out to a mode-specific scene, so all three inherit it for free
 * (WP-939C). mode=flowerBattle renders FlowerBattleDisplay (real garden scene +
 * presenter HUD); mode=deepSea renders DeepSeaDisplay (fish-standings shell,
 * canvas lands in a later wave); mode=pyramid renders PyramidDisplay (climb
 * standings strip + canvas slot, content-frei per pyr-p2-c contract §6); every
 * other mode keeps the original content-free placeholder.
 *
 * WP-FIN-SHELL: Added terminalView switch. If terminalView is present
 * ("final_results" or "recap_leaderboard"), the FinalePresenter renders the
 * appropriate final view instead of the scene. A running scene shows its
 * finale for SCENE_FINALE_MS first. Otherwise, normal mode rendering.
 *
 * Scaffolded via `pnpm g:display ExperienceDisplay` with WP 877.
 */

import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import { ExperienceCanvasErrorBoundary } from "@razzoozle/web/experiences/_core/pixi-host/ExperienceCanvasErrorBoundary"
import type { ExperienceSceneRenderer } from "@razzoozle/web/experiences/_core/pixi-host/experience-pixi.types"
import {
  isChunkFailure,
  reloadWhenReachable,
} from "@razzoozle/web/utils/chunkRecovery"
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import { NoLandscape } from "@razzoozle/web/components/landscapeFit"
import { CharacterArt } from "@razzoozle/web/features/characters/CharacterArt"
import { worldArt, worldRatio } from "@razzoozle/web/features/characters/art/world"
import { resolveCharacters } from "@razzoozle/web/features/characters/useCharacters"
import { fireFeedback } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { playFinaleFanfareSound, preloadFinaleFanfareSound } from "../../utils/finaleFanfareSound"
import { FinalePresenter } from "./FinalePresenter"

const DeepSeaDisplay = lazy(() =>
  import("@razzoozle/web/experiences/deep-sea/DeepSeaDisplay").then((m) => ({
    default: m.DeepSeaDisplay,
  })),
)

const FlowerBattleDisplay = lazy(() =>
  import("@razzoozle/web/experiences/flower-battle/FlowerBattleDisplay").then((m) => ({
    default: m.FlowerBattleDisplay,
  })),
)

const PyramidDisplay = lazy(() =>
  import("@razzoozle/web/experiences/pyramid/PyramidDisplay").then((m) => ({
    default: m.PyramidDisplay,
  })),
)

const STAGES = {
  flowerBattle: FlowerBattleDisplay,
  deepSeaEscape: DeepSeaDisplay,
  pyramidClimb: PyramidDisplay,
}

export interface ExperienceDisplayProps {
  data: ExperienceTransition
  paused?: boolean
}

/**
 * `game_complete` and the results arrive in one envelope. Keep the mounted
 * scene from its first frame of the finale until the results replace it.
 */
const SCENE_FINALE_MS = 2000
/** The results must not depend on a scene that never gets ready. */
const SCENE_FINALE_MAX_WAIT_MS = 10_000

/** SHOW_START and every SHOW_PREPARED map to intro; answered is the zero-based question index there and in question. */
export function showWorldIntroduction(data: ExperienceTransition, sceneReady: boolean): boolean {
  return data.answered === 0 && !data.terminalView &&
    (data.phase === "intro" || (data.phase === "question" && !sceneReady))
}

export function ExperienceDisplay({ data, paused }: ExperienceDisplayProps) {
  const { t } = useTranslation("experience_hud")
  const figures = useThemeStore(({ theme }) => resolveCharacters(theme, "moment", "stage") === "full")
  const { terminalView } = data
  // A screen that opens after the end has no scene to finish.
  const [sceneFinished, setSceneFinished] = useState(Boolean(terminalView))
  const [renderer, setRenderer] = useState<ExperienceSceneRenderer | null>(null)
  const sceneReady = renderer !== null
  const [visibleIntroArt, setVisibleIntroArt] = useState<string | null>(null)
  const measureIntroArt = useCallback((image: HTMLImageElement | null) => {
    if (!image) return
    const update = () => setVisibleIntroArt(
      image.complete && image.naturalWidth > 0 && image.offsetWidth > 0 && image.offsetHeight > 0
        ? image.getAttribute("src")
        : null,
    )
    const observer = new ResizeObserver(update)
    observer.observe(image)
    image.addEventListener("load", update)
    update()
    return () => {
      observer.disconnect()
      image.removeEventListener("load", update)
      setVisibleIntroArt(null)
    }
  }, [])
  const [finaleShown, setFinaleShown] = useState(false)
  const [failedStage, setFailedStage] = useState<ExperienceTransition["mode"]>()
  const fanfarePlayed = useRef(Boolean(terminalView))
  const cuePlayed = useRef<number | null>(null)
  const stopCue = useRef<(() => void) | undefined>(undefined)
  const remaining = useRef(SCENE_FINALE_MS)
  const handleFinaleShown = useCallback(() => setFinaleShown(true), [])
  // The intro brings the title, or a reconnect. A slow machine still loads the scene in the first question.
  const [quizTitle, setQuizTitle] = useState(data.subject)
  if (data.subject && data.subject !== quizTitle) setQuizTitle(data.subject)

  const { mode } = data
  const hasStage = mode === "deepSeaEscape" || mode === "pyramidClimb" || mode === "flowerBattle"
  const sceneFinishing = hasStage && terminalView === "final_results" && !sceneFinished

  // The victory cue can outlast the two-second scene and continue over the results.
  useEffect(() => () => {
    stopCue.current?.()
    stopCue.current = undefined
  }, [terminalView, data.mode, data.revision])

  useEffect(() => {
    if (terminalView !== "final_results") {
      // The standings end the scene early; any earlier phase starts a new game.
      setSceneFinished(terminalView === "recap_leaderboard")
      remaining.current = SCENE_FINALE_MS
      cuePlayed.current = null
      setFinaleShown(false)
      return
    }
    if (!sceneFinishing) return
    if (data.mode === "flowerBattle") preloadFinaleFanfareSound()

    let timer: ReturnType<typeof setTimeout> | undefined
    let started: number | undefined
    let stopped = false
    const pause = () => {
      clearTimeout(timer)
      if (started !== undefined) remaining.current -= performance.now() - started
      started = undefined
    }
    const schedule = () => {
      if (stopped) return
      pause()
      if ((sceneReady || finaleShown) && document.visibilityState === "hidden") {
        stopCue.current?.()
        stopCue.current = undefined
        return
      }
      if (finaleShown) {
        started = performance.now()
        const revision = data.revision ?? 0
        if (cuePlayed.current !== revision) {
          cuePlayed.current = revision
          stopCue.current = fireFeedback(data.mode === "flowerBattle" ? "achievement" : "game-win")
        }
      }
      timer = setTimeout(() => setSceneFinished(true),
        finaleShown ? remaining.current : SCENE_FINALE_MAX_WAIT_MS)
    }
    schedule()
    document.addEventListener("visibilitychange", schedule)
    return () => {
      stopped = true
      pause()
      document.removeEventListener("visibilitychange", schedule)
    }
  }, [terminalView, sceneFinishing, sceneReady, finaleShown, data.mode, data.revision])

  const showFinalResults = terminalView === "final_results" && !sceneFinishing
  const showFinale = showFinalResults || terminalView === "recap_leaderboard"
  const hasResults = Boolean(data.resultsProjection)
  useEffect(() => {
    if (!terminalView) fanfarePlayed.current = false
    if (data.mode === "flowerBattle" && showFinalResults && hasResults && !fanfarePlayed.current) {
      fanfarePlayed.current = true
      return playFinaleFanfareSound()
    }
  }, [data.mode, terminalView, showFinalResults, hasResults])

  useEffect(() => {
    if (!showFinale && failedStage === data.mode) return reloadWhenReachable()
  }, [showFinale, failedStage, data.mode])

  // WP-FIN-SHELL: Terminal-view presenter switch. If terminalView is set,
  // we render FinalePresenter which routes to FinalResults or RecapLeaderboard.
  if (showFinale) {
    return (
      <>
        {/* The overall standings already set their own landscape height. */}
        {data.mode !== "classic" && (showFinalResults || !data.resultsProjection) && <NoLandscape />}
        <FinalePresenter data={data} />
      </>
    )
  }

  const answered = data.answered ?? 0
  const total = data.total ?? 0
  const progressPct = total > 0 ? Math.round((answered / total) * 100) : 0

  const placeholder = (
    <div className="display-stage flex h-full flex-col items-center justify-center gap-8 p-8 text-center text-game-fg">
      <div className="flex flex-col items-center gap-4">
        <p className="text-stage-label font-semibold">{t("roundProgress.label")}</p>
        <div className="h-3 w-64 overflow-hidden border-2 border-hairline bg-surface">
          <div
            className="bg-primary h-full origin-left motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out"
            style={{ transform: `scaleX(${progressPct / 100})` }}
          />
        </div>
      </div>

      {/* Progress Counter */}
      <div className="flex items-baseline gap-3 tabular-nums">
        <span className="text-[10vh] font-extrabold">{answered}</span>
        <span className="text-[4vh] font-semibold"> / {total}</span>
      </div>

      <p className="text-stage-label font-medium tabular-nums">{`${progressPct} ${t("roundProgress.unit")}`}</p>
    </div>
  )

  if (!hasStage) return placeholder
  const Stage = STAGES[mode]
  const introducing = showWorldIntroduction(data, sceneReady)
  const introArt = figures && introducing ? worldArt[mode] : undefined
  const keepIntroduction = renderer === "webgl" && introArt === visibleIntroArt
  const titleBoard = quizTitle && (!sceneReady || keepIntroduction)

  return (
    <>
      <NoLandscape />
      {/* The placeholder stands in for a stage that did not load, so a display
          keeps its connection. Other errors still reach the error page. */}
      <ExperienceCanvasErrorBoundary
        key={data.mode}
        onError={() => setFailedStage(data.mode)}
        fallback={(error) => {
          if (error && !isChunkFailure(error)) throw error
          return placeholder
        }}
      >
        <div className="absolute inset-0 isolate" aria-hidden={titleBoard || paused ? true : undefined}>
          <Suspense fallback={null}>
            <Stage
              data={data}
              onSceneReady={setRenderer}
              onFinaleShown={sceneFinishing ? handleFinaleShown : undefined}
            />
          </Suspense>
        </div>
        {titleBoard && (
          <section aria-hidden={paused || undefined} className="absolute inset-0 grid min-h-0 items-end overflow-y-auto bg-stage-night text-surface">
            <div className="z-1 min-w-0 px-(--stage-pad) pt-[3vh] pb-[8vh] lg:max-w-[53vw] lg:pb-[12vh]">
              <h2 className="text-stage-hero leading-[1.05] font-extrabold wrap-anywhere hyphens-auto">{quizTitle}</h2>
              {mode === "pyramidClimb" && introducing && (
                <p className="mt-[1.6vh] text-stage-label leading-tight font-medium">
                  {t("game:finalResults.pyramidRanking")}
                </p>
              )}
            </div>
            {introArt && (
              <CharacterArt
                key={introArt}
                ref={measureIntroArt}
                src={introArt}
                ratio={worldRatio}
                className="row-start-1 mx-auto max-h-[45vh] w-auto max-w-full self-start object-contain lg:absolute lg:right-0 lg:bottom-0 lg:mx-0 lg:w-[49vw] lg:max-h-[75vh] lg:object-right-bottom"
              />
            )}
          </section>
        )}
      </ExperienceCanvasErrorBoundary>
    </>
  )
}

export default ExperienceDisplay
