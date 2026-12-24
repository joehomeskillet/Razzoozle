import { EVENTS } from "@razzoozle/common/constants"
import type { QuizzWithId } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Loader from "@razzoozle/web/components/Loader"
import EmptyState from "@razzoozle/web/features/manager/components/console/EmptyState"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import type { DraftGuard } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import QuizzEditorShell, {
  findDrafts,
  type StoredDraft,
} from "@razzoozle/web/features/quizz/components/QuizzEditorShell"
import { QuizzEditorProvider } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { AlertCircle } from "lucide-react"
import { useEffect, useState, type RefObject } from "react"
import { useTranslation } from "react-i18next"

export const QuizEditorSession = ({ initialId, openDraft, onOpenDraft, draftGuard, onCreated, onReload }: {
  initialId?: string
  openDraft?: StoredDraft
  onOpenDraft: (draft: StoredDraft) => void
  draftGuard: RefObject<DraftGuard | null>
  onCreated: (id: string) => void
  onReload: () => void
}) => {
  const { socket, isConnected } = useSocket()
  const [quizz, setQuizz] = useState<(QuizzWithId & { updatedAt?: string }) | null>(null)
  const [error, setError] = useState<string | null>(null)
  const username = useManagerStore((state) => state.username)
  const navigate = useNavigate()
  const { t } = useTranslation()

  useEvent(EVENTS.QUIZZ.DATA, (data: QuizzWithId & { updatedAt?: string }) => {
    if (!quizz && data.id === initialId) {
      setQuizz(data)
    }
  })

  // Loading sends no request ID, so an error with one belongs to an earlier save.
  useEvent(EVENTS.QUIZZ.ERROR, (message: string, requestId?: string) => {
    if (initialId && !quizz && requestId === undefined) setError(message)
  })

  useEffect(() => {
    if (!initialId || !isConnected || quizz || error) return
    const timeout = window.setTimeout(() => setError("quizz:editor.loadError"), 15_000)
    socket.emit(EVENTS.QUIZZ.GET, initialId)
    return () => window.clearTimeout(timeout)
  }, [socket, initialId, isConnected, quizz, error])

  if (initialId && !quizz) {
    const lostDraft = error === "errors:quizz.notFound" ? findDrafts(username, initialId).at(0) : undefined
    return (
      <div className="flex h-svh flex-col items-center justify-center bg-[var(--surface-2)] p-4">
        {error || !isConnected ? (
          <EmptyState
            icon={AlertCircle}
            headline={t(error ?? "quizz:editor.offline")}
            action={{
              label: t("common:back"),
              onClick: () => void navigate({ to: "/manager/config/$tab", params: { tab: "quiz" } }),
            }}
          />
        ) : <Loader className="max-h-23 text-[var(--ink-muted)]" />}
        {lostDraft && (
          <Button variant="secondary" onClick={() => onOpenDraft(lostDraft)}>
            {t("quizz:editor.openDraftAsNew")}
          </Button>
        )}
      </div>
    )
  }

  return (
    <QuizzEditorProvider initialData={quizz ?? undefined}>
      <QuizzEditorShell openDraft={openDraft} draftGuard={draftGuard} onCreated={onCreated} onReload={onReload} />
    </QuizzEditorProvider>
  )
}

export const Route = createFileRoute("/manager/quizz/$quizzId")({})
