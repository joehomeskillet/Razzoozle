import { EVENTS } from "@razzoozle/common/constants"
import Loader from "@razzoozle/web/components/Loader"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useManagerConfig } from "@razzoozle/web/features/manager/hooks/useManagerConfig"
import { rememberCreatedQuiz } from "@razzoozle/web/features/manager/components/configurations/play/quizListReturn"
import { createFileRoute, useMatch, useNavigate, useRouter } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import type { DraftGuard } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import { readGeneratedQuizDraft, type StoredDraft } from "@razzoozle/web/features/quizz/drafts"
import { QuizEditorSession } from "./-QuizEditorSession"

export const Route = createFileRoute("/manager/quizz")({
  component: RouteComponent,
})

interface EditorEntry {
  requestedId?: string
  initialId?: string
  revision: number
  createdId?: string
  openDraft?: StoredDraft
}

function RouteComponent() {
  const { socket, isConnected } = useSocket()
  const username = useManagerStore((state) => state.username)
  const navigate = useNavigate()
  const router = useRouter()
  const requestedId = useMatch({
    from: "/manager/quizz/$quizzId",
    shouldThrow: false,
    select: (match) => match.params.quizzId,
  })
  const [entry, setEntry] = useState<EditorEntry>(() => {
    const { aiQuizDraftKey } = router.state.location.state
    const openDraft = !requestedId && aiQuizDraftKey ? readGeneratedQuizDraft(username, aiQuizDraftKey) : undefined
    return { requestedId, initialId: requestedId, revision: 0, openDraft }
  })
  const [expired, setExpired] = useState<{ draftSafe: boolean } | null>(null)
  const draftGuard = useRef<DraftGuard | null>(null)

  if (entry.requestedId !== requestedId) {
    // The new quiz and its first canonical URL share one editor instance. So do
    // a rescued draft and the URL for new quizzes.
    const sameEditor = entry.createdId ? entry.createdId === requestedId : !!entry.openDraft && !requestedId
    setEntry(sameEditor
      ? { ...entry, requestedId }
      : { requestedId, initialId: requestedId, revision: entry.revision + 1 })
  }

  useEffect(() => {
    // Refresh cached config once per connection. The hook retries a cold load.
    if (isConnected && useManagerStore.getState().config) {
      socket.emit(EVENTS.MANAGER.GET_CONFIG)
    }
  }, [isConnected, socket])

  // Skip the leave dialog only if the editor could store its unsaved edits. A
  // late reply to a save of an editor that was already left changes nothing.
  useEvent(EVENTS.MANAGER.UNAUTHORIZED, (data?: { requestId?: string }) => {
    const requestId = data?.requestId
    const draftSafe = draftGuard.current ? draftGuard.current(requestId) : requestId === undefined || null
    if (draftSafe !== null) setExpired({ draftSafe })
  })

  const { config } = useManagerConfig()

  // At the URL for new quizzes, a reload or a new login finds the draft again.
  const openDraftAsNew = (openDraft: StoredDraft) => {
    setEntry((current) => ({ ...current, initialId: undefined, revision: current.revision + 1, openDraft }))
    void navigate({ to: "/manager/quizz", replace: true, ignoreBlocker: true })
  }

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
        void navigate({
          to: "/manager",
          search: requestedId ? { redirect: `/manager/quizz/${encodeURIComponent(requestedId)}` } : undefined,
          ignoreBlocker: expired.draftSafe,
        })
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
      <div className="flex h-svh items-center justify-center bg-surface-2">
        <Loader className="max-h-23 text-ink-muted" />
      </div>
    )
  }

  return (
    <QuizEditorSession
      key={entry.revision}
      initialId={entry.initialId}
      openDraft={entry.openDraft}
      onOpenDraft={openDraftAsNew}
      draftGuard={draftGuard}
      onCreated={(id) => {
        rememberCreatedQuiz(id)
        setEntry((current) => ({ ...current, createdId: id }))
      }}
      onReload={() => setEntry((current) => ({
        ...current,
        initialId: current.requestedId,
        revision: current.revision + 1,
        openDraft: undefined,
      }))}
    />
  )
}
