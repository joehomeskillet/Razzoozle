import { EVENTS } from "@razzoozle/common/constants"
import type { MediaMeta } from "@razzoozle/common/types/media"
import Badge, { assignTriggerClass } from "@razzoozle/web/components/manager/Badge"
import {
  popoverContentClass,
  popoverItemClass,
} from "@razzoozle/web/components/manager/popover"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import LabelChip from "@razzoozle/web/components/labels/LabelChip"
import {
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useLabelManager } from "../labels/useLabelManager"
import { fieldLabel } from "../../console/formStyles"
import { mediaDisplayName } from "./acceptedMedia"
import * as Select from "@radix-ui/react-select"
import { ImageOff, Plus } from "lucide-react"
import { useCallback, useId, useMemo, useState } from "react"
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
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The dialog has no trigger of its own, so the caller returns focus. */
  onCloseAutoFocus?: (event: Event) => void
}

const MediaInfoDialog = ({
  item,
  open,
  onOpenChange,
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
  const [imgError, setImgError] = useState(false)
  const titleId = useId()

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
    <DialogPanel
      open={open}
      onOpenChange={onOpenChange}
      titleId={titleId}
      title={mediaDisplayName(item.filename)}
      size="l"
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {/* Picture left, details right. One column on a phone. */}
      <div className="grid items-start gap-6 sm:grid-cols-2">
        <div className="flex min-w-0 justify-center">
          {item.type === "audio" ? (
            <audio controls src={item.url} className="w-full" />
          ) : item.type === "video" ? (
            <video
              controls
              src={item.url}
              className="max-h-96 w-full rounded-lg bg-surface-2"
            />
          ) : imgError ? (
            <div className="flex h-48 w-full items-center justify-center rounded-lg bg-surface-2">
              <ImageOff className="size-12 text-ink-faint" aria-hidden />
            </div>
          ) : (
            <img
              src={item.url}
              alt={mediaDisplayName(item.filename)}
              onError={() => setImgError(true)}
              className="max-h-96 max-w-full rounded-lg bg-surface-2 object-contain"
            />
          )}
        </div>

        <div className="min-w-0">
          {/* Metadata Badges */}
          <div className="flex flex-wrap gap-1.5">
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
        </div>
      </div>
    </DialogPanel>
  )
}

export default MediaInfoDialog
