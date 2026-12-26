import { rowListClass } from "../../console/rowStyles"
import * as Select from "@radix-ui/react-select"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import Badge, {
  assignTriggerClass,
} from "@razzoozle/web/components/manager/Badge"
import BulkActionToolbar from "@razzoozle/web/components/manager/BulkActionToolbar"
import BulkNamePreview from "@razzoozle/web/components/manager/BulkNamePreview"
import FilterGroup from "@razzoozle/web/components/manager/FilterGroup"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import RowSelectionControl from "@razzoozle/web/components/manager/RowSelectionControl"
import SelectAllControl from "@razzoozle/web/components/manager/SelectAllControl"
import {
  popoverContentClass,
  popoverItemClass,
} from "@razzoozle/web/components/manager/popover"
import LabelChip from "@razzoozle/web/components/labels/LabelChip"
import LabelFilterPills from "@razzoozle/web/components/labels/LabelFilterPills"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import {
  EmptyState,
  ListRow,
  SearchField,
} from "@razzoozle/web/features/manager/components/console"
import { useLabelManager } from "@razzoozle/web/features/manager/components/configurations/labels/useLabelManager"
import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import { Eye, Library, Plus, SearchX, SquarePen, Trash2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { listMotion } from "@razzoozle/web/features/manager/components/console/listMotion"
import type { ClickEvent } from "./types"
import { useCatalogManager } from "./useCatalogManager"
import { formatDate } from "./utils"
import { CatalogQuestionModal } from "./CatalogQuestionModal"

const ConfigCatalog = () => {
  const { t, i18n } = useTranslation()
  const { labels } = useLabelManager()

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
    openAddModal,
    openEditModal,
    closeModal,
    handleDelete,
    selection,
    handleBulkDelete,
    handleLabelAssign,
    startSave,
    saving,
    deleting,
  } = useCatalogManager()

  return (
    <>
      <div className="flex flex-1 flex-col">
        <div className="mb-4 flex shrink-0 flex-col gap-4">
          <PageHeader
            title={t("manager:catalog.title")}
            subtitle={t("manager:catalog.intro")}
          />

          <SearchField
            id="catalog-search"
            value={search}
            onChange={setSearch}
            placeholder={t("manager:catalog.searchPlaceholder")}
            label={t("manager:catalog.search")}
            className="relative w-full"
          />

          <FilterGroup label={t("manager:catalog.scope.label")}>
            {(
              [
                { key: "own", label: t("manager:catalog.scope.own") },
                { key: "global", label: t("manager:catalog.scope.global") },
                { key: "all", label: t("manager:catalog.scope.all") },
              ] as const
            ).map((entry) => (
              <FilterPill
                key={entry.key}
                active={scope === entry.key}
                onClick={() => setScope(entry.key)}
              >
                {entry.label}
              </FilterPill>
            ))}
          </FilterGroup>

          {klassenEnabled && labels.length > 0 && (
            <FilterGroup label={t("manager:tabs.labels")}>
              <LabelFilterPills
                labels={labels}
                activeId={selectedLabelId}
                onChange={setSelectedLabelId}
              />
            </FilterGroup>
          )}
        </div>

        {selectionActive && (
          <BulkActionToolbar
            count={selectionCount}
            label={t("manager:catalog.bulkSelected", { count: selectionCount })}
            onClear={selection.clear}
          >
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={deleting}
              onClick={() => setBulkDeleteOpen(true)}
              data-testid="catalog-bulk-delete-btn"
            >
              <Trash2 aria-hidden />
              {t("manager:bulk.deleteSelected")}
            </Button>
          </BulkActionToolbar>
        )}

        {entries.length === 0 ? (
          <div className="flex min-h-0 flex-1 flex-col justify-center">
            <EmptyState
              icon={Library}
              headline={t("manager:catalog.emptyHeadline")}
              hint={t("manager:catalog.empty")}
            />
          </div>
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={SearchX}
            headline={t("manager:catalog.noResults")}
            hint={t("manager:catalog.noResultsHint")}
            action={{
              label: t("manager:classes.resetFilters"),
              onClick: () => {
                setSearch("")
                setSelectedLabelId(null)
              },
            }}
          />
        ) : (
          <>
            {filteredEntries.some((entry) => entry.canEdit !== false) && (
              <SelectAllControl
                id="catalog-select-all"
                data-testid="catalog-select-all"
                allSelected={selection.allSelected}
                someSelected={selection.someSelected}
                selectedCount={selection.selected.size}
                totalCount={
                  filteredEntries.filter((entry) => entry.canEdit !== false)
                    .length
                }
                onToggleAll={selection.toggleAll}
              />
            )}

            <div
              className={`flex min-h-0 flex-1 flex-col ${rowListClass}`}
              ref={listMotion("catalog", filteredEntries.length)}
            >
              {filteredEntries.map((entry) => {
                const canEdit = entry.canEdit !== false
                const canOpenEditor = canEdit && !deleting
                const type = entry.question.type ?? "choice"
                const source = entry.source ?? "manual"
                const entryLabelIds = entry.labelIds ?? []
                const entryTags = entry.tags ?? []
                const assignedLabels = labels.filter((label) =>
                  entryLabelIds.includes(label.id),
                )
                const availableLabels = labels.filter(
                  (label) => !entryLabelIds.includes(label.id),
                )
                const hasLabelFooter =
                  klassenEnabled &&
                  (assignedLabels.length > 0 || availableLabels.length > 0)
                const hasFooter = entryTags.length > 0 || hasLabelFooter

                return (
                  <div
                    key={entry.id}
                    data-testid={`catalog-row-${entry.id}`}
                  >
                    <ListRow
                      selected={selection.isSelected(entry.id)}
                      selection={
                        <RowSelectionControl
                          checked={selection.isSelected(entry.id)}
                          disabled={!canEdit}
                          onChange={() => {
                            if (canEdit) selection.toggle(entry.id)
                          }}
                          ariaLabel={t("manager:catalog.selectEntry", {
                            name: entry.question.question,
                          })}
                          data-testid={`catalog-checkbox-${entry.id}`}
                        />
                      }
                      leading={
                        <Library className="size-5 shrink-0 text-[var(--ink-muted)]" />
                      }
                      title={entry.question.question}
                      onClick={(event?: ClickEvent) =>
                        openEditModal(entry, event)
                      }
                      bodyLabel={t(
                        canOpenEditor
                          ? "manager:catalog.editEntry"
                          : "manager:catalog.viewEntry",
                        {
                          name: entry.question.question,
                        },
                      )}
                      meta={
                        <span className="flex flex-wrap items-center gap-2">
                          <Badge>
                            {t(TYPE_META_BY_ID[type].labelKey)}
                          </Badge>
                          <Badge className="bg-[var(--surface-3)] text-[var(--ink-medium)]">
                            {t(`manager:catalog.source.${source}`)}
                          </Badge>
                          <span>{formatDate(entry.addedAt, i18n?.language)}</span>
                        </span>
                      }
                      footer={
                        hasFooter && (
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-6">
                            {klassenEnabled &&
                              assignedLabels.map((label) => (
                                <LabelChip
                                  key={label.id}
                                  label={label}
                                  onRemove={
                                    canEdit
                                      ? () => {
                                          handleLabelAssign(
                                            entry.id,
                                            entryLabelIds.filter(
                                              (id) => id !== label.id,
                                            ),
                                          )
                                        }
                                      : undefined
                                  }
                                />
                              ))}

                            {canEdit && klassenEnabled && availableLabels.length > 0 && (
                              <Select.Root
                                value=""
                                onValueChange={(val: string) => {
                                  handleLabelAssign(entry.id, [
                                    ...entryLabelIds,
                                    Number(val),
                                  ])
                                }}
                              >
                                <Select.Trigger
                                  aria-label={t("manager:labels.assignLabel")}
                                  onPointerDown={(e) => e.stopPropagation()}
                                  className={assignTriggerClass}
                                >
                                  <Plus className="size-3" />
                                  <Select.Value
                                    placeholder={t(
                                      "manager:labels.assignTitle",
                                    )}
                                  />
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
                                          <Select.ItemText>
                                            {label.name}
                                          </Select.ItemText>
                                        </Select.Item>
                                      ))}
                                    </Select.Viewport>
                                  </Select.Content>
                                </Select.Portal>
                              </Select.Root>
                            )}

                            {entryTags.map((tag, tagIndex) => (
                              <Badge
                                key={`${tag}-${tagIndex}`}
                                className="bg-[var(--surface-3)] text-[var(--ink-medium)]"
                              >
                                {tag}
                              </Badge>
                            ))}
                          </div>
                        )
                      }
                      actions={[
                        canOpenEditor
                          ? {
                              key: "edit",
                              icon: SquarePen,
                              label: t("manager:catalog.edit"),
                              onClick: (event?: ClickEvent) =>
                                openEditModal(entry, event),
                            }
                          : {
                              key: "view",
                              icon: Eye,
                              label: t("manager:catalog.view"),
                              onClick: (event?: ClickEvent) =>
                                openEditModal(entry, event),
                            },
                        {
                          key: "delete",
                          icon: Trash2,
                          label: t("manager:catalog.delete"),
                          destructive: true,
                            disabled: !canEdit || deleting,
                          title: canEdit
                            ? undefined
                            : t("manager:catalog.locked"),
                          onClick: () => {
                            if (!canEdit) return
                            setPendingDelete({
                              id: entry.id,
                              question: entry.question.question,
                            })
                          },
                        },
                      ]}
                    />
                  </div>
                )
              })}
            </div>
          </>
        )}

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
          title={t("manager:catalog.delete")}
          description={
            <span className="break-words">
              {t("manager:catalog.deleteConfirm", { name: pendingDelete?.question ?? "" })}
            </span>
          }
          confirmDisabled={deleting}
          confirmLabel={t("common:delete")}
          onConfirm={handleDelete}
        />

        <AlertDialog
          open={bulkDeleteOpen}
          onOpenChange={setBulkDeleteOpen}
          title={t("manager:catalog.bulkDeleteTitle")}
          description={bulkDeleteOpen && (
            <BulkNamePreview
              items={filteredEntries.filter((entry) => selection.isSelected(entry.id))}
              getName={(entry) => entry.question.question}
            >
              {t("manager:catalog.bulkDeleteConfirm", { count: selectionCount })}
            </BulkNamePreview>
          )}
          confirmLabel={t("manager:bulk.deleteSelected")}
          confirmDisabled={deleting || !selectionActive}
          onConfirm={handleBulkDelete}
        />
      </div>

      <ActionFooterCompact
        instanceId="catalog"
        actions={[
          {
            key: "create",
            iconName: "Create",
            intent: "primary",
            label: t("manager:catalog.addManual"),
            disabled: deleting,
            onClick: openAddModal,
            testId: "catalog-create-btn",
          },
        ]}
      />
    </>
  )
}

export default ConfigCatalog
