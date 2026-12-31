// Two real media cards, no server. Built by console-media-keyboard.spec.ts.
import type { MediaMeta } from "@razzoozle/common/types/media"
import {
  SocketContext,
  type SocketContextValue,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { EVENTS } from "@razzoozle/common/constants"
import ConfigMedia from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/ConfigMedia"
import i18n from "@razzoozle/web/i18n"
import "@razzoozle/web/index.css"
import managerEn from "@razzoozle/web/locales/en/manager.json"
import { createRoot } from "react-dom/client"

i18n.addResourceBundle("en", "manager", managerEn, true, true)

const listeners = new Map<string, Set<(...args: never[]) => void>>()
const socket = {
  connected: true,
  timeout: () => ({
    emit(event: string, payload: { id?: string }, reply: (err: null, data: unknown) => void) {
      if (event === EVENTS.MEDIA.LIST) reply(null, items)
      if (event === EVENTS.MEDIA.DELETE) {
        if (payload.id === "beta") return reply(null, "errors:media.saveFailed")
        items = items.filter(item => item.id !== payload.id)
        reply(null, true)
      }
    },
  }),
  emit() {
    return socket
  },
  on(event: string, callback: (...args: never[]) => void) {
    const set = listeners.get(event) ?? new Set()
    set.add(callback)
    listeners.set(event, set)
    return socket
  },
  off(event: string, callback: (...args: never[]) => void) {
    listeners.get(event)?.delete(callback)
    return socket
  },
}

const connection = {
  socket,
  isConnected: true,
  clientId: "e2e",
  connect() {},
  disconnect() {},
  reconnect() {},
} as unknown as SocketContextValue

const media = (id: string, filename: string): MediaMeta => ({
  id,
  filename,
  url: `/media/questions/${id}.webp`,
  size: 2048,
  type: "image",
  category: "questions",
  source: "upload",
  uploadedAt: "2026-01-01T00:00:00.000Z",
})

let items = [
  {
    ...media("alpha", "Alpha.png"),
    usage: [{ quizId: "q1", quizTitle: "Animals", questionIndex: 0, questionLabel: "Cat?" }],
  },
  media("beta", "Beta.png"),
]

createRoot(document.getElementById("root")!).render(
  <SocketContext.Provider value={connection}>
    <main className="console-shell"><ConfigMedia /></main>
  </SocketContext.Provider>,
)
