import { STATUS } from "@razzoozle/common/types/game/status"
import { sceneFromStatus, type Scene } from "@razzoozle/web/features/theme/scene"
import { PhoneNotice } from "./PhoneNotice"
import { PhoneFinish } from "./states/PhoneFinish"
import { PhoneQuestion } from "./states/PhoneQuestion"
import { PhoneRead } from "./states/PhoneRead"
import { PhoneResult } from "./states/PhoneResult"
import { PhoneStart } from "./states/PhoneStart"
import { PhoneWait } from "./states/PhoneWait"

/** The views of the live game on a phone, by the same names as GAME_STATE_COMPONENTS on the stage. */
export const PHONE_STATE_COMPONENTS = {
  [STATUS.SELECT_ANSWER]: PhoneQuestion,
  [STATUS.SHOW_QUESTION]: PhoneRead,
  [STATUS.WAIT]: PhoneWait,
  [STATUS.SHOW_START]: PhoneStart,
  [STATUS.SHOW_RESULT]: PhoneResult,
  [STATUS.SHOW_PREPARED]: PhoneRead,
  [STATUS.FINISHED]: PhoneFinish,
  [STATUS.PAUSED]: PhoneNotice,
}

/** The scene of a phone. Waiting is always the dark ground with the landscape, also after an answer. */
export function phoneScene(status: string | undefined): Scene {
  return status === STATUS.WAIT ? "lobby" : sceneFromStatus(status)
}
