import { EVENTS } from "@razzoozle/common/constants"
import type { MediaMeta } from "@razzoozle/common/types/media"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Loader from "@razzoozle/web/components/Loader"
import Button from "@razzoozle/web/components/Button"
import Select from "@razzoozle/web/components/Select"
import BulkNamePreview from "@razzoozle/web/components/manager/BulkNamePreview"
import FilterGroup from "@razzoozle/web/components/manager/FilterGroup"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import { SelectionBar, WorkspaceDetail, WorkspaceSplit, WorkspaceTabs } from "../../console/workspace"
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
import {
  Images,
  SquareCheck,
  Upload,
  SearchX,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react"
import { listMotion } from "@razzoozle/web/features/manager/components/console/listMotion"
import { useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { ACK_TIMEOUT_MS, describeBatch, useAckQueue } from "../useAckQueue"
import { MANAGER_MEDIA_ACCEPT, mediaDisplayName, mediaSearchFilter } from "./acceptedMedia"
import MediaCard from "./MediaCard"
import MediaInfoDialog from "./MediaInfoDialog"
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

  const [activeId, setActiveId] = useState<string | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [queuedDeletes, setQueuedDeletes] = useState<ReadonlySet<string>>(() => new Set())
  const [multiple, setMultiple] = useState(false)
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

  // One label change at a time: the server works on open requests side by side, and its
  // errors name no file. After the answer the labels wait for the new list as well. A page
  // that is opened again starts with a new list and waits for nothing.
  const [labelsFor, setLabelsFor] = useState<string | null>(null)
  const labelsBusy = labelsFor !== null || queue.busy
  const assignLabels = (item: MediaMeta, labelIds: number[]) => {
    if (labelsBusy || item.canDelete === false || !socket.connected) return
    setLabelsFor(item.id)
    socket.emit(EVENTS.LABEL.ASSIGN, { entityType: "media", entityId: item.id, labelIds })
  }
  useEffect(() => {
    if (labelsFor === null) return
    if (!isConnected) return setLabelsFor(null)
    const timer = setTimeout(() => {
      setLabelsFor(null)
      requestMedia()
      toast.error(t("errors:connection.timeout"))
    }, ACK_TIMEOUT_MS)
    return () => clearTimeout(timer)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- one timer for each request
  }, [labelsFor, isConnected])
  useEvent(EVENTS.LABEL.ERROR, () => {
    if (labelsFor === null) return
    setLabelsFor(null)
    requestMedia()
  })
  useEvent(EVENTS.LABEL.ASSIGNED, (data) => {
    if (data.entityType === "media") {
      if (data.entityId === labelsFor) setLabelsFor(null)
      const apply = (current: MediaMeta[]) => current.map(item => item.id === data.entityId
        ? { ...item, labelIds: data.labelIds } : item)
      setItems(apply)
      setKnown(apply)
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

  const selectable = filtered.filter(item => item.canDelete !== false)
  const {
    allSelected,
    bulkDeleteOpen,
    clearSelection,
    handleBulkDelete,
    handleCardSelect,
    selected,
    selectedItems,
    selectionActive,
    setBulkDeleteOpen,
    toggleAll,
  } = useMediaSelection({ filtered: selectable, known, deleteMedia })

  const changeScope = (next: MediaScope) => {
    if (next === latestScope.current) {
      if (listError && isConnected) requestMedia()
      return
    }
    latestScope.current = next
    setLoadedScope(null)
    setListError(null)
    setBulkDeleteOpen(false)
    setDeleteId(null)
    setActiveId(null)
    setItems([])
    setScope(next)
  }

  const listUnavailable = loadedScope !== scope
  const active = listUnavailable ? undefined : activeId === null ? filtered[0] : filtered.find(item => item.id === activeId)
  // Close a sheet before the desktop preview falls back to another file.
  useEffect(() => {
    if (!active) setActiveId(null)
    if (active?.id !== previewId) setPreviewId(null)
    if (active?.id !== deleteId || active?.canDelete === false) setDeleteId(null)
  }, [active, previewId, deleteId])

  // Preview and warn about the same selection used for deletion.
  const hiddenCount = selectedItems.length - selectable.filter(item => selected.has(item.id)).length
  const pending = active && active.id === deleteId && active.canDelete !== false ? active : null
  const totalUsageCount = pending ? pending.usage?.length ?? 0
    : selectedItems.reduce((sum, item) => sum + (item.usage?.length ?? 0), 0)
  const endSelection = () => {
    clearSelection()
    setMultiple(false)
  }

  const clearFilters = () => {
    setSearch("")
    setSourceFilter("all")
    setLabelFilter(null)
  }

  const unavailable = listUnavailable || !isConnected
  const disabled = unavailable || queue.busy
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
    { key: "all", label: t("manager:media.allScopes") },
    { key: "own", label: t("manager:media.scope.own") },
    { key: "global", label: t("manager:media.scope.global") },
  ]

  const detail = listUnavailable ? null : multiple ? (
    <WorkspaceDetail
      title={t("manager:bulk.selected", { count: selectedItems.length })}
      meta={t("manager:media.selectionHint")}
      secondary={[{ label: t("quizz:list.selectDone"), onClick: endSelection }]}
    >
      <ul className="list-disc space-y-1 pl-5">
        {selectedItems.map(item => <li key={item.id}>{mediaDisplayName(item.filename)}</li>)}
      </ul>
    </WorkspaceDetail>
  ) : active ? (
    <MediaInfoDialog
      key={active.id}
      item={active}
      labels={labels}
      labelsBusy={labelsBusy}
      onLabelsChange={labelIds => assignLabels(active, labelIds)}
      open={previewId === active.id}
      onOpenChange={open => setPreviewId(open ? active.id : null)}
      danger={active.canDelete === false ? undefined : {
        label: t("manager:media.delete"), icon: Trash2, disabled: unavailable || queuedDeletes.has(active.id),
        onClick: trigger => {
          deleteFocus.capture({ currentTarget: trigger })
          setDeleteId(active.id)
        },
      }}
    />
  ) : null

  return (
    // DnD handlers + the drop overlay live on the OUTER container so dragging a
    // file in works in every state — including an empty library or an empty
    // search result, not just when there are cards to grid.
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="workspace relative flex min-h-0 min-w-0 flex-1 flex-col gap-5 text-ink"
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
      <PageHeader id="media-heading" title={t("manager:media.title")} action={
        <Button type="button" className="rounded-sm text-sm max-sm:px-3" data-testid="media-upload-btn" onClick={openFilePicker} disabled={uploading}>
          <Upload aria-hidden />
          {t(uploading ? "manager:media.uploading" : "manager:media.upload")}
        </Button>
      } />
      <WorkspaceSplit sheetTitle={t("manager:media.sheetTitle")} detail={detail} detailKey={multiple ? "multiple" : active?.id}>
        {openDetail => (
          <>
            <div className="mb-3 flex flex-col gap-3 sm:flex-row">
              <SearchField id="media-search" value={search} onChange={setSearch}
                label={t("manager:media.search")} placeholder={t("manager:media.searchPlaceholder")}
                className="relative min-w-0 flex-1" />
              <Select aria-label={t("manager:media.scope.label")} value={scope}
                onChange={event => changeScope(event.target.value as MediaScope)}
                className="max-w-full rounded-sm border-2 border-ink-subtle bg-surface text-sm font-semibold text-ink">
                {scopeFilters.map(entry => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
              </Select>
            </div>
            {config.klassenEnabled && labels.length > 0 && (
              <FilterGroup label={t("manager:tabs.labels")}>
                <div className="**:rounded-sm!">
                  <LabelFilterPills labels={labels} activeId={labelFilter} onChange={setLabelFilter} />
                </div>
              </FilterGroup>
            )}
            <WorkspaceTabs label={t("manager:media.filters.label")} tabs={sourceFilters}
              value={sourceFilter} onChange={setSourceFilter}
              actions={(multiple || selectable.length > 0) && (
                <Button type="button" variant="ghost" size="sm" className="px-1 underline decoration-2 underline-offset-4 max-sm:px-0"
                  onClick={multiple ? endSelection : () => setMultiple(true)}>
                  {/* The text alone stays beside the tabs on a phone. */}
                  {multiple ? <X aria-hidden className="max-sm:hidden" /> : <SquareCheck aria-hidden className="max-sm:hidden" />}
                  {t(multiple ? "common:cancel" : "manager:media.select")}
                </Button>
              )}>
              {multiple && (
                <div className="min-h-23 sm:min-h-11">
                  <SelectionBar
                    id="media-select-all" emptyFocusId="media-heading" data-testid="media-bulk-toolbar"
                    label={t("manager:media.title")}
                    selectedCount={listUnavailable ? 0 : selectedItems.length}
                    totalCount={listUnavailable ? 0 : selectable.length}
                    hiddenCount={listUnavailable ? 0 : hiddenCount}
                    allSelected={allSelected} someSelected={selectionActive && !allSelected}
                    onToggleAll={toggleAll} onClear={clearSelection}
                    actions={[{
                      key: "delete", icon: Trash2, label: t("manager:bulk.deleteSelected"), destructive: true,
                      disabled, onClick: event => {
                        deleteFocus.capture(event)
                        setBulkDeleteOpen(true)
                      },
                    }]}
                  />
                </div>
              )}
              {listUnavailable && loadError ? (
                <EmptyState icon={Images} headline={t(loadError)} action={isConnected
                  ? { label: t("quizz:editor.reload"), onClick: requestMedia } : undefined} />
              ) : listUnavailable ? (
                <div className="flex flex-col items-center gap-2 py-10 text-sm text-ink-muted">
                  <span aria-hidden><Loader className="size-8" /></span>
                  <p role="status">{t("common:loading")}</p>
                </div>
              ) : items.length === 0 ? (
                <EmptyState icon={Images} headline={t("manager:media.emptyHeadline")} hint={t("manager:media.empty")} />
              ) : filtered.length === 0 ? (
                <EmptyState icon={SearchX} headline={t("manager:media.noResults")}
                  action={{ label: t("manager:classes.resetFilters"), onClick: clearFilters }} />
              ) : (
                <div ref={listMotion("media", filtered.length)}
                  className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4">
                  {filtered.map(item => (
                    <MediaCard key={item.id} item={item} multiple={multiple}
                      isSelected={multiple ? selected.has(item.id) : item.id === active?.id}
                      handleCardSelect={handleCardSelect}
                      onOpen={trigger => {
                        setActiveId(item.id)
                        openDetail(trigger)
                      }}
                    />
                  ))}
                </div>
              )}
            </WorkspaceTabs>
          </>
        )}
      </WorkspaceSplit>

      <div className="contents" onPointerDown={event => event.stopPropagation()}>
        <AlertDialog
          open={!!pending || bulkDeleteOpen}
          onOpenChange={open => {
            if (!open) {
              setDeleteId(null)
              setBulkDeleteOpen(false)
            }
          }}
          title={pending ? t("manager:mediaPage.deleteTitle") : t("manager:media.bulk.delete")}
          description={
            <BulkNamePreview items={pending ? [pending] : selectedItems} getName={item => (
              <>
                {mediaDisplayName(item.filename)}
                <span className="block text-sm break-all">{item.filename}</span>
              </>
            )}>
              {pending ? t("manager:media.deleteConfirm", { name: mediaDisplayName(pending.filename) })
                : t("manager:media.bulk.deleteConfirm", { count: selectedItems.length })}
              {!pending && hiddenCount > 0 && <> · {t("manager:bulk.hiddenSelected", { count: hiddenCount })}</>}
              {totalUsageCount > 0 && (
                <span className="mt-2 block rounded-sm bg-status-pending-bg p-3 text-status-pending-text">
                  {t("manager:media.usage.deleteWarning", { count: totalUsageCount })}
                </span>
              )}
            </BulkNamePreview>
          }
          confirmLabel={pending ? t("common:delete") : t("manager:bulk.deleteSelected")}
          confirmDisabled={pending ? unavailable || queuedDeletes.has(pending.id) : disabled || !selectedItems.length}
          onConfirm={pending ? () => {
            // Without a connection the queue says so.
            if (queuedDeletes.has(pending.id)) return
            deleteFocus.release()
            setQueuedDeletes(current => new Set(current).add(pending.id))
            deleteMedia([pending.id], () => setQueuedDeletes(current => {
              const next = new Set(current)
              next.delete(pending.id)
              return next
            }))
          } : handleBulkDelete}
          onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
        />
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={MANAGER_MEDIA_ACCEPT}
        multiple
        className="hidden"
        onChange={handleUpload}
      />

    </div>
  )
}

export default ConfigMedia
