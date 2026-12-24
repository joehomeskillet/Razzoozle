import { EVENTS } from "@razzoozle/common/constants"
import Loader from "@razzoozle/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { createFileRoute, useMatch, useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { QuizEditorSession } from "./$quizzId"

export const Route = createFileRoute("/manager/quizz")({
  component: RouteComponent,
})

function RouteComponent() {
  const { socket, isConnected } = useSocket()
  const { config, setConfig } = useManagerStore()
  const navigate = useNavigate()
  const requestedId = useMatch({
    from: "/manager/quizz/$quizzId",
    shouldThrow: false,
    select: (match) => match.params.quizzId,
  })
  const [entry, setEntry] = useState({ requestedId, initialId: requestedId, revision: 0, createdId: undefined as string | undefined })

  if (entry.requestedId !== requestedId) {
    // The new quiz and its first canonical URL share one editor instance.
    setEntry(entry.createdId && entry.createdId === requestedId
      ? { ...entry, requestedId }
      : { requestedId, initialId: requestedId, revision: entry.revision + 1, createdId: undefined })
  }

  useEffect(() => {
    if (isConnected) {
      socket.emit(EVENTS.MANAGER.GET_CONFIG)
    }
  }, [isConnected, socket])

  useEvent(EVENTS.MANAGER.CONFIG, (data) => {
    setConfig(data)
  })

  useEvent(EVENTS.MANAGER.UNAUTHORIZED, () => {
    navigate({ to: "/manager" })
  })

  if (!config) {
    return (
      <div className="flex h-svh items-center justify-center bg-[var(--surface-2)]">
        <Loader className="max-h-23 text-[var(--ink-muted)]" />
      </div>
    )
  }

  return (
    <QuizEditorSession
      key={entry.revision}
      initialId={entry.initialId}
      onCreated={entry.requestedId === undefined && !entry.createdId ? (id) => {
        setEntry((current) => ({ ...current, createdId: id }))
        void navigate({
          to: "/manager/quizz/$quizzId",
          params: { quizzId: id },
          replace: true,
          ignoreBlocker: true,
        })
      } : undefined}
      onReload={() => setEntry((current) => ({
        ...current,
        initialId: current.requestedId,
        revision: current.revision + 1,
      }))}
    />
  )
}
