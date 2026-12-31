import type { MediaMeta } from "@razzoozle/common/types/media"
import { assignTriggerClass } from "@razzoozle/web/components/manager/Badge"
import { StatusMark, WorkspaceDetail, type WorkspaceAction } from "../../console/workspace"
import {
  popoverContentClass,
  popoverItemClass,
} from "@razzoozle/web/components/manager/popover"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import LabelChip, { type Label } from "@razzoozle/web/components/labels/LabelChip"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { fieldLabel } from "../../console/formStyles"
import { mediaDisplayName } from "./acceptedMedia"
import * as Select from "@radix-ui/react-select"
import { BookOpen, Eye, ImageOff, Plus } from "lucide-react"
import { useId, useLayoutEffect, useRef, useState } from "react"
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

export const formatSize = (bytes: number, locale?: string) => {
  if (bytes < 1024) return `${bytes.toLocaleString(locale)} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024).toLocaleString(locale)} KB`
  return `${(bytes / (1024 * 1024)).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`
}

const usageLabels = {
  cover: "quizz:cover.title",
  assignment: "manager:assignments.listTitle",
  result: "manager:tabs.results",
  catalog: "manager:tabs.catalog",
  submission: "manager:tabs.submissions",
  design: "manager:tabs.design",
  revision: "manager:media.usage.revision",
  template: "manager:media.usage.template",
} as const
const noLabels: number[] = []

interface MediaInfoDialogProps {
  item: MediaMeta
  open: boolean
  onOpenChange: (open: boolean) => void
  labels?: Label[]
  /** The label buttons take no press meanwhile, but keep the focus. */
  labelsBusy?: boolean
  onLabelsChange: (labelIds: number[]) => void
  danger?: WorkspaceAction
}

