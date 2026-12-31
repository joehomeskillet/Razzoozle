import type { Team } from "@razzoozle/common/constants"

/**
 * Markup, because only inline can the shield follow the team tokens. Set
 * --crest, --crest-dark and --crest-light around it, otherwise it keeps the
 * colours of the drawing.
 */
export const crestArt = {
  red: () => import("@razzoozle/web/assets/rz/crest/rz-crest-red.svg?raw"),
  blue: () => import("@razzoozle/web/assets/rz/crest/rz-crest-blue.svg?raw"),
  green: () => import("@razzoozle/web/assets/rz/crest/rz-crest-green.svg?raw"),
  yellow: () => import("@razzoozle/web/assets/rz/crest/rz-crest-yellow.svg?raw"),
} satisfies Record<Team, () => Promise<{ default: string }>>

export const crestRatio = 360 / 390
