import { EVENTS } from "@razzoozle/common/constants"
import type { QuizzWithId } from "@razzoozle/common/types/game"
import Loader from "@razzoozle/web/components/Loader"
import EmptyState from "@razzoozle/web/features/manager/components/console/EmptyState"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useAckQueue } from "@razzoozle/web/features/manager/components/configurations/useAckQueue"
import QuizzEditorShell from "@razzoozle/web/features/quizz/components/QuizzEditorShell"
import { QuizzEditorProvider } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { AlertCircle } from "lucide-react"
import { useEffect, useEffectEvent, useState } from "react"
import { useTranslation } from "react-i18next"

export const QuizEditorSession = ({ initialId, onCreated, onReload }: {
  initialId?: string
  onCreated?: (id: string) => void
  onReload: () => void
}) => {
  const { socket, isConnected } = useSocket()
  const { enqueue } = useAckQueue(EVENTS.QUIZZ.ERROR)
  const [quizz, setQuizz] = useState<(QuizzWithId & { updatedAt?: string }) | null>(null)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()
  const { t } = useTranslation()

  const loadQuizz = useEffectEvent((id: string, active: AbortSignal) => {
    let loaded: typeof quizz = null
    enqueue(
      [{
        send: ({ fail }) => {
          if (active.aborted) fail("errors:connection.interrupted")
          else socket.emit(EVENTS.QUIZZ.GET, id)
        },
        replies: {
          [EVENTS.QUIZZ.DATA]: (data) => {
            if (data.id !== id) return false
            loaded = data
            return true
          },
        },
        timeoutMs: 15_000,
      }],
      ({ error }) => {
        if (active.aborted || error === "errors:connection.interrupted") return
        if (error) setError(error === "errors:connection.timeout" ? "quizz:editor.loadError" : error)
        else setQuizz(loaded)
      },
    )
  })

  useEffect(() => {
    if (!initialId || !isConnected || quizz || error) return
    const load = new AbortController()
    loadQuizz(initialId, load.signal)
    return () => load.abort()
  }, [initialId, isConnected, quizz, error])

  if (initialId && !quizz) {
    return (
      <div className="flex h-svh items-center justify-center bg-[var(--surface-2)] p-4">
        {error || !isConnected ? (
          <EmptyState
            icon={AlertCircle}
            headline={t(error ?? "quizz:editor.offline")}
            action={{
              label: t("manager:common.back"),
              onClick: () => void navigate({ to: "/manager/config/$tab", params: { tab: "quiz" } }),
            }}
          />
        ) : <Loader className="max-h-23 text-[var(--ink-muted)]" />}
      </div>
    )
  }

  return (
    <QuizzEditorProvider initialData={quizz ?? undefined}>
      <QuizzEditorShell onCreated={onCreated} onReload={onReload} />
    </QuizzEditorProvider>
  )
}

export const Route = createFileRoute("/manager/quizz/$quizzId")({})
