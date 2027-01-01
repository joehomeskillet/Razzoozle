import type { MergedAchievement } from "@razzoozle/common/achievements"
import type { ManagerStatusDataMap } from "@razzoozle/common/types/game/status"
import Avatar from "@razzoozle/web/components/Avatar"
import { EASE, useReveal } from "@razzoozle/web/features/game/animation/presets"
import { useGameAudience } from "@razzoozle/web/features/game/audience"
import AchievementBadge from "@razzoozle/web/features/game/achievements/AchievementBadge"
import AnimatedPoints from "@razzoozle/web/features/game/components/AnimatedPoints"
import Fire from "@razzoozle/web/features/game/components/icons/Fire"
import { GameMark } from "@razzoozle/web/features/game/components/player/GameMark"
import { useStageBoard } from "@razzoozle/web/features/game/components/stage/QuestionStage"
import TeamLeaderboard, { TeamStrip } from "@razzoozle/web/features/game/components/TeamLeaderboard"
import { useWholeRankingRows } from "@razzoozle/web/features/game/hooks/useWholeRankingRows"
import { useMedia } from "@razzoozle/web/features/game/hooks/useMedia"
import {
  ACHIEVEMENT_META,
  TIER_INDEX,
  loadAchievementMeta,
} from "@razzoozle/web/features/game/utils/achievements"
import { leaderboardRows } from "@razzoozle/web/features/game/utils/leaderboardRows"
import { competitionRanks } from "@razzoozle/web/features/game/utils/rank"
import { gameValueFormat } from "@razzoozle/web/features/game/utils/score"
import clsx from "clsx"
import { trophyName } from "@razzoozle/web/features/game/utils/trophyName"
import { AnimatePresence, motion } from "motion/react"
import { useEffect, useLayoutEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  data: ManagerStatusDataMap["SHOW_LEADERBOARD"]
}

// ─── Streak badge ─────────────────────────────────────────────────────────────

