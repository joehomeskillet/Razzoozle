import Button from "@razzoozle/web/components/Button"
import FilterGroup from "@razzoozle/web/components/manager/FilterGroup"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import BulkActionToolbar from "@razzoozle/web/components/manager/BulkActionToolbar"
import Select from "@razzoozle/web/components/Select"
import SelectAllControl from "@razzoozle/web/components/manager/SelectAllControl"
import LabelFilterPills from "@razzoozle/web/components/labels/LabelFilterPills"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import { SearchField } from "@razzoozle/web/features/manager/components/console"
import { Trash2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useMemo, useRef, useState } from "react"

import { useLabelManager } from "../labels/useLabelManager"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useEntitySelection } from "@razzoozle/web/features/manager/hooks/useEntitySelection"
import TemplatePickerDialog from "@razzoozle/web/features/manager/components/templates/TemplatePickerDialog"
import TemplateMetaDialog from "@razzoozle/web/features/manager/components/templates/TemplateMetaDialog"
import QuizzDialogs from "./QuizzDialogs"
import QuizzList from "./QuizzList"
import type { SortKey } from "./types"
import type { TemplateMeta } from "@razzoozle/web/lib/templatesApi"
import ConfigAI from "../ai/ConfigAI"
import { useQuizzManager } from "./useQuizzManager"

