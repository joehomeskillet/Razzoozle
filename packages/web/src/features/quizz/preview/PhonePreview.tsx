import type { SoloCheckAnswerResponse } from "@razzoozle/common/types/game"
import type { AnswerSubmitPayload } from "@razzoozle/web/features/game/components/answers/types"
import type { JSX } from "react"
import { PreviewFrame } from "./PreviewFrame"
import type { PreviewPayload } from "./protocol"

const SCALE = 0.62

/** The question on a phone. Whoever shows it checks the answer and hands back the verdict. */
export function PhonePreview(props: {
  payload: PreviewPayload | null
  verdict?: { run: number; verdict: SoloCheckAnswerResponse }
  onAnswer?: (run: number, answer: AnswerSubmitPayload) => void
  title: string
}): JSX.Element {
  return <PreviewFrame surface="phone" scale={SCALE} {...props} />
}
