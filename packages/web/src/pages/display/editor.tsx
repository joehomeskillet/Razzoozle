import { GameAudienceContext } from "@razzoozle/web/features/game/audience"
import Answers from "@razzoozle/web/features/game/components/states/Answers"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { usePreviewFrame } from "@razzoozle/web/features/quizz/preview/protocol"
import { useScene } from "@razzoozle/web/features/theme/scene"
import { createFileRoute } from "@tanstack/react-router"
import { useLayoutEffect, type CSSProperties } from "react"

/**
 * The projector in «Ansehen» of the question editor. Without the editor around it, it stays
 * empty. Not in GameWrapper: that waits for a connection and a game, and there is neither.
 */
const StageInEditor = () => {
  const { payload } = usePreviewFrame("stage")
  useScene("question", "stage")
  const setQuestionStates = useQuestionStore((state) => state.setQuestionStates)
  useLayoutEffect(() => {
    if (payload) setQuestionStates({ current: payload.index + 1, total: payload.total })
  }, [payload, setQuestionStates])

  return payload && (
    <GameAudienceContext value="display">
      {/* The room that GameWrapper leaves on a paired projector. */}
      <div
        className="flex h-full flex-col justify-start overflow-hidden px-4 pt-2 pb-4 supports-[justify-content:safe_center]:justify-center-safe"
        style={{ "--game-fg": "var(--scene-fg)" } as CSSProperties}
      >
        <div className="flex min-h-0 w-full flex-1 flex-col justify-start supports-[justify-content:safe_center]:justify-center-safe">
          <Answers key={payload.run} data={{ ...payload.select, timeLimit: false }} />
        </div>
      </div>
    </GameAudienceContext>
  )
}

export const Route = createFileRoute("/display/editor")({
  component: StageInEditor,
})
