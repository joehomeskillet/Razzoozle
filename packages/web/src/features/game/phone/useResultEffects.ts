import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { useEffect, useEffectEvent } from "react"
import { usePlayerStore } from "../stores/player"
import { ACHIEVEMENT_META, highestTier } from "../utils/achievements"
import { persistAchievements } from "../utils/achievementsStore"
import { hapticAchievement, hapticError, hapticSuccess, hapticWin } from "../utils/haptics"
import { useSoundUrl } from "../utils/sfx"
import { roundTrophy } from "../utils/trophyName"
import { useSfx } from "../utils/useSfx"
import { usePhoneGame } from "./phoneGame"
import { resultModel, type ResultContext } from "./resultModel"

const tierSounds = { bronze: "tierBronze", silver: "tierSilver", gold: "tierGold", diamant: "tierDiamant" } as const
const noAchievements: string[] = []

// A reconnect can mount a round again. Keep its original comparison and the
// effect receipt for the current game, even after the board has been left.
let gameWithResults: string | null = null
const rounds = new Map<number, Pick<ResultContext, "previousRank" | "trophy">>()

export function useResultEffects(
  data: CommonStatusDataMap["SHOW_RESULT"],
  questionNumber: number,
  context: Omit<ResultContext, "previousRank" | "trophy">,
) {
  const gameId = usePlayerStore(s => s.gameId)
  const previousRank = usePhoneGame(s => s.previousRank)
  const seen = usePhoneGame(s => s.seenTrophies)
  const ids = data.achievements ?? noAchievements
  const trophy = roundTrophy(ids, { questionNumber, seen })
  const before = gameId === gameWithResults ? rounds.get(questionNumber) : undefined
  const model = resultModel(data, { ...context, ...(before ?? { previousRank, trophy }) })
  const tier = highestTier(ids.flatMap(id => ACHIEVEMENT_META[id] ? [ACHIEVEMENT_META[id].tier] : []))
  const answerSound = data.firstCorrect ? "podiumFirst" : model.verdict === "right" ? "results" : "boump"
  const sound = useSoundUrl(tier ? tierSounds[tier] : answerSound)
  const rated = model.verdict === "right" || model.verdict === "wrong"
  const play = useSfx(tier || rated ? sound : undefined, tier ? 0.4 : data.firstCorrect ? 0.6 : data.correct ? 0.2 : 0.3)

  const enter = useEffectEvent((game: string, question: number) => {
    if (game !== gameWithResults) {
      rounds.clear()
      gameWithResults = game
    }
    if (rounds.has(question)) return
    rounds.set(question, { previousRank, trophy })
    if (ids.length) persistAchievements(ids, `${game}:${question}`)
    usePlayerStore.getState().updatePoints(data.myPoints)
    let stop: (() => void) | undefined
    if (document.visibilityState !== "hidden" && (tier || rated)) {
      stop = play()
      if (tier) hapticAchievement(tier)
      else if (data.firstCorrect) hapticWin()
      else if (data.correct) hapticSuccess()
      else hapticError()
    }
    return () => {
      stop?.()
      if (usePlayerStore.getState().gameId !== game || gameWithResults !== game) return
      usePhoneGame.setState(state => ({
        previousRank: data.rank,
        seenTrophies: [...new Set([...state.seenTrophies, ...ids])],
      }))
    }
  })

  useEffect(() => {
    if (!gameId || !(questionNumber > 0)) return
    let mounted = true
    let leave: (() => void) | undefined
    // StrictMode cleans up its first setup before this microtask runs.
    queueMicrotask(() => {
      if (!mounted || usePlayerStore.getState().gameId !== gameId) return
      leave = enter(gameId, questionNumber)
    })
    return () => {
      mounted = false
      leave?.()
    }
  }, [gameId, questionNumber])

  return model
}
