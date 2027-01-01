import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import type { ManagerRecap } from "@razzoozle/common/types/game"
import type { RecapProgress } from "@razzoozle/common/types/game/socket"
import type { ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import type { CssTokenName } from "@razzoozle/common/theme-tokens"
import Avatar from "@razzoozle/web/components/Avatar"
import Button from "@razzoozle/web/components/Button"
import { FigureScene } from "@razzoozle/web/components/FigureScene"
import { useLandscapeFit } from "@razzoozle/web/components/landscapeFit"
import { useCharactersOn } from "@razzoozle/web/features/characters/useCharacters"
import { resolveThemeTokenColor } from "@razzoozle/web/experiences/_core/color/resolveThemeColor"
import { pixiContrastRatio } from "@razzoozle/web/experiences/_core/color/contrast"
import { dispatchCelebration } from "@razzoozle/web/experiences/shared/celebration/ConfettiAdapter"
import { hapticWin } from "@razzoozle/web/features/game/utils/haptics"
import {
  PODIUM_SLOTS,
  usePodiumSoundPreload,
  useSoundUrl,
} from "@razzoozle/web/features/game/utils/sfx"
import { useSfx } from "@razzoozle/web/features/game/utils/useSfx"
import { useExperienceTimeline } from "@razzoozle/web/features/experience/timeline/useExperienceTimeline"
import { EASE, useReveal } from "@razzoozle/web/features/game/animation/presets"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import { useStageBoard } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import AchievementMedal from "@razzoozle/web/features/game/components/AchievementMedal"
import { FinalStandings, standingsLandscape } from "@razzoozle/web/features/game/components/display/FinalStandings"
import RecapSequence from "@razzoozle/web/features/game/components/RecapSequence"
import TeamLeaderboard from "@razzoozle/web/features/game/components/TeamLeaderboard"
import TrophySticker from "@razzoozle/web/features/game/components/TrophySticker"
import { useWholeRankingRows } from "@razzoozle/web/features/game/hooks/useWholeRankingRows"
import { useMedia } from "@razzoozle/web/features/game/hooks/useMedia"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { ACHIEVEMENT_META } from "@razzoozle/web/features/game/utils/achievements"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import { competitionRanks } from "@razzoozle/web/features/game/utils/rank"
import { gameValueFormat } from "@razzoozle/web/features/game/utils/score"
import useStickerExport from "@razzoozle/web/features/game/utils/useStickerExport"
import { isMotionReduced } from "@razzoozle/web/features/theme/preferences"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import clsx from "clsx"
import { Sticker } from "lucide-react"
import { motion } from "motion/react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

/**
 * Game-win celebration condition — kept as a named export so the SSR
 * regression suite (Podium.test.tsx) can assert it directly: `apparition`
 * never advances past its initial state under renderToStaticMarkup (the
 * effect below never runs during SSR), so the trigger can't be exercised via
 * a component render.
 */
export function shouldFireGameWinCelebration(
  apparition: number,
  reduced: boolean,
): boolean {
  return apparition >= 4 && !reduced
}

interface Props {
  data: ManagerStatusDataMap["FINISHED"]
  /** Host only: beamer and satellite are pure displays without controls. */
  stickers?: boolean
  /** Card of the awards on the host's device, null before its first report. */
  recapProgress?: RecapProgress | null
  /** Host only: reports the card to the displays. */
  onRecapProgress?: (_progress: RecapProgress) => void
}

/** ManagerRecap is discriminated from PlayerRecap by the `superlatives` array. */
function isManagerRecap(
  recap: ManagerStatusDataMap["FINISHED"]["recap"],
): recap is ManagerRecap {
  return (
    !!recap &&
    "superlatives" in recap &&
    Array.isArray((recap as ManagerRecap).superlatives)
  )
}

// Podium reveal cadence — same 4x2000ms cadence the old setInterval counter
// used (Three → Second → SnearRoll → First, one step per PODIUM_REVEAL_STEP_MS).
const PODIUM_REVEAL_STEP_MS = 2000
const PODIUM_REVEAL_STEPS = 4

/**
 * Maps elapsed phase time into the podium's 4 discrete reveal steps. Pure and
 * exported for the logic-test suite (Podium.test.tsx) — no timers involved.
 * Clamped to [0, PODIUM_REVEAL_STEPS] and NaN/negative-safe (a defensive
 * guard for clock-skew edge cases at phase start).
 */
export function deriveApparitionFromElapsed(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs)) return 0
  return Math.max(
    0,
    Math.min(
      PODIUM_REVEAL_STEPS,
      Math.floor(elapsedMs / PODIUM_REVEAL_STEP_MS),
    ),
  )
}

