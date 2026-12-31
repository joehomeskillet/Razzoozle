import type { Theme } from "@razzoozle/common/types/theme"
import { postMessageTo, readMessage } from "@razzoozle/web/features/quizz/preview/protocol"
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type JSX } from "react"
import { useTranslation } from "react-i18next"

const SCREENS = {
  stage: { path: "/display/design", width: 1366, height: 768 },
  phone: { path: "/party/design", width: 390, height: 844 },
} as const

interface ScreenProps extends DesignPreviewProps {
  surface: keyof typeof SCREENS
}

/** A screen of the game in its own size, made smaller as a whole. Only a picture: nothing in it can be used. */
const Screen = ({ surface, draft, playKey }: ScreenProps) => {
  const { t } = useTranslation()
  const { path, width, height } = SCREENS[surface]
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [scale, setScale] = useState(0)
  // Counts the pages that have reported: one that has loaded anew needs the draft again.
  const [ready, setReady] = useState(0)

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setScale(entry!.contentRect.width / width))
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [width])

  const receive = useEffectEvent((event: MessageEvent) => {
    const message = readMessage(event, frame.current?.contentWindow)
    if (message?.type === "editor-preview-ready" && message.surface === surface) setReady(count => count + 1)
  })
  useEffect(() => {
    const listen = (event: MessageEvent) => receive(event)
    window.addEventListener("message", listen)
    return () => window.removeEventListener("message", listen)
  }, [])

  useEffect(() => {
    const screen = frame.current?.contentWindow
    if (ready && screen) postMessageTo(screen, { type: "editor-preview-design", theme: draft, playKey })
  }, [ready, draft, playKey])

  const name = t(`manager:design.${surface}`)
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 text-sm font-medium text-ink-muted">{name}</figcaption>
      <div
        ref={box}
        aria-hidden
        // Chrome 100 does not know inert: the frame is left out of the tab order as well.
        inert
        className="pointer-events-none relative overflow-hidden rounded-lg outline-1 -outline-offset-1 outline-hairline select-none"
        style={{ aspectRatio: `${width} / ${height}` }}
      >
        <iframe
          ref={frame}
          src={path}
          title={name}
          tabIndex={-1}
          className="absolute top-0 left-0 block max-w-none origin-top-left border-0"
          style={{ width, height, transform: `scale(${scale})` }}
        />
      </div>
    </figure>
  )
}

interface DesignPreviewProps {
  /** The unsaved design. It goes into the two frames: the console and the page keep theirs. */
  draft: Theme
  /** Plays the movement of the draft again whenever it changes. */
  playKey: number
}

/** The waiting room and joining, the real screens of the game. */
export function DesignPreview(props: DesignPreviewProps): JSX.Element {
  return (
    // In a narrow window the phone takes a larger share, so that it can still be made out.
    <div className="grid grid-cols-[minmax(0,1fr)_28%] items-start gap-3 sm:grid-cols-[minmax(0,1fr)_21%] lg:gap-4">
      <Screen surface="stage" {...props} />
      <Screen surface="phone" {...props} />
    </div>
  )
}
