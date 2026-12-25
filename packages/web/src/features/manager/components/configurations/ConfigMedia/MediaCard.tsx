import type { MediaMeta } from "@razzoozle/common/types/media"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Badge from "@razzoozle/web/components/manager/Badge"
import Button from "@razzoozle/web/components/Button"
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
 * When deletion has already removed the card, leave Radix's own focus path.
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
  const deleteButtonRef = useRef<HTMLButtonElement>(null)

  const usageCount = item.usage?.length ?? 0
  const quizTitles = useMemo(() => {
    if (!item.usage || item.usage.length === 0) return ""
    return item.usage.map((entry) => entry.quizTitle).join(", ")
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
      className={clsx(
        "relative flex flex-col overflow-hidden rounded-[var(--radius-theme)] bg-surface outline-2 -outline-offset-2 transition-colors",
        isSelected
          ? "outline-[var(--color-primary)]"
          : "outline-[var(--border-hairline)]",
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
          "absolute top-0 left-0 z-10 rounded-tl-[var(--radius-theme)] focus-visible:-outline-offset-2 p-1.5",
          isSelected && "hover:bg-transparent",
        )}
      >
        <span
          className={clsx(
            "flex size-6 items-center justify-center rounded-lg border-2 transition-colors",
            isSelected
              ? "border-[var(--color-primary)] bg-[var(--accent-contrast)] text-white" /* token-ok: white-on-accent-contrast, AA per tokens.css */
              : "border-[var(--line)] bg-[var(--surface)]/90 text-transparent",
          )}
        >
          <Check className="size-3" aria-hidden />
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
          className="flex w-full flex-col bg-surface-2 text-ink transition-colors duration-150 hover:bg-surface-3 focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-primary"
        >
          <span className="flex aspect-square w-full items-center justify-center overflow-hidden bg-surface-2">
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
                className="size-full object-cover"
              />
            )}
          </span>
          <span className="mr-12 flex size-11 items-center justify-center self-end">
            <Info className="size-4" aria-hidden />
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
          ref={deleteButtonRef}
          type="button"
          variant="danger"
          size="icon"
          className="absolute right-0 bottom-0 z-10 shadow-none focus-visible:-outline-offset-2"
          aria-label={t("manager:media.delete")}
          onClick={() => setDeleteOpen(true)}
        >
          <Trash2 className="size-4" aria-hidden />
        </Button>
      </div>

      {/* Only the filename may truncate. */}
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-2">
        <p className="truncate text-xs font-semibold text-[var(--ink)]" title={name}>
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
        title={t("manager:media.delete")}
        description={
          <span className="break-words">
            {t("manager:media.deleteConfirm", { name })}
            {deleteWarningText && <span className="mt-2 block">{deleteWarningText}</span>}
          </span>
        }
        confirmLabel={t("common:delete")}
        onConfirm={() => handleDelete(item.id)}
        onCloseAutoFocus={(event) => {
          restoreMediaDialogFocus(deleteButtonRef.current, event)
        }}
      />
    </article>
  )
}

export default MediaCard
