import type { ManagerRecap } from "@razzoozle/common/types/game"
import type { ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import type { CssTokenName } from "@razzoozle/common/theme-tokens"
import Avatar from "@razzoozle/web/components/Avatar"
import { resolveThemeTokenColor } from "@razzoozle/web/experiences/_core/color/resolveThemeColor"
import { pixiContrastRatio } from "@razzoozle/web/experiences/_core/color/contrast"
import { dispatchCelebration } from "@razzoozle/web/experiences/shared/celebration/ConfettiAdapter"
import { fireFeedback } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"
import { useExperienceTimeline } from "@razzoozle/web/features/experience/timeline/useExperienceTimeline"
import { EASE, useReveal } from "@razzoozle/web/features/game/animation/presets"
import AchievementMedal from "@razzoozle/web/features/game/components/AchievementMedal"
import { FinalStandings } from "@razzoozle/web/features/game/components/display/FinalStandings"
import RecapSequence from "@razzoozle/web/features/game/components/RecapSequence"
import TeamLeaderboard from "@razzoozle/web/features/game/components/TeamLeaderboard"
import TrophySticker from "@razzoozle/web/features/game/components/TrophySticker"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { ACHIEVEMENT_META } from "@razzoozle/web/features/game/utils/achievements"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import { useSoundUrl } from "@razzoozle/web/features/game/utils/sfx"
import useStickerExport from "@razzoozle/web/features/game/utils/useStickerExport"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import clsx from "clsx"
import { Sparkles } from "lucide-react"
import { motion } from "motion/react"
import { useEffect, useMemo, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import useSound from "use-sound"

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
) => {
  const muted = useSoundStore((s) => s.muted)
  const clockOffsetMs = useLowLatencyStore((s) => s.offsetMs)

  const threeUrl = useSoundUrl("podiumThree")
  const secondUrl = useSoundUrl("podiumSecond")
  const snearRollUrl = useSoundUrl("podiumSnearRoll")
  const firstUrl = useSoundUrl("podiumFirst")
  const [sfxtThree] = useSound(threeUrl, {
    volume: 0.1,
    soundEnabled: !muted,
  })
  const [sfxSecond] = useSound(secondUrl, {
    volume: 0.1,
    soundEnabled: !muted,
  })
  const [sfxRool, { stop: sfxRoolStop }] = useSound(snearRollUrl, {
    volume: 0.1,
    soundEnabled: !muted,
  })
  const [sfxFirst] = useSound(firstUrl, {
    volume: 0.1,
    soundEnabled: !muted,
  })

  // Kit-Timeline (issue 910) replaces the old raw setInterval counter — same
  // 4x2000ms cadence, now measured as elapsed time instead of a manually-
  // ticked step count. `phaseStartedAt` is captured once, the moment the
  // reveal is armed, in the SAME monoNow()+clockOffset domain
  // useExperienceTimeline reads back internally on its own 250ms tick — NOT a
  // wall-clock Date(), which would desync whenever low-latency clock-sync is
  // inactive (clockOffsetMs === 0, the common case: offsetMs only becomes
  // nonzero once a real clock-sync handshake has completed).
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

  useEffect(() => {
    const actions: Partial<Record<number, () => void>> = {
      4: () => {
        sfxRoolStop()
        sfxFirst()
        // issue 916 feedback cue — haptic-only addition (podiumFirst is
        // already the "game-win" cue's sound slot, so this doesn't double up
        // audio, only adds the haptic that Podium never had before).
        fireFeedback("game-win")
      },
      3: sfxRool,
      2: sfxSecond,
      1: sfxtThree,
    }

    actions[apparition]?.()
  }, [apparition, sfxFirst, sfxSecond, sfxtThree, sfxRool, sfxRoolStop])

  return apparition
}

const medalColor = [
  {
    background: "bg-[var(--tier-gold)]",
    border: "border-[var(--tier-gold)]",
    // gold tier → ink label (ink reads on the light-gold fill)
    text: "text-[color:var(--color-field-ink)]",
  },
  {
    background: "bg-[var(--tier-silver)]",
    border: "border-[var(--tier-silver)]",
    // silver tier → ink label
    text: "text-[color:var(--color-field-ink)]",
  },
  {
    background: "bg-[var(--tier-bronze)]",
    border: "border-[var(--tier-bronze)]",
    // bronze tier → white label
    text: "text-white",
  },
]

const Medal = ({ rank }: { rank: number }) => {
  const color = medalColor[rank - 1]

  return (
    <div
      className={clsx(
        "relative flex aspect-square size-20 items-center justify-center overflow-hidden rounded-full border-8 text-5xl font-extrabold md:size-26 md:border-10 md:text-6xl",
        color.background,
        color.border,
        color.text,
      )}
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-full">
        <div className="absolute top-[30%] left-1/2 h-6 w-[160%] -translate-x-1/2 -rotate-40 bg-white/60" />
        <div className="absolute top-[70%] left-1/2 h-3 w-[160%] -translate-x-1/2 -rotate-40 bg-white/60" />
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

  if (shown.length === 0) return null

  // Set up carousel auto-advance when autoMode is on and podium is revealed
  useEffect(() => {
    if (!autoMode || reduced || shown.length <= 3 || !isRevealed) {
      return
    }

    const interval = setInterval(() => {
      setCarouselIndex((prev) => (prev + 1) % shown.length)
    }, 3000) // Rotate every 3 seconds

    return () => clearInterval(interval)
  }, [autoMode, reduced, shown.length, isRevealed])

  // Reset carousel when auto mode turns off
  useEffect(() => {
    if (!autoMode) {
      setCarouselIndex(0)
    }
  }, [autoMode, shown.length])

  // Determine which achievements to show (carousel or static)
  const displayed =
    autoMode && !reduced && shown.length > 3
      ? [
          shown[carouselIndex % shown.length],
          shown[(carouselIndex + 1) % shown.length],
          shown[(carouselIndex + 2) % shown.length],
        ]
      : shown.slice(0, 3)

  return (
    <div className="flex items-center justify-center gap-2 pt-3">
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
      backgroundColor: colorSecondary || "#2e1065",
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

      <button
        type="button"
        onClick={handleClick}
        disabled={isExporting}
        className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-white px-3 py-1.5 text-sm font-semibold text-[color:var(--color-field-ink)] shadow-sm transition-colors hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-[color:var(--color-accent)]/60 focus-visible:outline-none disabled:opacity-60"
      >
        <Sparkles className="size-4" aria-hidden />
        {label}
      </button>
    </>
  )
}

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
      className="flex flex-1 flex-col items-center justify-center gap-6"
    >
      <Avatar src={p.avatar} name={p.username} size={128} className="mx-auto" />

      <div className="text-center">
        <p className="mb-2 text-lg font-semibold text-[color:var(--color-accent)]">
          {t("game:podium.firstPlace")}
        </p>
        <p className="text-3xl font-bold text-[color:var(--game-fg)] md:text-4xl lg:text-5xl">
          {p.username}
        </p>
      </div>

      <div
        className={clsx(
          "flex flex-col items-center gap-2 rounded-lg bg-brand-accent px-6 py-4 text-center shadow-lg",
          accentText,
        )}
      >
        <p className="text-sm font-semibold">
          {t("game:podium.points")}
        </p>
        <p className="text-5xl font-bold tabular-nums">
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
}: Props) => {
  // W1-M3b: "top3" mode caps the podium at the top 3 players. "full" and
  // "private" are unchanged here — the manager always sees the full result
  // (private only hides the public ranking on the PLAYER's screen).
  const top = endScreen === "top3" ? allPlayers.slice(0, 3) : allPlayers

  // Manager view: play the superlative recap BEFORE the podium when present.
  const managerRecap = isManagerRecap(recap) ? recap : null
  const hasRecap = !!managerRecap && managerRecap.superlatives.length > 0
  const [recapDone, setRecapDone] = useState(false)

  const reveal = useReveal()

  // Reduced motion skips the timed recap: the podium must be visible at once.
  const recapPending = hasRecap && !recapDone && !reveal.reduced

  const apparition = usePodiumAnimation(
    top.length,
    !recapPending,
    reveal.reduced,
  )
  const showSticker = stickers && apparition >= 4

  // Host toggle Podium <-> Gesamtrangliste. Handled here rather than in the
  // routes so the podium stays mounted and does not replay on the way back.
  const showStandings = useManagerStore(
    (s) => s.terminalView === "recap_leaderboard",
  )
  const [revisited, setRevisited] = useState(false)
  useEffect(() => {
    if (showStandings) setRevisited(true)
  }, [showStandings])

  // Game-win confetti (issue 918: raised from the generic "award-reveal"
  // placeholder to the semantic "game-win" kind — see ConfettiAdapter.ts,
  // additive mapping, same fireFullScreenBurst visual). Fires once via the
  // shared celebration adapter instead of mounting a persistent
  // react-confetti canvas. `apparition` only ever rises to 4 and stays
  // there, so this effect runs exactly once.
  useEffect(() => {
    if (shouldFireGameWinCelebration(apparition, reveal.reduced)) {
      void dispatchCelebration(
        { id: "podium-game-win", kind: "game-win" },
        reveal.reduced,
      )
    }
  }, [apparition, reveal.reduced])

  // Lifecycle rise distance — the podium blocks lift up from below as each
  // tier reveals. Opacity-only when reduced (reveal.item handles the guard).
  const RISE = 96

  // Rank → sticker tier mapping (1-based podium order).
  const rankOf = useMemo(() => ({ 0: 1, 1: 2, 2: 3 }) as const, [])

  const { t } = useTranslation()
  const accentText = useAccentTextClass()

  const topThree = top.slice(0, 3)
  const rankingList = top.slice(3)
  const showRankingList = endScreen === "full" && rankingList.length > 0

  return (
    <>
      {!showStandings &&
        apparition >= 3 &&
        top.length >= 3 &&
        !reveal.reduced &&
        !revisited && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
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
            : "relative flex w-full flex-1 flex-col lg:min-h-0"
        }
      >
        {/* Superlative recap reveal — overlays the podium until it completes. */}
        {/* #76: terminal recap always auto-plays to the podium, independent of the */}
        {/* in-game manual/auto pacing toggle (same as RoundRecap). */}
        {recapPending && (
          <RecapSequence
            superlatives={managerRecap.superlatives}
            autoMode={!showStandings}
            controls={!showStandings}
            onComplete={() => setRecapDone(true)}
          />
        )}

        <section
          data-testid="podium"
          className={clsx(
            "relative mx-auto flex w-full max-w-7xl flex-1 flex-col items-center justify-between transition-opacity lg:min-h-0",
            { "opacity-0": recapPending },
          )}
        >
          {/* Unhiding restarts CSS animations: drop the entrance after a visit. */}
          <h2
            className={clsx(
              "text-center text-3xl font-bold text-[color:var(--game-fg)] md:text-4xl lg:text-[clamp(3rem,6vh,6rem)]",
              !revisited && "anim-show",
            )}
          >
            {subject}
          </h2>

          {teamStandings && teamStandings.length > 0 && (
            <TeamLeaderboard standings={teamStandings} />
          )}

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
            // blocks until medals and points were clipped.
            <div className="flex w-full flex-1 flex-col items-center lg:min-h-0 lg:flex-row lg:items-stretch lg:justify-center lg:gap-8">
              <div
                style={{
                  gridTemplateColumns: `repeat(${topThree.length}, 1fr)`,
                }}
                className={`grid min-h-112 w-full max-w-200 flex-1 items-end justify-center justify-self-end overflow-x-visible overflow-y-hidden`}
              >
                {topThree[1] && (
                  <motion.div
                    variants={reveal.item(RISE)}
                    initial="hidden"
                    animate={apparition >= 2 ? "visible" : "hidden"}
                    transition={reveal.spring}
                    className="z-20 flex h-3/4 w-full flex-col items-center gap-3"
                  >
                    <Avatar
                      src={topThree[1].avatar}
                      name={topThree[1].username}
                      size={56}
                      className="mx-auto"
                    />
                    <p
                      className={clsx(
                        "overflow-visible text-center text-2xl font-bold whitespace-nowrap text-[color:var(--game-fg)] md:text-4xl lg:text-[clamp(2rem,4vh,5rem)]",
                        {
                          "anim-balanced": apparition >= 4 && !revisited,
                        },
                      )}
                    >
                      {topThree[1].username}
                    </p>
                    <div className="flex h-full w-full flex-col items-center gap-4 rounded-t-xl bg-brand-accent pt-6 text-center shadow-2xl">
                      <motion.div
                        variants={reveal.pop()}
                        initial="hidden"
                        animate={apparition >= 2 ? "visible" : "hidden"}
                        transition={reveal.snap}
                      >
                        <Medal rank={2} />
                      </motion.div>
                      <div className="flex flex-col items-center">
                        <p className={clsx("text-sm font-semibold", accentText)}>
                          {t("game:podium.points")}
                        </p>
                        <p
                          className={clsx(
                            "text-3xl font-bold tabular-nums md:text-4xl lg:text-[clamp(2rem,5vh,6rem)]",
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
                          rank={rankOf[1]}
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
                    "z-30 flex h-5/6 w-full flex-col items-center gap-3",
                    {
                      "md:min-w-64": topThree.length < 2,
                    },
                  )}
                >
                  <Avatar
                    src={topThree[0].avatar}
                    name={topThree[0].username}
                    size={72}
                    className="mx-auto"
                  />
                  {/* The climax: same step as fanfare, haptics and confetti. */}
                  <motion.p
                    data-testid="podium-winner-name"
                    className="overflow-visible text-center text-2xl font-bold whitespace-nowrap text-[color:var(--game-fg)] md:text-4xl lg:text-[clamp(2rem,4vh,5rem)]"
                    initial={{ opacity: 0 }}
                    animate={
                      apparition < 4
                        ? { opacity: 0 }
                        : reveal.reduced
                          ? { opacity: 1 }
                          : { opacity: 1, scale: [0.8, 1.12, 1] }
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
                      className={clsx("inline-block", {
                        "anim-balanced": apparition >= 4 && !revisited,
                      })}
                    >
                      {topThree[0].username}
                    </span>
                  </motion.p>
                  <div className="flex h-full w-full flex-col items-center gap-4 rounded-t-xl bg-brand-accent pt-6 text-center shadow-2xl">
                    <motion.div
                      variants={reveal.pop()}
                      initial="hidden"
                      animate={apparition >= 3 ? "visible" : "hidden"}
                      transition={reveal.snap}
                    >
                      <Medal rank={1} />
                    </motion.div>
                    <div className="flex flex-col items-center">
                      <p className={clsx("text-sm font-semibold", accentText)}>
                        {t("game:podium.points")}
                      </p>
                      <p
                        className={clsx(
                          "text-3xl font-bold tabular-nums md:text-4xl lg:text-[clamp(2rem,5vh,6rem)]",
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
                        rank={rankOf[0]}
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
                    className="z-10 flex h-2/3 w-full flex-col items-center gap-3"
                  >
                    <Avatar
                      src={topThree[2].avatar}
                      name={topThree[2].username}
                      size={56}
                      className="mx-auto"
                    />
                    <p
                      className={clsx(
                        "overflow-visible text-center text-2xl font-bold whitespace-nowrap text-[color:var(--game-fg)] md:text-4xl lg:text-[clamp(2rem,4vh,5rem)]",
                        {
                          "anim-balanced": apparition >= 4 && !revisited,
                        },
                      )}
                    >
                      {topThree[2].username}
                    </p>
                    <div className="flex h-full w-full flex-col items-center gap-4 rounded-t-xl bg-brand-accent pt-6 text-center shadow-2xl">
                      <motion.div
                        variants={reveal.pop()}
                        initial="hidden"
                        animate={apparition >= 1 ? "visible" : "hidden"}
                        transition={reveal.snap}
                      >
                        <Medal rank={3} />
                      </motion.div>

                      <div className="flex flex-col items-center">
                        <p className={clsx("text-sm font-semibold", accentText)}>
                          {t("game:podium.points")}
                        </p>
                        <p
                          className={clsx(
                            "text-3xl font-bold tabular-nums md:text-4xl lg:text-[clamp(2rem,5vh,6rem)]",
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
                          rank={rankOf[2]}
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

              {showRankingList && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={apparition >= 4 ? { opacity: 1 } : { opacity: 0 }}
                  transition={
                    reveal.reduced ? reveal.spring : { delay: 1, duration: 0.5 }
                  }
                  className="mt-6 w-full px-4 lg:mt-0 lg:max-h-full lg:max-w-sm lg:self-center lg:overflow-y-auto"
                >
                  <h3 className="mb-4 text-center text-lg font-semibold text-[color:var(--game-fg)]">
                    {t("game:podium.ranking")}
                  </h3>
                  <div className="mx-auto max-w-md space-y-2">
                    {rankingList.map((player, idx) => (
                      <div
                        key={player.username}
                        className="flex items-center gap-3 rounded-lg border border-[color:var(--color-accent)]/30 bg-[color:var(--color-accent)]/10 px-4 py-2"
                      >
                        <span className="min-w-8 font-semibold text-[color:var(--color-accent)]">
                          #{idx + 4}
                        </span>
                        <Avatar
                          src={player.avatar}
                          name={player.username}
                          size={32}
                        />
                        <span className="flex-1 font-medium text-[color:var(--game-fg)]">
                          {player.username}
                        </span>
                        <span className="text-sm font-semibold text-[color:var(--game-fg)]">
                          {player.points}
                        </span>
                      </div>
                    ))}
                  </div>
                </motion.div>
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
            rank: index + 1,
          }))}
        />
      )}
    </>
  )
}

export default Podium
