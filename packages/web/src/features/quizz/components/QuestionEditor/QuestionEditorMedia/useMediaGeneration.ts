import { EVENTS, MEDIA_UPLOAD_MAX_BYTES } from "@razzoozle/common/constants"
import type { QuestionMedia } from "@razzoozle/common/types/game"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { isAcceptedManagerMedia } from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/acceptedMedia"
import { MEDIA_LOAD_FAILED } from "@razzoozle/web/features/manager/components/configurations/ConfigMedia/useMediaUpload"
import { UPLOAD_TIMEOUT_MS } from "@razzoozle/web/features/manager/components/configurations/useAckQueue"
import { useQuizzEditor, type QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { MAX_PICTURE_EDGE, shrinkImage } from "@razzoozle/web/features/quizz/shrinkImage"
import { createElement, useEffect, useRef, useState } from "react"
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
  /** What the reply attaches. */
  mediaType: "image" | "audio"
  /** Input for an enhancement, cleared if the author edits it before the reply. */
  enhanceInput?: string
  /** Media present on the question when the request started. */
  media: QuestionMedia | undefined
}

/** What Safari and Firefox call WAV. The server knows only audio/wav. */
const OTHER_WAV = /^audio\/(?:x-wav|wave|vnd\.wave)$/

const sameMedia = (a: QuestionMedia | undefined, b: QuestionMedia | undefined) =>
  a === b || (a !== undefined && b !== undefined && a.type === b.type && a.url === b.url)

