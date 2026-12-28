import type { MergedAchievement } from "@razzoozle/common/achievements"
import type { ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import Avatar from "@razzoozle/web/components/Avatar"
import { EASE, useReveal } from "@razzoozle/web/features/game/animation/presets"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import AchievementMedal from "@razzoozle/web/features/game/components/AchievementMedal"
import AnimatedPoints from "@razzoozle/web/features/game/components/AnimatedPoints"
import Fire from "@razzoozle/web/features/game/components/icons/Fire"
import TeamLeaderboard from "@razzoozle/web/features/game/components/TeamLeaderboard"
import { useWholeRankingRows } from "@razzoozle/web/features/game/hooks/useWholeRankingRows"
import {
  ACHIEVEMENT_META,
  TIER_INDEX,
  getAchievementDisplay,
  loadAchievementMeta,
} from "@razzoozle/web/features/game/utils/achievements"
import type { AchievementTier } from "@razzoozle/web/features/game/utils/achievements"
import { competitionRanks } from "@razzoozle/web/features/game/utils/rank"
import clsx from "clsx"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { type CSSProperties, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  data: ManagerStatusDataMap["SHOW_LEADERBOARD"]
}

// Tier banner colours for .tier-banner (index.css) — built from the frozen
// --tier-* CSS vars so a skeleton can re-color leaderboard banners.
const TIER_BANNER_VARS: Record<AchievementTier, CSSProperties> = {
  bronze: { "--banner": "var(--tier-bronze)", "--banner-shade": "18%" } as CSSProperties,
  silver: { "--banner": "var(--tier-silver)", "--banner-shade": "18%" } as CSSProperties,
  gold: { "--banner": "var(--tier-gold)", "--banner-shade": "12%" } as CSSProperties,
  diamant: { "--banner": "var(--tier-diamant)", "--banner-shade": "12%" } as CSSProperties,
}

// ─── Streak badge ─────────────────────────────────────────────────────────────

const StreakBadge = ({ streak }: { streak: number }) => {
  const reveal = useReveal()
  return (
    <AnimatePresence>
      {streak >= 2 && (
        <motion.div
          key="streak"
          initial={{ opacity: 0, scale: reveal.reduced ? 1 : 0.5, x: reveal.reduced ? 0 : -10 }}
          animate={{ opacity: 1, scale: 1, x: 0 }}
          exit={{ opacity: 0, scale: reveal.reduced ? 1 : 0.5, x: reveal.reduced ? 0 : -10 }}
          transition={reveal.spring}
          className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--streak-color)] p-1 sm:ml-2"
        >
          <Fire className="size-5 sm:size-7" />
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// ─── Climber / faller rank-delta emphasis ────────────────────────────────────

type RankMove = "up" | "down" | "same"

/** Cheap, CSS-only emphasis chip shown next to a row that moved this round. */
const RankDeltaChip = ({ move, delta }: { move: RankMove; delta: number }) => {
  const { t } = useTranslation()
  if (move === "same" || delta === 0) return null

  const up = move === "up"
  const label = up
    ? t("game:rankUp", { count: delta })
    : t("game:rankDown", { count: delta })

  return (
    <span
      role="status"
      aria-label={label}
      className={`flex shrink-0 items-center gap-1 rounded-full px-1 py-1 text-sm font-bold leading-none tabular-nums sm:px-2 sm:text-xl lg:text-2xl xl:text-3xl ${up ? "bg-rank-up-soft" : "bg-rank-down-soft"}`}
    >
      <span aria-hidden="true">{up ? "▲" : "▼"}</span>
      {delta}
    </span>
  )
}

// ─── Achievement chip row (per player) ───────────────────────────────────────

interface AchievementChipsProps {
  achievementIds: string[]
  /** Set to true once rank animation has settled. */
  show: boolean
  mergedList: MergedAchievement[]
}

const AchievementChips = ({
  achievementIds,
  show,
  mergedList,
}: AchievementChipsProps) => {
  const reveal = useReveal()
  const { t } = useTranslation()

  if (!achievementIds.length) return null

  return (
    <AnimatePresence>
      {show &&
        achievementIds.map((id, i) => {
          const meta = ACHIEVEMENT_META[id]
          if (!meta) return null

          const merged = mergedList.find((m) => m.id === id)
          const { name } = getAchievementDisplay(id, merged, {
            name: t(`game:achievements.${id}.name`, {
              defaultValue: id.replace(/_/g, " "),
            }),
            desc: "",
          })

          return (
            <motion.span
              key={id}
              variants={reveal.pop(0.5, i * 0.07)}
              initial="hidden"
              animate="visible"
              exit="hidden"
              transition={reveal.snap}
              className="flex flex-shrink-0"
              title={name}
            >
              <AchievementMedal
                id={id}
                tier={meta.tier}
                size="sm"
                aria-label={name}
              />
            </motion.span>
          )
        })}
    </AnimatePresence>
  )
}

// ─── Celebratory banner (highest-tier unlock for this round) ─────────────────

interface BannerProps {
  tier: AchievementTier
  playerName: string
  achievementId: string
  achievementName: string
  icon: string
  show: boolean
}

const BANNER_GLOW: Record<AchievementTier, string> = {
  bronze: "var(--tier-bronze-glow)",
  silver: "var(--tier-silver-glow)",
  gold: "var(--tier-gold-glow)",
  diamant: "var(--tier-diamant-glow)",
}

// Tier-conditional text color for banner - white only on bronze, ink on others
const BANNER_TEXT_COLOR: Record<AchievementTier, string> = {
  bronze: "text-white",
  silver: "text-answer-text",
  gold: "text-answer-text",
  diamant: "text-answer-text",
}

const CelebratoryBanner = ({
  tier,
  playerName,
  achievementId,
  achievementName,
  icon,
  show,
}: BannerProps) => {
  const reduced = useReducedMotion() ?? false
  const { t } = useTranslation()

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="banner"
          role="status"
          aria-live="polite"
          aria-label={`${playerName} ${t("game:achievementBanner.wins")} ${t(`game:tier.${tier}`)}: ${achievementName}`}
          initial={{ opacity: 0, y: reduced ? 0 : -24, scale: reduced ? 1 : 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: reduced ? 0 : -16 }}
          transition={
            reduced
              ? { duration: 0.3 }
              : { type: "spring", stiffness: 300, damping: 20 }
          }
          style={{
            ...TIER_BANNER_VARS[tier],
            boxShadow: BANNER_GLOW[tier],
          }}
          className={[
            "tier-banner flex max-h-full items-center gap-3 overflow-hidden rounded-theme px-5 py-2 lg:py-1",
            BANNER_TEXT_COLOR[tier],
            "font-bold",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {/* Medallion icon */}
          <AchievementMedal id={achievementId} tier={tier} size="md" />

          {/* Text */}
          <span className="flex flex-col leading-tight">
            <span className="text-sm font-semibold opacity-80 lg:text-stage-label">
              {t(`game:tier.${tier}`)}
            </span>
            <span className="text-base lg:text-stage-label">
              <span className="font-extrabold">{playerName}</span>
              {" "}{t("game:achievementBanner.wins")}{" "}
              {icon}{" "}
              {achievementName}
            </span>
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

const Leaderboard = ({
  data: { oldLeaderboard, leaderboard, teamStandings },
}: Props) => {
  const reveal = useReveal()
  const [displayedLeaderboard, setDisplayedLeaderboard] =
    useState(oldLeaderboard)
  const [isAnimating, setIsAnimating] = useState(false)
  /** True once the 800 ms rank transition has settled and chips should appear. */
  const [chipsVisible, setChipsVisible] = useState(false)
  const [mergedList, setMergedList] = useState<MergedAchievement[]>([])
  const { t } = useTranslation()
  const isDisplay = useGameAudience() === "display"
  const teamCount = teamStandings?.length ?? 0
  // Below a team board the host scrolls from the start.
  const { viewport, list, hint, onScroll, visibleRows, remaining, teamsBesideRows } =
    useWholeRankingRows(displayedLeaderboard, isDisplay || teamCount === 0, teamCount)

  // Load server name overrides once on mount.
  useEffect(() => {
    loadAchievementMeta().then(setMergedList).catch(() => {})
  }, [])

  useEffect(() => {
    setDisplayedLeaderboard(oldLeaderboard)
    setIsAnimating(false)
    setChipsVisible(false)

    const rankTimer = setTimeout(() => {
      setIsAnimating(true)
      setDisplayedLeaderboard(leaderboard)
    }, 800)

    // Chips appear ~600 ms after the rank animation fires (rows have settled).
    const chipsTimer = setTimeout(() => {
      setChipsVisible(true)
    }, 1400)

    return () => {
      clearTimeout(rankTimer)
      clearTimeout(chipsTimer)
    }
  }, [oldLeaderboard, leaderboard])

  const displayedRanks = useMemo(() => competitionRanks(displayedLeaderboard), [displayedLeaderboard])

  // Climber / faller emphasis — change in shared place per player.
  // Cheap O(n) map built once per leaderboard change; consulted with a Map lookup
  // in render so a full class stays light (no per-row .findIndex scans).
  const rankMoves = useMemo(() => {
    const oldRank = new Map<string, number>()
    competitionRanks(oldLeaderboard).forEach((rank, index) => oldRank.set(oldLeaderboard[index].id, rank))
    const newRanks = competitionRanks(leaderboard)

    const moves = new Map<string, { move: RankMove; delta: number }>()
    leaderboard.forEach((p, newIndex) => {
      const prev = oldRank.get(p.id)
      if (prev === undefined) {
        moves.set(p.id, { move: "same", delta: 0 })
        return
      }
      const diff = prev - newRanks[newIndex]
      moves.set(p.id, {
        move: diff > 0 ? "up" : diff < 0 ? "down" : "same",
        delta: Math.abs(diff),
      })
    })
    return moves
  }, [oldLeaderboard, leaderboard])

  // Old/new point maps — built once per leaderboard change so the per-row
  // AnimatedPoints from/to lookups are O(1) Map gets instead of O(n) .find()
  // scans over both arrays on every row of the full leaderboard.
  const oldPoints = useMemo(() => {
    const m = new Map<string, number>()
    oldLeaderboard.forEach((p) => m.set(p.id, p.points))
    return m
  }, [oldLeaderboard])

  const newPoints = useMemo(() => {
    const m = new Map<string, number>()
    leaderboard.forEach((p) => m.set(p.id, p.points))
    return m
  }, [leaderboard])

  // This round's unlocks per player. Read from the new list from the start, so a
  // row has its final height before the ranks change.
  const unlocked = useMemo(() => {
    const m = new Map<string, string[]>()
    leaderboard.forEach((p) => {
      if (p.achievements?.length) m.set(p.id, p.achievements)
    })
    return m
  }, [leaderboard])

  // Derive the highest-tier unlock across all CURRENT leaderboard rows.
  const bannerInfo = useMemo(() => {
    type BestEntry = {
      tier: AchievementTier
      playerId: string
      achievementId: string
    } | null

    let best: BestEntry = null

    for (const player of leaderboard) {
      const ids = player.achievements
      if (!ids?.length) continue

      for (const id of ids) {
        const meta = ACHIEVEMENT_META[id]
        if (!meta) continue

        if (
          !best ||
          TIER_INDEX[meta.tier] > TIER_INDEX[best.tier]
        ) {
          best = { tier: meta.tier, playerId: player.id, achievementId: id }
        }
      }
    }

    if (!best) return null

    const player = leaderboard.find((p) => p.id === best!.playerId)
    if (!player) return null

    const id = best.achievementId
    const meta = ACHIEVEMENT_META[id]!
    const merged = mergedList.find((m) => m.id === id)
    const { name } = getAchievementDisplay(id, merged, {
      name: t(`game:achievements.${id}.name`, {
        defaultValue: id.replace(/_/g, " "),
      }),
      desc: "",
    })

    return {
      tier: best.tier,
      playerName: player.username,
      achievementName: name,
      achievementId: id,
      icon: meta.icon,
    }
  }, [leaderboard, mergedList, t])

  return (
    <section className="relative mx-auto flex min-h-0 w-full max-w-7xl lg:max-w-[85vw] flex-1 flex-col items-center justify-start px-2">
      <h2 className={clsx(
        "shrink-0 text-3xl font-bold text-game-fg md:text-5xl lg:text-stage-title lg:leading-none",
        isDisplay ? "mt-3 mb-3" : "mb-6",
      )}>
        {t("game:leaderboard.title")}
      </h2>

      {/* Celebratory banner — highest-tier unlock across this round. Its place
          is reserved from the start, so it does not push the ranking down. */}
      {bannerInfo && (
        <div
          data-testid="leaderboard-banner-slot"
          className="mb-4 flex h-20 w-full shrink-0 items-center justify-center"
        >
          <CelebratoryBanner
            tier={bannerInfo.tier}
            playerName={bannerInfo.playerName}
            achievementId={bannerInfo.achievementId}
            achievementName={bannerInfo.achievementName}
            icon={bannerInfo.icon}
            show={chipsVisible}
          />
        </div>
      )}

      <div
        ref={viewport}
        onScroll={onScroll}
        data-testid="leaderboard-table"
        className={clsx(
          "min-h-0 w-full flex-1 touch-pan-y touch-pinch-zoom overscroll-contain",
          isDisplay ? "overflow-hidden" : "nav-scroll overflow-x-hidden overflow-y-auto",
        )}
      >
        <div className={clsx("flex gap-2", !teamsBesideRows
          ? "flex-col items-center"
          : isDisplay ? "flex-row items-start" : "flex-col items-center lg:flex-row lg:items-start")}>
          {teamStandings && teamStandings.length > 0 && (
            <div className={clsx("flow-root max-w-4xl",
              teamsBesideRows && isDisplay ? "w-72 shrink-0" : "w-full",
              teamsBesideRows && "lg:w-96 lg:shrink-0")}>
              <TeamLeaderboard standings={teamStandings} />
            </div>
          )}

          <div ref={list} className="relative flex w-full min-w-0 flex-1 flex-col gap-2">
            <AnimatePresence mode="popLayout">
              {displayedLeaderboard.map(
                ({ id, username, points, streak, avatar }, index) => {
                  const achievements = unlocked.get(id)
                  const rank = rankMoves.get(id)
                  // Emphasis only once rows have settled into their new order.
                  const emphasize = isAnimating && rank !== undefined
                  const climbing = emphasize && rank.move === "up"

                  return (
                    <motion.div
                      data-testid={`leaderboard-row-${username}`}
                      data-ranking-row
                      key={id}
                      // Position only: a full layout animation squeezes the text of a
                      // row that changes its height.
                      layout={reveal.reduced ? false : "position"}
                      initial={{ opacity: 0, y: reveal.reduced ? 0 : 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{
                        opacity: 0,
                        y: reveal.reduced ? 0 : 16,
                        transition: reveal.tween(0.2),
                      }}
                      transition={{
                        layout: reveal.spring,
                        default: reveal.reduced
                          ? reveal.spring
                          : { ...reveal.spring, delay: index * 0.04 },
                      }}
                      className={clsx(
                        "leaderboard-row relative flex w-full flex-col gap-1 px-3 py-2 text-base sm:px-4 sm:text-3xl lg:text-[clamp(1.5rem,4vh,4rem)]",
                        index >= visibleRows && (isDisplay ? "invisible" : "lg:invisible"),
                      )}
                    >
                      {/* Main row: rank + avatar + name + streak + points */}
                      <div className="flex w-full items-center justify-between gap-2 sm:gap-3">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 gap-y-1 sm:flex-nowrap sm:gap-x-2">
                          <span className="flex min-w-0 max-w-full items-center gap-1 sm:gap-2">
                            <span className="shrink-0 tabular-nums">
                              <span className="sr-only">
                                {t("game:leaderboard.place", { rank: displayedRanks[index] })}
                              </span>
                              <span aria-hidden="true">{displayedRanks[index]}</span>
                            </span>
                            <Avatar src={avatar} name={username} size={36} />
                            <span className="min-w-0 max-sm:line-clamp-2 max-sm:wrap-anywhere sm:truncate" title={username}>{username}</span>
                            <StreakBadge streak={streak} />
                            {emphasize && (
                              <RankDeltaChip move={rank.move} delta={rank.delta} />
                            )}
                          </span>
                          {achievements && (
                            <span
                              data-testid="leaderboard-row-achievements"
                              className="flex shrink-0 items-center gap-1 max-sm:min-h-7 max-sm:basis-full max-sm:pl-1"
                            >
                              <AchievementChips
                                achievementIds={achievements.slice(0, 3)}
                                show={chipsVisible}
                                mergedList={mergedList}
                              />
                            </span>
                          )}
                        </div>
                        {isAnimating ? (
                          <AnimatedPoints
                            from={oldPoints.get(id) ?? 0}
                            to={newPoints.get(id) ?? 0}
                            className="shrink-0 tabular-nums"
                          />
                        ) : (
                          <span className="shrink-0 tabular-nums">
                            {points}
                          </span>
                        )}
                      </div>

                      {/* Climber flash: a scale would be cut off by the list's edge.
                          The tint comes from the opacity, as Chrome 100 has no
                          color-mix() and would paint the opacity utility solid. */}
                      {climbing && !reveal.reduced && (
                        <motion.span
                          data-testid="climber-flash"
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 rounded-[inherit] bg-rank-up"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: [0, 0.25, 0] }}
                          transition={{ duration: 0.6, ease: EASE.out }}
                        />
                      )}
                    </motion.div>
                  )
                },
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
      {isDisplay && (
        <p ref={hint} data-testid="ranking-more" className="relative -mt-12 h-12 shrink-0 pt-1 text-center text-xl leading-none font-medium whitespace-nowrap text-field-ink lg:text-[clamp(1.25rem,2.5vh,2.5rem)]">
          {remaining > 0 && t("game:leaderboard.andMore", { count: remaining })}
        </p>
      )}
      {!isDisplay && remaining > 0 && (
        <p data-testid="ranking-more" className="pointer-events-none absolute inset-x-0 bottom-1 mx-auto hidden w-fit rounded-full border border-hairline bg-surface px-4 py-1 font-semibold text-field-ink lg:block lg:text-[clamp(1.125rem,2.2vh,1.75rem)]">
          {t("game:leaderboard.andMore", { count: remaining })}
        </p>
      )}
    </section>
  )
}

export default Leaderboard
