import type { SoloCheckAnswerResponse } from "@razzoozle/common/types/game"
import type { AnswerSubmitPayload } from "@razzoozle/web/features/game/components/answers/types"
import clsx from "clsx"
import { useEffect, useEffectEvent, useRef, useState, type JSX } from "react"
import { postMessageTo, readMessage, type PreviewPayload } from "./protocol"

const SCREENS = {
  stage: { path: "/display/editor", width: 1366, height: 768 },
  phone: { path: "/party/editor", width: 390, height: 844 },
}
/** Width of the projector in CSS pixels, before it is made smaller. */
export const STAGE_WIDTH = SCREENS.stage.width
/** A quick server answers before this, and the screen goes straight from one question to the next. */
const CLEAR_AFTER_MS = 200

interface PreviewFrameProps {
  surface: "stage" | "phone"
  scale: number
  title: string
  /** null = nothing to show yet: the screen is shut at once and empty a moment later. */
  payload: PreviewPayload | null
  verdict?: { run: number; verdict: SoloCheckAnswerResponse }
  onAnswer?: (run: number, answer: AnswerSubmitPayload) => void
}

/** A real screen in its own size, made smaller as a whole. The end of the protocol in the editor. */
export function PreviewFrame({ surface, scale, title, payload, verdict, onAnswer }: PreviewFrameProps): JSX.Element {
  const { path, width, height } = SCREENS[surface]
  const frame = useRef<HTMLIFrameElement>(null)
  // Counts the pages that have reported here: one that has loaded anew needs everything again.
  const [ready, setReady] = useState(0)

  const receive = useEffectEvent((event: MessageEvent) => {
    const message = readMessage(event, frame.current?.contentWindow)
    if (message?.type === "editor-preview-ready" && message.surface === surface) setReady(count => count + 1)
    else if (message?.type === "editor-preview-answer" && payload?.playable && message.run === payload.run) {
      onAnswer?.(message.run, message.answer)
    }
  })
  useEffect(() => {
    const listen = (event: MessageEvent) => receive(event)
    window.addEventListener("message", listen)
    return () => window.removeEventListener("message", listen)
  }, [])

  useEffect(() => {
    const screen = frame.current?.contentWindow
    if (!ready || !screen) return
    // Keys pressed in there never reach the page around it.
    const escape = ({ key, isComposing }: KeyboardEvent) => {
      if (key === "Escape" && !isComposing) window.dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }))
    }
    screen.addEventListener("keydown", escape)
    return () => screen.removeEventListener("keydown", escape)
  }, [ready])

  useEffect(() => {
    const screen = frame.current?.contentWindow
    if (!ready || !screen) return
    const send = () => postMessageTo(screen, { type: "editor-preview", payload })
    if (payload) {
      send()
      return
    }
    const timer = setTimeout(send, CLEAR_AFTER_MS)
    return () => clearTimeout(timer)
  }, [ready, payload])
  useEffect(() => {
    const screen = frame.current?.contentWindow
    if (ready && screen && verdict) postMessageTo(screen, { type: "editor-preview-verdict", ...verdict })
  }, [ready, verdict])

  return (
    <div
      // Chrome 100 does not know inert.
      inert={!payload}
      className={clsx("overflow-hidden rounded-lg ring-1 ring-line", !payload && "pointer-events-none")}
      style={{ width: width * scale, height: height * scale }}
    >
      <iframe
        ref={frame}
        src={path}
        title={title}
        className="block max-w-none origin-top-left border-0"
        style={{ width, height, transform: `scale(${scale})` }}
      />
    </div>
  )
}
