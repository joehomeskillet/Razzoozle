import type { MergedAchievement } from "@razzoozle/common/achievements"
import type { ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import Avatar from "@razzoozle/web/components/Avatar"
import { useLandscapeFit } from "@razzoozle/web/components/landscapeFit"
import { EASE, useReveal } from "@razzoozle/web/features/game/animation/presets"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import AchievementBadge from "@razzoozle/web/features/game/achievements/AchievementBadge"
import AchievementMedal from "@razzoozle/web/features/game/components/AchievementMedal"
import AnimatedPoints from "@razzoozle/web/features/game/components/AnimatedPoints"
import Fire from "@razzoozle/web/features/game/components/icons/Fire"
import TeamLeaderboard, { TeamStrip } from "@razzoozle/web/features/game/components/TeamLeaderboard"
import { useWholeRankingRows } from "@razzoozle/web/features/game/hooks/useWholeRankingRows"
import {
  ACHIEVEMENT_META,
  TIER_INDEX,
  getAchievementDisplay,
  loadAchievementMeta,
} from "@razzoozle/web/features/game/utils/achievements"
import { leaderboardRows } from "@razzoozle/web/features/game/utils/leaderboardRows"
import { competitionRanks } from "@razzoozle/web/features/game/utils/rank"
import clsx from "clsx"
import type { TFunction } from "i18next"
import { AnimatePresence, motion } from "motion/react"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  data: ManagerStatusDataMap["SHOW_LEADERBOARD"]
}

/** The name a manager gave the trophy, else ours. */
const trophyName = (t: TFunction, id: string, mergedList: MergedAchievement[]) =>
  getAchievementDisplay(id, mergedList.find((m) => m.id === id), {
    name: t(`game:achievements.${id}.name`, { defaultValue: id.replace(/_/g, " ") }),
    desc: "",
  }).name

// ─── Streak badge ─────────────────────────────────────────────────────────────