const usePodiumAnimation = (
  topLength: number,
  enabled: boolean,
  reduced: boolean,
  showStandings: boolean,
) => {
  const clockOffsetMs = useLowLatencyStore((s) => s.offsetMs)

  const [phaseStartedAt, setPhaseStartedAt] = useState<string | null>(null)
  useEffect(() => {
    if (enabled && phaseStartedAt === null) {
      setPhaseStartedAt(new Date(monoNow() + clockOffsetMs).toISOString())
    }
  }, [enabled, phaseStartedAt, clockOffsetMs])

  // Fewer than 3 players: no timed reveal at all (matches the pre-Kit-Timeline
  // behaviour, which jumped straight to the final step). Reduced motion shows
  // the finished podium at once instead of staging it over 8 seconds.
  const skipToEnd = reduced || topLength < 3

  const timelineInput = useMemo(
    () =>
      enabled && !skipToEnd && phaseStartedAt
        ? {
            revision: 0,
            phaseStartedAt,
            phaseDurationMs: PODIUM_REVEAL_STEPS * PODIUM_REVEAL_STEP_MS,
          }
        : null,
    [enabled, skipToEnd, phaseStartedAt],
  )
  const timeline = useExperienceTimeline(timelineInput)

  const apparition = !enabled
    ? 0
    : skipToEnd
      ? PODIUM_REVEAL_STEPS
      : deriveApparitionFromElapsed(timeline?.elapsedMs ?? 0)

  // Sound, haptics and confetti of a step. Each plays once and only while the
  // podium is in view: the overall ranking covers it, cancels what still runs
  // and does not bring it back. The confetti is a one-shot burst of the shared
  // celebration adapter ("game-win", issue 918).
  const lastCue = useRef(0)
  usePodiumSoundPreload()
  const play = useSfx(useSoundUrl(PODIUM_SLOTS[apparition - 1] ?? "podiumThree"), 0.1)
  useEffect(() => {
    if (apparition <= lastCue.current) return
    let cancelled = false
    let stop: (() => void) | undefined
    const confetti = new AbortController()
    queueMicrotask(() => {
      if (cancelled) return
      lastCue.current = apparition
      if (document.hidden || showStandings) return
      if (apparition === PODIUM_REVEAL_STEPS) hapticWin()
      if (shouldFireGameWinCelebration(apparition, reduced)) {
        void dispatchCelebration(
          { id: "podium-game-win", kind: "game-win", signal: confetti.signal },
          reduced,
        )
      }
      stop = play()
    })
    return () => {
      cancelled = true
      confetti.abort()
      stop?.()
    }
  }, [apparition, showStandings, play, reduced])
  return apparition
}

const Medal = ({ rank, stage, compact }: { rank: number; stage: boolean; compact: boolean }) => (
  <p
    data-testid="podium-medal"
    data-rank={rank}
    data-compact={compact || undefined}
    className={clsx("font-extrabold tabular-nums", stage
      ? "stage-podium-rank leading-none"
      : "flex size-20 items-center justify-center text-5xl md:size-26 md:text-6xl lg:size-[clamp(4.5rem,11vh,12rem)] lg:text-[clamp(2.5rem,6.5vh,7rem)]")}
  >
    {rank}
  </p>
)

// ─── Achievement medal row (per podium block) ─────────────────────────────────
// Carousel of player's achievements. When autoMode is on and player has >3 badges,
// cycles through all achievements every 3 seconds. Otherwise, and under reduced
// motion, shows first 3 static.
// Skips ids absent from the static meta catalog.

const PodiumMedals = ({
  achievements,
  autoMode = false,
  isRevealed = false,
  stage = false,
}: {
  achievements?: string[]
  autoMode?: boolean
  isRevealed?: boolean
  stage?: boolean
}) => {
  const [carouselIndex, setCarouselIndex] = useState(0)
  const { reduced } = useReveal()

  const shown = useMemo(
    () =>
      (achievements ?? [])
        .map((id) => ({ id, meta: ACHIEVEMENT_META[id] }))
        .filter(
          (x): x is { id: string; meta: (typeof ACHIEVEMENT_META)[string] } =>
            Boolean(x.meta),
        ),
    [achievements],
  )

  // Set up carousel auto-advance when autoMode is on and podium is revealed
  useEffect(() => {
    if (!autoMode || shown.length <= 3 || !isRevealed) {
      return
    }

    const media = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")
    let interval: ReturnType<typeof setInterval> | undefined
    const sync = () => {
      clearInterval(interval)
      if (document.hidden || isMotionReduced()) return
      interval = setInterval(() => {
        setCarouselIndex((prev) => (prev + 1) % shown.length)
      }, 3000)
    }
    sync()
    document.addEventListener("visibilitychange", sync)
    media?.addEventListener?.("change", sync)
    return () => {
      clearInterval(interval)
      document.removeEventListener("visibilitychange", sync)
      media?.removeEventListener?.("change", sync)
    }
  }, [autoMode, shown.length, isRevealed])

  // Reset carousel when auto mode turns off
  useEffect(() => {
    if (!autoMode) {
      setCarouselIndex(0)
    }
  }, [autoMode, shown.length])

  // Determine which achievements to show (carousel or static)
  if (shown.length === 0) return null
  const displayed =
    autoMode && !reduced && shown.length > 3
      ? [
          shown[carouselIndex % shown.length],
          shown[(carouselIndex + 1) % shown.length],
          shown[(carouselIndex + 2) % shown.length],
        ]
      : shown.slice(0, 3)

  return (
    <div className={clsx("flex items-center justify-center gap-2", stage && "stage-podium-trophies")}>
      {displayed.map(({ id, meta }) => (
        <AchievementMedal key={id} id={id} tier={meta.tier} size="sm" className={stage ? "stage-trophy-tile" : undefined} />
      ))}
    </div>
  )
}

