import { rowListClass } from "../../console/rowStyles"
import * as Select from "@radix-ui/react-select"
import { mathToPlain } from "@razzoozle/common/utils/mathText"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Badge, {
  assignTriggerClass,
} from "@razzoozle/web/components/manager/Badge"
import BulkNamePreview from "@razzoozle/web/components/manager/BulkNamePreview"
import FilterGroup from "@razzoozle/web/components/manager/FilterGroup"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import RowSelectionControl from "@razzoozle/web/components/manager/RowSelectionControl"
import { SelectionBar } from "@razzoozle/web/components/manager/SelectionBar"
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
import { useDeleteFocus } from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import { Eye, Library, Plus, SearchX, SquarePen, Trash2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { listMotion } from "@razzoozle/web/features/manager/components/console/listMotion"
import { formatDay } from "@razzoozle/web/utils/formatWhen"
import type { ClickEvent } from "./types"
import { useCatalogManager } from "./useCatalogManager"
import { CatalogQuestionModal } from "./CatalogQuestionModal"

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
    knownEntries,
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
          <PageHeader id="catalog-heading" title={t("manager:tabs.catalog")} />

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

        <SelectionBar
          id="catalog-select-all"
          emptyFocusId="catalog-heading"
          data-testid="catalog-bulk-toolbar"
          label={t("manager:catalog.title")}
          selectedCount={selectionCount}
          totalCount={filteredEntries.filter((entry) => entry.canEdit !== false).length}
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
            action={{
              label: t("manager:classes.resetFilters"),
              onClick: () => {
                setSearch("")
                setSelectedLabelId(null)
              },
            }}
          />
        ) : (
          <div
            className={`flex min-h-0 flex-1 flex-col ${rowListClass}`}
            ref={listMotion("catalog", filteredEntries.length)}
          >
            {filteredEntries.map((entry) => {
              const canEdit = entry.canEdit !== false
              const canOpenEditor = canEdit && !deleting
              const questionText = mathToPlain(entry.question.question)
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
                          name: questionText,
                        })}
                        data-testid={`catalog-checkbox-${entry.id}`}
                      />
                    }
                    leading={
                      <Library className="size-5 shrink-0 text-ink-muted" />
                    }
                    title={questionText}
                    onClick={(event?: ClickEvent) =>
                      openEditModal(entry, event)
                    }
                    bodyLabel={t(
                      canOpenEditor
                        ? "manager:catalog.editEntry"
                        : "manager:catalog.viewEntry",
                      {
                        name: questionText,
                      },
                    )}
                    meta={
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge>
                          {t(TYPE_META_BY_ID[type].labelKey)}
                        </Badge>
                        <Badge className="bg-surface-3 text-ink-medium">
                          {t(`manager:catalog.source.${source}`)}
                        </Badge>
                        <span>{formatDay(entry.addedAt, i18n?.language || "de")}</span>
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
                              className="bg-surface-3 text-ink-medium"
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
                        onClick: (event) => {
                          if (!canEdit) return
                          deleteFocus.capture(event)
                          setPendingDelete({
                            id: entry.id,
                            question: questionText,
                          })
                        },
                      },
                    ]}
                  />
                </div>
              )
            })}
          </div>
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

        <AlertDialog
          open={bulkDeleteOpen}
          onOpenChange={setBulkDeleteOpen}
          title={t("manager:catalog.bulkDeleteTitle")}
          description={bulkDeleteOpen && (
            <BulkNamePreview
              items={knownEntries.filter((entry) => selection.isSelected(entry.id))}
              getName={(entry) => mathToPlain(entry.question.question)}
            >
              {t("manager:catalog.bulkDeleteConfirm", { count: selectionCount })}
            </BulkNamePreview>
          )}
          confirmLabel={t("manager:bulk.deleteSelected")}
          confirmDisabled={deleting || !selectionActive}
          onConfirm={handleBulkDelete}
          onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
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
            disabledReason: t("manager:reasons.busy"),
            onClick: openAddModal,
            testId: "catalog-create-btn",
          },
        ]}
      />
    </>
  )
}

export default ConfigCatalog
