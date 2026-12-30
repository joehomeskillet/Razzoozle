import { TEAMS } from "@razzoozle/common/constants"
import type { Team } from "@razzoozle/common/constants"
import type {
  ExperienceTransition,
  PyramidTeamState,
} from "@razzoozle/common/types/game/experience"

export type FinishKind = "podium" | "upper" | "lower" | "few"

export interface FinishInput {
  endScreen?: "full" | "top3" | "private"
  rank?: number
  points: number
  playerCount?: number
  correct?: number
  total?: number
}

const isTeam = (id: string): id is Team =>
  (TEAMS as readonly string[]).includes(id)

const byId = (left: string, right: string): number => {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

export function finishKind(input: FinishInput): FinishKind {
  const total = input.total
  if (total == null || total <= 0) return "few"

  const rank = input.rank
  const topThree = rank != null && rank >= 1 && rank <= 3
  // Private games never show a place, even when an older server still sends one.
  if (input.endScreen !== "private" && topThree && input.points > 0 && input.playerCount !== 1) return "podium"
  if (typeof input.correct === "number" && input.correct / total < 0.25) return "few"
  if (input.endScreen === "private") return "lower"
  if (topThree && input.points <= 0) return "few"
  if (input.playerCount === 1) return "lower"
  if (
    rank != null &&
    rank >= 1 &&
    input.playerCount != null &&
    input.playerCount > 1 &&
    input.points > 0 &&
    rank * 2 <= input.playerCount
  ) {
    return "upper"
  }
  if (rank != null && rank >= 1 && input.points > 0) return "lower"
  if (typeof input.correct === "number" && input.correct > 0) return "lower"
  return "few"
}

export type TeamRow = {
  team: Team
  own: boolean
  wins: boolean
  value: { kind: "points" | "flower" | "step"; n: number }
}

type Projection = NonNullable<ExperienceTransition["resultsProjection"]>

interface Standing {
  team: Team
  points: number
  growth: number | undefined
}

function readStandings(projection: Projection): Standing[] {
  const rows: Standing[] = []
  const seen = new Set<Team>()
  for (const row of projection.teamStandings ?? []) {
    if (!isTeam(row.teamId) || seen.has(row.teamId)) continue
    seen.add(row.teamId)
    rows.push({ team: row.teamId, points: row.points, growth: row.growthStage })
  }
  return rows
}

function compareGrowth(left: Standing, right: Standing): number {
  return (
    (right.growth ?? 0) - (left.growth ?? 0) ||
    right.points - left.points ||
    byId(left.team, right.team)
  )
}

function flowerRows(
  rows: Standing[],
  winnerIds: readonly string[] | undefined,
  own: Team,
): TeamRow[] {
  const explicit = (winnerIds ?? []).filter(isTeam)
  const winnerPosition = (team: Team): number => {
    const position = explicit.indexOf(team)
    return position === -1 ? explicit.length : position
  }
  const ordered = [...rows].sort(
    (left, right) =>
      winnerPosition(left.team) - winnerPosition(right.team) ||
      compareGrowth(left, right),
  )

  const winners = new Set(explicit)
  if (explicit.length === 0) {
    const best = ordered[0]
    if (best && ((best.growth ?? 0) > 0 || best.points > 0)) {
      for (const row of ordered) {
        if (
          (row.growth ?? 0) === (best.growth ?? 0) &&
          row.points === best.points
        ) {
          winners.add(row.team)
        }
      }
    }
  }

  return ordered.map((row) => ({
    team: row.team,
    own: row.team === own,
    wins: winners.has(row.team),
    value: { kind: "flower", n: row.growth ?? 0 },
  }))
}

function pointRows(rows: Standing[], own: Team): TeamRow[] {
  const ordered = [...rows].sort(
    (left, right) => right.points - left.points || byId(left.team, right.team),
  )
  const best = ordered[0]?.points ?? 0
  return ordered.map((row) => ({
    team: row.team,
    own: row.team === own,
    wins: best > 0 && row.points === best,
    value: { kind: "points", n: row.points },
  }))
}

function pyramidRows(steps: readonly PyramidTeamState[], own: Team): TeamRow[] {
  const rows: { team: Team; step: number }[] = []
  const seen = new Set<Team>()
  for (const entry of steps) {
    if (!isTeam(entry.teamId) || seen.has(entry.teamId)) continue
    seen.add(entry.teamId)
    rows.push({ team: entry.teamId, step: entry.step })
  }
  rows.sort(
    (left, right) => right.step - left.step || byId(left.team, right.team),
  )
  const best = rows[0]?.step ?? 0
  return rows.map((row) => ({
    team: row.team,
    own: row.team === own,
    wins: best > 0 && row.step === best,
    value: { kind: "step", n: row.step },
  }))
}

export function teamRows(
  projection: Projection,
  own: Team,
  steps?: PyramidTeamState[],
): TeamRow[] {
  if (steps && steps.length > 0) return pyramidRows(steps, own)
  const rows = readStandings(projection)
  const flower =
    rows.some((row) => row.growth !== undefined) ||
    (projection.winnerTeamIds?.length ?? 0) > 0
  if (flower) return flowerRows(rows, projection.winnerTeamIds, own)
  return pointRows(rows, own)
}
