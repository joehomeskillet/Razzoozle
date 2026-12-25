import { EVENTS } from "@razzoozle/common/constants"
import type { MediaMeta } from "@razzoozle/common/types/media"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import FilterGroup from "@razzoozle/web/components/manager/FilterGroup"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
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
import { useLabelManager } from "../labels/useLabelManager"
import clsx from "clsx"
import {
  Filter,
  Images,
  SearchX,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react"
import { listMotion } from "@razzoozle/web/features/manager/components/console/listMotion"
import { useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { describeBatch, useAckQueue } from "../useAckQueue"
import { MANAGER_MEDIA_ACCEPT } from "./acceptedMedia"
import MediaCard from "./MediaCard"
import { useMediaDragDrop } from "./useMediaDragDrop"
import { useMediaSelection } from "./useMediaSelection"
import { MEDIA_LOAD_FAILED, useMediaUpload } from "./useMediaUpload"

type MediaScope = "own" | "global" | "all"

const ConfigMedia = () => {
  const { socket, isConnected } = useSocket()
  const { t } = useTranslation()
  const config = useConfig()
  const { labels } = useLabelManager()

  const [items, setItems] = useState<MediaMeta[]>([])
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

  // Lists, uploads and deletes share one queue. They are all answered with
  // MEDIA.DATA, so a filtered list must never arrive while a delete waits.
  const queue = useAckQueue(EVENTS.MEDIA.ERROR, (message) =>
    toast.error(t(message)),
  )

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
          send: () => {
            sent = true
            listWaiting.current = false
            requested = latestScope.current
            socket.emit(EVENTS.MEDIA.LIST, { scope: requested })
          },
          replies: {
            [EVENTS.MEDIA.DATA]: (data) => {
              list = data
              return true
            },
          },
        },
      ],
      ({ error }) => {
        // Only a list that was never sent still counts as waiting here.
        if (!sent) listWaiting.current = false
        if (requested !== latestScope.current) return
        if (error) {
          setListError(error)
          // A lost connection has its own notice, and the list reloads after it.
          if (socket.connected) toast.error(t(error))
          return
        }
        setLoadedScope(requested)
        setListError(null)
        setItems(list)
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

  const deleteMedia = (ids: string[]) => {
    if (loadedScope !== latestScope.current) return
    queue.enqueue(
      ids.map((id) => {
        let refusal: string | null = null

        return {
          // The scope makes the server answer with the unfiltered list. Only
          // there does a missing id mean that the item is gone.
          send: () => socket.emit(EVENTS.MEDIA.DELETE, { id, scope: "all" }),
          replies: {
            [EVENTS.MEDIA.ERROR]: (message) => {
              // Only the list is missing. Without a refusal the item is gone.
              if (message === MEDIA_LOAD_FAILED) {
                if (refusal) return refusal
                setItems((current) => current.filter((item) => item.id !== id))
                return true
              }
              if (message !== "errors:media.notFound") return message
              // This refusal is followed by a list, which confirms nothing.
              refusal = message
              return false
            },
            [EVENTS.MEDIA.DATA]: (list) =>
              refusal ?? !list.some((item) => item.id === id),
          },
        }
      }),
      (summary) => {
        requestMedia()
        if (summary.error) toast.error(describeBatch(t, summary))
        else toast.success(describeBatch(t, summary))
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
    const q = search.trim().toLowerCase()

    return items.filter((item) => {
      const matchesSource =
        sourceFilter === "all" || item.source === sourceFilter
      const matchesSearch =
        !q ||
        item.filename.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      const matchesLabel =
        labelFilter === null || (item.labelIds?.includes(labelFilter) ?? false)

      return matchesSource && matchesSearch && matchesLabel
    })
  }, [items, search, sourceFilter, labelFilter])

  const {
    bulkDeleteOpen,
    clearSelection,
    handleBulkDelete,
    handleCardSelect,
    selected,
    selectionActive,
    setBulkDeleteOpen,
  } = useMediaSelection({ filtered, items, deleteMedia })

  const changeScope = (next: MediaScope) => {
    if (next === latestScope.current) {
      if (listError && isConnected) requestMedia()
      return
    }
    latestScope.current = next
    setLoadedScope(null)
    setListError(null)
    clearSelection()
    setBulkDeleteOpen(false)
    setItems([])
    setScope(next)
  }

  // Compute bulk delete warning: check if any selected item has usage
  const bulkDeleteWarning = useMemo(() => {
    const selectedItems = Array.from(selected).map(
      (id) => items.find((item) => item.id === id),
    ).filter((item): item is MediaMeta => item !== undefined)

    const itemsWithUsage = selectedItems.filter((item) => (item.usage?.length ?? 0) > 0)
    if (itemsWithUsage.length === 0) return null

    const totalUsageCount = itemsWithUsage.reduce(
      (sum, item) => sum + (item.usage?.length ?? 0),
      0,
    )

    return t("manager:media.usage.deleteWarning", {
      count: totalUsageCount,
    })
  }, [selected, items, t])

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
    { key: "own", label: t("manager:media.scope.own") },
    { key: "global", label: t("manager:media.scope.global") },
    { key: "all", label: t("manager:media.scope.all") },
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
          className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 rounded-[var(--radius-theme)] bg-accent-tint/90 text-accent-contrast"
        >
          <UploadCloud className="size-8" aria-hidden />
          <span className="text-sm font-semibold">
            {t("manager:media.dropHint")}
          </span>
        </div>
      )}
      <div className="mb-4 flex shrink-0 flex-col gap-3">
        <PageHeader
          title={t("manager:media.title")}
          subtitle={t("manager:media.intro")}
        />

        <SearchField
          id="media-search"
          value={search}
          onChange={setSearch}
          placeholder={t("manager:media.searchPlaceholder")}
          label={t("manager:media.search")}
          className="relative w-full"
        />

        <FilterGroup label={t("manager:media.filters.label")}>
          <Filter className="size-4 text-[var(--ink-faint)]" aria-hidden />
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

        {selectionActive && (
          <div
            role="toolbar"
            aria-label={t("manager:media.bulk.selected", { count: selected.size })}
            className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--surface-2)] px-3 py-2 outline-2 -outline-offset-2 outline-[var(--border-hairline)]"
          >
            <span className="text-sm font-semibold text-[var(--ink-muted)]">
              {t("manager:media.bulk.selected", { count: selected.size })}
            </span>
            <Button
              type="button"
              variant="danger"
              size="sm"
              className="ml-auto rounded-lg"
              onClick={() => setBulkDeleteOpen(true)}
            >
              <Trash2 className="size-4" aria-hidden />
              {t("manager:media.bulk.delete")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={clearSelection}
              aria-label={t("common:cancel")}
            >
              <X className="size-4" aria-hidden />
            </Button>
          </div>
        )}
      </div>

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
        <p role="status" className="py-10 text-center text-sm text-ink-muted">
          {t("common:loading")}
        </p>
      ) : items.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center">
          <EmptyState
            icon={Images}
            headline={t("manager:media.emptyHeadline")}
            hint={t("manager:media.empty")}
            action={{
              label: t("manager:media.upload"),
              onClick: openFilePicker,
            }}
          />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={SearchX}
          headline={t("manager:media.noResults")}
          hint={t("manager:media.search")}
          action={{
            label: t("manager:media.filters.all"),
            onClick: clearFilters,
          }}
        />
      ) : (
        <div
          ref={listMotion("media", filtered.length)}
          className={clsx(
            "grid auto-rows-min grid-cols-4 gap-2 rounded-[var(--radius-theme)] p-0.5 transition-colors sm:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8",
            dragActive &&
              "outline-2 -outline-offset-2 outline-dashed outline-[var(--color-primary)]",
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
          bulkDeleteWarning
            ? `${t("manager:media.bulk.deleteConfirm", { count: selected.size })}\n\n${bulkDeleteWarning}`
            : t("manager:media.bulk.deleteConfirm", { count: selected.size })
        }
        confirmLabel={t("common:delete")}
        onConfirm={handleBulkDelete}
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
