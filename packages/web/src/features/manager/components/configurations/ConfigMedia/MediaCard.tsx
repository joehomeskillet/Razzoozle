import type { MediaMeta } from "@razzoozle/common/types/media"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Badge from "@razzoozle/web/components/manager/Badge"
import Button from "@razzoozle/web/components/Button"
import clsx from "clsx"
import { Check, FileAudio, Film, ImageOff, Info, Trash2 } from "lucide-react"
import { useReducedMotion } from "motion/react"
import type { MouseEvent } from "react"
import { useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import MediaInfoDialog, { formatSize } from "./MediaInfoDialog"

/**
 * Controlled dialogs have no Radix trigger to return to. Move focus back to
 * the button that opened them, and only while that button is still mounted.
 * A confirmed delete removes the card; leave Radix's own focus path then.
 */
export function restoreMediaDialogFocus(
  trigger: HTMLElement | null,
  event: { preventDefault: () => void },
  confirmed = false,
): void {
  if (confirmed || !trigger?.isConnected) return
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
  const reducedMotion = useReducedMotion()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [imgError, setImgError] = useState(false)
  const infoOpenerRef = useRef<HTMLButtonElement | null>(null)
  const deleteButtonRef = useRef<HTMLButtonElement>(null)
  const deleteConfirmedRef = useRef(false)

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
      aria-label={item.filename}
      className={clsx(
        "group relative flex flex-col overflow-hidden rounded-[var(--radius-theme)] bg-[var(--surface)] outline-2 -outline-offset-2 transition-colors",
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
        aria-label={t("manager:media.bulk.toggle", { name: item.filename })}
        onClick={handleCardSelect(item.id)}
        variant="ghost"
        size="icon"
        className="absolute top-0 left-0 z-10 rounded-tl-[var(--radius-theme)] focus-visible:-outline-offset-2 p-1.5"
      >
        <span
          className={clsx(
            "flex size-6 items-center justify-center rounded-lg border-2 transition-colors",
            isSelected
              ? "border-[var(--color-primary)] bg-[var(--accent-contrast)] text-white" /* token-ok: white-on-accent-contrast, AA per tokens.css */
              : "border-[var(--line)] bg-[var(--surface)]/90 text-transparent group-hover:border-[var(--ink-faint)]",
          )}
        >
          <Check className="size-3" aria-hidden />
        </span>
      </Button>

      {/* Thumbnail — square, responsive; click opens details dialog */}
      <div
        className="flex aspect-square items-center justify-center bg-[var(--surface-2)] cursor-pointer relative overflow-hidden"
        onClick={() => {
          infoOpenerRef.current = null
          setDialogOpen(true)
        }}
      >
        {item.type === "audio" ? (
          <FileAudio className="size-8 text-[var(--ink-faint)]" aria-hidden />
        ) : item.type === "video" ? (
          <Film className="size-8 text-[var(--ink-faint)]" aria-hidden />
        ) : imgError ? (
          <ImageOff className="size-8 text-[var(--ink-faint)]" aria-hidden />
        ) : (
          <img
            src={item.url}
            alt={item.filename}
            loading="lazy"
            onError={() => setImgError(true)}
            className={clsx(
              "size-full object-cover transition-transform duration-200 ease-out",
              !reducedMotion && "group-hover:scale-[1.03]"
            )}
          />
        )}

        {/* Usage badge — top-right, only when used */}
        {usageCount > 0 && (
          <div className="absolute top-2 right-2 z-20" title={quizTitles}>
            <Badge
              className="bg-status-online-bg text-status-online-text"
              aria-label={t("manager:media.usage.count", { count: usageCount })}
            >
              {t("manager:media.usageBadge", { count: usageCount })}
            </Badge>
          </div>
        )}

        {/* Bottom-gradient scrim — info + delete buttons */}
        <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/45 to-transparent opacity-0 transition-opacity duration-150 ease-out group-hover:opacity-100 group-focus-within:opacity-100 flex items-end justify-end gap-1 p-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 shrink-0 rounded-lg bg-[var(--surface)]/90 text-[var(--ink)] hover:bg-[var(--surface)]"
            onClick={(e) => {
              e.stopPropagation()
              infoOpenerRef.current = e.currentTarget
              setDialogOpen(true)
            }}
            aria-label={t("manager:media.details")}
          >
            <Info className="size-4" aria-hidden />
          </Button>
          <Button
            ref={deleteButtonRef}
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 shrink-0 rounded-lg bg-[var(--state-wrong-soft)] text-[var(--state-wrong)] hover:bg-[var(--state-wrong)]/20"
            aria-label={t("manager:media.delete")}
            onClick={(e) => {
              e.stopPropagation()
              deleteConfirmedRef.current = false
              setDeleteOpen(true)
            }}
          >
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </div>
      </div>

      {/* Compact meta line — ONE line only: filename · size · dims */}
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-2">
        <p className="truncate text-xs font-semibold text-[var(--ink)]" title={item.filename}>
          {item.filename} · {formatSize(item.size)}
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
          restoreMediaDialogFocus(infoOpenerRef.current, event)
        }}
      />

      {/* Delete confirmation dialog — controlled, sibling to info dialog */}
      {/* Prevents React Portal event bubbling through thumbnail onClick */}
      <AlertDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t("manager:media.delete")}
        description={
          deleteWarningText
            ? `${t("manager:media.deleteConfirm", {
                name: item.filename,
              })}\n\n${deleteWarningText}`
            : t("manager:media.deleteConfirm", {
                name: item.filename,
              })
        }
        confirmLabel={t("common:delete")}
        onConfirm={() => {
          deleteConfirmedRef.current = true
          handleDelete(item.id)
        }}
        onCloseAutoFocus={(event) => {
          const confirmed = deleteConfirmedRef.current
          deleteConfirmedRef.current = false
          restoreMediaDialogFocus(deleteButtonRef.current, event, confirmed)
        }}
      />
    </article>
  )
}

export default MediaCard
