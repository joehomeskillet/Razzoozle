// Two real media cards, no server. Built by console-media-keyboard.spec.ts.
import type { MediaMeta } from "@razzoozle/common/types/media"
import {
  SocketContext,
  type SocketContextValue,
} from "@razzoozle/web/features/game/contexts/socket-context"
import MediaCard from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/MediaCard"
import i18n from "@razzoozle/web/i18n"
import "@razzoozle/web/index.css"
import managerEn from "@razzoozle/web/locales/en/manager.json"
import { useState } from "react"
import { createRoot } from "react-dom/client"

i18n.addResourceBundle("en", "manager", managerEn, true, true)

const listeners = new Map<string, Set<(...args: never[]) => void>>()
const socket = {
  connected: true,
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

const Gallery = () => {
  const [items, setItems] = useState([
    {
      ...media("alpha", "Alpha.png"),
      usage: [{ quizId: "q1", quizTitle: "Animals", questionIndex: 0, questionLabel: "Cat?" }],
    },
    media("beta", "Beta.png"),
  ])
  const [selected, setSelected] = useState(new Set<string>())

  return (
    <main>
      <input id="media-select-all" type="checkbox" aria-label="Select all" />
      <button type="button">Before</button>
      {items.map((item) => (
        <MediaCard
          key={item.id}
          item={item}
          isSelected={selected.has(item.id)}
          handleCardSelect={(id) => () => {
            setSelected((prev) => {
              const next = new Set(prev)
              if (next.has(id)) next.delete(id)
              else next.add(id)
              return next
            })
          }}
          handleDelete={(id) => {
            if (id === "beta") return // Simulate a rejected delete.
            setItems((current) => current.filter((entry) => entry.id !== id))
          }}
        />
      ))}
    </main>
  )
}

createRoot(document.getElementById("root")!).render(
  <SocketContext.Provider value={connection}>
    <Gallery />
  </SocketContext.Provider>,
)
