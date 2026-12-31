import * as Select from "@radix-ui/react-select"
import { mathToPlain } from "@razzoozle/common/utils/mathText"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import QuestionMedia from "@razzoozle/web/components/QuestionMedia"
import { RichText } from "@razzoozle/web/components/RichText"
import { assignTriggerClass } from "@razzoozle/web/components/manager/Badge"
import BulkNamePreview from "@razzoozle/web/components/manager/BulkNamePreview"
import FilterGroup from "@razzoozle/web/components/manager/FilterGroup"
import {
  popoverContentClass,
  popoverItemClass,
} from "@razzoozle/web/components/manager/popover"
import LabelChip from "@razzoozle/web/components/labels/LabelChip"
import LabelFilterPills from "@razzoozle/web/components/labels/LabelFilterPills"
import { quizCoverUrl } from "@razzoozle/web/features/characters/art/cover"
import { PinSolution } from "@razzoozle/web/features/game/phone/states/solutions/PinSolution"
import { ANSWERS_LABELS } from "@razzoozle/web/features/game/utils/constants"
import {
  CoverImage, EmptyState, SearchField, SelectionBar, StatusMark, WorkspaceDetail,
  WorkspaceList, WorkspacePage, WorkspaceRow, WorkspaceSplit, WorkspaceTabs,
} from "../../console/workspace"
import { useLabelManager } from "@razzoozle/web/features/manager/components/configurations/labels/useLabelManager"
import { useDeleteFocus } from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import clsx from "clsx"
import { Check, Eye, LockKeyhole, Plus, SquareCheck, SquarePen, Trash2, X } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { formatDay } from "@razzoozle/web/utils/formatWhen"
import { catalogAnswers } from "./utils"
import { useCatalogManager } from "./useCatalogManager"
import { CatalogQuestionModal } from "./CatalogQuestionModal"

const scopes = ["all", "own", "global"] as const

