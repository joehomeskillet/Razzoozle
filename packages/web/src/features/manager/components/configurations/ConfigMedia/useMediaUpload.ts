import { EVENTS } from "@razzoozle/common/constants"
import type { MediaCategory } from "@razzoozle/common/constants"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { type ChangeEvent, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { describeBatch, type useAckQueue } from "../useAckQueue"
import { isAcceptedManagerMedia } from "./acceptedMedia"

// 8 MiB cap mirrors the theme-background upload ceiling (ConfigTheme.tsx).
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024

// Reading, sending and transcoding 8 MiB takes longer than a normal reply.
const UPLOAD_TIMEOUT_MS = 60_000

// Categories the manager may upload into. AI-generated and theme-managed
// buckets are populated by other flows, so a manual upload defaults to the
// neutral "generated" library bucket only when nothing else is selected.
const UPLOAD_CATEGORY: MediaCategory = "generated"

export const useMediaUpload = (
  requestMedia: () => void,
  { enqueue, reject }: ReturnType<typeof useAckQueue>,
) => {
  const { socket } = useSocket()
  const { t } = useTranslation()
  const fileInputRef = useRef<HTMLInputElement>(null)
  // Batches still uploading. Files dropped meanwhile form their own batch.
  const [batches, setBatches] = useState(0)

  const sendFile = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      // The queue has already failed this file if the connection is gone.
      if (!socket.connected) return
      socket.emit(EVENTS.MEDIA.UPLOAD, {
        filename: file.name,
        dataUrl: reader.result as string,
        category: UPLOAD_CATEGORY,
      })
    }
    reader.onerror = () => {
      reject("manager:media.uploadFailed")
    }
    reader.readAsDataURL(file)
  }

  // Validate a batch (file picker or drop) and queue what the server accepts.
  const enqueueFiles = (files: File[]) => {
    const accepted = files.filter((file) => {
      if (!isAcceptedManagerMedia(file.type)) {
        toast.error(t("manager:media.unsupported", { name: file.name }))

        return false
      }

      if (file.size > MAX_UPLOAD_BYTES) {
        toast.error(t("manager:media.tooLarge"))

        return false
      }

      return true
    })

    if (accepted.length === 0) {
      return
    }

    setBatches((count) => count + 1)
    enqueue(
      accepted.map((file) => {
        let stored = false

        return {
          send: () => sendFile(file),
          // The server refreshes the list right after the confirmation. That
          // list must have arrived before the next request is sent.
          replies: {
            [EVENTS.MEDIA.UPLOAD_SUCCESS]: () => {
              stored = true
              return false
            },
            [EVENTS.MEDIA.DATA]: () => stored,
          },
          anonymous: true,
          timeoutMs: UPLOAD_TIMEOUT_MS,
        }
      }),
      (summary) => {
        setBatches((count) => count - 1)
        requestMedia()
        if (summary.error) toast.error(describeBatch(t, summary))
        else toast.success(t("manager:media.uploaded"))
      },
    )
  }

  const openFilePicker = () => fileInputRef.current?.click()

  const handleUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    // Allow re-selecting the same file(s) after an error/completion.
    event.target.value = ""

    enqueueFiles(files)
  }

  return {
    enqueueFiles,
    fileInputRef,
    handleUpload,
    openFilePicker,
    uploading: batches > 0,
  }
}
