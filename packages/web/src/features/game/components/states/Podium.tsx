import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import type { ManagerRecap } from "@razzoozle/common/types/game"
import type { RecapProgress } from "@razzoozle/common/types/game/socket"
import type { ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import type { CssTokenName } from "@razzoozle/common/theme-tokens"
import Avatar from "@razzoozle/web/components/Avatar"
import Button from "@razzoozle/web/components/Button"
import { useLandscapeFit } from "@razzoozle/web/components/landscapeFit"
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
import AchievementMedal from "@razzoozle/web/features/game/components/AchievementMedal"
import { FinalStandings, standingsLandscape } from "@razzoozle/web/features/game/components/display/FinalStandings"
import RecapSequence from "@razzoozle/web/features/game/components/RecapSequence"
import TeamLeaderboard from "@razzoozle/web/features/game/components/TeamLeaderboard"
import TrophySticker from "@razzoozle/web/features/game/components/TrophySticker"
import { useWholeRankingRows } from "@razzoozle/web/features/game/hooks/useWholeRankingRows"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { ACHIEVEMENT_META } from "@razzoozle/web/features/game/utils/achievements"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import { competitionRanks } from "@razzoozle/web/features/game/utils/rank"
import useStickerExport from "@razzoozle/web/features/game/utils/useStickerExport"
import { isMotionReduced } from "@razzoozle/web/features/theme/preferences"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import clsx from "clsx"
import { Sparkles } from "lucide-react"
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

const medalColor = [
  {
    background: "bg-tier-gold",
    border: "border-tier-gold",
    // gold tier → ink label (ink reads on the light-gold fill)
    text: "text-field-ink",
  },
  {
    background: "bg-tier-silver",
    border: "border-tier-silver",
    // silver tier → ink label
    text: "text-field-ink",
  },
  {
    background: "bg-tier-bronze",
    border: "border-tier-bronze",
    // bronze tier → white label
    text: "text-surface",
  },
]

const Medal = ({ rank }: { rank: number }) => {
  const color = medalColor[rank - 1]
  const shine = rank === 3 ? "opacity-5" : "opacity-60"

  return (
    <div
      data-testid="podium-medal"
      className={clsx(
        "relative flex aspect-square size-20 items-center justify-center overflow-hidden rounded-full border-8 text-5xl font-extrabold md:size-26 md:border-10 md:text-6xl lg:size-[clamp(4.5rem,11vh,12rem)] lg:text-[clamp(2.5rem,6.5vh,7rem)]",
        color.background,
        color.border,
        color.text,
      )}
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-full">
        <div className={`absolute top-[30%] left-1/2 h-[28%] w-[160%] -translate-x-1/2 -rotate-40 bg-surface ${shine}`} />
        <div className={`absolute top-[70%] left-1/2 h-[14%] w-[160%] -translate-x-1/2 -rotate-40 bg-surface ${shine}`} />
      </div>
      <p className="relative z-10">{rank}</p>
    </div>
  )
}

// ─── Achievement medal row (per podium block) ─────────────────────────────────
// Carousel of player's achievements. When autoMode is on and player has >3 badges,
// cycles through all achievements every 3 seconds. Otherwise, and under reduced
// motion, shows first 3 static.
// Skips ids absent from the static meta catalog.

const PodiumMedals = ({
  achievements,
  autoMode = false,
  isRevealed = false,
}: {
  achievements?: string[]
  autoMode?: boolean
  isRevealed?: boolean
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
    <div className="flex items-center justify-center gap-2">
      {displayed.map(({ id, meta }) => (
        <AchievementMedal key={id} id={id} tier={meta.tier} size="sm" />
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
        <Sparkles aria-hidden />
        <span className="sr-only sm:not-sr-only">{label}</span>
      </Button>
    </>
  )
}

// The three steps share one look; only their height and medal differ.
const PEDESTAL =
  "flex w-full flex-1 flex-col items-center gap-1 rounded-t-theme bg-brand-accent py-2 text-center shadow-flat"
// On a phone every name keeps the room of two lines, so that a long one does not move its step.
const PEDESTAL_NAME =
  "flex min-h-12 max-w-full items-end justify-center text-center text-base font-bold text-balance wrap-anywhere sm:min-h-0 sm:text-2xl lg:text-stage-value lg:leading-tight"
const NAME_FIELD = "line-clamp-2 rounded-[0.25em] bg-surface px-[0.4em] text-field-ink"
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
  reveal: ReturnType<typeof useReveal>
}

const SingleWinner = ({
  player: p,
  subject,
  autoMode,
  apparition,
  accentText,
  showSticker,
  reveal,
}: SingleWinnerProps) => {
  const { t } = useTranslation()

  return (
    <motion.div
      variants={reveal.item(96)}
      initial="hidden"
      animate={apparition >= 3 ? "visible" : "hidden"}
      transition={reveal.spring}
      className="flex flex-1 flex-col items-center justify-center gap-6 lg:gap-[1.6vh]"
    >
      <Avatar src={p.avatar} name={p.username} size={128} className="mx-auto lg:size-[16vh]!" />

      <div className="text-center">
        <p className="mb-2 text-lg font-semibold text-game-fg lg:text-stage-value lg:leading-tight">
          {t("game:podium.firstPlace")}
        </p>
        <p className="flex justify-center text-3xl font-bold wrap-anywhere md:text-4xl lg:text-stage-title">
          <span className={NAME_FIELD}>{p.username}</span>
        </p>
      </div>

      <div
        className={clsx(
          "flex flex-col items-center gap-2 rounded-theme bg-brand-accent px-6 py-4 text-center shadow-flat lg:gap-0 lg:py-2",
          accentText,
        )}
      >
        <p className={PEDESTAL_LABEL}>
          {t("game:podium.points")}
        </p>
        <p className="text-5xl font-bold tabular-nums lg:text-stage-title">
          {p.points}
        </p>
      </div>

      <PodiumMedals
        achievements={p.achievements}
        autoMode={autoMode}
        isRevealed={apparition >= 3}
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

  // Lifecycle rise distance — the podium blocks lift up from below as each
  // tier reveals. Opacity-only when reduced (reveal.item handles the guard).
  const RISE = 96

  const ranks = competitionRanks(top)
  // From lg the steps stay apart even where the landscape leaves them little height.
  const podiumHeights = {
    1: "h-full sm:h-11/12 lg:h-[96%]",
    2: "h-11/12 sm:h-3/4 lg:h-5/6",
    3: "h-5/6 sm:h-2/3",
  } as const
  const secondRank = ranks[1] as 1 | 2
  const thirdRank = ranks[2] as 1 | 2 | 3

  const { t } = useTranslation()
  const accentText = useAccentTextClass()

  const topThree = top.slice(0, 3)
  const rankingList = useMemo(
    () => endScreen === "full" ? allPlayers.slice(3) : [],
    [allPlayers, endScreen],
  )
  const isDisplay = useGameAudience() === "display"
  const teams = !!teamStandings?.length && <TeamLeaderboard standings={teamStandings} />
  const { viewport, list, hint, onScroll, visibleRows, remaining } = useWholeRankingRows(rankingList, true)
  const showRankingList = rankingList.length > 0
  // The teams leave no room for both the landscape and the people below them.
  const crowded = !!teams && (showRankingList || top.length === 1)
  useLandscapeFit(showStandings ? standingsLandscape(top.length) : crowded ? "none" : "full")
  const showSpotlight =
    !showStandings && apparition === 3 && top.length >= 3 && !reveal.reduced && !revisited
  const spotlight = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const frame = spotlight.current
    const podium = grid.current
    if (!frame || !podium) return
    const align = () => {
      const stage = frame.getBoundingClientRect()
      const columns = podium.getBoundingClientRect()
      const offset = columns.left + columns.width / 2 - (stage.left + stage.width / 2)
      frame.style.setProperty("--spotlight-x", `${offset}px`)
    }
    align()
    window.addEventListener("resize", align)
    return () => window.removeEventListener("resize", align)
  }, [showSpotlight, showRankingList])

  return (
    <>
      {showSpotlight && (
        <div ref={spotlight} className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="spotlight"></div>
        </div>
      )}

      {/* Positioned box: keeps the recap's inset-0 click layer inside the content
          area, so it never covers the host toolbar (Gesamtrangliste, Beenden). */}
      <div
        hidden={showStandings}
        className={
          showStandings
            ? "hidden"
            : "relative flex min-h-0 w-full flex-1 flex-col overflow-y-auto"
        }
      >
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
            progress={recapProgress}
            onProgress={onRecapProgress}
            onComplete={finishRecap}
          />
        )}

        <section
          data-testid="podium"
          className={clsx(
            "relative mx-auto w-full max-w-7xl xl:max-w-[94vw] flex-1 flex-col items-center justify-between",
            isDisplay ? "min-h-0" : "lg:min-h-0",
            recapPending ? "hidden" : "flex",
          )}
        >
          {/* Unhiding restarts CSS animations: drop the entrance after a visit.
              Behind the recap it would run unseen. */}
          <h2
            className={clsx(
              "max-w-full text-center text-xl font-bold wrap-anywhere hyphens-auto text-balance text-game-fg max-lg:leading-tight sm:text-3xl md:text-4xl lg:text-stage-title",
              !isDisplay && "max-sm:mb-2",
              !revisited && !recapPending && "anim-show",
            )}
          >
            {subject}
          </h2>

          {top.length === 1 && teams}

          {top.length === 1 ? (
            // Single winner layout
            <SingleWinner
              player={top[0]}
              subject={subject}
              autoMode={autoMode ?? false}
              apparition={apparition}
              accentText={accentText}
              showSticker={showSticker}
              reveal={reveal}
            />
          ) : (
            // Traditional podium layout for 2+ players. On the big screen the
            // ranking sits beside the podium: stacked below, it squeezed the
            // blocks until medals and points were clipped. Nobody scrolls a
            // projector, so there it stands beside the podium on small ones too.
            <div className={clsx("flex w-full flex-1", isDisplay
              ? "min-h-0 flex-col items-stretch justify-center sm:flex-row lg:gap-8"
              : "flex-col items-center lg:min-h-0 lg:flex-row lg:items-stretch lg:justify-center lg:gap-8")}>
              <div
                ref={grid}
                style={{
                  gridTemplateColumns: `repeat(${topThree.length}, minmax(0, 1fr))`,
                }}
                className={clsx("grid w-full max-w-200 xl:max-w-5xl flex-1 items-end justify-center justify-self-end",
                  isDisplay ? "min-h-80" : "min-h-100 sm:min-h-112")}
              >
                {topThree[1] && (
                  <motion.div
                    variants={reveal.item(RISE)}
                    initial="hidden"
                    animate={apparition >= 2 ? "visible" : "hidden"}
                    transition={reveal.spring}
                    className={clsx("z-20 flex min-h-min w-full min-w-0 flex-col items-center gap-2 px-1 sm:gap-3 lg:gap-2", podiumHeights[secondRank])}
                  >
                    <Avatar
                      src={topThree[1].avatar}
                      name={topThree[1].username}
                      size={56}
                      className="mx-auto lg:size-[7.3vh]!"
                    />
                    <p className={PEDESTAL_NAME}>
                      <span
                        className={clsx(NAME_FIELD, {
                          "anim-balanced": apparition >= 4 && !revisited,
                        })}
                      >
                        {topThree[1].username}
                      </span>
                    </p>
                    <div className={PEDESTAL}>
                      <motion.div
                        variants={reveal.pop()}
                        initial="hidden"
                        animate={apparition >= 2 ? "visible" : "hidden"}
                        transition={reveal.snap}
                      >
                        <Medal rank={secondRank} />
                      </motion.div>
                      <div className="flex flex-col items-center">
                        <p className={clsx(PEDESTAL_LABEL, accentText)}>
                          {t("game:podium.points")}
                        </p>
                        <p
                          className={clsx(
                            PEDESTAL_POINTS,
                            accentText,
                          )}
                        >
                          {topThree[1].points}
                        </p>
                      </div>
                      <PodiumMedals
                        achievements={topThree[1].achievements}
                        autoMode={autoMode}
                        isRevealed={apparition >= 2}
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
                  variants={reveal.item(RISE)}
                  initial="hidden"
                  animate={apparition >= 3 ? "visible" : "hidden"}
                  transition={reveal.spring}
                  className={clsx(
                    "z-30 flex min-h-min w-full min-w-0 flex-col items-center gap-2 px-1 sm:gap-3 lg:gap-2",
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
                    className="mx-auto lg:size-[9.4vh]!"
                  />
                  {/* The climax: same step as fanfare, haptics and confetti. */}
                  <motion.p
                    data-testid="podium-winner-name"
                    className={PEDESTAL_NAME}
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
                      className={clsx(NAME_FIELD, {
                        "anim-balanced": apparition >= 4 && !revisited,
                      })}
                    >
                      {topThree[0].username}
                    </span>
                  </motion.p>
                  <div className={PEDESTAL}>
                    <motion.div
                      variants={reveal.pop()}
                      initial="hidden"
                      animate={apparition >= 3 ? "visible" : "hidden"}
                      transition={reveal.snap}
                    >
                      <Medal rank={1} />
                    </motion.div>
                    <div className="flex flex-col items-center">
                      <p className={clsx(PEDESTAL_LABEL, accentText)}>
                        {t("game:podium.points")}
                      </p>
                      <p
                        className={clsx(
                          PEDESTAL_POINTS,
                          accentText,
                        )}
                      >
                        {topThree[0].points}
                      </p>
                    </div>
                    <PodiumMedals
                      achievements={topThree[0].achievements}
                      autoMode={autoMode}
                      isRevealed={apparition >= 3}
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
                    variants={reveal.item(RISE)}
                    initial="hidden"
                    animate={apparition >= 1 ? "visible" : "hidden"}
                    transition={reveal.spring}
                    className={clsx("z-10 flex min-h-min w-full min-w-0 flex-col items-center gap-2 px-1 sm:gap-3 lg:gap-2", podiumHeights[thirdRank])}
                  >
                    <Avatar
                      src={topThree[2].avatar}
                      name={topThree[2].username}
                      size={56}
                      className="mx-auto lg:size-[7.3vh]!"
                    />
                    <p className={PEDESTAL_NAME}>
                      <span
                        className={clsx(NAME_FIELD, {
                          "anim-balanced": apparition >= 4 && !revisited,
                        })}
                      >
                        {topThree[2].username}
                      </span>
                    </p>
                    <div className={PEDESTAL}>
                      <motion.div
                        variants={reveal.pop()}
                        initial="hidden"
                        animate={apparition >= 1 ? "visible" : "hidden"}
                        transition={reveal.snap}
                      >
                        <Medal rank={thirdRank} />
                      </motion.div>

                      <div className="flex flex-col items-center">
                        <p className={clsx(PEDESTAL_LABEL, accentText)}>
                          {t("game:podium.points")}
                        </p>
                        <p
                          className={clsx(
                            PEDESTAL_POINTS,
                            accentText,
                          )}
                        >
                          {topThree[2].points}
                        </p>
                      </div>
                      <PodiumMedals
                        achievements={topThree[2].achievements}
                        autoMode={autoMode}
                        isRevealed={apparition >= 1}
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
                <div className={clsx("lg:w-full lg:max-w-[33vw]", isDisplay
                  ? "flex min-h-0 w-full flex-col sm:max-w-xs"
                  : "contents lg:flex lg:min-h-0 lg:flex-col")}>
                  {teams && (
                    <div className={clsx("flex w-full justify-center max-lg:order-first lg:*:mb-2",
                      isDisplay && "*:mb-2 [&_h3]:mb-1")}>{teams}</div>
                  )}
                  {showRankingList && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={apparition >= 4 ? { opacity: 1 } : { opacity: 0 }}
                      transition={
                        reveal.reduced ? reveal.spring : { delay: 1, duration: 0.5 }
                      }
                      className={clsx("relative flex w-full flex-col px-4 lg:px-0",
                        isDisplay ? "min-h-0 flex-1" : "mt-6 lg:mt-0 lg:min-h-0 lg:flex-1")}
                    >
                      <h3 className={clsx("shrink-0 text-center text-lg font-semibold text-game-fg lg:mb-2 lg:text-stage-value lg:leading-tight", isDisplay ? "mb-2" : "mb-4")}>
                        {t("game:podium.ranking")}
                      </h3>
                      {/* The hint lies over the end of this frame and needs its height at least. */}
                      <div
                        ref={viewport}
                        onScroll={onScroll}
                        className={clsx(
                          "mx-auto w-full",
                          isDisplay
                            ? "min-h-12 flex-1 overflow-hidden"
                            : "nav-scroll max-w-md lg:min-h-12 lg:max-w-none lg:flex-1 lg:overflow-y-auto",
                        )}
                      >
                        {/* From lg the rows share the free height, up to twice their type. */}
                        <div ref={list} className="relative grid auto-rows-(--row) content-start gap-2 text-base [--row:min-content] lg:h-full lg:gap-1 lg:text-stage-label lg:[--row:minmax(min-content,2em)]">
                          {rankingList.map((player, idx) => (
                            <div
                              key={player.username}
                              data-ranking-row
                              className={clsx(
                                "leaderboard-row flex items-center gap-3 px-4 py-2.5 lg:gap-2 lg:px-3 lg:py-0 lg:leading-tight",
                                idx >= visibleRows && (isDisplay ? "invisible" : "lg:invisible"),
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
                              <span className="min-w-0 flex-1 font-bold text-field-ink max-lg:line-clamp-2 max-lg:wrap-anywhere lg:truncate" title={player.username}>
                                {player.username}
                              </span>
                              <span className="shrink-0 font-bold tabular-nums text-field-ink">
                                {player.points}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                      <p
                        ref={hint}
                        data-testid="ranking-more"
                        className={clsx(
                          "relative -mt-12 h-12 shrink-0 pt-2 text-center text-xl leading-none font-medium whitespace-nowrap text-game-fg lg:text-stage-label",
                          // A small window of the host shows every row and scrolls.
                          !isDisplay && "pointer-events-none max-lg:hidden",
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