const ConfigCatalog = () => {
  const { t, i18n } = useTranslation()
  const { labels } = useLabelManager()
  const deleteFocus = useDeleteFocus("catalog-select-all", "catalog-heading")

  const {
    search,
    setSearch,
    scope,
    setScope,
    selectedLabelId,
    setSelectedLabelId,
    klassenEnabled,
    modalMode,
    editingEntry,
    modalOpen,
    opener,
    pendingDelete,
    setPendingDelete,
    bulkDeleteOpen,
    setBulkDeleteOpen,
    selectionCount,
    selectionActive,
    entries,
    filteredEntries,
    loadState,
    requestCatalog,
    selectableCount,
    openAddModal,
    openEditModal,
    closeModal,
    handleDelete,
    selection,
    handleBulkDelete,
    handleLabelAssign,
    labelsBusy,
    startSave,
    saving,
    deleting,
  } = useCatalogManager()

  const [activeId, setActiveId] = useState<string | null>(null)
  const [multiple, setMultiple] = useState(false)
  const active = activeId === null ? filteredEntries[0] : filteredEntries.find(entry => entry.id === activeId)
  // Let the sheet close before showing the next desktop preview after deletion.
  useEffect(() => {
    if (!active && activeId !== null) setActiveId(null)
  }, [active, activeId])
  const question = active?.question
  const canEdit = active?.canEdit !== false
  const entryLabelIds = active?.labelIds ?? []
  const assignedLabels = labels.filter(label => entryLabelIds.includes(label.id))
  const availableLabels = labels.filter(label => !entryLabelIds.includes(label.id))
  const title = t("manager:catalog.title")
  const endSelection = () => {
    selection.clear()
    setMultiple(false)
  }
  const detail = multiple ? (
    <WorkspaceDetail
      title={t("manager:bulk.selected", { count: selectionCount })}
      meta={t("manager:bulk.selectionHint")}
      secondary={[{ label: t("quizz:list.selectDone"), onClick: endSelection }]}
    >
      <ul className="list-disc space-y-1 pl-5">
        {entries.filter(entry => selection.isSelected(entry.id)).map(entry => <li key={entry.id}>{mathToPlain(entry.question.question)}</li>)}
      </ul>
    </WorkspaceDetail>
  ) : active && question ? (
    <WorkspaceDetail
      key={active.id}
      title={mathToPlain(question.question)}
      cover={question.type === "drop-pin" && question.media?.type === "image" ? (
        <PinSolution imageUrl={question.media.url} hotspots={question.hotspots ?? []} hotspotSpace={question.hotspotSpace} />
      ) : question.media?.type === "video" ? (
        <video className="max-h-60 w-full" src={question.media.url} controls playsInline preload="metadata" />
      ) : question.media ? (
        <div className="flex justify-center">
          <QuestionMedia media={question.media} alt={question.question} maxHeight="15rem" autoPlayAudio={false} />
        </div>
      ) : (
        <div className="flex max-h-40 items-center overflow-hidden bg-surface-3">
          <CoverImage src={quizCoverUrl(active.id)} motif="classic" />
        </div>
      )}
      eyebrow={
        <div className="flex flex-wrap gap-2">
          <StatusMark>{t(TYPE_META_BY_ID[question.type ?? "choice"].labelKey)}</StatusMark>
          {scope !== "all" && <StatusMark>{t(`manager:catalog.scope.${scope}`)}</StatusMark>}
          {!canEdit && <StatusMark><LockKeyhole aria-hidden className="mr-1 size-4" />{t("manager:catalog.readOnly")}</StatusMark>}
        </div>
      }
      facts={[
        { label: t("manager:catalog.origin"), value: t(`manager:catalog.source.${active.source ?? "manual"}`) },
        { label: t("manager:catalog.tags"), value: active.tags?.join(", ") || "—" },
      ]}
      primary={canEdit ? {
        label: t("manager:catalog.edit"), icon: SquarePen, disabled: deleting,
        onClick: currentTarget => openEditModal(active, { currentTarget }),
      } : undefined}
      secondary={canEdit ? undefined : [{
        label: t("manager:catalog.view"), icon: Eye,
        onClick: currentTarget => openEditModal(active, { currentTarget }),
      }]}
      danger={canEdit ? {
        label: t("manager:catalog.delete"), icon: Trash2, disabled: deleting,
        onClick: currentTarget => {
          deleteFocus.capture({ currentTarget })
          setPendingDelete({ id: active.id, question: mathToPlain(question.question) })
        },
      } : undefined}
    >
      {catalogAnswers(question, t).map(({ text, correct }, index) => (
        <div key={index} className={clsx("flex items-center gap-2 rounded-sm px-3 py-2",
          correct ? "bg-status-online-bg font-semibold text-status-online-text" : "bg-surface-2 text-ink")}>
          {!!question.answers?.length && <StatusMark>{ANSWERS_LABELS[index]}</StatusMark>}
          <span className="min-w-0 flex-1"><RichText text={text} /></span>
          {correct && (
            <>
              <span className="sr-only">{t("manager:resultView.correct")}</span>
              <Check aria-hidden className="size-4 shrink-0" strokeWidth={4} />
            </>
          )}
        </div>
      ))}
      {!canEdit && <p className="text-ink-subtle">{t("manager:catalog.locked")}</p>}
      {klassenEnabled && labels.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-6 **:rounded-sm!">
          {assignedLabels.map((label) => (
            <LabelChip
              key={label.id}
              label={label}
              busy={labelsBusy}
              onRemove={canEdit
                ? () => handleLabelAssign(active.id, entryLabelIds.filter(id => id !== label.id))
                : undefined}
            />
          ))}

          {canEdit && availableLabels.length > 0 && (
            <Select.Root
              value=""
              disabled={labelsBusy}
              onValueChange={(val: string) => handleLabelAssign(active.id, [...entryLabelIds, Number(val)])}
            >
              <Select.Trigger
                aria-label={t("manager:labels.assignLabel")}
                onPointerDown={(e) => e.stopPropagation()}
                className={assignTriggerClass}
              >
                <Plus className="size-3" />
                <Select.Value placeholder={t("manager:labels.assignTitle")} />
              </Select.Trigger>
              <Select.Portal>
                <Select.Content
                  position="popper"
                  sideOffset={4}
                  onCloseAutoFocus={(e) => e.preventDefault()}
                  className={`z-50 min-w-32 overflow-hidden ${popoverContentClass}`}
                >
                  <Select.Viewport className="p-1">
                    {availableLabels.map((label) => (
                      <Select.Item
                        key={label.id}
                        value={String(label.id)}
                        className={popoverItemClass}
                      >
                        <Select.ItemText>{label.name}</Select.ItemText>
                      </Select.Item>
                    ))}
                  </Select.Viewport>
                </Select.Content>
              </Select.Portal>
            </Select.Root>
          )}
        </div>
      )}
    </WorkspaceDetail>
  ) : null

  return (
    <>
      <WorkspacePage id="catalog-heading" title={title} action={{
        label: t("manager:catalog.addManual"), shortLabel: t("manager:catalog.addShort"), icon: Plus, disabled: deleting, testId: "catalog-create-btn",
        onClick: currentTarget => openAddModal({ currentTarget }),
      }}>
        {deleting && <p role="status">{t("manager:reasons.busy")}</p>}
        <WorkspaceSplit sheetTitle={t("manager:catalog.details")} detail={detail} detailKey={multiple ? "multiple" : active?.id}>
          {openDetail => (
            <>
              <SearchField
                id="catalog-search"
                value={search}
                onChange={setSearch}
                placeholder={t("manager:catalog.searchPlaceholder")}
                label={t("manager:catalog.search")}
                className="relative mb-2 w-full"
              />
              {klassenEnabled && labels.length > 0 && (
                <FilterGroup label={t("manager:tabs.labels")}>
                  <div className="**:rounded-sm!">
                    <LabelFilterPills labels={labels} activeId={selectedLabelId} onChange={setSelectedLabelId} />
                  </div>
                </FilterGroup>
              )}
              <WorkspaceTabs
                label={t("manager:catalog.scope.label")}
                tabs={scopes.map(key => ({ key, label: t(`manager:catalog.scope.${key}`) }))}
                value={scope}
                onChange={next => {
                  if (scope === next) return
                  setActiveId(null)
                  setMultiple(false)
                  setScope(next)
                }}
                actions={(multiple || selectableCount > 0) && (
                  <Button variant="ghost" type="button" size="sm" className="px-1 underline decoration-2 underline-offset-4 max-sm:px-0"
                    onClick={multiple ? endSelection : () => setMultiple(true)}>
                    {/* The text alone stays beside the tabs on a phone. */}
                    {multiple ? <X aria-hidden className="max-sm:hidden" /> : <SquareCheck aria-hidden className="max-sm:hidden" />}
                    {t(multiple ? "common:cancel" : "manager:catalog.select")}
                  </Button>
                )}
              >
                {multiple && (
                  <div className="min-h-23 sm:min-h-11">
                    <SelectionBar
                      id="catalog-select-all"
                      emptyFocusId="catalog-heading"
                      data-testid="catalog-bulk-toolbar"
                      label={t("manager:catalog.title")}
                      selectedCount={selectionCount}
                      totalCount={selectableCount}
                      hiddenCount={selection.hiddenCount}
                      allSelected={selection.allSelected}
                      someSelected={selection.someSelected}
                      onToggleAll={selection.toggleAll}
                      onClear={selection.clear}
                      actions={[
                        {
                          key: "delete",
                          icon: Trash2,
                          label: t("manager:bulk.deleteSelected"),
                          destructive: true,
                          testId: "catalog-bulk-delete-btn",
                          disabled: deleting,
                          onClick: (event) => {
                            deleteFocus.capture(event)
                            setBulkDeleteOpen(true)
                          },
                        },
                      ]}
                    />
                  </div>
                )}
                {loadState === "error" && (
                  <EmptyState headline={t("errors:catalog.loadFailed")}
                    action={{ label: t("common:offlinePage.retry"), onClick: requestCatalog }} />
                )}
                {entries.length === 0 ? (
                  loadState === "loading" ? <p role="status" className="py-4">{t("common:loading")}</p>
                    : loadState === "ready" && (
                      <EmptyState
                        headline={t(scope === "all" ? "manager:catalog.emptyHeadline" : "manager:catalog.noResults")}
                        action={scope !== "all" ? {
                          label: t("manager:catalog.scope.all"), onClick: () => setScope("all"),
                        } : undefined}
                      />
                    )
                ) : filteredEntries.length === 0 ? (
                  <EmptyState headline={t("manager:catalog.noResults")} action={{
                    label: t("manager:classes.resetFilters"),
                    onClick: () => {
                      setSearch("")
                      setSelectedLabelId(null)
                    },
                  }} />
                ) : (
                  <WorkspaceList label={title}>
                    {filteredEntries.map(entry => {
                      const locked = entry.canEdit === false
                      const { media, type = "choice" } = entry.question
                      return (
                        <div key={entry.id} data-testid={`catalog-row-${entry.id}`}>
                          <div data-testid={multiple && !locked ? `catalog-checkbox-${entry.id}` : undefined}>
                            <WorkspaceRow
                              title={mathToPlain(entry.question.question)}
                              cover={<CoverImage src={media?.type === "image" ? media.url : quizCoverUrl(entry.id)} motif="classic" />}
                              meta={
                                <>
                                  {t(TYPE_META_BY_ID[type].labelKey)} · {t(`manager:catalog.source.${entry.source ?? "manual"}`)} · <span className="whitespace-nowrap">{formatDay(entry.addedAt, i18n.language)}</span>
                                  {locked && (
                                    <span className="ml-2 inline-flex align-middle">
                                      <LockKeyhole className="size-4" aria-hidden />
                                      <span className="sr-only">{t("manager:catalog.readOnly")}</span>
                                    </span>
                                  )}
                                </>
                              }
                              selected={multiple ? selection.isSelected(entry.id) : active?.id === entry.id}
                              multiple={multiple && !locked}
                              disabled={multiple && locked}
                              onSelect={trigger => {
                                if (multiple) {
                                  if (!locked) selection.toggle(entry.id)
                                } else {
                                  setActiveId(entry.id)
                                  openDetail(trigger)
                                }
                              }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </WorkspaceList>
                )}
              </WorkspaceTabs>
            </>
          )}
        </WorkspaceSplit>
      </WorkspacePage>

      {/* The sheet must not treat clicks in either portalled dialog as outside presses. */}
      <div className="contents" onPointerDown={event => event.stopPropagation()}>
        <CatalogQuestionModal
          open={modalOpen}
          mode={modalMode}
          editingEntry={editingEntry}
          opener={opener}
          onClose={closeModal}
          onSaveStart={startSave}
          saving={saving}
        />

        <AlertDialog
          open={pendingDelete !== null}
          onOpenChange={(open) => {
            if (!open) {
              setPendingDelete(null)
            }
          }}
          title={t("manager:catalogPage.deleteTitle")}
          description={
            <span className="break-words">
              {t("manager:catalog.deleteConfirm", { name: pendingDelete?.question ?? "" })}
            </span>
          }
          confirmDisabled={deleting}
          confirmLabel={t("manager:catalogPage.remove")}
          onConfirm={() => {
            deleteFocus.release()
            handleDelete()
          }}
          onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
        />
      </div>

      <AlertDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title={t("manager:catalog.bulkDeleteTitle")}
        description={bulkDeleteOpen && (
          <BulkNamePreview
            items={entries.filter((entry) => selection.isSelected(entry.id))}
            getName={(entry) => mathToPlain(entry.question.question)}
          >
            {t("manager:catalog.bulkDeleteConfirm", { count: selectionCount })}
            {selection.hiddenCount > 0 && <> · {t("manager:bulk.hiddenSelected", { count: selection.hiddenCount })}</>}
          </BulkNamePreview>
        )}
        confirmLabel={t("manager:bulk.deleteSelected")}
        confirmDisabled={deleting || !selectionActive}
        onConfirm={handleBulkDelete}
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
      />
    </>
  )
}

export default ConfigCatalog
