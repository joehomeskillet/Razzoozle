import type { MediaMeta } from "@razzoozle/common/types/media"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Badge from "@razzoozle/web/components/manager/Badge"
import Button from "@razzoozle/web/components/Button"
import { rowDestructiveAction } from "@razzoozle/web/features/manager/components/console/rowStyles"
import { useDeleteFocus } from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import clsx from "clsx"
import { Check, FileAudio, Film, ImageOff, Info, Trash2 } from "lucide-react"
import type { MouseEvent } from "react"
import { useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { mediaDisplayName } from "./acceptedMedia"
import MediaInfoDialog, { formatSize } from "./MediaInfoDialog"

/**
 * Controlled dialogs have no Radix trigger to return to. Move focus back to
 * the button that opened them, and only while that button is still mounted.
 */
export function restoreMediaDialogFocus(
  trigger: HTMLElement | null,
  event: { preventDefault: () => void },
): void {
  if (!trigger?.isConnected) return
  event.preventDefault()
  trigger.focus()
}

const MediaCard = ({
  handleCardSelect,
  handleDelete,
  isSelected,
  item,
}: {
  handleCardSelect: (
    id: string,
  ) => (event: MouseEvent<HTMLButtonElement>) => void
  handleDelete: (id: string) => void
  isSelected: boolean
  item: MediaMeta
}) => {
  const { t } = useTranslation()
  const name = mediaDisplayName(item.filename)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [imgError, setImgError] = useState(false)
  const infoButtonRef = useRef<HTMLButtonElement>(null)
  const deleteFocus = useDeleteFocus("media-select-all", "media-heading")

  const usageCount = item.usage?.length ?? 0
  const quizTitles = useMemo(() => {
    if (!item.usage || item.usage.length === 0) return ""
    return item.usage.map((entry) => entry.quizTitle).filter(Boolean).join(", ")
  }, [item.usage])

  const deleteWarningText = useMemo(() => {
    if (usageCount === 0) return null
    return t("manager:media.usage.deleteWarning", {
      count: usageCount,
    })
  }, [t, usageCount])

  return (
    <article
      aria-label={name}
      // Uploads may share the short name, the full file name tells them apart.
      title={item.filename}
      className={clsx(
        "relative flex flex-col overflow-hidden rounded-theme border-2 bg-surface transition-colors",
        isSelected
          ? "border-brand-primary"
          : "border-hairline",
      )}
    >
      {/* Checkbox overlay — always visible, top-left, enhanced hit area */}
      <Button
        type="button"
        role="checkbox"
        aria-checked={isSelected}
        aria-label={t("manager:media.bulk.toggle", { name })}
        onClick={handleCardSelect(item.id)}
        variant="ghost"
        size="icon"
        className={clsx(
          "absolute top-0 left-0 z-10 focus-visible:-outline-offset-2",
          isSelected && "hover:bg-transparent",
        )}
      >
        <span
          className={clsx(
            "flex size-6 items-center justify-center rounded-lg border-2 transition-colors",
            isSelected
              ? "border-primary bg-[var(--accent-contrast)] text-white" /* token-ok: white-on-accent-contrast, AA per tokens.css */
              : "border-line bg-surface/90 text-transparent",
          )}
        >
          <Check className="size-4" strokeWidth={3} aria-hidden />
        </span>
      </Button>

      <div className="relative">
        {/* The thumbnail and its visible info icon open the same dialog. */}
        <button
          ref={infoButtonRef}
          type="button"
          aria-label={t("manager:media.details")}
          aria-description={usageCount > 0 ? t("manager:media.usage.count", { count: usageCount }) : undefined}
          onClick={() => setDialogOpen(true)}
          className="group flex w-full flex-col text-ink focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-primary"
        >
          <span className="flex aspect-square w-full items-center justify-center overflow-hidden bg-surface-2 transition-colors duration-150 group-hover:bg-surface-3">
            {item.type === "audio" ? (
              <FileAudio className="size-8 text-ink-faint" aria-hidden />
            ) : item.type === "video" ? (
              <Film className="size-8 text-ink-faint" aria-hidden />
            ) : imgError ? (
              <ImageOff className="size-8 text-ink-faint" aria-hidden />
            ) : (
              <img
                src={item.url}
                alt={name}
                loading="lazy"
                onError={() => setImgError(true)}
                className="size-full object-contain"
              />
            )}
          </span>
          <span className="mr-12 flex size-11 items-center justify-center self-end text-ink-muted">
            <Info className="size-5" aria-hidden />
          </span>
          {/* Usage badge — top-right, only when used */}
          {usageCount > 0 && (
            <span className="absolute top-2 right-2 z-20" title={quizTitles}>
              <Badge tone="success">
                {t("manager:media.usageBadge", { count: usageCount })}
              </Badge>
            </span>
          )}
        </button>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={clsx(
            "absolute right-0 bottom-0 z-10 text-ink-muted focus-visible:-outline-offset-2",
            rowDestructiveAction,
          )}
          aria-label={t("manager:media.delete")}
          onClick={(event) => {
            deleteFocus.capture(event)
            setDeleteOpen(true)
          }}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>

      {/* Only the filename may truncate. */}
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-2">
        <p className="truncate text-xs font-semibold text-ink">
          {name}
        </p>
        <p className="text-xs text-ink-medium">
          {formatSize(item.size)}
          {item.type === "image" && item.width && item.height
            ? ` · ${item.width}×${item.height}`
            : ""}
        </p>
      </div>

      {/* Info dialog — triggered by click or external state */}
      <MediaInfoDialog
        item={item}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onCloseAutoFocus={(event) => {
          restoreMediaDialogFocus(infoButtonRef.current, event)
        }}
      />

      {/* Delete confirmation dialog — controlled, sibling to info dialog */}
      <AlertDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t("manager:mediaPage.deleteTitle")}
        description={
          <span className="break-words">
            {t("manager:media.deleteConfirm", { name })}
            <span className="mt-1 block text-xs break-all">{item.filename}</span>
            {deleteWarningText && <span className="mt-2 block">{deleteWarningText}</span>}
          </span>
        }
        confirmLabel={t("common:delete")}
        onConfirm={() => {
          deleteFocus.release()
          handleDelete(item.id)
        }}
        onCloseAutoFocus={deleteFocus.onCloseAutoFocus}
      />
    </article>
  )
}

export default MediaCard
