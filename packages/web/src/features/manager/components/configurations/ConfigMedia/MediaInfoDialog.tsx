import { EVENTS } from "@razzoozle/common/constants"
import type { MediaMeta } from "@razzoozle/common/types/media"
import Badge, { assignTriggerClass } from "@razzoozle/web/components/manager/Badge"
import {
  popoverContentClass,
  popoverItemClass,
} from "@razzoozle/web/components/manager/popover"
import Button from "@razzoozle/web/components/Button"
import LabelChip from "@razzoozle/web/components/labels/LabelChip"
import {
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useLabelManager } from "../labels/useLabelManager"
import { dialogActions, fieldLabel } from "../../console/formStyles"
import { mediaDisplayName } from "./acceptedMedia"
import * as Dialog from "@radix-ui/react-dialog"
import * as Select from "@radix-ui/react-select"
import { ImageOff, Info, Plus, X } from "lucide-react"
import { useCallback, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const formatDate = (iso: string, locale?: string) => {
  const d = new Date(iso)

  return `${d.toLocaleDateString(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })} · ${d.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
  })}`
}

export const formatSize = (bytes: number) => {
  if (bytes < 1024) {
    return `${bytes} B`
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const usageLabels = {
  assignment: "manager:assignments.listTitle",
  result: "manager:tabs.results",
  catalog: "manager:tabs.catalog",
  submission: "manager:tabs.submissions",
  design: "manager:tabs.design",
  revision: "manager:media.usage.revision",
} as const

interface MediaInfoDialogProps {
  item: MediaMeta
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Controlled use has no Dialog.Trigger, so the caller returns focus. */
  onCloseAutoFocus?: (event: Event) => void
}

const MediaInfoDialog = ({
  item,
  open: controlledOpen,
  onOpenChange: onControlledOpenChange,
  onCloseAutoFocus,
}: MediaInfoDialogProps) => {
  const { t, i18n } = useTranslation()
  const usage: (NonNullable<MediaMeta["usage"]>[number] & {
    kind?: keyof typeof usageLabels | "restricted"
  })[] = item.usage ?? []
  const restricted = usage.filter((entry) => entry.kind === "restricted").length
  const { socket } = useSocket()
  const config = useConfig()
  const { labels } = useLabelManager()
  const [selectedLabelId, setSelectedLabelId] = useState<string>("")
  const [localLabelIds, setLocalLabelIds] = useState<number[]>(item.labelIds ?? [])
  const [internalOpen, setInternalOpen] = useState(false)
  const [imgError, setImgError] = useState(false)
  const internalTriggerRef = useRef<HTMLButtonElement>(null)

  // Support both controlled and uncontrolled modes
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen
  const setOpen = onControlledOpenChange || setInternalOpen
  const isControlled = controlledOpen !== undefined

  const detailsLabel = t("manager:media.details")

  const itemLabels = useMemo(
    () => localLabelIds
      .map((labelId) => labels.find((l) => l.id === labelId))
      .filter((l) => l !== undefined),
    [localLabelIds, labels],
  )

  const availableLabels = useMemo(
    () => labels.filter((l) => !localLabelIds.includes(l.id)),
    [labels, localLabelIds],
  )

  const handleAddLabel = useCallback(
    (labelId: string) => {
      const id = Number(labelId)
      if (id && !localLabelIds.includes(id)) {
        const newLabelIds = [...localLabelIds, id]
        setLocalLabelIds(newLabelIds)
        socket.emit(EVENTS.LABEL.ASSIGN, {
          entityType: "media",
          entityId: item.id,
          labelIds: newLabelIds,
        })
        setSelectedLabelId("")
      }
    },
    [localLabelIds, socket, item.id],
  )

  const handleRemoveLabel = useCallback((labelId: number) => {
    const newLabelIds = localLabelIds.filter((id) => id !== labelId)
    setLocalLabelIds(newLabelIds)
    socket.emit(EVENTS.LABEL.ASSIGN, {
      entityType: "media",
      entityId: item.id,
      labelIds: newLabelIds,
    })
  }, [localLabelIds, socket, item.id])

  return (
    <Dialog.Root open={isOpen} onOpenChange={setOpen}>
      {/* Only render trigger if not controlled */}
      {!isControlled && (
        <Dialog.Trigger asChild>
          <Button
            ref={internalTriggerRef}
            variant="ghost"
            size="icon"
            type="button"
            aria-label={detailsLabel}
            title={detailsLabel}
            className="shrink-0"
          >
            <Info aria-hidden />
          </Button>
        </Dialog.Trigger>
      )}
      <Dialog.Portal>
        <Dialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={onCloseAutoFocus}
          // Portaled out of .console-shell: re-pin the console tokens here.
          className="console-shell console-scroll fixed dialog-center max-h-dvh overflow-y-auto data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out data-[state=closed]:pointer-events-none! z-50 w-dialog max-w-md wrap-anywhere rounded-theme border border-hairline bg-surface p-6 shadow-flat"
        >
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="min-w-0 text-lg font-semibold text-balance hyphens-auto text-ink">
              {mediaDisplayName(item.filename)}
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button
                data-dialog-close-button
                variant="ghost"
                size="icon"
                className="-my-2 -mr-2 shrink-0"
                aria-label={t("common:close")}
              >
                <X className="text-ink-muted" aria-hidden />
              </Button>
            </Dialog.Close>
          </div>

          {/* Media Preview Section */}
          {item.type === "audio" ? (
            <audio controls src={item.url} className="mt-4 w-full" />
          ) : item.type === "video" ? (
            <video
              controls
              src={item.url}
              className="mt-4 max-h-96 w-full rounded-lg bg-surface-2"
            />
          ) : imgError ? (
            <div className="mt-4 flex h-48 items-center justify-center rounded-lg bg-surface-2">
              <ImageOff className="size-12 text-ink-faint" aria-hidden />
            </div>
          ) : (
            <img
              src={item.url}
              alt={mediaDisplayName(item.filename)}
              onError={() => setImgError(true)}
              className="mt-4 max-h-96 max-w-full rounded-lg bg-surface-2 object-contain"
            />
          )}

          {/* Metadata Badges */}
          <div className="mt-4 flex flex-wrap gap-1.5">
            {item.category !== "generated" && (
              <Badge>{t(`manager:media.category.${item.category}`)}</Badge>
            )}
            <Badge className="bg-surface-3 text-ink-medium">
              {t(`manager:media.source.${item.source}`)}
            </Badge>
          </div>

          {/* Metadata Details */}
          <p className="mt-3 text-sm text-ink-subtle">
            {formatSize(item.size)}
            {item.type === "image" && item.width && item.height
              ? ` · ${item.width}×${item.height}`
              : ""}
            {` · ${formatDate(item.uploadedAt, i18n?.language)}`}
          </p>

          {/* Usage Section — ALWAYS rendered */}
          <div className="mt-6 flex flex-col gap-1">
            <p className={fieldLabel}>
              {t("manager:media.usage.heading")}
            </p>
            {usage.length > 0 ? (
              <div className="max-h-48 overflow-y-auto space-y-1">
                {usage.map((entry, idx) => entry.kind === "restricted" ? null : (
                  <div key={idx} className="text-xs text-ink-muted">
                    <span className="font-medium text-ink">
                      {[entry.kind && t(usageLabels[entry.kind]), entry.quizTitle].filter(Boolean).join(" · ")}
                    </span>
                    {entry.kind !== "design" && entry.kind !== "revision" && (
                      <> — {t("manager:media.usage.questionLabel", {
                        index: entry.questionIndex + 1, label: entry.questionLabel,
                      })}</>
                    )}
                  </div>
                ))}
                {restricted > 0 && (
                  <p className="text-xs text-ink-muted">
                    {t("manager:media.usage.restricted", { count: restricted })}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-ink-muted">
                {t("manager:media.usage.empty")}
              </p>
            )}
          </div>

          {/* Labels Section */}
          {config.klassenEnabled && labels.length > 0 && (
            <div className="mt-6 flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <p className={fieldLabel}>
                  {t("manager:labels.assignLabel")}
                </p>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-6">
                  {itemLabels.map((label) => (
                    <LabelChip
                      key={label.id}
                      label={label}
                      onRemove={() => handleRemoveLabel(label.id)}
                    />
                  ))}
                  {availableLabels.length > 0 && (
                    <Select.Root
                      value={selectedLabelId}
                      onValueChange={handleAddLabel}
                    >
                      <Select.Trigger
                        aria-label={t("manager:labels.addLabel")}
                        className={assignTriggerClass}
                      >
                        <Plus className="size-3" />
                        <Select.Value
                          placeholder={t("manager:labels.addLabel")}
                        />
                      </Select.Trigger>
                      <Select.Portal>
                        <Select.Content
                          position="popper"
                          sideOffset={4}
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
              </div>
            </div>
          )}

          <div className={dialogActions}>
            <Dialog.Close asChild>
              <Button variant="secondary">
                {t("common:close")}
              </Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export default MediaInfoDialog