const StreakBadge = ({ streak, stage }: { streak: number; stage: boolean }) => {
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
          className={stage ? "flex shrink-0" : "flex shrink-0 items-center gap-1 rounded-sm bg-[var(--streak-color)] p-1 sm:ml-2 lg:p-[0.1em]"}
        >
          {stage ? <GameMark kind="streak" className="size-7 rounded-sm" /> : <Fire className="size-5 sm:size-7 lg:size-[0.9em]" />}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// ─── Climber / faller rank-delta emphasis ────────────────────────────────────

type RankMove = "up" | "down" | "same"

/** Cheap, CSS-only emphasis chip shown next to a row that moved this round. */
const RankDeltaChip = ({ move, delta, stage }: { move: RankMove; delta: number; stage: boolean }) => {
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
      className={clsx("flex shrink-0 items-center gap-1 px-1 font-bold leading-none tabular-nums",
        stage ? "rounded-sm bg-surface-3 text-stage-ranking" : clsx(
          "rounded-sm py-1 text-sm sm:px-2 sm:text-xl lg:py-0 lg:text-[1em]",
          up ? "bg-rank-up-soft" : "bg-rank-down-soft",
        ))}
    >
      {stage && <GameMark kind={move} monochrome className="size-[0.85em]" />}
      <span aria-hidden="true" className={stage ? "sr-only" : undefined}>{up ? "▲" : "▼"}</span>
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
  stage: boolean
}

const AchievementChips = ({
  achievementIds,
  show,
  mergedList,
  stage,
}: AchievementChipsProps) => {
  const reveal = useReveal()
  const { t, i18n } = useTranslation()

  if (!achievementIds.length) return null

  return (
    <AnimatePresence>
      {show &&
        achievementIds.map((id, i) => {
          const meta = ACHIEVEMENT_META[id]
          if (!meta) return null

          const merged = mergedList.find((m) => m.id === id)
          const name = trophyName(id, merged, t, i18n.language)

          return (
            <motion.span
              key={id}
              variants={reveal.pop(0.5, i * 0.07)}
              initial="hidden"
              animate="visible"
              exit="hidden"
              transition={reveal.snap}
              className="flex flex-shrink-0"
              role="img"
              aria-label={name}
              title={name}
            >
              <AchievementBadge
                id={id}
                tier={meta.tier}
                size="sm"
                className={stage ? "stage-trophy-tile" : undefined}
                threshold={merged?.threshold}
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

const TrophyLine = ({ unlocks: current, mergedList, large, stage }: { unlocks: Unlock[]; mergedList: MergedAchievement[]; large: boolean; stage: boolean }) => {
  const reveal = useReveal()
  const { t, i18n } = useTranslation()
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
  const merged = mergedList.find((item) => item.id === unlock?.id)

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
          <AchievementBadge id={unlock.id} size={large ? "lg" : "md"} threshold={merged?.threshold} />
        </span>
      )}
      <span className={clsx("min-w-0 leading-tight",
        stage ? "line-clamp-2 text-stage-ranking wrap-anywhere" : "flex flex-col text-lg lg:flex-row lg:gap-[0.25em] lg:text-stage-label")}>
        {unlock ? (
          <>
            <span className={stage ? undefined : "truncate"}>{unlock.player}</span>{" "}
            <span className={stage ? undefined : "max-lg:line-clamp-2 lg:max-w-[60vw] lg:shrink-0 lg:truncate"}>
              {t("game:achievementBanner.wins", { trophy: trophyName(unlock.id, merged, t, i18n.language) })}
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
  const { t, i18n } = useTranslation()
  const format = gameValueFormat(i18n?.language)
  const audience = useGameAudience()
  const isDisplay = audience === "display"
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
  const wide = useMedia("(min-width: 64rem)")
  const stage = useStageBoard()
  const topFive = stage && view === "top5"
  const largeTrophy = useMedia("(min-width: 64rem) and (min-height: 45rem)")
  const showRowBadges = columns !== 3 || !(wide || stage)
  const lines = Math.ceil(rows.length / columns)
  // Beside two or three columns the teams would leave the names no room.
  const teamStrip = columns > 1 && teamStandings && teamCount > 0
  const stageTeams = stage && teamCount > 0 && !teamStrip
  const sideTeams = stageTeams && (topFive || rows.length > 5 || teamsBesideRows)
  const more = missing > 0 && t("game:leaderboard.andMore", { count: missing })
  // In three columns the mark between the digits must not cost the name a letter.
  const pointsClass = clsx("shrink-0 tabular-nums", stage && columns === 3 && "tracking-tighter",
    sideTeams && "text-stage-team-points", topFive && "stage-ranking-points")

  useLayoutEffect(() => {
    const board = list.current
    if (!topFive || !board || typeof ResizeObserver === "undefined") return
    const names = board.querySelectorAll<HTMLElement>("[data-stage-ranking-name]")
    const fit = () => {
      for (const name of names) {
        name.style.removeProperty("font-size")
        for (const size of ["rank-value", "ranking"]) {
          if (name.scrollWidth <= name.clientWidth + 1) break
          name.style.fontSize = `var(--text-stage-${size})`
        }
      }
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(board)
    for (const score of board.querySelectorAll(".stage-ranking-points")) observer.observe(score)
    document.fonts?.addEventListener("loadingdone", fit)
    return () => {
      observer.disconnect()
      document.fonts?.removeEventListener("loadingdone", fit)
      for (const name of names) name.style.removeProperty("font-size")
    }
  }, [topFive, list, rows, isAnimating, chipsVisible])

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

  // The highest tier first, then by place. Without a trophy the server sends a display null.
  const unlocks = useMemo(() => leaderboard
    .flatMap(({ username, achievements }) => (achievements ?? []).map((id) => ({ id, player: username })))
    .filter(({ id }) => ACHIEVEMENT_META[id])
    .sort((a, b) => TIER_INDEX[ACHIEVEMENT_META[b.id].tier] - TIER_INDEX[ACHIEVEMENT_META[a.id].tier]), [leaderboard])

  // Reserve room from the start. In two stage columns the header already names
  // these trophies, so their space in the row can go to the player's name.
  const unlocked = useMemo(() => {
    const rows = new Map<string, string[]>()
    if (!showRowBadges) return rows
    const named = stage && columns === 2 ? unlocks.slice(0, MOST_TROPHIES) : []
    leaderboard.forEach(({ id, username, achievements }) => {
      const badges = achievements?.filter(trophy =>
        !named.some(entry => entry.player === username && entry.id === trophy))
      if (badges?.length) rows.set(id, badges)
    })
    return rows
  }, [leaderboard, showRowBadges, stage, columns, unlocks])

  return (
    <section className={clsx(
      "relative flex min-h-0 flex-1 flex-col items-center justify-start",
      stage ? "-mx-4 -mt-2 -mb-4" : clsx("mx-auto w-full max-w-7xl px-2",
        columns === 3 ? "lg:max-w-[97vw]" : columns === 2 || teamCount > 0 ? "lg:max-w-[94vw]" : "lg:max-w-[85vw]"),
    )}>
      <header className={stage ? clsx("stage-ranking-head w-full shrink-0 items-center",
        unlocks.length > 0 ? "stage-ranking-with-trophies" : "flex gap-4") : "contents"}>
        <h2 className={clsx("shrink-0 font-bold text-game-fg",
          stage ? "text-stage-title leading-tight" : clsx(
            "mt-1 text-3xl md:text-5xl lg:text-stage-title lg:leading-none",
            isDisplay ? "mb-3" : "mb-6",
            lines > 5 ? "lg:mb-2" : "lg:mb-4",
          ))}>
          {t("game:leaderboard.title")}
        </h2>

        {/* Keep the trophies' room from the start, so they never move the ranking. */}
        {unlocks.length > 0 && (
          <div
            role="status"
            data-testid="leaderboard-banner-slot"
            className={clsx("flex items-center justify-center", stage ? "stage-ranking-trophy min-w-0 flex-1 text-stage-ranking" : clsx(
              "mb-4 h-20 w-full shrink-0 lg:mb-2 lg:h-[max(3rem,6.25vh)]", largeTrophy && "min-h-16",
            ))}
          >
            {chipsVisible && <TrophyLine unlocks={unlocks} mergedList={mergedList} large={largeTrophy && !stage} stage={stage} />}
          </div>
        )}
        {topFive && (
          <p data-testid="ranking-more" className={clsx("ml-auto shrink-0 whitespace-nowrap text-stage-ranking font-medium text-game-fg", !more && "invisible")}>
            {more}
          </p>
        )}
      </header>

      <div
        ref={viewport}
        onScroll={onScroll}
        data-testid="leaderboard-table"
        className={clsx(
          "min-h-0 w-full flex-1 touch-pan-y touch-pinch-zoom overscroll-contain",
          stage && "bg-surface",
          isDisplay ? "overflow-hidden" : "nav-scroll overflow-x-hidden overflow-y-auto",
          // The hint follows the last row. From lg on the rows fill the frame.
          ownHintRow && !stage && "max-lg:flex-initial",
        )}
      >
        <div className={clsx("flex", stage ? (sideTeams ? "h-full items-stretch" : "h-full flex-col") : !teamsBesideRows
          ? "flex-col items-center gap-2 max-lg:pb-1 lg:h-full lg:gap-x-4"
          : clsx("gap-2 max-lg:pb-1 lg:h-full lg:gap-x-4", isDisplay ? "flex-row" : "flex-col items-center lg:flex-row lg:items-stretch"))}>
          {teamStandings && teamStandings.length > 0 && (
            <div className={clsx(stageTeams
              ? sideTeams ? clsx("stage-ranking-side flex w-stage-teams shrink-0", !topFive && "self-start") : "w-full shrink-0"
              : clsx("flow-root max-w-4xl lg:*:mb-2", teamsBesideRows && isDisplay ? "w-72 shrink-0" : "w-full"),
              // Not stretched: its height tells whether the rows fit below.
              !stage && teamsBesideRows && "self-start lg:w-[28vw] lg:shrink-0",
              teamStrip && (stage ? "hidden" : "lg:hidden"))}>
              <TeamLeaderboard standings={teamStandings} stage={stageTeams} />
            </div>
          )}

          {/* The rows share the free height, up to three times their type. Places run down the
              columns, but along the lines when some have to wait for the scroll. */}
          <div
            ref={list}
            style={columns > 1 && !overflows ? { gridTemplateRows: `repeat(${lines}, var(--row))` } : undefined}
            className={clsx(
              "relative grid w-full min-w-0 flex-1 auto-rows-(--row) content-start",
              stage ? clsx(
                "min-h-0 [--row:minmax(min-content,3em)]",
                lines <= 5 ? "text-stage-row" : lines <= 8 ? "text-stage-rank-value" : "text-stage-ranking",
                columns > 1 && !overflows && "grid-flow-col",
                columns === 3 ? "grid-cols-3" : columns === 2 ? "grid-cols-2" : "grid-cols-1",
              ) : clsx(
                "grid-cols-1 gap-2 text-base [--row:min-content] sm:text-3xl lg:min-h-0 lg:gap-x-4 lg:[--row:minmax(min-content,3em)]",
                columns > 1 && !overflows && "lg:grid-flow-col",
                columns === 2 && "lg:grid-cols-2",
                columns === 3 && "lg:grid-cols-3",
                lines > 12 ? "lg:gap-y-0.5" : lines > 5 ? "lg:gap-y-1" : "lg:gap-y-3",
                lines <= 5 ? "lg:text-[min(5vh,2.9vw)]" : lines <= 8 ? "lg:text-stage-value" : "lg:text-stage-label",
              ),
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
                        "relative flex w-full min-w-0 flex-col justify-center gap-1",
                        stage ? clsx("bg-surface px-3 font-bold leading-tight text-field-ink sm:px-4",
                          topFive ? "stage-ranking-band" : "border-b-2 border-b-hairline",
                          !isDisplay && overflows && index === rows.length - 1 && "mb-1",
                          columns === 1 && !sideTeams && "px-(--stage-pad)!",
                          columns > 1 && (!overflows ? index >= lines : index % columns > 0) && "stage-ranking-divider",
                        ) : "leaderboard-row px-2.75 py-1.75 sm:px-3.75 lg:py-0",
                        columns === 3 && "lg:px-2",
                        index >= visibleRows && (stage || isDisplay ? "invisible" : "lg:invisible"),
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
                            <Avatar src={avatar} name={username} size={36} className={stage ? "size-[3em]! text-[0.4em]!" : "lg:size-[3em]! lg:text-[0.4em]!"} />
                            <span data-stage-ranking-name={topFive || undefined} className="min-w-0 max-sm:line-clamp-2 max-sm:wrap-anywhere sm:truncate" title={username}>{username}</span>
                            {/* Three columns only have room for the name, the move and the points. */}
                            {showRowBadges && <StreakBadge streak={streak} stage={stage} />}
                            {emphasize && (
                              <RankDeltaChip move={rank.move} delta={rank.delta} stage={stage} />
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
                                stage={stage}
                              />
                            </span>
                          )}
                        </div>
                        {isAnimating ? (
                          <AnimatedPoints
                            from={oldPoints.get(id) ?? 0}
                            to={newPoints.get(id) ?? 0}
                            format={format}
                            className={pointsClass}
                          />
                        ) : (
                          <span className={pointsClass}>
                            {format(points)}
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
                          className={clsx("pointer-events-none absolute inset-0 rounded-[inherit]", stage ? "bg-ink-subtle" : "bg-rank-up")}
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
      {!topFive && <p
        ref={ownHintRow ? undefined : hint}
        data-testid="ranking-more"
        className={clsx(
          "shrink-0 pt-2 text-center leading-none font-medium whitespace-nowrap text-game-fg",
          stage ? "h-(--stage-ranking-hint) text-stage-ranking" : "h-12 text-xl lg:text-stage-label",
          // Takes no room as long as nobody is missing, and keeps it when the host scrolls.
          !hintRow && (stage ? "-mt-(--stage-ranking-hint)" : "-mt-12"),
          // Under the people, not under the teams beside them.
          teamsBesideRows && !teamStrip && "lg:pl-[28vw]",
          // A small window of the host shows every row and scrolls.
          !stage && !ownHintRow && !isDisplay && "max-lg:hidden",
          missing === 0 && "invisible",
        )}
      >
        {more}
      </p>}
      {teamStrip && <TeamStrip standings={teamStandings} stage={stage} />}
    </section>
  )
}

export default Leaderboard