export const useMediaGeneration = () => {
  const { questions, updateQuestionById, currentQuestion, isManager } =
    useQuizzEditor()
  const hasImageAi = useManagerStore((state) => state.config?.imageAiConfigured === true)
  const aiAvailable = isManager && hasImageAi
  const { socket, isConnected, reconnect } = useSocket()
  const questionId = currentQuestion.id
  const questionMedia = currentQuestion.media
  const { t } = useTranslation()
  const [aiPrompt, setAiPromptValue] = useState("")
  const [replacements, setReplacements] = useState<{
    key: string; id: string; previous?: QuestionMedia; media: QuestionMedia
  }[]>([])
  const [replacement] = replacements
  const replacementTarget = replacement && questions.find((q) => q.id === replacement.id)
  const askingAboutZones = !!(replacement && replacementTarget?.type === "drop-pin" &&
    sameMedia(replacement.previous, replacementTarget.media))

  useEffect(() => {
    if (!replacement || askingAboutZones) return
    toast.error(t(replacementTarget ? "quizz:question.media.targetChanged" : "quizz:question.media.targetGone"))
    setReplacements(queue => queue[0] === replacement ? queue.slice(1) : queue)
  }, [askingAboutZones, replacement, replacementTarget, t])

  const setMedia = (media?: QuestionMedia, target: QuestionWithId = currentQuestion) => {
    if (target.type === "drop-pin" && media?.type === "image" &&
        target.media?.url !== media.url && target.hotspots?.length) {
      const entry = { key: uuid(), id: target.id, previous: target.media, media }
      setReplacements(queue => [...queue, entry])
      return
    }
    updateQuestionById(target.id, { media, mediaUrlDraft: undefined })
  }

  const replaceImage = (keepZones: boolean) => {
    if (replacement && askingAboutZones) {
      updateQuestionById(replacement.id, {
        media: replacement.media,
        mediaUrlDraft: undefined,
        ...(!keepZones && { hotspots: [], hotspotSpace: "image" }),
      })
    }
  }

  // Only one media request runs at a time. Public media replies carry no
  // request id and share IMAGE_ERROR.
  // The ref locks synchronously, the state drives the spinners.
  const pendingRef = useRef<PendingOp | null>(null)
  const [pending, setPending] = useState<PendingOp | null>(null)

  const start = (
    kind: MediaOp,
    uploadId?: string,
    mediaType: PendingOp["mediaType"] = "image",
  ): PendingOp | null => {
    if (pendingRef.current) {
      return null
    }

    const op: PendingOp = {
      kind,
      questionId,
      uploadId,
      mediaType,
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

  const applyMedia = (kinds: MediaOp[], url: string) => {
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

    // Its type may have changed since the file was chosen.
    if (op.mediaType === "audio" && target.type === "drop-pin") {
      toast.error(t("errors:media.invalidDataUrl"))

      return
    }

    setMedia({ type: op.mediaType, url }, target)

    if (op.questionId === questionId) {
      setEditPrompt("")
      setAiPromptValue("")
      setEnhancedPrompt(null)
    }
  }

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
      const op = pendingRef.current
      finish()
      // The public form has no library where a lost upload would show up.
      if (op?.kind === "upload" && !op.uploadId) {
        toast.error(t("errors:connection.timeout"))
      }
    }
  }, [isConnected])

  useEffect(() => {
    if (pending?.kind !== "upload") return

    const timeout = setTimeout(() => {
      // moveRequest copies the state object, so compare the request, not the object.
      if (pendingRef.current?.kind === "upload" && pendingRef.current.uploadId === pending.uploadId) {
        finish()
        toast.error(t("errors:connection.timeout"))
        // A public reply carries no request id. Only a new connection keeps a
        // late one away from the next upload.
        if (!pending.uploadId) reconnect()
      }
    }, UPLOAD_TIMEOUT_MS)

    return () => clearTimeout(timeout)
  }, [pending, t])

  // IMAGE_GENERATED is shared by AI-generate AND img2img-edit (same {url}).
  useEvent(EVENTS.MANAGER.IMAGE_GENERATED, ({ url }) => {
    applyMedia(["generate", "edit"], url)
  })

  // IMAGE_ERROR is the shared error channel for AI-generate, img2img-edit,
  // public upload AND the enhance preview.
  useEvent(EVENTS.MANAGER.IMAGE_ERROR, (message) => {
    toast.error(t(message))
    finish()
  })

  useEvent(EVENTS.MANAGER.UPLOAD_IMAGE_SUCCESS, ({ url }) => {
    if (!pendingRef.current?.uploadId) applyMedia(["upload"], url)
  })

  useEvent(EVENTS.MEDIA.UPLOAD_SUCCESS, (data) => {
    const { uploadId, mediaType } = pendingRef.current ?? {}
    if (!uploadId) return

    if (!data?.url) {
      // Older servers send no URL. The automatic refresh can be filtered to
      // global assets. A list request without a scope includes the new private
      // image and preserves the filter.
      socket.emit(EVENTS.MEDIA.LIST)
    } else if (data.url.startsWith(`/media/${mediaType === "audio" ? "audio" : "questions"}/${uploadId}-`)) {
      applyMedia(["upload"], data.url)
    }
  })

  useEvent(EVENTS.MEDIA.DATA, (assets) => {
    const { uploadId, mediaType } = pendingRef.current ?? {}
    if (!uploadId) return

    const asset = assets.find(
      ({ filename, category, type }) =>
        category === (mediaType === "audio" ? "audio" : "questions") &&
        type === mediaType &&
        filename.startsWith(`${uploadId}-`),
    )
    if (asset) applyMedia(["upload"], asset.url)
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

  // The public form takes pictures only, and so does a place in a picture.
  const imageOnly = !isManager || currentQuestion.type === "drop-pin"

  const upload = async (given: File) => {
    const wav = OTHER_WAV.test(given.type)
    const file = wav ? new File([given], given.name, { type: "audio/wav" }) : given
    const isImage = file.type.startsWith("image/")

    if (!isAcceptedManagerMedia(file.type) || (imageOnly && !isImage)) {
      toast.error(t(imageOnly ? "errors:media.invalidDataUrl" : "quizz:media.wrongType"))

      return
    }

    const uploadId = isManager ? uuid() : undefined
    const op = start("upload", uploadId, isImage ? "image" : "audio")

    if (!op) {
      return
    }

    const picture = isImage ? await shrinkImage(file) : undefined
    const ready = picture?.file ?? file

    // The connection dropped in the meantime: the lock is already released.
    if (pendingRef.current !== op) {
      return
    }

    const tooManyPixels = !!picture && Math.max(picture.width, picture.height) > MAX_PICTURE_EDGE

    if (tooManyPixels || ready.size > MEDIA_UPLOAD_MAX_BYTES) {
      finish()
      toast.error(isImage ? t("quizz:media.unreadable") : t("manager:media.tooLarge", { name: file.name }))

      return
    }

    if (picture?.shrunk) {
      toast.success(t("quizz:media.shrunk", { width: picture.width, height: picture.height }))
    }

    const reader = new FileReader()

    reader.onload = () => {
      const dataUrl = reader.result

      // The connection dropped while reading. A data URL is always a string.
      if (pendingRef.current !== op || typeof dataUrl !== "string") {
        return
      }

      if (uploadId) {
        // The library acknowledges without a URL and preserves the beginning
        // of the filename. Cap the original name to stay within its byte limit.
        const name = Array.from(ready.name).slice(0, 40).join("")
        socket.emit(EVENTS.MEDIA.UPLOAD, {
          filename: `${uploadId}-${name}`,
          dataUrl,
          // The server files a sound under "audio" by itself.
          ...(isImage && { category: "questions" as const }),
        })
      } else {
        const send = () => {
          if (pendingRef.current !== op) return
          socket.emit(EVENTS.MANAGER.SUBMIT_UPLOAD_IMAGE, {
            filename: ready.name,
            dataUrl,
          })
        }
        // socket.io would buffer the picture beyond the time limit and send it
        // later, and that reply would look like the one of the next upload.
        if (socket.connected) send()
        else socket.once("connect", send)
      }
    }

    reader.onerror = () => {
      if (pendingRef.current === op) finish()
    }

    reader.readAsDataURL(ready)
  }

  /** Attaches a picture or sound from this device to the question that is open now. */
  const uploadFile = (file: File): void => {
    void upload(file)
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
    aiAvailable &&
    questionMedia?.type === "image" &&
    !!questionMedia.url &&
    questionMedia.url.startsWith("/media/")

  // Spinners belong to the question the request was started for; `busy` blocks
  // further requests on every question.
  const isPending = (kind: MediaOp) =>
    pending?.kind === kind && pending.questionId === questionId

  return {
    setMedia,
    confirmingReplacement: askingAboutZones,
    replacementDialog: createElement(AlertDialog, {
      key: replacement?.key,
      open: askingAboutZones,
      onOpenChange: (open) => {
        if (!open) setReplacements(queue => queue[0] === replacement ? queue.slice(1) : queue)
      },
      title: t("quizz:dropPin.replaceImageTitle"),
      description: t("quizz:dropPin.replaceImageDescription", { question: replacementTarget?.question }),
      confirmLabel: t("quizz:dropPin.resetZones"),
      onConfirm: () => replaceImage(false),
      extraAction: { label: t("quizz:dropPin.keepZones"), onClick: () => replaceImage(true) },
      onCloseAutoFocus: (event) => {
        if (document.querySelector('[role="alertdialog"][data-state="open"]')) {
          event.preventDefault()
          return
        }
        const trigger = document.getElementById("media-picker-trigger")
        if (trigger) {
          event.preventDefault()
          trigger.focus()
        }
      },
    }),
    /** An image provider is set up, and this is not the public page. */
    aiAvailable,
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
    uploadFile,
    handleEnhance,
    handleEdit,
  }
}
