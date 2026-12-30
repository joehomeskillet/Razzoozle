import { EVENTS } from "@razzoozle/common/constants"
import type { MediaMeta } from "@razzoozle/common/types/media"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Loader from "@razzoozle/web/components/Loader"
import BulkNamePreview from "@razzoozle/web/components/manager/BulkNamePreview"
import FilterGroup from "@razzoozle/web/components/manager/FilterGroup"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import { SelectionBar } from "@razzoozle/web/components/manager/SelectionBar"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import {
  EmptyState,
  SearchField,
} from "@razzoozle/web/features/manager/components/console"
import LabelFilterPills from "@razzoozle/web/components/labels/LabelFilterPills"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useDeleteFocus } from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import { mergeKnown } from "@razzoozle/web/features/manager/hooks/useEntitySelection"
import { useLabelManager } from "../labels/useLabelManager"
import clsx from "clsx"
import {
  Images,
  SearchX,
  Trash2,
  UploadCloud,
} from "lucide-react"
import { listMotion } from "@razzoozle/web/features/manager/components/console/listMotion"
import { useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { ACK_TIMEOUT_MS, describeBatch, useAckQueue } from "../useAckQueue"
import { MANAGER_MEDIA_ACCEPT, mediaDisplayName, mediaSearchFilter } from "./acceptedMedia"
import MediaCard from "./MediaCard"
import { useMediaDragDrop } from "./useMediaDragDrop"
import { useMediaSelection } from "./useMediaSelection"
import { useMediaUpload } from "./useMediaUpload"

type MediaScope = "own" | "global" | "all"

const ConfigMedia = () => {
  const { socket, isConnected } = useSocket()
  const { t } = useTranslation()
  const config = useConfig()
  const { labels } = useLabelManager()
  const deleteFocus = useDeleteFocus("media-select-all", "media-heading")

  const [items, setItems] = useState<MediaMeta[]>([])
  // Also what another scope hides: it can still be selected.
  const [known, setKnown] = useState<MediaMeta[]>([])
  const [search, setSearch] = useState("")
  const [sourceFilter, setSourceFilter] = useState<"all" | MediaMeta["source"]>(
    "all",
  )
  // Server-side ownership filter (own | global | all), sent on every LIST
  // request — see EVENTS.CATALOG.LIST's doc-comment for the same contract.
  const [scope, setScope] = useState<MediaScope>("all")
  const [loadedScope, setLoadedScope] = useState<MediaScope | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [labelFilter, setLabelFilter] = useState<number | null>(null)

  const queue = useAckQueue(EVENTS.MEDIA.ERROR)

  // The filter shown right now, for lists that are sent or answered later.
  const latestScope = useRef(scope)
  const listWaiting = useRef(false)

  const requestMedia = () => {
    // A list that still waits asks for the latest filter once it is sent.
    if (listWaiting.current) return
    listWaiting.current = true
    setListError(null)
    let sent = false
    let requested = latestScope.current
    let list: MediaMeta[] = []
    queue.enqueue(
      [
        {
          send: ({ complete }) => {
            sent = true
            listWaiting.current = false
            requested = latestScope.current
            socket.timeout(ACK_TIMEOUT_MS).emit(
              EVENTS.MEDIA.LIST,
              { scope: requested },
              (error, reply) => {
                if (error) return complete("errors:connection.timeout")
                if (!Array.isArray(reply)) {
                  return complete(typeof reply === "string" ? reply : "errors:media.loadFailed")
                }
                list = reply
                complete(null)
              },
            )
          },
        },
      ],
      ({ error }) => {
        // Only a list that was never sent still counts as waiting here.
        if (!sent) listWaiting.current = false
        if (requested !== latestScope.current) return
        if (error) {
          setLoadedScope(null)
          setListError(error)
          // A lost connection has its own notice, and the list reloads after it.
          if (socket.connected) toast.error(t(error))
          return
        }
        setLoadedScope(requested)
        setListError(null)
        setItems(list)
        setKnown((current) => mergeKnown(current, list, requested === "all"))
      },
      { next: true },
    )
  }

  useEffect(() => {
    if (isConnected) requestMedia()
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only a new filter or connection reloads the list
  }, [isConnected, scope])

  const {
    enqueueFiles,
    fileInputRef,
    handleUpload,
    openFilePicker,
    uploading,
  } = useMediaUpload(requestMedia, queue)

  const {
    dragActive,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop,
  } = useMediaDragDrop(enqueueFiles)

  const deleteMedia = (ids: string[], onSettled?: (summary: { failed: number }) => void) => {
    if (loadedScope !== latestScope.current) return
    queue.enqueue(
      ids.map((id) => ({
        send: ({ complete, signal }) => {
          socket.timeout(ACK_TIMEOUT_MS).emit(
            EVENTS.MEDIA.DELETE,
            { id },
            (error, reply) => {
              if (signal.aborted) return
              if (error) return complete("errors:connection.timeout")
              if (reply !== true) {
                return complete(typeof reply === "string" ? reply : "errors:media.saveFailed")
              }
              setItems((current) => current.filter((item) => item.id !== id))
              setKnown((current) => current.filter((item) => item.id !== id))
              complete(null)
            },
          )
        },
      })),
      (summary) => {
        requestMedia()
        if (summary.error) toast.error(describeBatch(t, summary))
        else toast.success(describeBatch(t, summary))
        onSettled?.(summary)
      },
    )
  }

  // On label:assigned for media, refetch the media list
  useEvent(EVENTS.LABEL.ASSIGNED, (data) => {
    if (data.entityType === "media") {
      requestMedia()
    }
  })

  const filtered = useMemo(() => {
    const matchesSearch = mediaSearchFilter(search)
    return items.filter((item) => {
      const matchesSource =
        sourceFilter === "all" || item.source === sourceFilter
      const matchesLabel =
        labelFilter === null || (item.labelIds?.includes(labelFilter) ?? false)

      return matchesSource && matchesLabel && matchesSearch(item)
    })
  }, [items, search, sourceFilter, labelFilter])

  const {
    allSelected,
    bulkDeleteOpen,
    clearSelection,
    handleBulkDelete,
    handleCardSelect,
    selected,
    selectionActive,
    setBulkDeleteOpen,
    toggleAll,
  } = useMediaSelection({ filtered, known, deleteMedia })

  const changeScope = (next: MediaScope) => {
    if (next === latestScope.current) {
      if (listError && isConnected) requestMedia()
      return
    }
    latestScope.current = next
    setLoadedScope(null)
    setListError(null)
    setBulkDeleteOpen(false)
    setItems([])
    setScope(next)
  }

  // Preview and warn about the same selection used for deletion.
  const selectedItems = bulkDeleteOpen ? known.filter((item) => selected.has(item.id)) : []
  const totalUsageCount = selectedItems.reduce((sum, item) => sum + (item.usage?.length ?? 0), 0)

  const clearFilters = () => {
    setSearch("")
    setSourceFilter("all")
    setLabelFilter(null)
  }

  const handleDelete = (id: string) => deleteMedia([id])
  const listUnavailable = loadedScope !== scope
  const loadError = listError ?? (isConnected ? null : "errors:connection.offline")

  const sourceFilters: Array<{
    key: "all" | MediaMeta["source"]
    label: string
  }> = [
    { key: "all", label: t("manager:media.filters.all") },
    { key: "upload", label: t("manager:media.filters.upload") },
    { key: "ai", label: t("manager:media.filters.ai") },
    { key: "theme", label: t("manager:media.filters.theme") },
  ]

  const scopeFilters: Array<{ key: MediaScope; label: string }> = [
    { key: "all", label: t("manager:media.scope.all") },
    { key: "own", label: t("manager:media.scope.own") },
    { key: "global", label: t("manager:media.scope.global") },
  ]

  return (
    // DnD handlers + the drop overlay live on the OUTER container so dragging a
    // file in works in every state — including an empty library or an empty
    // search result, not just when there are cards to grid.
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex min-h-0 flex-1 flex-col"
    >
      {dragActive && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 rounded-theme bg-accent-tint/90 text-accent-contrast"
        >
          <UploadCloud className="size-8" aria-hidden />
          <span className="text-sm font-semibold">
            {t("manager:media.dropHint")}
          </span>
        </div>
      )}
      <div className="mb-4 flex shrink-0 flex-col gap-4">
        <PageHeader id="media-heading" title={t("manager:tabs.media")} />

        <SearchField
          id="media-search"
          value={search}
          onChange={setSearch}
          placeholder={t("manager:media.searchPlaceholder")}
          label={t("manager:media.search")}
          className="relative w-full"
        />

        <FilterGroup label={t("manager:media.filters.label")}>
          {sourceFilters.map((entry) => (
            <FilterPill
              key={entry.key}
              active={sourceFilter === entry.key}
              onClick={() => setSourceFilter(entry.key)}
            >
              {entry.label}
            </FilterPill>
          ))}
        </FilterGroup>

        <FilterGroup label={t("manager:media.scope.label")}>
          {scopeFilters.map((entry) => (
            <FilterPill
              key={entry.key}
              active={scope === entry.key}
              onClick={() => changeScope(entry.key)}
            >
              {entry.label}
            </FilterPill>
          ))}
        </FilterGroup>

        {config.klassenEnabled && labels.length > 0 && (
          <FilterGroup label={t("manager:tabs.labels")}>
            <LabelFilterPills
              labels={labels}
              activeId={labelFilter}
              onChange={setLabelFilter}
            />
          </FilterGroup>
        )}
      </div>

      <SelectionBar
        id="media-select-all"
        emptyFocusId="media-heading"
        data-testid="media-bulk-toolbar"
        label={t("manager:media.title")}
        // Without a list there is nothing to select or delete. The selection
        // itself stays and returns with the list.
        selectedCount={listUnavailable ? 0 : selected.size}
        totalCount={listUnavailable ? 0 : filtered.length}
        allSelected={allSelected}
        someSelected={selectionActive && !allSelected}
        onToggleAll={toggleAll}
        onClear={clearSelection}
        actions={[
          {
            key: "delete",
            icon: Trash2,
            label: t("manager:bulk.deleteSelected"),
            destructive: true,
            disabled: queue.busy,
            onClick: (event) => {
              deleteFocus.capture(event)
              setBulkDeleteOpen(true)
            },
          },
        ]}
      />

      {listUnavailable && loadError ? (
        <EmptyState
          icon={Images}
          headline={t(loadError)}
          action={
            isConnected
              ? { label: t("quizz:editor.reload"), onClick: requestMedia }
              : undefined
          }
        />
      ) : listUnavailable ? (
        <div className="flex flex-col items-center gap-2 py-10 text-sm text-ink-muted">
          <span aria-hidden><Loader className="size-8" /></span>
          <p role="status">{t("common:loading")}</p>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-1 flex-col justify-center">
          <EmptyState
            icon={Images}
            headline={t("manager:media.emptyHeadline")}
            hint={t("manager:media.empty")}
          />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={SearchX}
          headline={t("manager:media.noResults")}
          action={{
            label: t("manager:classes.resetFilters"),
            onClick: clearFilters,
          }}
        />
      ) : (
        <div
          ref={listMotion("media", filtered.length)}
          className={clsx(
            "-mx-0.5 grid auto-rows-min grid-cols-2 gap-2 rounded-theme p-0.5 transition-colors sm:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8",
            dragActive &&
              "outline-2 -outline-offset-2 outline-dashed outline-brand-primary",
          )}
        >
          {filtered.map((item) => {
            const isSelected = selected.has(item.id)

            return (
              <MediaCard
                key={item.id}
                item={item}
                isSelected={isSelected}
                handleCardSelect={handleCardSelect}
                handleDelete={handleDelete}
              />
            )
          })}
        </div>
      )}

      <AlertDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title={t("manager:media.bulk.delete")}
        description={
          <BulkNamePreview items={selectedItems} getName={(item) => (
            <>
              {mediaDisplayName(item.filename)}
              <span className="block text-xs break-all">{item.filename}</span>
            </>
          )}>
            {t("manager:media.bulk.deleteConfirm", { count: selected.size })}
            {totalUsageCount > 0 && (
              <span className="mt-2 block">
                {t("manager:media.usage.deleteWarning", { count: totalUsageCount })}
              </span>
            )}
          </BulkNamePreview>
        }
        confirmLabel={t("manager:bulk.deleteSelected")}
        confirmDisabled={queue.busy || listUnavailable || !selectionActive}
        onConfirm={handleBulkDelete}
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept={MANAGER_MEDIA_ACCEPT}
        multiple
        className="hidden"
        onChange={handleUpload}
      />

      <ActionFooterCompact
        instanceId="media"
        actions={[
          {
            key: "media-upload",
            iconName: "Upload",
            intent: "primary",
            testId: "media-upload-btn",
            label: uploading
              ? t("manager:media.uploading")
              : t("manager:media.upload"),
            onClick: openFilePicker,
            disabled: uploading,
            disabledReason: uploading
              ? t("manager:media.uploading")
              : undefined,
          },
        ]}
      />
    </div>
  )
}

export default ConfigMedia
