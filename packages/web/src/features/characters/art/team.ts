import type { Team } from "@razzoozle/common/constants"
import blue from "@razzoozle/web/assets/rz/team/rz-team-blue.svg"
import green from "@razzoozle/web/assets/rz/team/rz-team-green.svg"
import red from "@razzoozle/web/assets/rz/team/rz-team-red.svg"
import yellow from "@razzoozle/web/assets/rz/team/rz-team-yellow.svg"

export const teamArt = {
  blue,
  green,
  red,
  yellow,
} satisfies Record<Team, string>
