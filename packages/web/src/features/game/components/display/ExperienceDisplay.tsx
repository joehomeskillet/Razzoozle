/**
 * ExperienceDisplay — Content-free Display shell for Experience modes.
 *
 * Renders a static placeholder showing phase and progress counters {answered, total}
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
import type { ExperienceFinaleCallbacks } from "@razzoozle/web/experiences/_core/pixi-host"
import { ExperienceCanvasErrorBoundary } from "@razzoozle/web/experiences/_core/pixi-host/ExperienceCanvasErrorBoundary"
import {
  isChunkFailure,
  reloadForOptionalPart,
} from "@razzoozle/web/utils/chunkRecovery"
import {
  type ComponentType,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react"
import { fireFeedback } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"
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

const STAGES: Partial<Record<string, ComponentType<ExperienceDisplayProps & ExperienceFinaleCallbacks>>> = {
  flowerBattle: FlowerBattleDisplay,
  deepSeaEscape: DeepSeaDisplay,
  pyramidClimb: PyramidDisplay,
}

export interface ExperienceDisplayProps {
  data: ExperienceTransition
}

/**
 * `game_complete` and the results arrive in one envelope. Keep the mounted
 * scene from its first frame of the finale until the results replace it.
 */
const SCENE_FINALE_MS = 2000
/** The results must not depend on a scene that never gets ready. */
const SCENE_FINALE_MAX_WAIT_MS = 10_000

export function ExperienceDisplay({ data }: ExperienceDisplayProps) {
  const { terminalView } = data
  // A screen that opens after the end has no scene to finish.
  const [sceneFinished, setSceneFinished] = useState(Boolean(terminalView))
  const [sceneReady, setSceneReady] = useState(false)
  const [finaleShown, setFinaleShown] = useState(false)
  const [stageMissing, setStageMissing] = useState(false)
  const fanfarePlayed = useRef(Boolean(terminalView))
  const cuePlayed = useRef<number | null>(null)
  const stopCue = useRef<(() => void) | undefined>(undefined)
  const remaining = useRef(SCENE_FINALE_MS)
  const handleFinaleShown = useCallback(() => setFinaleShown(true), [])

  const sceneFinishing =
    (data.mode === "deepSeaEscape" || data.mode === "pyramidClimb" || data.mode === "flowerBattle") &&
    terminalView === "final_results" &&
    !sceneFinished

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
  const hasResults = Boolean(data.resultsProjection)
  useEffect(() => {
    if (!terminalView) fanfarePlayed.current = false
    if (data.mode === "flowerBattle" && showFinalResults && hasResults && !fanfarePlayed.current) {
      fanfarePlayed.current = true
      return playFinaleFanfareSound()
    }
  }, [data.mode, terminalView, showFinalResults, hasResults])

  useEffect(() => {
    if (stageMissing) return reloadForOptionalPart()
  }, [stageMissing])

  // WP-FIN-SHELL: Terminal-view presenter switch. If terminalView is set,
  // we render FinalePresenter which routes to FinalResults or RecapLeaderboard.
  if (
    showFinalResults ||
    terminalView === "recap_leaderboard"
  ) {
    return <FinalePresenter data={data} />
  }

  const phase = data.phase?.replace(/_/g, " ").toLowerCase() || "loading"
  const answered = data.answered ?? 0
  const total = data.total ?? 0
  const progressPct = total > 0 ? Math.round((answered / total) * 100) : 0

  const placeholder = (
    <div className="display-stage flex h-full flex-col items-center justify-center gap-8 p-8 text-center">
      {/* Phase Display */}
      <div className="flex flex-col items-center gap-4">
        <p className="text-[2vh] font-semibold uppercase tracking-widest text-ink-subtle">
          {phase}
        </p>
        <div className="h-1 w-64 rounded-full bg-surface-2">
          <div
            className="h-1 origin-left rounded-full bg-brand-primary motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out"
            style={{ transform: `scaleX(${progressPct / 100})` }}
          />
        </div>
      </div>

      {/* Progress Counter */}
      <div className="flex items-baseline gap-3">
        <span className="text-[10vh] font-extrabold text-ink">{answered}</span>
        <span className="text-[4vh] font-semibold text-ink-subtle"> / {total}</span>
      </div>

      {/* Percentage Display */}
      <p className="text-[3vh] font-medium text-ink-subtle">{progressPct}% complete</p>
    </div>
  )

  const Stage = STAGES[data.mode]
  if (!Stage) return placeholder

  return (
    // The placeholder stands in for a stage that did not load, so a display
    // keeps its connection. Other errors still reach the error page.
    <ExperienceCanvasErrorBoundary
      key={data.mode}
      onError={() => setStageMissing(true)}
      fallback={(error) => {
        if (error && !isChunkFailure(error)) throw error
        return placeholder
      }}
    >
      <Suspense fallback={null}>
        <Stage
          data={data}
          onSceneReady={setSceneReady}
          onFinaleShown={sceneFinishing ? handleFinaleShown : undefined}
        />
      </Suspense>
    </ExperienceCanvasErrorBoundary>
  )
}

export default ExperienceDisplay
