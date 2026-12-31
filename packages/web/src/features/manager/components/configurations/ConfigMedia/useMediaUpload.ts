import { EVENTS, MEDIA_UPLOAD_MAX_BYTES, type MediaCategory } from "@razzoozle/common/constants"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { type ChangeEvent, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import {
  describeBatch,
  sendFile,
  UPLOAD_TIMEOUT_MS,
  type useAckQueue,
} from "../useAckQueue"
import { isAcceptedManagerMedia } from "./acceptedMedia"

// Categories the manager may upload into. AI-generated and theme-managed
// buckets are populated by other flows, so a manual upload defaults to the
// neutral "generated" library bucket only when nothing else is selected.
const UPLOAD_CATEGORY: MediaCategory = "generated"

/** The list could not be read. Says nothing against the write before it. */
export const MEDIA_LOAD_FAILED = "errors:media.loadFailed"

export const useMediaUpload = (
  requestMedia: () => void,
  { enqueue }: ReturnType<typeof useAckQueue>,
) => {
  const { socket } = useSocket()
  const { t } = useTranslation()
  const fileInputRef = useRef<HTMLInputElement>(null)
  // Batches still uploading. Files dropped meanwhile form their own batch.
  const [batches, setBatches] = useState(0)

  // Validate a batch (file picker or drop) and queue what the server accepts.
  const enqueueFiles = (files: File[]) => {
    const accepted = files.filter((file) => {
      if (!isAcceptedManagerMedia(file.type)) {
        toast.error(t("manager:media.unsupported", { name: file.name }))

        return false
      }

      if (file.size > MEDIA_UPLOAD_MAX_BYTES) {
        toast.error(t("manager:media.tooLarge", { name: file.name }))

        return false
      }

      return true
    })

    if (accepted.length === 0) {
      return
    }

    setBatches((count) => count + 1)
    const succeeded = new Set<number>()
    enqueue(
      accepted.map((file, index) => ({
        send: sendFile(file, "manager:media.uploadFailed", (dataUrl, { complete }) =>
          socket.timeout(UPLOAD_TIMEOUT_MS).emit(
            EVENTS.MEDIA.UPLOAD,
            { filename: file.name, dataUrl, category: UPLOAD_CATEGORY },
            (error, reply) => {
              if (error) return complete("errors:connection.timeout")
              if (reply === true) {
                succeeded.add(index)
                return complete(null)
              }
              complete(typeof reply === "string" ? reply : "errors:media.saveFailed")
            },
          ),
        ),
        timeoutMs: UPLOAD_TIMEOUT_MS,
      })),
      (summary) => {
        setBatches((count) => count - 1)
        requestMedia()
        if (summary.error) {
          const failedNames = accepted
            .filter((_, index) => !succeeded.has(index))
            .map((file) => file.name)
          const message = describeBatch(t, summary)
          toast.error(
            failedNames.length > 0
              ? `${message} · ${failedNames.join(", ")}`
              : message,
          )
        } else {
          const message = t("manager:media.uploaded")
          toast.success(accepted.length === files.length ? message
            : `${message} · ${accepted.map(file => file.name).join(", ")}`)
        }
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
