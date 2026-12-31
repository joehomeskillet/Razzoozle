import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import type { PinPoint } from "../../components/answers/HotspotImage"

export type PhoneSelection = CommonStatusDataMap["SELECT_ANSWER"] & { timeLimit?: false }
export type PhoneQuestion = Omit<PhoneSelection, "time" | "totalPlayer"> & { slotSeed?: string }
export type DraftValue = number | string | PinPoint | number[] | (number | null)[] | null

export interface PhoneAnswerProps {
  question: PhoneQuestion
  value: DraftValue
  onChange(v: DraftValue): void
  onSubmit(v: DraftValue): void
  locked: boolean
  /** Locked only until the connection is back. A text can go on, its button waits. */
  offline?: boolean
  /** Locked because the answer is on its way. */
  sending?: boolean
  verdict?: { correct: boolean; right: number[] | null }
  prefix: "" | "solo-"
}
