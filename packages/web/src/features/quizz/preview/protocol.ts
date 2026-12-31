import type { Question, SoloCheckAnswerResponse } from "@razzoozle/common/types/game"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import type { Theme } from "@razzoozle/common/types/theme"
import type { AnswerSubmitPayload } from "@razzoozle/web/features/game/components/answers/types"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { useEffect, useLayoutEffect, useState } from "react"

// «Ansehen» shows a question on the real screens in two frames of this origin, because scene
// and surface hang on the root element. The frames have no connection and no sign-in: the
// editor sends them the question and checks the answer they send back.

export interface PreviewPayload {
  select: CommonStatusDataMap["SELECT_ANSWER"]
  index: number
  total: number
  /** Goes up with every question and every «Nochmals». */
  run: number
  /** False: only to look at, the fields are locked. */
  playable: boolean
  /** Answers with a mark, for the person who wrote the question. */
  right?: number[]
}

export type PreviewToFrame =
  // The unsaved design, for the two frames of the design page.
  | { type: "editor-preview-design"; theme: Theme; playKey: number }
  // Without a payload the screen is empty, as it is before the first question.
  | { type: "editor-preview"; payload: PreviewPayload | null }
  | { type: "editor-preview-verdict"; run: number; verdict: SoloCheckAnswerResponse }

export type PreviewFromFrame =
  | { type: "editor-preview-ready"; surface: "stage" | "phone" }
  | { type: "editor-preview-answer"; run: number; answer: AnswerSubmitPayload }

/** A vocabulary list becomes questions first. It has no screen of its own. */
export const canPreview = ({ type }: Question) => (type as string) !== "vokabelliste"

/** What this very window of our own pages sent, or null for every other message. */
export function readMessage(
  { origin, source, data }: MessageEvent, sender: Window | null | undefined,
): PreviewToFrame | PreviewFromFrame | null {
  if (!sender || source !== sender || origin !== window.location.origin) return null
  return typeof data?.type === "string" && data.type.startsWith("editor-preview") ? data : null
}

export const postMessageTo = (target: Window, message: PreviewToFrame | PreviewFromFrame) =>
  target.postMessage(message, window.location.origin)

/** The end inside a frame. It knows nothing until the editor around it sends a question. */
export function usePreviewFrame(surface: "stage" | "phone") {
  const [payload, setPayload] = useState<PreviewPayload | null>(null)
  const [checked, setChecked] = useState<{ run: number; verdict: SoloCheckAnswerResponse } | null>(null)

  // Silent, without touching the setting of this browser. A switch in another tab arrives here too.
  const { localMuted, setLocalMuted } = useSoundStore()
  useLayoutEffect(() => {
    if (!localMuted) setLocalMuted(true)
  }, [localMuted, setLocalMuted])

  useEffect(() => {
    const editor = window.parent
    if (editor === window) return
    const receive = (event: MessageEvent) => {
      const message = readMessage(event, editor)
      if (message?.type === "editor-preview") setPayload(message.payload)
      else if (message?.type === "editor-preview-verdict") setChecked(message)
    }
    window.addEventListener("message", receive)
    postMessageTo(editor, { type: "editor-preview-ready", surface })
    return () => window.removeEventListener("message", receive)
  }, [surface])

  return {
    payload,
    /** Only the verdict on this run: a slow check can end after the next question has come. */
    verdict: checked && checked.run === payload?.run ? checked.verdict : null,
    answer: (run: number, answer: AnswerSubmitPayload) =>
      postMessageTo(window.parent, { type: "editor-preview-answer", run, answer }),
  }
}