const MediaInfoDialog = ({
  item,
  open,
  onOpenChange,
  labels = [],
  labelsBusy = false,
  onLabelsChange,
  danger,
}: MediaInfoDialogProps) => {
  const { t, i18n } = useTranslation()
  const usage = item.usage ?? []
  const restricted = usage.filter((entry) => entry.kind === "restricted").length
  const { isConnected } = useSocket()
  const config = useConfig()
  const previewTrigger = useRef<HTMLButtonElement | null>(null)
  const [imgError, setImgError] = useState(false)
  const [labelTrigger, setLabelTrigger] = useState<HTMLButtonElement | null>(null)
  const focusAfterRemoval = useRef<number | null>(null)
  const [choosingLabel, setChoosingLabel] = useState(false)
  const titleId = useId()
  const labelsId = useId()

  const name = mediaDisplayName(item.filename)
  const locale = i18n?.language
  const editable = item.canDelete !== false
  const labelIds = item.labelIds ?? noLabels
  const itemLabels = labels.filter(label => labelIds.includes(label.id))
  const availableLabels = labels.filter(label => !labelIds.includes(label.id))
  const canAssignLabel = editable && availableLabels.length > 0

  useLayoutEffect(() => {
    const labelId = focusAfterRemoval.current
    if (labelId === null || labelsBusy) return
    if (!labelIds.includes(labelId) && canAssignLabel) {
      if (!labelTrigger) return // The trigger can mount for the first time after removal.
      if (document.activeElement === document.body) labelTrigger.focus()
    }
    focusAfterRemoval.current = null
  }, [canAssignLabel, labelIds, labelsBusy, labelTrigger])

  const previewSize = open ? "max-w-full" : "w-full"
  const preview = item.type === "audio" ? (
    <audio controls preload="none" aria-label={name} src={item.url} className="w-full" />
  ) : item.type === "video" ? (
    <video controls playsInline preload="metadata" aria-label={name} src={item.url} className={`${previewSize} bg-surface-2`} />
  ) : imgError ? (
    <div className="flex h-48 w-full items-center justify-center bg-surface-2">
      <ImageOff className="size-12 text-ink-faint" aria-hidden />
    </div>
  ) : (
    <img src={item.url} alt={name} onError={() => setImgError(true)} className={`${previewSize} bg-surface-2 object-contain`} />
  )

  return (
    <>
      <WorkspaceDetail
        title={name}
        cover={<div className="flex aspect-video items-center bg-surface-2 *:max-h-full">{!open && preview}</div>}
        meta={<>{item.filename} · {formatSize(item.size, locale)}<br />{formatDate(item.uploadedAt, locale)}</>}
        secondary={[{
          label: t("manager:media.preview"), icon: Eye,
          onClick: trigger => {
            previewTrigger.current = trigger
            onOpenChange(true)
          },
        }]}
        danger={danger}
      >
        {!editable && <div className="space-y-2">
          <StatusMark>{t("manager:media.readOnly")}</StatusMark>
          <p className="text-ink-subtle">{t("manager:media.readOnlyHint")}</p>
        </div>}
        <dl className="divide-y divide-line">
          <div className="flex flex-wrap justify-between gap-x-3 py-2">
            <dt className="text-ink-subtle">{t("manager:media.filters.label")}</dt>
            <dd className="font-semibold">{t(`manager:media.source.${item.source}`)}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 py-2">
            <dt className="text-ink-subtle">{t("manager:media.scope.label")}</dt>
            <dd className="font-semibold">{item.visibility === "private" ? t("manager:media.private")
              : item.visibility ? t(`manager:media.scope.${item.visibility}`) : "—"}</dd>
          </div>
          {item.category !== "generated" && (
            <div className="flex flex-wrap justify-between gap-x-3 py-2">
              <dt className="text-ink-subtle">{t("manager:media.categoryLabel")}</dt>
              <dd className="font-semibold">{t(`manager:media.category.${item.category}`)}</dd>
            </div>
          )}
          {!!item.width && !!item.height && (
            <div className="flex flex-wrap justify-between gap-x-3 py-2">
              <dt className="text-ink-subtle">{t("manager:media.dimensions")}</dt>
              <dd className="font-semibold">{item.width} × {item.height} px</dd>
            </div>
          )}
        </dl>
        <h3 className="font-semibold">{t("manager:media.usage.heading")} ({usage.length.toLocaleString(locale)})</h3>
        {usage.length > 0 ? (
          <ul className="space-y-2 text-ink-muted">
            {usage.map((entry, idx) => entry.kind === "restricted" ? null : (
              <li key={idx} className="flex gap-2">
                <BookOpen aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>
                  {[entry.kind && t(usageLabels[entry.kind]), entry.quizTitle].filter(Boolean).join(" · ")}
                  {entry.kind !== "design" && entry.kind !== "revision" && entry.kind !== "cover"
                    // A template's title picture belongs to no question.
                    && (entry.kind !== "template" || entry.questionLabel) && (
                    <> · {t("manager:media.usage.questionLabel", {
                      index: entry.questionIndex + 1, label: entry.questionLabel,
                    })}</>
                  )}
                </span>
              </li>
            ))}
            {restricted > 0 && <li>{t("manager:media.usage.restricted", { count: restricted })}</li>}
          </ul>
        ) : <p className="text-ink-muted">{t("manager:media.usage.empty")}</p>}

        {/* Labels Section */}
        {config.klassenEnabled && labels.length > 0 && (
          <div className="mt-6 flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <p id={labelsId} className={fieldLabel}>
                {t("manager:labels.assignLabel")}
              </p>
              <div role="group" aria-labelledby={labelsId} aria-busy={labelsBusy}
                onBlur={() => { focusAfterRemoval.current = null }}
                className="flex flex-wrap items-center gap-x-1.5 gap-y-6 **:rounded-sm!"
              >
                {itemLabels.map((label) => (
                  <LabelChip
                    key={label.id}
                    label={label}
                    busy={labelsBusy}
                    onRemove={editable && isConnected ? event => {
                      if (labelsBusy) return
                      if (document.activeElement === event.currentTarget) focusAfterRemoval.current = label.id
                      onLabelsChange(labelIds.filter(id => id !== label.id))
                    } : undefined}
                  />
                ))}
                {canAssignLabel && (
                  <Select.Root
                    value=""
                    disabled={!isConnected}
                    open={choosingLabel && !labelsBusy}
                    onOpenChange={next => setChoosingLabel(next && !labelsBusy)}
                    onValueChange={value => onLabelsChange([...labelIds, Number(value)])}
                  >
                    <Select.Trigger
                      ref={setLabelTrigger}
                      aria-label={t("manager:labels.addLabel")}
                      aria-disabled={labelsBusy || undefined}
                      className={`${assignTriggerClass} aria-disabled:cursor-not-allowed aria-disabled:opacity-60`}
                    >
                      <Plus className="size-3" />
                      <Select.Value
                        placeholder={t("manager:labels.addLabel")}
                      />
                    </Select.Trigger>
                    <Select.Portal container={labelTrigger?.closest<HTMLElement>(".workspace-detail")}>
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
      </WorkspaceDetail>
      <DialogPanel
        open={open} onOpenChange={onOpenChange} titleId={titleId} title={name} size="l"
        onCloseAutoFocus={event => {
          event.preventDefault()
          previewTrigger.current?.focus()
        }}
      >
        <div className="workspace-media-preview flex items-center justify-center">{open && preview}</div>
      </DialogPanel>
    </>
  )
}

export default MediaInfoDialog
