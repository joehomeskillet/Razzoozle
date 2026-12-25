import Answers from "@razzoozle/web/features/game/components/states/Answers"
import Paused from "@razzoozle/web/features/game/components/states/Paused"
import PlayerFinished from "@razzoozle/web/features/game/components/states/PlayerFinished"
import Prepared from "@razzoozle/web/features/game/components/states/Prepared"
import Question from "@razzoozle/web/features/game/components/states/Question"
import Result from "@razzoozle/web/features/game/components/states/Result"
import Start from "@razzoozle/web/features/game/components/states/Start"
import Wait from "@razzoozle/web/features/game/components/states/Wait"

import { STATUS } from "@razzoozle/common/types/game/status"

// Answer color/label data + helpers live in the leaf module ./answers to avoid
// an ESM import cycle (components import these AND are imported by the maps
// below). Re-exported here for backwards-compatible import sites.
export {
  ANSWERS_COLORS,
  ANSWERS_LABELS,
} from "./answers"

export const GAME_STATE_COMPONENTS = {
  [STATUS.SELECT_ANSWER]: Answers,
  [STATUS.SHOW_QUESTION]: Question,
  [STATUS.WAIT]: Wait,
  [STATUS.SHOW_START]: Start,
  [STATUS.SHOW_RESULT]: Result,
  [STATUS.SHOW_PREPARED]: Prepared,
  [STATUS.FINISHED]: PlayerFinished,
  // Host-triggered between-questions hold. Lives in the shared map so BOTH the
  // player route (gates on `name in GAME_STATE_COMPONENTS`) and the manager
  // presentation views (which spread this map) render the pause screen.
  [STATUS.PAUSED]: Paused,
}

export function isKeyOf<T extends object>(
  obj: T,
  key: string,
): key is keyof T & string {
  return key in obj
}

export const MANAGER_SKIP_BTN = {
  [STATUS.SHOW_ROOM]: "game:startGame",
  [STATUS.SHOW_START]: null,
  [STATUS.SHOW_PREPARED]: null,
  [STATUS.SHOW_QUESTION]: null,
  [STATUS.SELECT_ANSWER]: "game:controls.revealAnswer",
  [STATUS.SHOW_RESULT]: null,
  [STATUS.SHOW_RESPONSES]: "common:next",
  [STATUS.SHOW_ROUND_RECAP]: "common:next",
  [STATUS.SHOW_LEADERBOARD]: "common:next",
  [STATUS.FINISHED]: "common:exit",
  [STATUS.WAIT]: null,
  // No advance/skip CTA while paused — the host resumes via the QR overlay's
  // Resume button instead.
  [STATUS.PAUSED]: null,
}
