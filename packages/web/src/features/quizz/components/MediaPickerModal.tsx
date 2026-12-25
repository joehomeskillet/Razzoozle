import { EVENTS } from "@razzoozle/common/constants"
import type { MediaMeta } from "@razzoozle/common/types/media"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { motion, useReducedMotion } from "motion/react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

interface MediaPickerModalProps {
  open: boolean
  onClose: () => void
  onSelect: (url: string) => void
}

const MediaPickerModal = ({
  open,
  onClose,
  onSelect,
}: MediaPickerModalProps) => {
  const { socket } = useSocket()
  const { t } = useTranslation()
  const reducedMotion = useReducedMotion()
  const [items, setItems] = useState<MediaMeta[]>([])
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
    }, []),
  )

  // Image media only — the question editor's library picker sets an image url.
  const images = useMemo(
    () => items.filter((item) => item.type === "image"),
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
          id="media-picker-search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t("manager:mediaPicker.searchPlaceholder", {
            defaultValue: "Bilder durchsuchen …",
          })}
          className="min-h-11 w-full rounded-xl bg-white"
        />

        {images.length === 0 ? (
          <p className="rounded-xl bg-white p-4 text-sm text-gray-500 outline-2 -outline-offset-2 outline-gray-200">
            {t("manager:mediaPicker.empty", {
              defaultValue:
                "Noch keine Bilder in der Bibliothek. Lade welche im Medien-Tab hoch.",
            })}
          </p>
        ) : filtered.length === 0 ? (
          <p className="rounded-xl bg-white p-4 text-sm text-gray-500 outline-2 -outline-offset-2 outline-gray-200">
            {t("manager:mediaPicker.noResults", {
              defaultValue: "Keine passenden Bilder gefunden.",
            })}
          </p>
        ) : (
          <motion.div
            className="grid auto-rows-min grid-cols-2 gap-3 p-0.5 sm:grid-cols-3"
            initial={reducedMotion ? false : { opacity: 0, y: 12 }}
            animate={reducedMotion ? undefined : { opacity: 1, y: 0 }}
            transition={
              reducedMotion ? undefined : { duration: 0.3, ease: "easeOut" }
            }
          >
            {filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelect(item.url)
                  onClose()
                }}
                title={item.filename}
                className="group flex min-h-11 flex-col overflow-hidden rounded-xl bg-white text-left outline-2 -outline-offset-2 outline-gray-200 transition-colors hover:outline-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                <div className="flex aspect-video items-center justify-center bg-gray-50">
                  <img
                    src={item.url}
                    alt={item.filename}
                    loading="lazy"
                    className="size-full object-cover"
                  />
                </div>
                <p
                  className="truncate px-3 py-2 text-xs font-semibold text-gray-700"
                  title={item.filename}
                >
                  {item.filename}
                </p>
              </button>
            ))}
          </motion.div>
        )}
      </div>
    </DialogPanel>
  )
}

export default MediaPickerModal
