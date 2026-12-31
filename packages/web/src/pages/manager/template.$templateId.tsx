import {
  formatTemplateApiError,
  getTemplate,
} from "@razzoozle/web/lib/templatesApi"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import Loader from "@razzoozle/web/components/Loader"
import QuizzEditorShell from "@razzoozle/web/features/quizz/components/QuizzEditorShell"
import { QuizzEditorProvider } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import EmptyState from "@razzoozle/web/features/manager/components/console/EmptyState"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { useEffect, useState } from "react"
import { AlertCircle } from "lucide-react"

const TemplateEditPage = () => {
  const { templateId } = Route.useParams()
  const navigate = useNavigate()
  const { role } = useManagerStore()
  const { t } = useTranslation("manager")

  const [template, setTemplate] = useState<
    Awaited<ReturnType<typeof getTemplate>> | null
  >(null)
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [reloadVersion, setReloadVersion] = useState(0)

  // Redirect non-admins to config quiz tab
  useEffect(() => {
    if (role !== null && role !== "admin") {
      navigate({ to: "/manager/config/$tab", params: { tab: "play" } })
    }
  }, [role, navigate])

  // Load template
  useEffect(() => {
    // Don't load if not admin or still checking role
    if (role === null || role !== "admin") {
      return
    }

    setIsLoading(true)
    setError(null)

    getTemplate(templateId)
      .then((data) => {
        setTemplate(data)
        setIsLoading(false)
      })
      .catch((err) => {
        setError(
          formatTemplateApiError(err, t, "manager:templates.loadError"),
        )
        setIsLoading(false)
      })
  }, [templateId, role, t, reloadVersion])

  // Loading state
  if (isLoading) {
    return (
      <div className="flex h-svh items-center justify-center bg-surface">
        <Loader className="text-ink-muted max-h-23" />
      </div>
    )
  }

  // Error state
  if (error) {
    return (
      <div className="flex h-svh items-center justify-center bg-surface p-4">
        <EmptyState
          icon={AlertCircle}
          headline={error}
          action={{
            label: t("common:back"),
            onClick: () => navigate({ to: "/manager/config/$tab", params: { tab: "play" } }),
          }}
        />
      </div>
    )
  }

  // Success state
  if (template) {
    return (
      <QuizzEditorProvider
        key={template.id}
        initialData={{
          id: template.id,
          subject: template.name,
          cover: template.cover,
          questions: template.questions,
        }}
      >
        <QuizzEditorShell
          templateMode={{ templateId: template.id, meta: template }}
          onReload={() => setReloadVersion((version) => version + 1)}
        />
      </QuizzEditorProvider>
    )
  }

  // Fallback (shouldn't reach here)
  return null
}

export const Route = createFileRoute("/manager/template/$templateId")({
  component: TemplateEditPage,
})
