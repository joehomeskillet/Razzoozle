import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"

export type Verdict = "right" | "partial" | "wrong" | "missed" | "unscored"

export type Extra =
  | { kind: "trophy"; id: string }
  | { kind: "flower" | "pyramid"; step: number; max: number }
  | { kind: "ahead" | "swimAhead"; name: string | null }
  | { kind: "points"; points: number }

export interface ResultModel {
  verdict: Verdict
  points?: number
  rank?: { from?: number; to: number }
  extra?: Extra
  lead?: "late" | "ranOut"
}

type ShowResult = CommonStatusDataMap["SHOW_RESULT"]

export interface ResultContext {
  previousRank: number | null
  trophy: string | null
  late: boolean
  ranOut: boolean
  hideRank: boolean
  world?: Extra
}

const NO_ANSWER = "game:reveal.noAnswer"

function verdictOf(data: ShowResult): Verdict {
  if (data.poll) return "unscored"
  if (data.message === NO_ANSWER) return "missed"
  if (data.correct) return "right"
  // Servers from before the flag only put a partial in the points.
  if (data.partial || data.points - (data.bonusPoints ?? 0) > 0) return "partial"
  return "wrong"
}

function oneExtra(data: ShowResult, context: ResultContext, ranked: boolean): Extra | undefined {
  if (context.trophy) return { kind: "trophy", id: context.trophy }
  if (context.world) return context.world
  // «hinter Elif» says nothing without the place it belongs to.
  if (ranked && data.aheadOfMe) return { kind: "ahead", name: data.aheadOfMe }
  if (data.myPoints > 0) return { kind: "points", points: data.myPoints }
  return undefined
}

export function resultModel(
  data: ShowResult,
  context: ResultContext,
): ResultModel {
  const verdict = verdictOf(data)
  const model: ResultModel = { verdict }
  if ((verdict === "right" || verdict === "partial") && data.points > 0) {
    model.points = data.points
  }
  // Result.showRank: points, another player, and the place is not hidden.
  const showRank =
    data.myPoints > 0 && (data.playerCount ?? 1) > 1 && !context.hideRank
  if (showRank) {
    const previous = context.previousRank
    model.rank =
      previous != null && previous > data.rank
        ? { from: previous, to: data.rank }
        : { to: data.rank }
  }
  const extra = oneExtra(data, context, showRank)
  if (extra) model.extra = extra
  if (verdict === "missed") {
    if (context.late) model.lead = "late"
    else if (context.ranOut) model.lead = "ranOut"
  }
  return model
}

export function solutionIndices(
  answers: readonly string[] | undefined,
  correctAnswer?: string,
  correctIndices?: readonly number[],
): number[] | null {
  if (!answers?.length) return null
  if (correctIndices?.length) {
    const valid = correctIndices.every(
      (index) => Number.isInteger(index) && index >= 0 && typeof answers[index] === "string",
    )
    return valid ? [...correctIndices] : null
  }
  // The legacy wire format joins multiple correct labels with a comma and space.
  if (!correctAnswer || correctAnswer.includes(", ")) return null
  const index = uniqueOption(answers, correctAnswer)
  return index === null ? null : [index]
}

export interface AnswerPart {
  own: number | null
  options: readonly string[]
  right: string
}

// The server scores the chosen index. A label that appears twice cannot be
// mapped back to that index, so the whole answer stays unknown.
function uniqueOption(
  options: readonly string[],
  right: string,
): number | null {
  let found: number | null = null
  for (let index = 0; index < options.length; index += 1) {
    if (options[index] !== right) continue
    if (found !== null) return null
    found = index
  }
  return found
}

export function wrongParts(parts: readonly AnswerPart[]): number[] | null {
  const wrong: number[] = []
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]
    if (!part || part.own === null) return null
    const rightIndex = uniqueOption(part.options, part.right)
    if (rightIndex === null) return null
    if (part.own !== rightIndex) wrong.push(index)
  }
  return wrong
}