// ─── Sticker share button (per podium block) ──────────────────────────────────
// Renders a hidden TrophySticker for the player offscreen and exports it via the
// two-tap pattern (generate on tap 1 while the node is mounted, share on tap 2)
// so Safari's user-gesture requirement survives the slow capture.

interface StickerButtonProps {
  rank: 1 | 2 | 3
  name: string
  points: number
  subject: string
  achievements?: string[]
}

const PodiumStickerButton = ({
  rank,
  name,
  points,
  subject,
  achievements,
}: StickerButtonProps) => {
  const { t } = useTranslation()
  const colorSecondary = useThemeStore((s) => s.theme.colorSecondary)
  const { generateSticker, shareGenerated, hasGenerated, isExporting } =
    useStickerExport()
  const [nodeId] = useState(
    () => `trophy-sticker-host-${rank}-${Math.random().toString(36).slice(2)}`,
  )

  const handleClick = async () => {
    const options = {
      backgroundColor: colorSecondary || DEFAULT_THEME.colorSecondary,
      fileName: `razzoozle-trophy-${rank}`,
    }
    try {
      if (!hasGenerated) {
        // Tap 1 — rasterize while the node is mounted/visible offscreen.
        const node = document.getElementById(nodeId)
        if (!node) return
        await generateSticker(node, options)
        return
      }
      // Tap 2 — share the cached blob inside a fresh user gesture.
      const outcome = await shareGenerated(options)
      const msg =
        outcome === "shared"
          ? t("game:recap.sticker.shared")
          : outcome === "copied"
            ? t("game:recap.sticker.copied", {
                defaultValue: "In die Zwischenablage kopiert",
              })
            : t("game:recap.sticker.downloaded", {
                defaultValue: "Heruntergeladen",
              })
      toast.success(msg)
    } catch (err) {
      // A user-cancelled share is not a failure — do not toast.
      if (err instanceof Error && err.name === "AbortError") return
      toast.error(
        t("game:recap.sticker.error", {
          defaultValue: "Sticker konnte nicht erstellt werden",
        }),
      )
    }
  }

  const label = isExporting
    ? t("game:recap.sticker.creating", {
        defaultValue: "Sticker wird erstellt …",
      })
    : hasGenerated
      ? t("game:recap.sticker.share")
      : t("game:recap.sticker.create")

  return (
    <>
      {/* Hidden capture subtree — mounted offscreen at fixed logical px. */}
      <div
        id={nodeId}
        style={{
          position: "fixed",
          left: -99999,
          top: 0,
          pointerEvents: "none",
        }}
        aria-hidden
      >
        <TrophySticker
          rank={rank}
          name={name}
          points={points}
          subject={subject}
          achievements={achievements}
        />
      </div>

      <Button type="button" variant="stage" size="sm" onClick={handleClick} disabled={isExporting}>
        <Sticker aria-hidden strokeLinecap="square" strokeLinejoin="miter" strokeWidth={3} />
        <span className="sr-only sm:not-sr-only">{label}</span>
      </Button>
    </>
  )
}

// The three steps share one look; only their height and medal differ.
const PEDESTAL =
  "flex w-full flex-1 flex-col items-center gap-1 rounded-t-theme bg-brand-accent py-2 text-center"
// On a phone every name keeps the room of two lines, so that a long one does not move its step.
// It may come 2px closer to its neighbours than the steps do.
const PEDESTAL_NAME =
  "flex min-h-12 max-w-[calc(100%+0.25rem)] items-end justify-center text-center text-base font-bold text-balance sm:min-h-0 sm:text-2xl lg:text-stage-value lg:leading-tight"
const NAME_FIELD = "line-clamp-2 rounded-sm bg-surface px-[0.3em] wrap-normal text-field-ink"

// A name on a small screen never breaks inside a word: it gets smaller, then it breaks between
// two words, at last it ends in an ellipsis.
const fitName = (field: HTMLElement | null) => {
  if (!field || typeof ResizeObserver === "undefined") return
  const { style } = field
  let active = true
  const fits = () => field.scrollWidth <= field.clientWidth && field.scrollHeight <= field.clientHeight + 1
  const fit = () => {
    if (!active) return
    field.removeAttribute("style")
    const full = parseFloat(getComputedStyle(field).fontSize)
    for (const [whiteSpace, least] of [["nowrap", 0.875], ["normal", 0.75]] as const) {
      style.whiteSpace = whiteSpace
      for (let share = 1; share >= least; share -= 1 / 32) {
        style.fontSize = `${full * share}px`
        if (fits()) return
      }
    }
    // Only now: the widths are rounded, and an ellipsis comes for a fraction of a pixel.
    // The box of line-clamp has none at the side.
    Object.assign(style, { whiteSpace: "nowrap", display: "block", textOverflow: "ellipsis" })
  }
  fit()
  const observer = new ResizeObserver(fit)
  observer.observe(field.closest("section")!)
  void document.fonts.ready.then(fit)
  return () => {
    active = false
    observer.disconnect()
    field.removeAttribute("style")
  }
}

const PEDESTAL_LABEL = "text-sm font-semibold lg:text-stage-label lg:leading-tight"
const PEDESTAL_POINTS =
  "text-xl font-bold tabular-nums sm:text-3xl md:text-4xl lg:text-[clamp(2rem,5vh,6rem)] lg:leading-tight"

