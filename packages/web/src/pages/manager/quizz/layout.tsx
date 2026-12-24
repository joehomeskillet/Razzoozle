import { EVENTS } from "@razzoozle/common/constants"
import Loader from "@razzoozle/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { createFileRoute, useMatch, useNavigate, useRouter } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import { QuizEditorSession } from "./$quizzId"

export const Route = createFileRoute("/manager/quizz")({
  component: RouteComponent,
})

function RouteComponent() {
  const { socket, isConnected } = useSocket()
  const { config, setConfig } = useManagerStore()
  const navigate = useNavigate()
  const router = useRouter()
  const requestedId = useMatch({
    from: "/manager/quizz/$quizzId",
    shouldThrow: false,
    select: (match) => match.params.quizzId,
  })
  const [entry, setEntry] = useState({ requestedId, initialId: requestedId, revision: 0, createdId: undefined as string | undefined })
  const [expired, setExpired] = useState<{ draftSafe: boolean } | null>(null)
  const draftGuard = useRef<(() => boolean) | null>(null)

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

  // Skip the leave dialog only if the editor could store its unsaved edits.
  useEvent(EVENTS.MANAGER.UNAUTHORIZED, () => {
    setExpired({ draftSafe: draftGuard.current?.() ?? true })
  })

  const createdId = entry.createdId === entry.requestedId ? undefined : entry.createdId
  useEffect(() => {
    if (!expired && !createdId) return
    // After a blocked Back, the browser stays on the previous entry until the
    // router's history.go(1) lands. Navigating earlier would replace that entry.
    const leaveEntry = () => {
      const browserKey = window.history.state?.__TSR_key
      if (browserKey && browserKey !== router.history.location.state.__TSR_key) return
      window.removeEventListener("popstate", leaveEntry)
      if (expired) {
        void navigate({ to: "/manager", ignoreBlocker: expired.draftSafe })
      } else if (createdId) {
        void navigate({
          to: "/manager/quizz/$quizzId",
          params: { quizzId: createdId },
          replace: true,
          ignoreBlocker: true,
        })
      }
    }
    window.addEventListener("popstate", leaveEntry)
    leaveEntry()
    return () => window.removeEventListener("popstate", leaveEntry)
  }, [expired, createdId, navigate, router])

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
      draftGuard={draftGuard}
      onCreated={(id) => setEntry((current) => ({ ...current, createdId: id }))}
      onReload={() => setEntry((current) => ({
        ...current,
        initialId: current.requestedId,
        revision: current.revision + 1,
      }))}
    />
  )
}
