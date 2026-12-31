import type { RoundRecapKey, SuperlativeKey } from "@razzoozle/common/types/game"
import achievementUnlock from "@razzoozle/web/assets/rz/recap/rz-recap-achievement_unlock.svg"
import biggestClimber from "@razzoozle/web/assets/rz/recap/rz-recap-biggest_climber.svg"
import comebackKid from "@razzoozle/web/assets/rz/recap/rz-recap-comeback_kid.svg"
import fastestFinger from "@razzoozle/web/assets/rz/recap/rz-recap-fastest_finger.svg"
import firstCorrect from "@razzoozle/web/assets/rz/recap/rz-recap-first_correct.svg"
import hardestQuestion from "@razzoozle/web/assets/rz/recap/rz-recap-hardest_question.svg"
import highestRoundScore from "@razzoozle/web/assets/rz/recap/rz-recap-highest_round_score.svg"
import longestStreak from "@razzoozle/web/assets/rz/recap/rz-recap-longest_streak.svg"
import luckyGuesser from "@razzoozle/web/assets/rz/recap/rz-recap-lucky_guesser.svg"
import mostAchievements from "@razzoozle/web/assets/rz/recap/rz-recap-most_achievements.svg"
import mostCorrect from "@razzoozle/web/assets/rz/recap/rz-recap-most_correct.svg"
import mostWrong from "@razzoozle/web/assets/rz/recap/rz-recap-most_wrong.svg"
import rankClimber from "@razzoozle/web/assets/rz/recap/rz-recap-rank_climber.svg"
import slowestPlayer from "@razzoozle/web/assets/rz/recap/rz-recap-slowest_player.svg"
import streak from "@razzoozle/web/assets/rz/recap/rz-recap-streak.svg"

export const recapArt = {
  achievement_unlock: achievementUnlock,
  biggest_climber: biggestClimber,
  comeback_kid: comebackKid,
  fastest_finger: fastestFinger,
  first_correct: firstCorrect,
  hardest_question: hardestQuestion,
  highest_round_score: highestRoundScore,
  longest_streak: longestStreak,
  lucky_guesser: luckyGuesser,
  most_achievements: mostAchievements,
  most_correct: mostCorrect,
  most_wrong: mostWrong,
  rank_climber: rankClimber,
  slowest_player: slowestPlayer,
  streak,
} satisfies Record<SuperlativeKey | RoundRecapKey, string>