const StreakBadge = ({ streak }: { streak: number }) => {
  const reveal = useReveal()
  return (
    <AnimatePresence>
      {streak >= 2 && (
        <motion.div
          key="streak"
          data-testid="leaderboard-streak"
          initial={{ opacity: 0, scale: reveal.reduced ? 1 : 0.5, x: reveal.reduced ? 0 : -10 }}
          animate={{ opacity: 1, scale: 1, x: 0 }}
          exit={{ opacity: 0, scale: reveal.reduced ? 1 : 0.5, x: reveal.reduced ? 0 : -10 }}
          transition={reveal.spring}
          className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--streak-color)] p-1 sm:ml-2 lg:p-[0.1em]"
        >
          <Fire className="size-5 sm:size-7 lg:size-[0.9em]" />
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
      className={`flex shrink-0 items-center gap-1 rounded-full px-1 py-1 text-sm font-bold leading-none tabular-nums sm:px-2 sm:text-xl lg:py-0 lg:text-[1em] ${up ? "bg-rank-up-soft" : "bg-rank-down-soft"}`}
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

          const name = trophyName(t, id, mergedList)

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

// ─── Trophies of this round, one after the other ─────────────────────────────

interface Unlock {
  id: string
  player: string
}

const TROPHY_MS = 3000
const MOST_TROPHIES = 3

const TrophyLine = ({ unlocks: current, mergedList }: { unlocks: Unlock[]; mergedList: MergedAchievement[] }) => {
  const reveal = useReveal()
  const { t } = useTranslation()
  // A new round takes the line away only after its first paint. Until then it stays as it is.
  const [unlocks] = useState(current)
  const [turn, setTurn] = useState(0)
  // After the last one named comes how many are left. The last line stays.
  const named = unlocks.slice(0, MOST_TROPHIES)
  const more = unlocks.length - named.length
  const last = more > 0 ? named.length : named.length - 1

  useEffect(() => {
    if (turn >= last) return
    const timer = setTimeout(() => setTurn(turn + 1), TROPHY_MS)
    return () => clearTimeout(timer)
  }, [turn, last])

  const unlock = named[turn]

  return (
    <motion.div
      key={turn}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={reveal.tween()}
      className="flex max-w-full items-center gap-3 font-bold text-game-fg"
    >
      {unlock && (
        <span aria-hidden="true" className="flex shrink-0">
          <AchievementBadge id={unlock.id} animated={false} />
        </span>
      )}
      <span className="flex min-w-0 flex-col text-lg leading-tight lg:flex-row lg:gap-[0.25em] lg:text-stage-value lg:leading-tight">
        {unlock ? (
          <>
            <span className="truncate">{unlock.player}</span>{" "}
            <span className="max-lg:line-clamp-2 lg:max-w-[60vw] lg:shrink-0 lg:truncate">
              {t("game:achievementBanner.wins", { trophy: trophyName(t, unlock.id, mergedList) })}
            </span>
          </>
        ) : (
          <span>{t("game:achievementBanner.more", { count: more })}</span>
        )}
      </span>
    </motion.div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

const Leaderboard = ({
  data: { oldLeaderboard, leaderboard, teamStandings, view },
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
  const { rows, hidden } = useMemo(() => leaderboardRows(displayedLeaderboard, view), [displayedLeaderboard, view])
  const { viewport, list, hint, onScroll, visibleRows, overflows, remaining, teamsBesideRows } =
    useWholeRankingRows(rows, true, teamCount)
  // The hint of the best five has its own row from the start, so that shared places
  // which leave nobody out do not move the ranking.
  const ownHintRow = view === "top5" && Math.max(oldLeaderboard.length, leaderboard.length) > 5
  const hintRow = ownHintRow || overflows
  const missing = hidden + remaining
  // As many as a beamer 768px high needs.
  const columns = rows.length > 24 ? 3 : rows.length > 10 ? 2 : 1
  const lines = Math.ceil(rows.length / columns)
  // Beside two or three columns the teams would leave the names no room.
  const teamStrip = columns > 1 && teamStandings && teamCount > 0
  useLandscapeFit(rows.length > (teamStrip ? 20 : 24) ? "none" : "full")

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

  // The highest tier first, then by place. Without a trophy the server sends a display null.
  const unlocks = useMemo(() => leaderboard
    .flatMap(({ username, achievements }) => (achievements ?? []).map((id) => ({ id, player: username })))
    .filter(({ id }) => ACHIEVEMENT_META[id])
    .sort((a, b) => TIER_INDEX[ACHIEVEMENT_META[b.id].tier] - TIER_INDEX[ACHIEVEMENT_META[a.id].tier]), [leaderboard])

  return (
    <section className={clsx(
      "relative mx-auto flex min-h-0 w-full max-w-7xl flex-1 flex-col items-center justify-start px-2",
      columns === 3 ? "lg:max-w-[97vw]" : columns === 2 || teamCount > 0 ? "lg:max-w-[94vw]" : "lg:max-w-[85vw]",
    )}>
      <h2 className={clsx(
        "mt-1 shrink-0 text-3xl font-bold text-game-fg md:text-5xl lg:text-stage-title lg:leading-none",
        isDisplay ? "mb-3" : "mb-6",
        lines > 5 ? "lg:mb-2" : "lg:mb-4",
      )}>
        {t("game:leaderboard.title")}
      </h2>

      {/* The place of the trophies is kept from the start and has one height, so they
          do not push the ranking down. */}
      {unlocks.length > 0 && (
        <div
          role="status"
          data-testid="leaderboard-banner-slot"
          className="mb-4 flex h-20 w-full shrink-0 items-center justify-center lg:mb-2 lg:h-[max(3rem,6.25vh)]"
        >
          {chipsVisible && <TrophyLine unlocks={unlocks} mergedList={mergedList} />}
        </div>
      )}

      <div
        ref={viewport}
        onScroll={onScroll}
        data-testid="leaderboard-table"
        className={clsx(
          "min-h-0 w-full flex-1 touch-pan-y touch-pinch-zoom overscroll-contain",
          isDisplay ? "overflow-hidden" : "nav-scroll overflow-x-hidden overflow-y-auto",
          // The hint follows the last row. From lg on the rows fill the frame.
          ownHintRow && "max-lg:flex-initial",
        )}
      >
        <div className={clsx("flex gap-2 max-lg:pb-1 lg:h-full lg:gap-x-4", !teamsBesideRows
          ? "flex-col items-center"
          : isDisplay ? "flex-row" : "flex-col items-center lg:flex-row lg:items-stretch")}>
          {teamStandings && teamStandings.length > 0 && (
            <div className={clsx("flow-root max-w-4xl lg:*:mb-2",
              teamsBesideRows && isDisplay ? "w-72 shrink-0" : "w-full",
              // Not stretched: its height tells whether the rows fit below.
              teamsBesideRows && "self-start lg:w-[28vw] lg:shrink-0",
              teamStrip && "lg:hidden")}>
              <TeamLeaderboard standings={teamStandings} />
            </div>
          )}

          {/* The rows share the free height, up to three times their type. Places run down the
              columns, but along the lines when some have to wait for the scroll. */}
          <div
            ref={list}
            style={columns > 1 && !overflows ? { gridTemplateRows: `repeat(${lines}, var(--row))` } : undefined}
            className={clsx(
              "relative grid w-full min-w-0 flex-1 auto-rows-(--row) grid-cols-1 content-start gap-2 text-base [--row:min-content] sm:text-3xl lg:min-h-0 lg:gap-x-4 lg:[--row:minmax(min-content,3em)]",
              columns > 1 && !overflows && "lg:grid-flow-col",
              columns === 2 && "lg:grid-cols-2",
              columns === 3 && "lg:grid-cols-3",
              lines > 12 ? "lg:gap-y-0.5" : lines > 5 ? "lg:gap-y-1" : "lg:gap-y-3",
              lines <= 5 ? "lg:text-[min(5vh,2.9vw)]" : lines <= 8 ? "lg:text-stage-value" : "lg:text-stage-label",
            )}
          >
            <AnimatePresence mode="popLayout">
              {rows.map(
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
                        // A spring would carry a row that changes the column past the edge.
                        layout: columns > 1 ? reveal.tween(0.5) : reveal.spring,
                        default: reveal.reduced
                          ? reveal.spring
                          // The last places are there before the ranks change.
                          : { ...reveal.spring, delay: Math.min(index, 7) * 0.04 },
                      }}
                      className={clsx(
                        "leaderboard-row relative flex w-full min-w-0 flex-col justify-center gap-1 px-3 py-2 sm:px-4 lg:py-0",
                        columns === 3 && "lg:px-2",
                        index >= visibleRows && (isDisplay ? "invisible" : "lg:invisible"),
                      )}
                    >
                      {/* Main row: rank + avatar + name + streak + points */}
                      <div className="flex w-full items-center justify-between gap-2 sm:gap-3">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 gap-y-1 sm:flex-nowrap sm:gap-x-2">
                          <span className={clsx("flex min-w-0 max-w-full items-center gap-1 sm:gap-2", columns === 3 && "lg:gap-1.5")}>
                            <span className={clsx("shrink-0 tabular-nums", rows.length > 9 && "lg:min-w-[1.25em]")}>
                              <span className="sr-only">
                                {t("game:leaderboard.place", { rank: displayedRanks[index] })}
                              </span>
                              <span aria-hidden="true">{displayedRanks[index]}</span>
                            </span>
                            {/* On the big screen it grows with the type of the row. */}
                            <Avatar src={avatar} name={username} size={36} className="lg:size-[3em]! lg:text-[0.4em]!" />
                            <span className="min-w-0 max-sm:line-clamp-2 max-sm:wrap-anywhere sm:truncate" title={username}>{username}</span>
                            {/* Three columns only have room for the name, the move and the points. */}
                            <span className={clsx("contents", columns === 3 && "lg:hidden")}>
                              <StreakBadge streak={streak} />
                            </span>
                            {emphasize && (
                              <RankDeltaChip move={rank.move} delta={rank.delta} />
                            )}
                          </span>
                          {achievements && (
                            <span
                              data-testid="leaderboard-row-achievements"
                              className={clsx("flex shrink-0 items-center gap-1 max-sm:min-h-7 max-sm:basis-full max-sm:pl-1", columns === 3 && "lg:hidden")}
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
      <p
        ref={ownHintRow ? undefined : hint}
        data-testid="ranking-more"
        className={clsx(
          "h-12 shrink-0 pt-2 text-center text-xl leading-none font-medium whitespace-nowrap text-game-fg lg:text-stage-label",
          // Takes no room as long as nobody is missing, and keeps it when the host scrolls.
          !hintRow && "-mt-12",
          // Under the people, not under the teams beside them.
          teamsBesideRows && !teamStrip && "lg:pl-[28vw]",
          // A small window of the host shows every row and scrolls.
          !ownHintRow && !isDisplay && "max-lg:hidden",
          missing === 0 && "invisible",
        )}
      >
        {missing > 0 && t("game:leaderboard.andMore", { count: missing })}
      </p>
      {teamStrip && <TeamStrip standings={teamStandings} />}
    </section>
  )
}

export default Leaderboard