const ConfigManageQuizz = () => {
  const {
    quizz,
    navigate,
    fileInputRef,
    showArchived,
    setShowArchived,
    search,
    setSearch,
    sortKey,
    setSortKey,
    pendingDelete,
    setPendingDelete,
    pendingDuplicate,
    setPendingDuplicate,
    bulkDeleteOpen,
    setBulkDeleteOpen,
    activeQuizz,
    archivedQuizz,
    hasMatches,
    busy,
    handleExport,
    handleBulkDelete,
    handleDelete,
    handleDuplicate,
    handleArchived,
    handleImport,
    importOpen,
    setImportOpen,
    importError,
    importPreview,
    setImportTitle,
    confirmImport,
    dismissImportPreview,
  } = useQuizzManager()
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
  const { klassenEnabled } = useConfig()
  const { labels } = useLabelManager()
  const [activeFilterId, setActiveFilterId] = useState<number | null>(null)
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false)
  const [templateListVersion, setTemplateListVersion] = useState(0)
  const [templateMetaOpen, setTemplateMetaOpen] = useState(false)
  const [selectedTemplate, setSelectedTemplate] = useState<
    TemplateMeta | undefined
  >(undefined)

  const { filteredActive, filteredArchived, hasFilteredMatches } =
    useMemo(() => {
      if (!klassenEnabled || activeFilterId === null) {
        return {
          filteredActive: activeQuizz,
          filteredArchived: archivedQuizz,
          hasFilteredMatches: hasMatches,
        }
      }

      const filtered = activeQuizz.filter((q) =>
        (q.labelIds ?? []).includes(activeFilterId),
      )
      const filteredArch = archivedQuizz.filter((q) =>
        (q.labelIds ?? []).includes(activeFilterId),
      )

      return {
        filteredActive: filtered,
        filteredArchived: filteredArch,
        hasFilteredMatches: filtered.length > 0 || filteredArch.length > 0,
      }
    }, [klassenEnabled, activeFilterId, activeQuizz, archivedQuizz, hasMatches])

  const selectableQuizIds = useMemo(
    () => filteredActive.map((quiz) => quiz.id),
    [filteredActive],
  )
  const selection = useEntitySelection(selectableQuizIds)
  const selectedSubjects = bulkDeleteOpen
    ? filteredActive.filter((quiz) => selection.selected.has(quiz.id)).map((quiz) => quiz.subject)
    : []

  const listRef = useRef<HTMLElement>(null)
  const focusList = () => listRef.current?.focus()

  const handleBulkDeleteConfirm = () => {
    handleBulkDelete(Array.from(selection.selected))
    selection.clear()
  }

  const handleTemplateMetaSaved = () => {
    setTemplateMetaOpen(false)
    setSelectedTemplate(undefined)
    setTemplateListVersion((version) => version + 1)
  }

  return (
    <>
      {/* No min-h-0 here: it breaks sticky ActionFooter (sibling) — see ActionFooter.tsx */}
      <div className="flex flex-1 flex-col">
        <div className="mb-4 flex shrink-0 flex-col gap-3">
          <PageHeader
            title={t("manager:tabs.quizz")}
            subtitle={t("manager:quizz.intro")}
          />
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.csv"
          className="hidden"
          data-testid="quizz-file-input"
          onChange={(event) => void handleImport(event)}
        />

        {quizz.length > 0 && (
          <div className="mb-4 flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
            <SearchField
              id="quizz-search"
              value={search}
              onChange={setSearch}
              placeholder={t("manager:quizz.searchPlaceholder")}
              label={t("manager:quizz.search")}
              className="relative min-w-0 flex-1"
            />
            <div className="shrink-0">
              <label htmlFor="quizz-sort" className="sr-only">
                {t("manager:quizz.sort")}
              </label>
              <Select
                id="quizz-sort"
                value={sortKey}
                onChange={(event) => setSortKey(event.target.value as SortKey)}
                aria-label={t("manager:quizz.sort")}
              >
                <option value="name-asc">
                  {t("manager:quizz.sortNameAsc")}
                </option>
                <option value="updated-desc">
                  {t("manager:quizz.sortLastEdited")}
                </option>
                <option value="count-desc">
                  {t("manager:quizz.sortCountDesc")}
                </option>
                <option value="count-asc">
                  {t("manager:quizz.sortCountAsc")}
                </option>
              </Select>
            </div>
          </div>
        )}

        {klassenEnabled && labels.length > 0 && (
          <div className="mb-4 flex shrink-0">
            <FilterGroup label={t("manager:tabs.labels")}>
              <LabelFilterPills
                labels={labels}
                activeId={activeFilterId}
                onChange={setActiveFilterId}
              />
            </FilterGroup>
          </div>
        )}

        {/* Bulk toolbar: inline only when ≥1 selected (not sticky; ActionFooter stays sticky) */}
        {selection.selectionActive && (
          <BulkActionToolbar
            count={selection.selected.size}
            label={t("manager:quizz.bulkSelected", {
              count: selection.selected.size,
            })}
            onClear={() => selection.clear()}
          >
            <Button
              size="sm"
              variant="danger"
              className="rounded-lg"
              disabled={busy}
              onClick={() => setBulkDeleteOpen(true)}
              classNameContent="min-w-0 gap-1"
            >
              <Trash2 className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">
                {t("manager:bulk.deleteSelected")}
              </span>
            </Button>
          </BulkActionToolbar>
        )}

        {filteredActive.length > 0 && (
          <SelectAllControl
            id="quizz-select-all"
            data-testid="quizz-select-all"
            allSelected={selection.allSelected}
            someSelected={selection.someSelected}
            selectedCount={selection.selected.size}
            totalCount={filteredActive.length}
            onToggleAll={selection.toggleAll}
          />
        )}

        <section
          aria-label={t("manager:tabs.quizz")}
          ref={listRef}
          tabIndex={-1}
          className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
        >
          <QuizzList
            quizz={quizz}
            hasMatches={hasFilteredMatches}
            activeQuizz={filteredActive}
            archivedQuizz={filteredArchived}
            selected={selection.selected}
            showArchived={showArchived}
            navigate={navigate}
            toggleSelect={selection.toggle}
            busy={busy}
            handleExport={handleExport}
            handleArchived={(id, archived) => {
              handleArchived(id, archived)
              // The menu first restores focus to its trigger, which may disappear.
              if (archived) window.requestAnimationFrame(focusList)
            }}
            setPendingDelete={setPendingDelete}
            setPendingDuplicate={setPendingDuplicate}
            setShowArchived={setShowArchived}
            labels={klassenEnabled ? labels : []}
          />
        </section>

        <QuizzDialogs
          pendingDelete={pendingDelete}
          setPendingDelete={setPendingDelete}
          handleDelete={handleDelete}
          bulkDeleteOpen={bulkDeleteOpen}
          busy={busy}
          setBulkDeleteOpen={setBulkDeleteOpen}
          selectionCount={selection.selected.size}
          selectedSubjects={selectedSubjects}
          handleBulkDelete={handleBulkDeleteConfirm}
          pendingDuplicate={pendingDuplicate}
          setPendingDuplicate={setPendingDuplicate}
          handleDuplicate={handleDuplicate}
          importOpen={importOpen}
          importError={importError}
          chooseFile={() => fileInputRef.current?.click()}
          importPreview={importPreview}
          setImportTitle={setImportTitle}
          importPreviewId={importPreviewId}
          confirmImport={confirmImport}
          dismissImportPreview={dismissImportPreview}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            focusList()
          }}
        />
      </div>

      <ActionFooterCompact
        instanceId="quiz"
        actions={[
          {
            key: "quizz-template",
            iconName: "Template",
            intent: "secondary",
            testId: "quizz-template-btn",
            label: t("manager:templates.open"),
            showLabelOnLaptop: true,
            onClick: () => setTemplatePickerOpen(true),
          },
          {
            key: "quizz-import",
            iconName: "Import",
            intent: "secondary",
            testId: "quizz-import-btn",
            label: t("manager:quizz.import"),
            showLabelOnLaptop: true,
            popup: { hasPopup: "dialog", controls: importPreviewId, expanded: importOpen },
            onClick: () => setImportOpen(true),
          },
          {
            key: "quizz-ai",
            iconName: "Sparkles",
            intent: "secondary",
            testId: "quizz-ai-btn",
            label: t("manager:quizz.withAi"),
            showLabelOnLaptop: true,
            popup: role === "admin" ? undefined : {
              hasPopup: "dialog", controls: "quiz-ai-dialog", expanded: aiOpen,
            },
            onClick: openAi,
          },
          {
            key: "quizz-create",
            iconName: "Create",
            intent: "primary",
            testId: "quizz-create-btn",
            label: t("manager:quizz.create"),
            onClick: () => navigate({ to: "/manager/quizz" }),
          },
        ]}
      />

      <DialogPanel
        open={aiOpen}
        onOpenChange={setAiOpen}
        contentId="quiz-ai-dialog"
        titleId="quiz-ai-title"
        title={t("manager:ai.generate.quizTitle")}
      >
        <div className="mt-4">
          {aiOpen && <ConfigAI onConfigureProfile={openProfile} />}
        </div>
      </DialogPanel>

      <TemplatePickerDialog
        open={templatePickerOpen}
        reloadVersion={templateListVersion}
        onOpenChange={setTemplatePickerOpen}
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
