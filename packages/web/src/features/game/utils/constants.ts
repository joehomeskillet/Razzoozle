import { STATUS } from "@razzoozle/common/types/game/status"

// Keep these re-exports available to the editor without loading game screens.
export {
  ANSWERS_COLORS,
  ANSWERS_LABELS,
} from "./answers"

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
  // No advance/skip CTA while paused — the host resumes on the paused screen or
  // in the QR overlay.
  [STATUS.PAUSED]: null,
}
