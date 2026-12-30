import {
  EVENTS,
  MEDIA_UPLOAD_MAX_BYTES,
  type SoundSlot,
  type ThemeSlot,
} from "@razzoozle/common/constants"
import {
  DEFAULT_THEME,
  type Theme,
  type ThemeTemplate,
} from "@razzoozle/common/types/theme"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { setTokenColor } from "@razzoozle/web/features/manager/utils/setTokenColor"
import { applyTheme, parseTheme } from "@razzoozle/web/features/theme/apply"
import {
  isThemeReadyMessage,
  openThemePreviewChannel,
  postThemeDraft,
  THEME_PREVIEW_ROUTE,
  THEME_PREVIEW_WINDOW_FEATURES,
  THEME_PREVIEW_WINDOW_NAME,
} from "@razzoozle/web/features/theme/preview-channel"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { useBlocker } from "@tanstack/react-router"
import { type ChangeEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { create } from "zustand"
import { sendFile, UPLOAD_TIMEOUT_MS, useAckQueue } from "../useAckQueue"

// The shared theme queue can complete uploads while the editor is unmounted.
const useThemeUploads = create<{
  pending: number
  images: { token: string | null; paths: Partial<Record<ThemeSlot, string>> } | null
}>(() => ({ pending: 0, images: null }))

const changePendingUploads = (delta: 1 | -1) =>
  useThemeUploads.setState(({ pending }) => ({ pending: pending + delta }))

const hasUnappliedUploads = ({ pending, images }: ReturnType<typeof useThemeUploads.getState>) =>
  pending > 0 || images !== null

// Tracks the latest upload per slot so a late ack never overwrites a newer one.
let nextUploadId = 0
const latestUploadIds: Partial<Record<ThemeSlot, number>> = {}

const INTERRUPTED = "errors:connection.interrupted"

const imageOf = (theme: Theme, slot: ThemeSlot): string | null =>
  (slot === "logo" ? theme.logo : theme.backgrounds[slot]) ?? null

const withSound =
  (slot: SoundSlot, value: string | null) =>
  (theme: Theme): Theme => ({
    ...theme,
    sounds: { ...theme.sounds, [slot]: value },
  })

// The draft of the mounted editor. A late reply can outlive the editor that sent the upload.
let mountedDraft: Theme | null = null

export const useConfigTheme = () => {
  const { socket } = useSocket()
  const { theme } = useThemeStore()
  const { t } = useTranslation()
  const [draft, setDraft] = useState<Theme>({ ...DEFAULT_THEME, ...theme })
  // The draft as last saved. Same key order as `draft`, so JSON compares them.
  const [savedDraft, setSavedDraft] = useState(draft)
  const isDirty = JSON.stringify(draft) !== JSON.stringify(savedDraft)
  const uploading = useThemeUploads(hasUnappliedUploads)
  const { enqueue } = useAckQueue(
    EVENTS.MANAGER.THEME_ERROR,
    (message) => toast.error(t(message)),
  )
  const { enqueue: enqueueTemplate } = useAckQueue(
    EVENTS.THEME_TEMPLATE.ERROR,
    (message) => toast.error(t(message)),
  )
  // The single slot whose upload is currently in flight (one at a time).
  const [pendingSlot, setPendingSlot] = useState<ThemeSlot | null>(null)
  const channelRef = useRef<BroadcastChannel | null>(null)
  const previewWindowRef = useRef<Window | null>(null)
  // Latest draft, read inside the channel message listener to avoid a stale closure.
  const draftRef = useRef<Theme>(draft)
  // Hidden file input for importing a template JSON (client-only round-trip).
  const templateFileInputRef = useRef<HTMLInputElement>(null)
  // Slot-scoped upload error, surfaced inline next to the slot's controls.
  const [slotErrors, setSlotErrors] = useState<
    Partial<Record<ThemeSlot, string>>
  >({})
  // Named theme presets (full ThemeTemplate[] from THEME_TEMPLATE.DATA).
  const [templates, setTemplates] = useState<ThemeTemplate[]>([])
  const [templateName, setTemplateName] = useState("")
  // The template id pending a delete confirmation; drives the AlertDialog.
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)

  const setSlotError = (slot: ThemeSlot, message: string | null) =>
    setSlotErrors((prev) => {
      if (message) {
        return { ...prev, [slot]: message }
      }

      // Drop the slot's error without a dynamic `delete`.
      return Object.fromEntries(
        Object.entries(prev).filter(([key]) => key !== slot),
      ) as Partial<Record<ThemeSlot, string>>
    })

  const preview = (next: Theme) => {
    setDraft(next)
    applyTheme(next)
  }

  // The queue has reported the timeout already; a lost connection adds nothing.
  const reportLate = (error: string | null) => {
    if (error && error !== INTERRUPTED) toast.error(t(error))
  }

  // Share the theme queue so errors belong to the running upload or save.
  const setSoundSlot = async (slot: SoundSlot, file: File | null) => {
    if (!file) {
      setDraft(withSound(slot, null))
      return null
    }

    return new Promise<string | null>((resolve) => {
      changePendingUploads(1)
      enqueue(
        [
          {
            send: sendFile(file, "errors:theme.audioUploadFailed", (dataUrl) =>
              socket.emit(EVENTS.MANAGER.UPLOAD_SOUND, { slot, dataUrl }),
            ),
            replies: {
              [EVENTS.MANAGER.SOUND_UPLOADED]: (uploaded) => {
                if (uploaded.slot !== slot) return false
                useThemeStore.getState().setSound(slot, uploaded.assetRef)
                return true
              },
            },
            timeoutMs: UPLOAD_TIMEOUT_MS,
            onLate: reportLate,
          },
        ],
        ({ error }) => {
          changePendingUploads(-1)
          resolve(error)
        },
      )
    })
  }

  const leaveBlocker = useBlocker({
    // Logout clears the token first and must not be held back.
    shouldBlockFn: ({ current, next }) =>
      isDirty &&
      current.pathname !== next.pathname &&
      useManagerStore.getState().token !== null,
    enableBeforeUnload: isDirty,
    withResolver: true,
  })

  // preview() paints the whole app, so leaving must bring the saved theme back.
  useEffect(() => () => applyTheme(useThemeStore.getState().theme), [])

  const toastError = ({ error }: { error: string | null }) => {
    if (error) toast.error(t(error))
  }

  // Unlike sounds, image uploads only replace the path in the unsaved draft.
  useLayoutEffect(() => {
    const applyUploadedImages = ({ images }: ReturnType<typeof useThemeUploads.getState>) => {
      if (!images) return
      if (images.token === useManagerStore.getState().token) {
        const { logo, ...backgrounds } = images.paths
        setDraft((prev) => ({
          ...prev,
          logo: logo ?? prev.logo,
          backgrounds: { ...prev.backgrounds, ...backgrounds },
        }))
      }
      useThemeUploads.setState({ images: null })
    }
    applyUploadedImages(useThemeUploads.getState())
    return useThemeUploads.subscribe(applyUploadedImages)
  }, [])

  useLayoutEffect(() => {
    mountedDraft = draft
    return () => {
      mountedDraft = null
    }
  }, [draft])

  // The server has saved the theme with the new sound already.
  useEvent(EVENTS.MANAGER.SOUND_UPLOADED, ({ slot, assetRef }) => {
    setDraft(withSound(slot, assetRef))
    setSavedDraft(withSound(slot, assetRef))
  })

  // Request the saved templates once on mount.
  useEffect(() => {
    socket.emit(EVENTS.THEME_TEMPLATE.LIST)
  }, [socket])

  // Open the cross-window preview channel once. When the preview window mounts
  // it posts a "ready" message; we answer by re-sending the current draft so a
  // window opened mid-edit immediately shows the latest theme.
  useEffect(() => {
    const channel = openThemePreviewChannel()
    channelRef.current = channel
    if (!channel) {
      return
    }
    const onMessage = (e: MessageEvent) => {
      if (isThemeReadyMessage(e.data)) {
        postThemeDraft(channelRef.current, draftRef.current)
      }
    }
    channel.addEventListener("message", onMessage)
    return () => {
      channel.removeEventListener("message", onMessage)
      channel.close()
      channelRef.current = null
    }
  }, [])

  // Keep the ref current for the ready-handshake re-post, and stream every draft
  // change (whatever setter produced it — not only preview()) to the live window.
  useEffect(() => {
    draftRef.current = draft
    postThemeDraft(channelRef.current, draft)
  }, [draft])

  // Templates pass the same check as the saved theme. One that fails it has no
  // effect in a game either. Parsing is asynchronous: only the latest list counts.
  const latestTemplates = useRef<ThemeTemplate[]>(null)
  useEvent(EVENTS.THEME_TEMPLATE.DATA, (list) => {
    latestTemplates.current = list
    void Promise.all(list.map(async (template) => {
      const parsed = await parseTheme(template.theme)
      return parsed ? [{ ...template, theme: parsed }] : []
    })).then((parsed) => {
      if (latestTemplates.current === list) setTemplates(parsed.flat())
    })
  })

  // ColorPickerField hands back the hex string directly (not a change event).
  const setColorValue =
    (
      key:
        | "colorPrimary"
        | "colorSecondary"
        | "accentColor"
        | "answerTextColor",
    ) =>
    (hex: string) =>
      preview({ ...draft, [key]: hex })

  const setAnswerValue = (index: number) => (hex: string) => {
    const answerColors = [...draft.answerColors] as Theme["answerColors"]
    answerColors[index] = hex
    preview({ ...draft, answerColors })
  }

  // Registry-driven setter for a THEME_TOKENS dot-path (e.g. "tierColors.gold");
  // rides the same preview() → applyTheme() live-preview + draft path as the
  // hand-written color fields above. Saving uses the unchanged MANAGER.SET_THEME
  // flow — the full Theme draft already carries these fields.
  const setTokenValue = (path: string) => (hex: string) =>
    preview(setTokenColor(draft, path, hex))

  // AssetPreview hands back a File (its own size guard runs first); we keep a
  // defensive size check before streaming over the socket.
  const handleUpload = (slot: ThemeSlot) => (file: File) => {
    if (file.size > MEDIA_UPLOAD_MAX_BYTES) {
      setSlotError(slot, "errors:theme.imageTooLarge")

      return
    }

    const uploadId = ++nextUploadId
    latestUploadIds[slot] = uploadId
    setSlotError(slot, null)
    setPendingSlot(slot)
    const token = useManagerStore.getState().token
    const before = imageOf(mountedDraft ?? draft, slot)
    let path = ""
    changePendingUploads(1)

    const recordUpload = () => {
      if (useManagerStore.getState().token !== token) return
      useThemeUploads.setState(({ images }) => ({
        images: {
          token,
          paths: {
            ...(images?.token === token ? images.paths : {}),
            [slot]: path,
          },
        },
      }))
      toast.success(t("manager:theme.toast.imageUploaded"))
    }

    const failUpload = (error: string) => {
      if (error !== INTERRUPTED) {
        setSlotError(slot, error)
        return
      }
      // The toast also reaches somebody who has left the tab.
      setSlotError(slot, "errors:theme.uploadInterrupted")
      toast.error(t("errors:theme.uploadInterrupted"), { id: "theme-upload-interrupted" })
    }

    enqueue(
      [
        {
          send: sendFile(file, "errors:theme.uploadFailed", (dataUrl) =>
            socket.emit(EVENTS.MANAGER.UPLOAD_BACKGROUND, { slot, dataUrl }),
          ),
          replies: {
            [EVENTS.MANAGER.BACKGROUND_UPLOADED]: (uploaded) => {
              if (uploaded.slot !== slot) return false
              path = uploaded.path
              return true
            },
          },
          timeoutMs: UPLOAD_TIMEOUT_MS,
          onLate: (error) => {
            if (latestUploadIds[slot] !== uploadId) return
            if (error) {
              failUpload(error)
              return
            }
            setSlotError(slot, null)
            // Changed or reset while the reply was overdue: keep that choice.
            const current = mountedDraft ?? useThemeStore.getState().theme
            if (imageOf(current, slot) !== before) return
            recordUpload()
          },
        },
      ],
      ({ error }) => {
        if (latestUploadIds[slot] === uploadId) {
          setPendingSlot((current) => (current === slot ? null : current))
          if (error) failUpload(error)
          else recordUpload()
        }
        changePendingUploads(-1)
      },
    )
  }

  // Open (or focus) the standalone live-preview window. BroadcastChannel carries
  // the draft updates; the returned handle is kept only to focus an existing window.
  const openPreviewWindow = () => {
    if (previewWindowRef.current && !previewWindowRef.current.closed) {
      previewWindowRef.current.focus()
      return
    }
    previewWindowRef.current = window.open(
      THEME_PREVIEW_ROUTE,
      THEME_PREVIEW_WINDOW_NAME,
      THEME_PREVIEW_WINDOW_FEATURES,
    )
    // Push the current draft once; the window also re-requests via its "ready" handshake.
    postThemeDraft(channelRef.current, draft)
  }

  const handleSave = () => {
    if (uploading || hasUnappliedUploads(useThemeUploads.getState())) {
      toast.error(t("manager:media.uploading"), { id: "theme-sound-upload" })
      return
    }

    enqueue(
      [
        {
          send: () => socket.emit(EVENTS.MANAGER.SET_THEME, draft),
          // The queue outlives the editor, so the store follows even after a tab change.
          replies: {
            [EVENTS.MANAGER.SET_THEME_SUCCESS]: (saved) => {
              useThemeStore.getState().setTheme(saved)
              applyTheme(saved)
              return true
            },
          },
          onLate: reportLate,
        },
      ],
      ({ error }) => {
        if (error) {
          toast.error(t(error))
          return
        }
        setSavedDraft(draft)
        toast.success(t("manager:theme.toast.saved"))
      },
    )
  }

  const handleReset = () => preview({ ...DEFAULT_THEME })

  const saveTemplate = (template: { name: string; theme: unknown }) =>
    enqueueTemplate(
      [
        {
          send: () => socket.emit(EVENTS.THEME_TEMPLATE.SAVE, template),
          replies: { [EVENTS.THEME_TEMPLATE.SAVE_SUCCESS]: () => true },
        },
      ],
      ({ error }) => {
        if (error) {
          toast.error(t(error))
          return
        }
        toast.success(t("manager:theme.templates.saved"))
        setTemplateName("")
      },
    )

  const handleSaveTemplate = () => {
    const name = templateName.trim()

    if (!name) {
      return
    }

    saveTemplate({ name, theme: draft })
  }

  // Load a template into the editor so the admin can preview + save it.
  const handleApplyTemplate = (template: ThemeTemplate) =>
    preview({ ...DEFAULT_THEME, ...template.theme })

  // Edit a saved template: load its theme into the editable editor state and
  // prefill the name field so a re-save overwrites the same template
  // (dedupe-on-save). Same load path as Apply, but targets the name input too.
  const handleEditTemplate = (template: ThemeTemplate) => {
    preview({ ...DEFAULT_THEME, ...template.theme })
    setTemplateName(template.name)
  }

  // Export a saved template's Theme to a JSON file (client-only, no backend).
  // Mirrors the Blob/object-URL anchor pattern used by the quiz export.
  const handleExportTemplate = (template: ThemeTemplate) => {
    const slug = (s: string) =>
      s
        .normalize("NFKD")
        .replace(/[^\w-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .toLowerCase()
    const json = JSON.stringify(
      { name: template.name, theme: template.theme },
      null,
      2,
    )
    const blob = new Blob([json], { type: "application/json;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `${slug(template.name) || "theme-template"}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  // Import a template JSON: parse (guarded), then emit THEME_TEMPLATE.SAVE with
  // { name, theme }. The server validator rejects malformed payloads.
  const handleImportTemplate = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]

    if (!file) {
      return
    }

    const reader = new FileReader()

    reader.onload = (event) => {
      let data: unknown = null

      try {
        data = JSON.parse(event.target?.result as string)
      } catch {
        toast.error(
          t("manager:theme.templates.importError", {
            defaultValue: "Ungültige Vorlagen-Datei",
          }),
        )

        return
      }

      const parsed = data as { name?: unknown; theme?: unknown }
      const name =
        typeof parsed.name === "string" && parsed.name.trim()
          ? parsed.name.trim()
          : file.name.replace(/\.json$/i, "")

      saveTemplate({ name, theme: parsed.theme })
    }

    reader.onerror = () => {
      reader.abort()
      toast.error(
        t("manager:theme.templates.readError", {
          defaultValue: "Datei konnte nicht gelesen werden",
        }),
      )
    }

    reader.readAsText(file)
    e.target.value = ""
  }

  const handleDeleteTemplate = () => {
    if (!pendingDeleteId) {
      return
    }

    const id = pendingDeleteId
    enqueueTemplate(
      [
        {
          send: () => socket.emit(EVENTS.THEME_TEMPLATE.DELETE, { id }),
          // No reply of its own; the refreshed list lacks the template.
          replies: {
            [EVENTS.THEME_TEMPLATE.DATA]: (next) =>
              !next.some((template) => template.id === id),
          },
        },
      ],
      toastError,
    )
    setPendingDeleteId(null)
  }

  return {
    leaveBlocker,
    draft,
    setDraft,
    uploading,
    pendingSlot,
    slotErrors,
    templates,
    templateName,
    setTemplateName,
    templateFileInputRef,
    pendingDeleteId,
    setPendingDeleteId,
    preview,
    setSoundSlot,
    setColorValue,
    setAnswerValue,
    setTokenValue,
    handleUpload,
    openPreviewWindow,
    handleSave,
    handleReset,
    handleSaveTemplate,
    handleApplyTemplate,
    handleEditTemplate,
    handleExportTemplate,
    handleImportTemplate,
    handleDeleteTemplate,
  }
}