// ─── Text on the accent blocks ───────────────────────────────────────────────
// Read the same tokens as the CSS so this fallback stays local to the podium.
const useAccentTextClass = () => {
  useThemeStore((s) => s.theme)
  const read = (token: CssTokenName) => {
    try {
      return resolveThemeTokenColor(token)
    } catch {
      return null
    }
  }
  const accent = read("--color-accent")
  if (accent === null) return "text-accent-contrast-text"

  const contrast = (token: CssTokenName) => {
    const color = read(token)
    return color === null ? 0 : pixiContrastRatio(color, accent)
  }
  if (contrast("--accent-contrast-text") >= 4.5) return "text-accent-contrast-text"
  return contrast("--color-podium-light") >= contrast("--color-podium-dark")
    ? "text-podium-light"
    : "text-podium-dark"
}

// ─── Single Winner Layout ────────────────────────────────────────────────────
// Compact, centered layout for a single player winner.
interface SingleWinnerProps {
  player: ManagerStatusDataMap["FINISHED"]["top"][0]
  subject: string
  autoMode: boolean
  apparition: number
  accentText: string
  showSticker: boolean
  stage: boolean
  reveal: ReturnType<typeof useReveal>
}

const SingleWinner = ({
  player: p,
  subject,
  autoMode,
  apparition,
  accentText,
  showSticker,
  stage,
  reveal,
}: SingleWinnerProps) => {
  const { t, i18n } = useTranslation()
  const format = gameValueFormat(i18n?.language)

  return (
    <motion.div
      variants={reveal.item(96)}
      initial="hidden"
      animate={apparition >= 3 ? "visible" : "hidden"}
      transition={reveal.spring}
      className={clsx("flex max-w-full flex-1 flex-col items-center justify-center lg:gap-[1.6vh]", stage ? "gap-2" : "gap-6")}
    >
      <Avatar src={p.avatar} name={p.username} size={128} className={stage ? "mx-auto size-[16vh]!" : "mx-auto lg:size-[16vh]!"} />

      <div className="max-w-full text-center">
        <p className={clsx("mb-2 font-semibold", stage ? "text-stage-ranking text-surface" : "text-lg text-game-fg lg:text-stage-value lg:leading-tight")}>
          {t("game:podium.firstPlace")}
        </p>
        <p className="flex justify-center text-3xl font-bold wrap-anywhere md:text-4xl lg:text-stage-title">
          <span key={p.username} ref={stage ? undefined : fitName} className={stage ? "line-clamp-2 text-surface" : NAME_FIELD}>{p.username}</span>
        </p>
      </div>

      <div
        className={clsx(
          "flex flex-col items-center gap-2 bg-brand-accent px-6 py-4 text-center lg:gap-0 lg:py-2",
          !stage && "rounded-theme",
          accentText,
        )}
      >
        {stage && <Medal rank={1} stage compact />}
        <p className={stage ? "text-stage-ranking leading-tight font-semibold" : PEDESTAL_LABEL}>
          {t("game:podium.points")}
        </p>
        <p className="text-5xl font-bold tabular-nums lg:text-stage-title">
          {format(p.points)}
        </p>
      </div>

      <PodiumMedals
        achievements={p.achievements}
        autoMode={autoMode}
        isRevealed={apparition >= 3}
        stage={stage}
      />

      {showSticker && (
        <PodiumStickerButton
          rank={1}
          name={p.username}
          points={p.points}
          subject={subject}
          achievements={p.achievements}
        />
      )}
    </motion.div>
  )
}

