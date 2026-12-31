import { DURATION, reducedVariants, useReveal } from "@razzoozle/web/features/game/animation/presets"
import { SocketContext } from "@razzoozle/web/features/game/contexts/socket-context"
import { postMessageTo, readMessage } from "@razzoozle/web/features/quizz/preview/protocol"
import { applyTheme } from "@razzoozle/web/features/theme/apply"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { motion } from "motion/react"
import { useEffect, useState, type JSX, type ReactNode } from "react"

// The other end of DesignPreview: a frame of this origin with the real screen in it. It has
// no connection and no sign-in, so its parts get a socket that only says it is there.
const silent = () => {}
const socket = { on: silent, off: silent, emit: silent, connected: false, sendBuffer: [] }
const connection = { socket, isConnected: true, clientId: "", connect: silent } as never

/** The screen of a frame, empty until the design page has sent its draft. */
export function DesignFrame({ surface, children }: { surface: "stage" | "phone"; children: ReactNode }): JSX.Element | null {
  const [playKey, setPlayKey] = useState<number | null>(null)

  useEffect(() => {
    const editor = window.parent
    if (editor === window) return
    const receive = (event: MessageEvent) => {
      const message = readMessage(event, editor)
      if (message?.type !== "editor-preview-design") return
      useThemeStore.getState().setTheme(message.theme)
      applyTheme(message.theme)
      setPlayKey(message.playKey)
    }
    window.addEventListener("message", receive)
    postMessageTo(editor, { type: "editor-preview-ready", surface })
    return () => window.removeEventListener("message", receive)
  }, [surface])

  return playKey === null ? null : (
    <SocketContext.Provider value={connection}>
      <Entrance playKey={playKey}>{children}</Entrance>
    </SocketContext.Provider>
  )
}

/** The entrance of the draft, played again with every new key. */
function Entrance({ playKey, children }: { playKey: number; children: ReactNode }): JSX.Element {
  const motionMode = useThemeStore(({ theme }) => theme.motionMode)
  const reveal = useReveal()
  // What useReveal gives the pages of a game once the draft is saved: "calm" only fades.
  const calm = motionMode === "calm"
  return (
    <motion.div
      key={playKey}
      data-testid="design-entrance"
      className="h-dvh w-full"
      variants={calm ? reducedVariants : reveal.item()}
      initial={playKey === 0 || motionMode === "off" ? false : "hidden"}
      animate="visible"
      transition={calm ? { duration: DURATION.instant } : reveal.spring}
    >
      {children}
    </motion.div>
  )
}
