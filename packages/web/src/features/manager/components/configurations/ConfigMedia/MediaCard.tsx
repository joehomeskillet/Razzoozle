import type { MediaMeta } from "@razzoozle/common/types/media"
import { StatusMark } from "../../console/workspace"
import clsx from "clsx"
import { Check, Film, ImageOff, LockKeyhole, Music } from "lucide-react"
import { type MouseEvent, useState } from "react"
import { useTranslation } from "react-i18next"

import { mediaDisplayName } from "./acceptedMedia"
import { formatSize } from "./MediaInfoDialog"

const MediaCard = ({
  handleCardSelect,
  onOpen,
  multiple,
  isSelected,
  item,
}: {
  handleCardSelect: (id: string) => (event: MouseEvent<HTMLButtonElement>) => void
  onOpen: (trigger: HTMLButtonElement) => void
  multiple: boolean
  isSelected: boolean
  item: MediaMeta
}) => {
  const { t, i18n } = useTranslation()
  const name = mediaDisplayName(item.filename)
  const [imgError, setImgError] = useState(false)
  const usageCount = item.usage?.length ?? 0
  const locked = multiple && item.canDelete === false

  return (
    <article
      aria-label={name}
      // Uploads may share the short name, the full file name tells them apart.
      title={item.filename}
      className={clsx(
        "relative flex min-w-0 overflow-hidden rounded-sm border-2 transition-colors",
        isSelected ? "border-ink bg-accent-tint" : "border-hairline bg-surface",
      )}
    >
      <button
        type="button"
        role={multiple && !locked ? "checkbox" : undefined}
        aria-checked={multiple && !locked ? isSelected : undefined}
        aria-pressed={multiple ? undefined : isSelected}
        aria-label={locked ? `${name} · ${t("manager:media.readOnly")}`
          : multiple ? t("manager:media.bulk.toggle", { name }) : `${t("manager:media.details")} · ${name}`}
        aria-description={usageCount ? t("manager:media.usage.count", { count: usageCount }) : undefined}
        disabled={locked}
        onClick={multiple ? handleCardSelect(item.id) : event => onOpen(event.currentTarget)}
        className="group flex min-w-0 flex-1 flex-col p-1 text-left text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-primary"
      >
        <span className="flex aspect-video w-full flex-col items-center justify-center gap-1 overflow-hidden rounded-sm bg-surface-2 transition-colors duration-150 group-hover:bg-surface-3">
          {item.type === "audio" ? (
            <>
              <Music className="size-8" aria-hidden />
              <span className="text-sm font-semibold">{/\.([a-z0-9]{2,5})$/i.exec(item.filename)?.[1].toUpperCase() ?? t("manager:media.category.audio")}</span>
            </>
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
        {(isSelected || multiple) && (
          <span aria-hidden className={clsx(
            "absolute top-3 left-3 flex size-6 items-center justify-center rounded-sm border-2",
            isSelected ? "border-surface bg-brand-primary text-primary-contrast-text" : "border-ink-subtle bg-surface",
          )}>
            {locked ? <LockKeyhole className="size-4" /> : isSelected && <Check className="size-4" strokeWidth={4} />}
          </span>
        )}
        {/* Usage badge — top-right, only when used */}
        {usageCount > 0 && (
          <span className="absolute top-3 right-3">
            <StatusMark>{t("manager:media.usageBadge", { count: usageCount })}</StatusMark>
          </span>
        )}
        {/* Only the filename may truncate. */}
        <span className="w-full truncate px-1 pt-2 text-sm font-semibold sm:text-base">{name}</span>
        <span className="px-1 pb-1 text-sm wrap-anywhere text-ink-medium">
          {t(`manager:media.source.${item.source}`)} · {formatSize(item.size, i18n?.language)}
        </span>
      </button>
    </article>
  )
}

export default MediaCard