const Podium = ({
  data: { subject, top: allPlayers, teamStandings, recap, autoMode, endScreen },
  stickers = false,
  recapProgress = null,
  onRecapProgress,
}: Props) => {
  // W1-M3b: "top3" mode caps the podium at the top 3 players. "full" and
  // "private" are unchanged here — the manager always sees the full result
  // (private only hides the public ranking on the PLAYER's screen).
  const top = endScreen === "top3" ? allPlayers.slice(0, 3) : allPlayers

  // Manager view: play the superlative recap BEFORE the podium when present.
  const managerRecap = isManagerRecap(recap) ? recap : null
  const hasRecap = !!managerRecap && managerRecap.superlatives.length > 0
  // Opened after the awards: straight to the podium.
  const [recapDone, setRecapDone] = useState(
    () => (recapProgress?.step ?? 0) > (managerRecap?.superlatives.length ?? 0),
  )
  const finishRecap = useCallback(() => setRecapDone(true), [])

  const reveal = useReveal()

  // Reduced motion skips the timed recap: the podium must be visible at once.
  const recapPending = hasRecap && !recapDone && !reveal.reduced

  // Host toggle Podium <-> Gesamtrangliste. Handled here rather than in the
  // routes so the podium stays mounted and does not replay on the way back.
  const showStandings = useManagerStore(
    (s) => s.terminalView === "recap_leaderboard",
  )
  const apparition = usePodiumAnimation(
    top.length,
    !recapPending,
    reveal.reduced,
    showStandings,
  )
  const showSticker = stickers && apparition >= 4
  const [revisited, setRevisited] = useState(false)
  useEffect(() => {
    if (showStandings) setRevisited(true)
  }, [showStandings])

  const ranks = competitionRanks(top)
  // From lg the steps stay apart even where the landscape leaves them little height.
  const podiumHeights = {
    1: "h-full sm:h-11/12 lg:h-[96%]",
    2: "h-11/12 sm:h-3/4 lg:h-5/6",
    3: "h-5/6 sm:h-2/3",
  } as const
  const secondRank = ranks[1] as 1 | 2
  const thirdRank = ranks[2] as 1 | 2 | 3

  const { t, i18n } = useTranslation()
  const format = gameValueFormat(i18n?.language)
  const accentText = useAccentTextClass()

  const topThree = top.slice(0, 3)
  const rankingList = useMemo(
    () => endScreen === "full" ? allPlayers.slice(3) : [],
    [allPlayers, endScreen],
  )
  const audience = useGameAudience()
  const isDisplay = audience === "display"
  const stage = useStageBoard() && !recapPending
  // The full-bleed steps leave only their own bottom padding for the rise.
  const rise = stage ? 16 : 96
  const compactRanks = useMedia("(max-height: 44rem)") || stickers
  const figuresFit = useMedia("(min-width: 80rem) and (min-aspect-ratio: 8/5)")
  const figures = useCharactersOn("moment", "stage") === "full" && figuresFit && topThree.length === 3
  const teams = !!teamStandings?.length && <TeamLeaderboard standings={teamStandings} stage={stage} winnerCrest={stage} />
  const { viewport, list, hint, onScroll, visibleRows, remaining } = useWholeRankingRows(rankingList, true)
  const showRankingList = rankingList.length > 0
  const split = stage && (!!teams || showRankingList)
  // The teams leave no room for both the landscape and the people below them.
  const crowded = !!teams && (showRankingList || top.length === 1)
  useLandscapeFit(showStandings ? standingsLandscape(top.length) : stage || crowded ? "none" : "full")
  const nameField = stage ? "stage-podium-name relative line-clamp-2 text-surface" : NAME_FIELD
  const name = stage
    ? "stage-podium-name-slot flex w-full items-end justify-center px-2 text-center text-stage-ranking font-bold wrap-anywhere"
    : PEDESTAL_NAME
  const pedestal = stage
    ? "stage-podium-pedestal w-full flex-1 bg-brand-accent text-center"
    : PEDESTAL
  const step = clsx("flex min-h-min w-full min-w-0 flex-col items-center", stage ? "stage-podium-step" : "gap-2 px-1 sm:gap-3 lg:gap-2")
  const label = stage ? "text-stage-ranking leading-tight font-semibold" : PEDESTAL_LABEL
  const score = clsx("flex flex-col items-center", stage && "stage-podium-score")
  const peekingFigures = stage && figures && apparition >= 4 && (
    <div data-testid="podium-figures" className="stage-podium-figures pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden">
      <FigureScene figures="podium" />
    </div>
  )
  const showSpotlight =
    !showStandings && apparition === 3 && top.length >= 3 && !reveal.reduced && !revisited
  const spotlight = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const podium = grid.current
    if (!stage || showStandings || !podium) return
    const names = podium.querySelectorAll<HTMLElement>(".stage-podium-name")
    let active = true
    const fitNames = () => {
      if (!active) return
      for (const field of names) {
        field.style.removeProperty("font-size")
        const fits = () => field.scrollHeight <= field.clientHeight + 1
        if (fits()) continue
        let min = parseFloat(getComputedStyle(field.parentElement!).fontSize)
        let max = parseFloat(getComputedStyle(field).fontSize)
        // Fit within the reserved two lines at label size before falling back to ellipsis.
        while (max - min >= 0.5) {
          const size = (min + max) / 2
          field.style.fontSize = `${size}px`
          if (fits()) min = size
          else max = size
        }
        field.style.fontSize = `${min}px`
      }
    }
    fitNames()
    const observer = new ResizeObserver(fitNames)
    observer.observe(podium)
    void document.fonts.ready.then(fitNames)
    return () => {
      active = false
      observer.disconnect()
      // A phone that is turned upright writes the same names smaller.
      for (const field of names) field.style.removeProperty("font-size")
    }
  }, [stage, showStandings, allPlayers, endScreen, figures])
  useLayoutEffect(() => {
    const frame = spotlight.current
    const podium = grid.current
    if (stage || !frame || !podium) return
    const align = () => {
      const stage = frame.getBoundingClientRect()
      const columns = podium.getBoundingClientRect()
      const offset = columns.left + columns.width / 2 - (stage.left + stage.width / 2)
      frame.style.setProperty("--spotlight-x", `${offset}px`)
    }
    align()
    window.addEventListener("resize", align)
    return () => window.removeEventListener("resize", align)
  }, [showSpotlight, stage, showRankingList])

  return (
    <>
      {/* Positioned box: keeps the recap's inset-0 click layer inside the content
          area, so it never covers the host toolbar (Gesamtrangliste, Beenden). */}
      <div
        hidden={showStandings}
        className={showStandings ? "hidden" : clsx("relative flex min-h-0 flex-1 flex-col overflow-y-auto",
          stage ? "-mx-4 -mt-2 -mb-4 bg-stage-night text-surface" : "w-full")}
      >
        {showSpotlight && (
          <div
            ref={spotlight}
            className={clsx("pointer-events-none absolute inset-0 overflow-hidden", split && "stage-podium-spotlight")}
          >
            <div className="spotlight"></div>
          </div>
        )}
        {/* Superlative recap reveal — overlays the podium until it completes. */}
        {/* #76: terminal recap always auto-plays to the podium, independent of the */}
        {/* in-game manual/auto pacing toggle (same as RoundRecap). */}
        {recapPending && (
          <RecapSequence
            superlatives={managerRecap.superlatives.map((award) =>
              award.winnerAvatar || award.key === "hardest_question" ? award : {
                ...award,
                winnerAvatar: allPlayers.find((p) => p.username === award.winnerName)?.avatar,
              },
            )}
            autoMode={!showStandings}
            controls={!showStandings && !isDisplay}
            hidden={showStandings}
            progress={recapProgress}
            onProgress={onRecapProgress}
            onComplete={finishRecap}
          />
        )}

        <section
          data-testid="podium"
          className={clsx(
            "relative mx-auto w-full flex-1",
            stage ? "min-h-0" : clsx("max-w-7xl xl:max-w-[94vw]", isDisplay ? "min-h-0" : "lg:min-h-0"),
            recapPending ? "hidden" : split ? "stage-podium-layout" : "flex flex-col items-center justify-between",
          )}
        >
          {/* Unhiding restarts CSS animations: drop the entrance after a visit.
              Behind the recap it would run unseen. */}
          <h2
            className={clsx(
              "max-w-full shrink-0 font-bold wrap-anywhere hyphens-auto text-balance",
              stage ? clsx("w-full px-(--stage-pad) py-2 leading-tight text-surface",
                split && subject.length > 48 ? "text-stage-rank-value" : "text-stage-title",
              ) : "text-center text-xl text-game-fg max-lg:leading-tight sm:text-3xl md:text-4xl lg:text-stage-title",
              !isDisplay && "max-sm:mb-2",
              !revisited && !recapPending && "anim-show",
            )}
          >
            {subject}
          </h2>

          {top.length === 1 && teams && (split
            ? <div className="stage-podium-side stage-ranking-divider flex min-h-0 flex-col bg-surface">{teams}</div>
            : teams)}

          {top.length === 1 ? (
            // Single winner layout
            <SingleWinner
              player={top[0]}
              subject={subject}
              autoMode={autoMode ?? false}
              apparition={apparition}
              accentText={accentText}
              showSticker={showSticker}
              stage={stage}
              reveal={reveal}
            />
          ) : (
            // Traditional podium layout for 2+ players. On the big screen the
            // ranking sits beside the podium: stacked below, it squeezed the
            // blocks until medals and points were clipped. Nobody scrolls a
            // projector, so there it stands beside the podium on small ones too.
            <div className={split ? "contents" : clsx("flex w-full flex-1", stage ? "min-h-0 items-stretch" : isDisplay
              ? "min-h-0 flex-col items-stretch justify-center sm:flex-row lg:gap-8"
              : "flex-col items-center lg:min-h-0 lg:flex-row lg:items-stretch lg:justify-center lg:gap-8")}>
              <div
                ref={grid}
                style={{
                  gridTemplateColumns: `repeat(${topThree.length}, minmax(0, 1fr))`,
                }}
                className={clsx("relative grid w-full flex-1 items-end justify-center justify-self-end",
                  stage ? clsx("min-w-0 px-4", figures && "px-podium-figures!") : clsx("max-w-200 xl:max-w-5xl", isDisplay ? "min-h-80" : "min-h-100 sm:min-h-112"))}
              >
                {peekingFigures}
                {topThree[1] && (
                  <motion.div
                    variants={reveal.item(rise)}
                    initial="hidden"
                    animate={apparition >= 2 ? "visible" : "hidden"}
                    transition={reveal.spring}
                    data-place={stage ? secondRank : undefined}
                    className={clsx("z-20", step, podiumHeights[secondRank])}
                  >
                    <Avatar
                      src={topThree[1].avatar}
                      name={topThree[1].username}
                      size={56}
                      className={stage ? "stage-podium-avatar mx-auto" : "mx-auto lg:size-[7.3vh]!"}
                    />
                    <p className={name}>
                      <span
                        key={topThree[1].username}
                        ref={stage ? undefined : fitName}
                        className={clsx(nameField, {
                          "anim-balanced": apparition >= 4 && !revisited,
                        })}
                      >
                        {topThree[1].username}
                      </span>
                    </p>
                    <div className={clsx(pedestal, accentText)}>
                      <motion.div
                        variants={reveal.pop()}
                        initial="hidden"
                        animate={apparition >= 2 ? "visible" : "hidden"}
                        transition={reveal.snap}
                      >
                        <Medal rank={secondRank} stage={stage} compact={compactRanks} />
                      </motion.div>
                      <div className={score}>
                        <p className={clsx(label, accentText)}>
                          {t("game:podium.points")}
                        </p>
                        <p
                          className={clsx(
                            PEDESTAL_POINTS,
                            accentText,
                          )}
                        >
                          {format(topThree[1].points)}
                        </p>
                      </div>
                      <PodiumMedals
                        achievements={topThree[1].achievements}
                        autoMode={autoMode}
                        isRevealed={apparition >= 2}
                        stage={stage}
                      />
                      {showSticker && (
                        <PodiumStickerButton
                          rank={secondRank}
                          name={topThree[1].username}
                          points={topThree[1].points}
                          subject={subject}
                          achievements={topThree[1].achievements}
                        />
                      )}
                    </div>
                  </motion.div>
                )}

                <motion.div
                  variants={reveal.item(rise)}
                  initial="hidden"
                  animate={apparition >= 3 ? "visible" : "hidden"}
                  transition={reveal.spring}
                  data-place={stage ? 1 : undefined}
                  className={clsx(
                    "z-30", step,
                    podiumHeights[1],
                    {
                      "md:min-w-64": topThree.length < 2,
                    },
                  )}
                >
                  <Avatar
                    src={topThree[0].avatar}
                    name={topThree[0].username}
                    size={72}
                    className={stage ? "stage-podium-avatar mx-auto" : "mx-auto lg:size-[9.4vh]!"}
                  />
                  {/* The climax: same step as fanfare, haptics and confetti. */}
                  <motion.p
                    data-testid="podium-winner-name"
                    className={name}
                    initial={{ opacity: 0 }}
                    animate={
                      apparition < 4
                        ? { opacity: 0 }
                        : reveal.reduced
                          ? { opacity: 1 }
                          // More, and a name in two lines grows over its neighbour's.
                          : { opacity: 1, scale: [0.8, 1.05, 1] }
                    }
                    transition={
                      reveal.reduced
                        ? reveal.spring
                        : {
                            duration: 0.5,
                            ease: EASE.out,
                            scale: {
                              duration: 0.5,
                              times: [0, 0.6, 1],
                              ease: EASE.out,
                            },
                          }
                    }
                  >
                    {/* Own box: a CSS animation would replace the scale above. */}
                    <span
                      key={topThree[0].username}
                      ref={stage ? undefined : fitName}
                      className={clsx(nameField, {
                        "anim-balanced": apparition >= 4 && !revisited,
                      })}
                    >
                      {topThree[0].username}
                    </span>
                  </motion.p>
                  <div className={clsx(pedestal, accentText)}>
                    <motion.div
                      variants={reveal.pop()}
                      initial="hidden"
                      animate={apparition >= 3 ? "visible" : "hidden"}
                      transition={reveal.snap}
                    >
                      <Medal rank={1} stage={stage} compact={compactRanks} />
                    </motion.div>
                    <div className={score}>
                      <p className={clsx(label, accentText)}>
                        {t("game:podium.points")}
                      </p>
                      <p
                        className={clsx(
                          PEDESTAL_POINTS,
                          accentText,
                        )}
                      >
                        {format(topThree[0].points)}
                      </p>
                    </div>
                    <PodiumMedals
                      achievements={topThree[0].achievements}
                      autoMode={autoMode}
                      isRevealed={apparition >= 3}
                      stage={stage}
                    />
                    {showSticker && (
                      <PodiumStickerButton
                        rank={1}
                        name={topThree[0].username}
                        points={topThree[0].points}
                        subject={subject}
                        achievements={topThree[0].achievements}
                      />
                    )}
                  </div>
                </motion.div>

                {topThree[2] && (
                  <motion.div
                    variants={reveal.item(rise)}
                    initial="hidden"
                    animate={apparition >= 1 ? "visible" : "hidden"}
                    transition={reveal.spring}
                    data-place={stage ? thirdRank : undefined}
                    className={clsx("z-10", step, podiumHeights[thirdRank])}
                  >
                    <Avatar
                      src={topThree[2].avatar}
                      name={topThree[2].username}
                      size={56}
                      className={stage ? "stage-podium-avatar mx-auto" : "mx-auto lg:size-[7.3vh]!"}
                    />
                    <p className={name}>
                      <span
                        key={topThree[2].username}
                        ref={stage ? undefined : fitName}
                        className={clsx(nameField, {
                          "anim-balanced": apparition >= 4 && !revisited,
                        })}
                      >
                        {topThree[2].username}
                      </span>
                    </p>
                    <div className={clsx(pedestal, accentText)}>
                      <motion.div
                        variants={reveal.pop()}
                        initial="hidden"
                        animate={apparition >= 1 ? "visible" : "hidden"}
                        transition={reveal.snap}
                      >
                        <Medal rank={thirdRank} stage={stage} compact={compactRanks} />
                      </motion.div>

                      <div className={score}>
                        <p className={clsx(label, accentText)}>
                          {t("game:podium.points")}
                        </p>
                        <p
                          className={clsx(
                            PEDESTAL_POINTS,
                            accentText,
                          )}
                        >
                          {format(topThree[2].points)}
                        </p>
                      </div>
                      <PodiumMedals
                        achievements={topThree[2].achievements}
                        autoMode={autoMode}
                        isRevealed={apparition >= 1}
                        stage={stage}
                      />
                      {showSticker && (
                        <PodiumStickerButton
                          rank={thirdRank}
                          name={topThree[2].username}
                          points={topThree[2].points}
                          subject={subject}
                          achievements={topThree[2].achievements}
                        />
                      )}
                    </div>
                  </motion.div>
                )}
              </div>

              {/* On the big screen the teams stand above the ranking, beside the
                  podium: above the podium they pushed its points off the
                  projector. Phones keep them on top. */}
              {(teams || showRankingList) && (
                <div className={stage ? "stage-podium-side stage-ranking-divider flex min-h-0 flex-col bg-surface text-field-ink" : clsx("lg:w-full lg:max-w-[33vw]", isDisplay
                  ? "flex min-h-0 w-full flex-col sm:max-w-xs"
                  : "contents lg:flex lg:min-h-0 lg:flex-col")}>
                  {teams && (
                    <div className={stage ? "flex w-full shrink-0" : clsx("flex w-full justify-center max-lg:order-first lg:*:mb-2",
                      isDisplay && "*:mb-2 [&_h3]:mb-1")}>{teams}</div>
                  )}
                  {showRankingList && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={apparition >= 4 ? { opacity: 1 } : { opacity: 0 }}
                      transition={
                        reveal.reduced ? reveal.spring : { delay: 1, duration: 0.5 }
                      }
                      className={clsx("relative flex w-full flex-col",
                        stage ? clsx("min-h-0 flex-1", visibleRows === 0 && "invisible") : clsx("px-4 lg:px-0",
                          isDisplay ? "min-h-0 flex-1" : "mt-6 lg:mt-0 lg:min-h-0 lg:flex-1"))}
                    >
                      <h3 className={clsx("shrink-0 font-semibold leading-tight", stage
                        ? "border-b-2 border-hairline px-3 py-2 text-stage-standings"
                        : clsx("text-center text-lg text-game-fg lg:mb-2 lg:text-stage-value", isDisplay ? "mb-2" : "mb-4"))}>
                        {t("game:podium.ranking")}
                      </h3>
                      {/* The hint lies over the end of this frame and needs its height at least. */}
                      <div
                        ref={viewport}
                        onScroll={onScroll}
                        className={clsx(
                          "mx-auto w-full",
                          stage ? clsx("min-h-0 flex-1", isDisplay ? "overflow-hidden" : "nav-scroll overflow-y-auto") : isDisplay
                            ? "min-h-12 flex-1 overflow-hidden"
                            : "nav-scroll max-w-md lg:min-h-12 lg:max-w-none lg:flex-1 lg:overflow-y-auto",
                        )}
                      >
                        {/* From lg the rows share the free height, up to twice their type. */}
                        <div ref={list} className={clsx("relative grid auto-rows-(--row) content-start",
                          stage ? "h-full grid-cols-1 text-stage-ranking [--row:minmax(min-content,2em)]"
                            : "gap-2 text-base [--row:min-content] lg:h-full lg:gap-1 lg:text-stage-label lg:[--row:minmax(min-content,2em)]")}>
                          {rankingList.map((player, idx) => (
                            <div
                              key={player.username}
                              data-ranking-row
                              className={clsx(
                                "flex items-center",
                                stage ? "min-h-podium-row min-w-0 gap-2 border-b-2 border-b-hairline bg-surface px-3 leading-tight"
                                  : "leaderboard-row gap-3 px-3.75 py-2.25 lg:gap-2 lg:px-2.75 lg:py-0 lg:leading-tight",
                                idx >= visibleRows && (stage || isDisplay ? "invisible" : "lg:invisible"),
                              )}
                            >
                              <span className="min-w-7 shrink-0 font-bold tabular-nums text-field-ink lg:min-w-[1.25em]">
                                {ranks[idx + 3]}
                              </span>
                              <Avatar
                                src={player.avatar}
                                name={player.username}
                                size={32}
                                className="lg:size-[3em]! lg:text-[0.4em]!"
                              />
                              <span className={clsx("min-w-0 flex-1 font-bold text-field-ink",
                                stage ? "line-clamp-2 wrap-anywhere" : "max-lg:line-clamp-2 max-lg:wrap-anywhere lg:truncate")} title={player.username}>
                                {player.username}
                              </span>
                              {/* The mark between the digits must not push a long name into a second line. */}
                              <span className={clsx("shrink-0 font-bold tabular-nums text-field-ink", stage && "tracking-tighter")}>
                                {format(player.points)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                      <p
                        ref={hint}
                        data-testid="ranking-more"
                        className={clsx(
                          "relative shrink-0 pt-2 leading-none font-medium whitespace-nowrap",
                          stage ? "-mt-(--stage-ranking-hint) h-(--stage-ranking-hint) bg-surface px-3 text-stage-ranking text-field-ink"
                            : "-mt-12 h-12 text-center text-xl text-game-fg lg:text-stage-label",
                          // A small window of the host shows every row and scrolls.
                          !isDisplay && (stage ? "pointer-events-none" : "pointer-events-none max-lg:hidden"),
                          remaining === 0 && "invisible",
                        )}
                      >
                        {remaining > 0 && t("game:leaderboard.andMore", { count: remaining })}
                      </p>
                    </motion.div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
      {showStandings && (
        <FinalStandings
          rows={top.map(({ username, points }, index) => ({
            username,
            points,
            rank: ranks[index],
          }))}
        />
      )}
    </>
  )
}

export default Podium
