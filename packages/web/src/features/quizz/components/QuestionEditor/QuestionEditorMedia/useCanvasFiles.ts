import { useMediaDragDrop } from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/useMediaDragDrop"
import type { useMediaGeneration } from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorMedia/useMediaGeneration"
import type { ClipboardEvent, DragEvent } from "react"

const isTextField = (target: EventTarget) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches('textarea, input:not([type="radio"], [type="checkbox"])'))

/** Files dropped on or pasted into the question canvas become the medium of the open question. */
export const useCanvasFiles = ({
  uploadFile,
  busy,
}: Pick<ReturnType<typeof useMediaGeneration>, "uploadFile" | "busy">) => {
  const { dragActive, handleDragEnter, handleDragLeave, handleDragOver, handleDrop } =
    useMediaDragDrop(([file]) => {
      if (file) uploadFile(file)
    })

  return {
    dragActive: dragActive && !busy,
    fileHandlers: {
      onDragEnter: handleDragEnter,
      onDragLeave: handleDragLeave,
      onDragOver: (event: DragEvent<HTMLDivElement>) => {
        handleDragOver(event)
        // Only one upload runs at a time: the pointer says so before the drop.
        if (busy && event.defaultPrevented) event.dataTransfer.dropEffect = "none"
      },
      onDrop: handleDrop,
      onPaste: (event: ClipboardEvent<HTMLDivElement>) => {
        const { files, types } = event.clipboardData
        // Word and Excel put a picture of the copied text next to the text. In a field any text goes first.
        const isText = types.includes("text/plain") && (types.includes("text/html") || isTextField(event.target))
        if (!files[0] || isText) return
        event.preventDefault()
        uploadFile(files[0])
      },
    },
  }
}
