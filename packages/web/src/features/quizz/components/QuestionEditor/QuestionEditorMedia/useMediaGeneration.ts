import { EVENTS, MEDIA_UPLOAD_MAX_BYTES } from "@razzoozle/common/constants"
import type { QuestionMedia } from "@razzoozle/common/types/game"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { MEDIA_LOAD_FAILED } from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/useMediaUpload"
import { UPLOAD_TIMEOUT_MS } from "@razzoozle/web/features/manager/components/configurations/useAckQueue"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { useEffect, useRef, useState, type ChangeEvent } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { v7 as uuid } from "uuid"

type MediaOp = "generate" | "edit" | "upload" | "enhance"

interface PendingOp {
  kind: MediaOp
  /** Editor id of the question the request was started for. */
  questionId: string
  /** Prefix used to find the authenticated upload in the media list. */
  uploadId?: string
  /** Input for an enhancement, cleared if the author edits it before the reply. */
  enhanceInput?: string
  /** Media present on the question when the request started. */
  media: QuestionMedia | undefined
}

const sameMedia = (a: QuestionMedia | undefined, b: QuestionMedia | undefined) =>
  a === b || (a !== undefined && b !== undefined && a.type === b.type && a.url === b.url)

export const useMediaGeneration = () => {
  const { questions, updateQuestionById, currentQuestion, isManager } =
    useQuizzEditor()
  const { socket, isConnected } = useSocket()
  const questionId = currentQuestion.id
  const questionMedia = currentQuestion.media
  const { t } = useTranslation()
  const [aiPrompt, setAiPromptValue] = useState("")

  // Only one media request runs at a time. Public media replies carry no
  // request id and share IMAGE_ERROR.
  // The ref locks synchronously, the state drives the spinners.
  const pendingRef = useRef<PendingOp | null>(null)
  const [pending, setPending] = useState<PendingOp | null>(null)

  const start = (kind: MediaOp, uploadId?: string): PendingOp | null => {
    if (pendingRef.current) {
      return null
    }

    const op: PendingOp = {
      kind,
      questionId,
      uploadId,
      media: questionMedia ? { ...questionMedia } : undefined,
    }
    pendingRef.current = op
    setPending(op)

    return op
  }

  const finish = () => {
    pendingRef.current = null
    setPending(null)
  }

  // The target of a running request was replaced by another question. An upload
  // still being read holds the same object, so that one has to change.
  const moveRequest = (fromId: string, toId: string) => {
    const op = pendingRef.current

    if (op?.questionId === fromId) {
      op.questionId = toId
      setPending({ ...op })
    }
  }

  const applyImage = (kinds: MediaOp[], url: string) => {
    const op = pendingRef.current

    if (!op || !kinds.includes(op.kind)) {
      return
    }

    finish()

    const target = questions.find((q) => q.id === op.questionId)
    if (!target) {
      toast.error(t("quizz:question.media.targetGone"))

      return
    }

    if (!sameMedia(op.media, target.media)) {
      toast.error(t("quizz:question.media.targetChanged"))

      return
    }

    updateQuestionById(op.questionId, { media: { type: "image", url }, mediaUrlDraft: undefined })

    if (op.questionId === questionId) {
      setEditPrompt("")
      setAiPromptValue("")
      setEnhancedPrompt(null)
    }
  }

  // The public form and manager editor share the file picker.
  const fileInputRef = useRef<HTMLInputElement>(null)

  // #23 prompt-enhance preview: server rewrites the rough idea via the active
  // text provider; the preview shows a possible rewrite.
  const [enhancedPrompt, setEnhancedPrompt] = useState<string | null>(null)
  const setAiPrompt = (value: string) => {
    if (pendingRef.current?.kind === "enhance") {
      delete pendingRef.current.enhanceInput
    }
    setEnhancedPrompt(null)
    setAiPromptValue(value)
  }

  // #23 img2img edit: only available once the question already holds an image
  // that lives under /media (a server URL the backend can resolve to bytes).
  const [editPrompt, setEditPrompt] = useState("")

  // Prompts describe one question's image; never carry them to the next slide.
  const [promptQuestionId, setPromptQuestionId] = useState(questionId)
  if (promptQuestionId !== questionId) {
    setPromptQuestionId(questionId)
    setAiPromptValue("")
    setEditPrompt("")
    setEnhancedPrompt(null)
  }

  // A reply to the old connection never arrives, so release the lock.
  useEffect(() => {
    if (!isConnected) {
      finish()
    }
  }, [isConnected])

  useEffect(() => {
    if (!pending?.uploadId) return

    const timeout = setTimeout(() => {
      // moveRequest copies the state object, so compare the request, not the object.
      if (pendingRef.current?.uploadId === pending.uploadId) {
        finish()
        toast.error(t("errors:connection.timeout"))
      }
    }, UPLOAD_TIMEOUT_MS)

    return () => clearTimeout(timeout)
  }, [pending, t])

  // IMAGE_GENERATED is shared by AI-generate AND img2img-edit (same {url}).
  useEvent(EVENTS.MANAGER.IMAGE_GENERATED, ({ url }) => {
    applyImage(["generate", "edit"], url)
  })

  // IMAGE_ERROR is the shared error channel for AI-generate, img2img-edit,
  // public upload AND the enhance preview.
  useEvent(EVENTS.MANAGER.IMAGE_ERROR, (message) => {
    toast.error(t(message))
    finish()
  })

  useEvent(EVENTS.MANAGER.UPLOAD_IMAGE_SUCCESS, ({ url }) => {
    if (!pendingRef.current?.uploadId) applyImage(["upload"], url)
  })

  useEvent(EVENTS.MEDIA.UPLOAD_SUCCESS, (data) => {
    const uploadId = pendingRef.current?.uploadId
    if (!uploadId) return

    if (!data?.url) {
      // Older servers send no URL. The automatic refresh can be filtered to
      // global assets. A list request without a scope includes the new private
      // image and preserves the filter.
      socket.emit(EVENTS.MEDIA.LIST)
    } else if (data.url.startsWith(`/media/questions/${uploadId}-`)) {
      applyImage(["upload"], data.url)
    }
  })

  useEvent(EVENTS.MEDIA.DATA, (assets) => {
    const uploadId = pendingRef.current?.uploadId
    if (!uploadId) return

    const asset = assets.find(
      ({ filename, category, type }) =>
        category === "questions" &&
        type === "image" &&
        filename.startsWith(`${uploadId}-`),
    )
    if (asset) applyImage(["upload"], asset.url)
  })

  useEvent(EVENTS.MEDIA.ERROR, (message) => {
    // An unreadable list is no failed upload. Uploading again would store a copy.
    if (pendingRef.current?.uploadId && message !== MEDIA_LOAD_FAILED) {
      finish()
      toast.error(t(message))
    }
  })

  useEvent(EVENTS.MANAGER.UNAUTHORIZED, () => {
    if (pendingRef.current?.uploadId) {
      finish()
      toast.error(t("errors:class.unauthorized"))
    }
  })

  // #23 enhance preview: server always returns a usable prompt (enhanced, or
  // the raw input on graceful provider-skip), so this never errors the path.
  useEvent(EVENTS.MANAGER.PROMPT_ENHANCED, ({ prompt }) => {
    const op = pendingRef.current

    if (op?.kind !== "enhance") {
      return
    }

    finish()

    if (op.questionId === questionId && op.enhanceInput === aiPrompt) {
      setEnhancedPrompt(prompt)
    }
  })

  const handleGenerate = () => {
    const prompt = aiPrompt.trim()

    if (!prompt || !start("generate")) {
      return
    }

    socket.emit(EVENTS.MANAGER.GENERATE_IMAGE, { prompt })
  }

  // Check the size before reading the file. The server validates and converts
  // the image to WebP for both upload paths.
  const handleUploadClick = () => {
    if (pendingRef.current) {
      return
    }

    fileInputRef.current?.click()
  }

  const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]

    // Allow re-selecting the same file later by clearing the input value.
    e.target.value = ""

    if (!file) {
      return
    }

    if (file.size > MEDIA_UPLOAD_MAX_BYTES) {
      toast.error(
        t("errors:media.tooLarge", {
          defaultValue: "Das Bild ist zu gross. Maximal 8 MB.",
        }),
      )

      return
    }

    const uploadId = isManager ? uuid() : undefined
    const op = start("upload", uploadId)

    if (!op) {
      return
    }

    try {
      const reader = new FileReader()

      reader.onload = () => {
        const result = reader.result

        // The connection dropped while reading: the lock is already released.
        if (pendingRef.current !== op) {
          return
        }

        if (typeof result !== "string" || !result.startsWith("data:image/")) {
          finish()
          toast.error(t("errors:media.invalidDataUrl"))
        } else if (uploadId) {
          // The library acknowledges without a URL and preserves the beginning
          // of the filename. Cap the original name to stay within its byte limit.
          const name = Array.from(file.name).slice(0, 40).join("")
          socket.emit(EVENTS.MEDIA.UPLOAD, {
            filename: `${uploadId}-${name}`,
            dataUrl: result,
            category: "questions",
          })
        } else {
          socket.emit(EVENTS.MANAGER.SUBMIT_UPLOAD_IMAGE, {
            filename: file.name,
            dataUrl: result,
          })
        }
      }

      reader.onerror = () => {
        if (pendingRef.current === op) finish()
      }

      reader.readAsDataURL(file)
    } catch {
      finish()
    }
  }

  // #23 enhance preview: ask the server to rewrite the current AI prompt. Rides
  // its own throttle server-side; never blocks generation.
  const handleEnhance = () => {
    const prompt = aiPrompt.trim()
    if (!prompt) return
    const op = start("enhance")
    if (!op) return

    op.enhanceInput = aiPrompt
    socket.emit(EVENTS.MANAGER.ENHANCE_PROMPT, { prompt })
  }

  // #23 img2img: only sensible when the current media is an image served from
  // /media (the backend resolves baseUrl to bytes via the path-traversal stack).
  const handleEdit = () => {
    const prompt = editPrompt.trim()
    const baseUrl = questionMedia?.url

    if (!prompt || !baseUrl || !start("edit")) {
      return
    }

    socket.emit(EVENTS.MANAGER.EDIT_IMAGE, { baseUrl, prompt })
  }

  // img2img edit only works on locally-hosted media: EDIT_IMAGE resolves the
  // base image by disk-read of a "/media/..." path (the server rejects any other
  // baseUrl as errors:media.invalidUrl), so don't offer the affordance for
  // external https:// image URLs that would only fail server-side.
  const canEditImage =
    questionMedia?.type === "image" &&
    !!questionMedia.url &&
    questionMedia.url.startsWith("/media/")

  // Spinners belong to the question the request was started for; `busy` blocks
  // further requests on every question.
  const isPending = (kind: MediaOp) =>
    pending?.kind === kind && pending.questionId === questionId

  return {
    fileInputRef,
    aiPrompt,
    setAiPrompt,
    busy: pending !== null,
    generating: isPending("generate"),
    uploading: isPending("upload"),
    enhancedPrompt,
    enhancing: isPending("enhance"),
    editPrompt,
    setEditPrompt,
    editing: isPending("edit"),
    canEditImage,
    moveRequest,
    handleGenerate,
    handleUploadClick,
    handleFile,
    handleEnhance,
    handleEdit,
  }
}
