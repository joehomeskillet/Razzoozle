import type { ExperienceMode } from "@razzoozle/common/types/game/socket"
import classic from "@razzoozle/web/assets/rz/world/rz-world-classic.svg"
import deepSeaEscape from "@razzoozle/web/assets/rz/world/rz-world-deep_sea_escape.svg"
import flowerBattle from "@razzoozle/web/assets/rz/world/rz-world-flower_battle.svg"
import pyramidClimb from "@razzoozle/web/assets/rz/world/rz-world-pyramid_climb.svg"

export const worldArt = {
  classic,
  deepSeaEscape,
  flowerBattle,
  pyramidClimb,
} satisfies Record<ExperienceMode, string>

export const worldRatio = 800 / 450
