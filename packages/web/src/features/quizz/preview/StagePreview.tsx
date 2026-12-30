import { useLayoutEffect, useRef, useState, type JSX } from "react"
import { PreviewFrame, STAGE_WIDTH } from "./PreviewFrame"
import type { PreviewPayload } from "./protocol"

/** The question on the projector, as wide as there is room, up to 900 px. */
export function StagePreview(props: { payload: PreviewPayload | null; title: string }): JSX.Element {
  const room = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const box = room.current!
    const measure = () => setWidth(box.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={room} className="max-w-225">
      <PreviewFrame surface="stage" scale={width / STAGE_WIDTH} {...props} />
    </div>
  )
}
