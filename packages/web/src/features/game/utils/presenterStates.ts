import { EVENTS } from "@razzoozle/common/constants"
import { STATUS } from "@razzoozle/common/types/game/status"
import Leaderboard from "@razzoozle/web/features/game/components/states/Leaderboard"
import Podium from "@razzoozle/web/features/game/components/states/Podium"
import Responses from "@razzoozle/web/features/game/components/states/Responses"
import Room from "@razzoozle/web/features/game/components/states/Room"
import RoundRecap from "@razzoozle/web/features/game/components/states/RoundRecap"
import Answers from "@razzoozle/web/features/game/components/states/Answers"
import Paused from "@razzoozle/web/features/game/components/states/Paused"
import Prepared from "@razzoozle/web/features/game/components/states/Prepared"
import Question from "@razzoozle/web/features/game/components/states/Question"
import Result from "@razzoozle/web/features/game/components/states/Result"
import Start from "@razzoozle/web/features/game/components/states/Start"
import Wait from "@razzoozle/web/features/game/components/states/Wait"

export const GAME_STATE_COMPONENTS_MANAGER = {
  [STATUS.SELECT_ANSWER]: Answers,
  [STATUS.SHOW_QUESTION]: Question,
  [STATUS.WAIT]: Wait,
  [STATUS.SHOW_START]: Start,
  [STATUS.SHOW_RESULT]: Result,
  [STATUS.SHOW_PREPARED]: Prepared,
  [STATUS.PAUSED]: Paused,
  [STATUS.SHOW_ROOM]: Room,
  [STATUS.SHOW_RESPONSES]: Responses,
  [STATUS.SHOW_ROUND_RECAP]: RoundRecap,
  [STATUS.SHOW_LEADERBOARD]: Leaderboard,
  [STATUS.FINISHED]: Podium,
}

export const MANAGER_SKIP_EVENTS = {
  [STATUS.SHOW_ROOM]: EVENTS.MANAGER.START_GAME,
  [STATUS.SELECT_ANSWER]: EVENTS.MANAGER.ABORT_QUIZ,
  [STATUS.SHOW_RESPONSES]: EVENTS.MANAGER.SHOW_LEADERBOARD,
  [STATUS.SHOW_ROUND_RECAP]: EVENTS.MANAGER.SHOW_LEADERBOARD,
  [STATUS.SHOW_LEADERBOARD]: EVENTS.MANAGER.NEXT_QUESTION,
} as const satisfies Partial<
  Record<keyof typeof GAME_STATE_COMPONENTS_MANAGER, string>
>
