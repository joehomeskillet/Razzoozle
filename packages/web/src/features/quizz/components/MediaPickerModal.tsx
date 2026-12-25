import { EVENTS } from "@razzoozle/common/constants"
import type { MediaMeta } from "@razzoozle/common/types/media"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import EmptyState from "@razzoozle/web/features/manager/components/console/EmptyState"
import { MEDIA_LOAD_FAILED } from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/useMediaUpload"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { ImageOff, Images, SearchX } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

interface MediaPickerModalProps {
  open: boolean
  onClose: () => void
  onSelect: (url: string) => void
}

/** One library image. It can only be chosen once its file has loaded. */
const MediaTile = ({
  item,
  onPick,
}: {
  item: MediaMeta
  onPick: () => void
}) => {
  const { t } = useTranslation()
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">(
    "loading",
  )
  const failed = status === "failed"
  const loading = status === "loading"

  return (
    // aria-disabled while loading: a disabled tile could not be tabbed to, and
    // a lazy image further down only loads once it is scrolled into view.
    <button
      type="button"
      onClick={status === "loaded" ? onPick : undefined}
      disabled={failed}
      aria-disabled={loading || undefined}
      title={item.filename}
      className="group flex min-h-11 flex-col overflow-hidden rounded-xl bg-white text-left outline-2 -outline-offset-2 outline-gray-200 transition-colors enabled:not-aria-disabled:hover:outline-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:cursor-not-allowed aria-disabled:cursor-wait"
    >
      <div className="flex aspect-video items-center justify-center bg-gray-50">
        {failed ? (
          <ImageOff
            role="img"
            aria-label={t("quizz:question.media.loadError")}
            className="size-10 text-status-offline-text"
          />
        ) : (
          // The file name below is the label.
          <img
            src={item.url}
            alt=""
            loading="lazy"
            className="size-full object-cover"
            onLoad={() => setStatus("loaded")}
            onError={() => setStatus("failed")}
          />
        )}
      </div>
      <p
        className="truncate px-3 py-2 text-xs font-semibold text-gray-700"
        title={item.filename}
      >
        {item.filename}
      </p>
    </button>
  )
}

const MediaPickerModal = ({
  open,
  onClose,
  onSelect,
}: MediaPickerModalProps) => {
  const { socket } = useSocket()
  const { t } = useTranslation()
  // null until the first reply: "empty" must not be claimed before that.
  const [items, setItems] = useState<MediaMeta[] | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [search, setSearch] = useState("")

  const requestMedia = useCallback(() => {
    socket.emit(EVENTS.MEDIA.LIST)
  }, [socket])

  useEffect(() => {
    if (open) {
      requestMedia()
    }
  }, [open, requestMedia])

  useEvent(
    EVENTS.MEDIA.DATA,
    useCallback((next: MediaMeta[]) => {
      setItems(next)
      setLoadFailed(false)
    }, []),
  )

  useEvent(
    EVENTS.MEDIA.ERROR,
    useCallback((message: string) => {
      if (message === MEDIA_LOAD_FAILED) {
        setLoadFailed(true)
      }
    }, []),
  )

  // Image media only — the question editor's library picker sets an image url.
  const images = useMemo(
    () => (items ?? []).filter((item) => item.type === "image"),
    [items],
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()

    if (!q) {
      return images
    }

    return images.filter(
      (item) =>
        item.filename.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q),
    )
  }, [images, search])

  return (
    <DialogPanel
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose()
        }
      }}
      contentId="media-picker"
      titleId="media-picker-title"
      title={t("manager:mediaPicker.title", {
        defaultValue: "Aus Bibliothek wählen",
      })}
      scrollable
      footer={
        <Button type="button" variant="secondary" onClick={onClose}>
          {t("common:cancel")}
        </Button>
      }
    >
      <div className="mt-4 flex flex-col gap-3">
        <label htmlFor="media-picker-search" className="sr-only">
          {t("manager:mediaPicker.search", { defaultValue: "Suchen" })}
        </label>
        <Input
          ref={searchRef}
          id="media-picker-search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t("manager:mediaPicker.searchPlaceholder", {
            defaultValue: "Bilder durchsuchen …",
          })}
          className="min-h-11 w-full rounded-xl bg-white"
        />

        {loadFailed && (
          <p role="alert" className="rounded-xl bg-status-offline-bg p-4 text-sm text-status-offline-text">
            {t(MEDIA_LOAD_FAILED)}
          </p>
        )}
        {loadFailed && images.length === 0 ? null : items === null ? (
          <Loader className="mx-auto my-8 size-10 text-ink-subtle" />
        ) : images.length === 0 ? (
          <EmptyState
            icon={Images}
            headline={t("manager:media.emptyHeadline")}
            hint={t("manager:mediaPicker.empty", {
              defaultValue:
                "Noch keine Bilder in der Bibliothek. Lade welche im Medien-Tab hoch.",
            })}
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={SearchX}
            headline={t("manager:mediaPicker.noResults", {
              defaultValue: "Keine passenden Bilder gefunden.",
            })}
            action={{
              label: t("quizz:picker.clearSearch"),
              onClick: () => {
                setSearch("")
                searchRef.current?.focus()
              },
            }}
          />
        ) : (
          <div className="grid auto-rows-min grid-cols-2 gap-3 p-0.5 sm:grid-cols-3">
            {filtered.map((item) => (
              <MediaTile
                key={item.id}
                item={item}
                onPick={() => {
                  onSelect(item.url)
                  onClose()
                }}
              />
            ))}
          </div>
        )}
      </div>
    </DialogPanel>
  )
}

export default MediaPickerModal
