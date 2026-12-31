import type { AchievementId } from "@razzoozle/common/achievements"
import climber from "@razzoozle/web/assets/rz/trophy/rz-trophy-climber.svg"
import firstCorrect from "@razzoozle/web/assets/rz/trophy/rz-trophy-first_correct.svg"
import firstResponder from "@razzoozle/web/assets/rz/trophy/rz-trophy-first_responder.svg"
import luckyGuess from "@razzoozle/web/assets/rz/trophy/rz-trophy-lucky_guess.svg"
import participation from "@razzoozle/web/assets/rz/trophy/rz-trophy-participation.svg"
import perfectGame from "@razzoozle/web/assets/rz/trophy/rz-trophy-perfect_game.svg"
import sharpshooter from "@razzoozle/web/assets/rz/trophy/rz-trophy-sharpshooter.svg"
import speedDemon from "@razzoozle/web/assets/rz/trophy/rz-trophy-speed_demon.svg"
import speedyGonzales from "@razzoozle/web/assets/rz/trophy/rz-trophy-speedy_gonzales.svg"
import streak10 from "@razzoozle/web/assets/rz/trophy/rz-trophy-streak_10.svg"
import streak3 from "@razzoozle/web/assets/rz/trophy/rz-trophy-streak_3.svg"
import streak5 from "@razzoozle/web/assets/rz/trophy/rz-trophy-streak_5.svg"
import underdog from "@razzoozle/web/assets/rz/trophy/rz-trophy-underdog.svg"

export const trophyArt = {
  climber,
  first_correct: firstCorrect,
  first_responder: firstResponder,
  lucky_guess: luckyGuess,
  participation,
  perfect_game: perfectGame,
  sharpshooter,
  speed_demon: speedDemon,
  speedy_gonzales: speedyGonzales,
  streak_10: streak10,
  streak_3: streak3,
  streak_5: streak5,
  underdog,
} satisfies Record<AchievementId, string>

export const trophyAssets = Object.fromEntries(Object.entries(
  import.meta.glob<string>("../../../assets/rz/trophy/*.svg", { eager: true, import: "default" }),
).map(([file, src]) => [file.replace(/^.*\/rz-trophy-|\.svg$/gu, ""), src]))
