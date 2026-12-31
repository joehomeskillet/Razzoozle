import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { WorkspacePage } from "../../console/workspace"
import { FileUp, LayoutTemplate, Plus, Sparkles } from "lucide-react"
import { useTranslation } from "react-i18next"
import { type ReactNode, useState } from "react"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import TemplatePickerDialog from "@razzoozle/web/features/manager/components/templates/TemplatePickerDialog"
import TemplateMetaDialog from "@razzoozle/web/features/manager/components/templates/TemplateMetaDialog"
import QuizzDialogs from "./QuizzDialogs"
import type { TemplateMeta } from "@razzoozle/web/lib/templatesApi"
import ConfigAI from "../ai/ConfigAI"
import type { useDeleteFocus } from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import type { useQuizzManager } from "./useQuizzManager"

interface LibraryProps {
  manager: ReturnType<typeof useQuizzManager>
  bulk: boolean
  marked: { id: string; subject: string }[]
  hiddenCount: number
  deselect: (ids: string[]) => void
  onBulkCloseAutoFocus: (event: Event) => void
  rowFocus: ReturnType<typeof useDeleteFocus>
  onDelete: (id: string) => () => void
  createQuiz: () => void
  children: ReactNode
}

const ConfigManageQuizz = ({
  manager, bulk, marked, hiddenCount, deselect, onBulkCloseAutoFocus, rowFocus, onDelete, createQuiz, children,
}: LibraryProps) => {
  const {
    navigate,
    fileInputRef,
    pendingDelete,
    setPendingDelete,
    pendingDuplicate,
    setPendingDuplicate,
    bulkDeleteOpen,
    setBulkDeleteOpen,
    busy,
    handleBulkDelete,
    handleDelete,
    handleDuplicate,
    handleImport,
    importOpen,
    setImportOpen,
    importError,
    importReading,
    importSaving,
    importPreview,
    setImportTitle,
    confirmImport,
    dismissImportPreview,
  } = manager
  const { t } = useTranslation()
  const role = useManagerStore((state) => state.role)
  const [aiOpen, setAiOpen] = useState(false)
  const openAi = () => {
    if (role === "admin") {
      void navigate({ to: "/manager/config/$tab", params: { tab: "ai" } })
    } else {
      setAiOpen(true)
    }
  }
  const openProfile = () => {
    setAiOpen(false)
    void navigate({ to: "/manager/config/$tab", params: { tab: "profile" } })
  }
  const importPreviewId = "quizz-csv-preview"
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false)
  const [templateListVersion, setTemplateListVersion] = useState(0)
  const [templateMetaOpen, setTemplateMetaOpen] = useState(false)
  const [selectedTemplate, setSelectedTemplate] = useState<
    TemplateMeta | undefined
  >(undefined)

  const handleTemplateMetaSaved = () => {
    setTemplateMetaOpen(false)
    setSelectedTemplate(undefined)
    setTemplateListVersion((version) => version + 1)
  }

  return (
    <>
      <WorkspacePage id="quiz-heading" title={t("manager:quizList.title")} action={{
        label: t("manager:quizz.create"),
        shortLabel: t("manager:users.create"),
        icon: Plus,
        testId: "quizz-create-btn",
        onClick: createQuiz,
        disabled: bulk,
        menu: bulk ? undefined : {
          label: t("manager:quizList.createMenu"),
          actions: [
            { key: "template", testId: "quizz-template-btn", label: t("manager:templates.open"), icon: LayoutTemplate, onClick: event => {
              rowFocus.capture(event)
              setTemplatePickerOpen(true)
            } },
            { key: "import", testId: "quizz-import-btn", label: t("manager:quizz.import"), icon: FileUp, onClick: event => {
              rowFocus.capture(event)
              setImportOpen(true)
            } },
            { key: "ai", testId: "quizz-ai-btn", label: t("manager:quizz.withAi"), icon: Sparkles, onClick: event => {
              rowFocus.capture(event)
              openAi()
            } },
          ],
        },
      }}>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.csv"
          className="hidden"
          data-testid="quizz-file-input"
          onChange={(event) => void handleImport(event)}
        />

        {children}
      </WorkspacePage>

      <QuizzDialogs
        pendingDelete={manager.quizz.find(q => q.id === pendingDelete?.id) ?? null}
        setPendingDelete={setPendingDelete}
        handleDelete={() => {
          if (!pendingDelete) return
          const reject = onDelete(pendingDelete.id)
          handleDelete(ids => { if (!ids.length) reject() })
        }}
        bulkDeleteOpen={bulkDeleteOpen}
        busy={busy}
        setBulkDeleteOpen={setBulkDeleteOpen}
        selectionCount={marked.length}
        hiddenCount={hiddenCount}
        selectedSubjects={marked.map(q => q.subject)}
        handleBulkDelete={() => handleBulkDelete(marked.map(q => q.id), deselect)}
        onBulkCloseAutoFocus={onBulkCloseAutoFocus}
        pendingDuplicate={manager.quizz.find(q => !q.archived && q.id === pendingDuplicate?.id) ?? null}
        setPendingDuplicate={setPendingDuplicate}
        handleDuplicate={handleDuplicate}
        importOpen={importOpen}
        importError={importError}
        importReading={importReading}
        importSaving={importSaving}
        chooseFile={() => fileInputRef.current?.click()}
        importPreview={importPreview}
        setImportTitle={setImportTitle}
        importPreviewId={importPreviewId}
        confirmImport={confirmImport}
        dismissImportPreview={dismissImportPreview}
        onCloseAutoFocus={rowFocus.onCloseAutoFocus}
      />

      <DialogPanel
        open={aiOpen}
        onOpenChange={setAiOpen}
        contentId="quiz-ai-dialog"
        onCloseAutoFocus={rowFocus.onCloseAutoFocus}
        size="m"
        titleId="quiz-ai-title"
        title={t("manager:ai.generate.quizTitle")}
      >
        <div className="mt-4">
          {aiOpen && <ConfigAI onConfigureProfile={openProfile} />}
        </div>
      </DialogPanel>

      <TemplatePickerDialog
        open={templatePickerOpen}
        hidden={templateMetaOpen}
        reloadVersion={templateListVersion}
        onOpenChange={setTemplatePickerOpen}
        onCloseAutoFocus={rowFocus.onCloseAutoFocus}
        onRename={(template) => {
          setSelectedTemplate(template)
          setTemplateMetaOpen(true)
        }}
        onCreate={() => {
          setSelectedTemplate(undefined)
          setTemplateMetaOpen(true)
        }}
      />

      <TemplateMetaDialog
        open={templateMetaOpen}
        onOpenChange={setTemplateMetaOpen}
        template={selectedTemplate}
        onSaved={handleTemplateMetaSaved}
      />
    </>
  )
}

export default ConfigManageQuizz
