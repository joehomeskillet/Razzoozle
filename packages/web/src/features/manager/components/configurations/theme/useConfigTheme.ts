import { EVENTS } from "@razzoozle/common/constants"
import { DEFAULT_THEME, getCustomAppTitle, type Theme } from "@razzoozle/common/types/theme"
import { resolveCharacterMode } from "@razzoozle/web/features/characters/useCharacters"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { latestTheme, receiveTheme } from "@razzoozle/web/features/theme/receiveTheme"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { useBlocker } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { sendFile, UPLOAD_TIMEOUT_MS, useAckQueue, type AckRequest } from "../useAckQueue"
import { effectiveMainColor } from "./mainColor"

type Settings = Pick<Theme, "logo" | "colorPrimary" | "soundMode" | "motionMode" | "characterMode">

/** What this editor changes on the design of the server, or on the original once that is chosen. */
interface Edit {
  original: boolean
  changes: Partial<Settings>
}

const UNCHANGED: Edit = { original: false, changes: {} }

// The server sets these by the files it has. Only the Dev page changes them.
const skeletonOf = ({ customCssEnabled, customJsEnabled, skeletonVersion }: Theme) =>
  ({ customCssEnabled, customJsEnabled, skeletonVersion })

const baseOf = ({ original }: Edit, server: Theme): Theme =>
  original ? { ...DEFAULT_THEME, ...skeletonOf(server) } : server
const withEdit = (server: Theme, edit: Edit): Theme => ({ ...baseOf(edit, server), ...edit.changes })

/** Compares values in any order of their keys. Colours ignore upper and lower case. */
const isSame = (a: unknown, b: unknown): boolean => {
  if (a && b && typeof a === "object" && typeof b === "object") {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])]
      .every((key) => isSame(Reflect.get(a, key), Reflect.get(b, key)))
  }
  if (typeof a === "string" && typeof b === "string") return a.toLowerCase() === b.toLowerCase()
  return (a ?? null) === (b ?? null)
}

/** Whether something differs from the original that this editor does not show. */
const isCustomized = (theme: Theme) => {
  const { logo, colorPrimary, soundMode, motionMode, characterMode, designVersion, skeletonVersion } = DEFAULT_THEME
  return !isSame({
    ...theme, logo, colorPrimary, soundMode, motionMode, characterMode, designVersion,
    // Only counts how often the files were saved. The switches say whether they are in use.
    skeletonVersion,
    appTitle: getCustomAppTitle(theme.appTitle),
  }, DEFAULT_THEME)
}

// The limits of the server (uploads.rs), which checks them again.
const LOGO_MAX_BYTES = 2_000_000
const LOGO_MAX_EDGE = 4096

/** The type by the content: the server refuses a file whose name promises another one. */
const imageType = async (file: File) => {
  const start = String.fromCharCode(...new Uint8Array(await file.slice(0, 12).arrayBuffer()))
  if (start.startsWith("\x89PNG")) return "image/png"
  if (start.startsWith("\xff\xd8\xff")) return "image/jpeg"
  if (start.startsWith("RIFF") && start.endsWith("WEBP")) return "image/webp"
  throw new Error("Not a logo")
}

type LogoProblem = "tooBig" | "tooManyPixels" | "unreadable"

const readLogo = async (file: File): Promise<File | LogoProblem> => {
  if (file.size > LOGO_MAX_BYTES) return "tooBig"
  try {
    const type = await imageType(file)
    const image = await createImageBitmap(file)
    const edge = Math.max(image.width, image.height)
    image.close()
    return edge > LOGO_MAX_EDGE ? "tooManyPixels" : new File([file], file.name, { type })
  } catch {
    return "unreadable"
  }
}

interface PickedLogo {
  file: File
  /** Shows the file until it is saved. */
  url: string
  /** Where the server has put it. */
  path?: string
}

export const useConfigTheme = () => {
  const { socket } = useSocket()
  const { t } = useTranslation()
  // The newest design the server has named. The root route takes over what others save.
  const server = useThemeStore((state) => state.theme)
  const [edit, setEdit] = useState(UNCHANGED)
  const draft = withEdit(server, edit)
  const isDirty = !isSame(draft, server)
  const [changedElsewhere, setChangedElsewhere] = useState(false)
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle")
  const [error, setError] = useState<string>()
  const [picked, setPicked] = useState<PickedLogo>()
  const [logoError, setLogoError] = useState<string>()
  const [readingLogo, setReadingLogo] = useState(false)
  const latestLogo = useRef(0)
  const left = useRef(false)
  const [wish, setWish] = useState<string>()
  const { enqueue } = useAckQueue(
    EVENTS.MANAGER.THEME_ERROR,
    (message) => toast.error(t(message)),
  )

  // What the server already has is no change of this editor any more.
  if (!isDirty && (edit !== UNCHANGED || changedElsewhere)) {
    setEdit(UNCHANGED)
    setChangedElsewhere(false)
  }

  useEvent(EVENTS.MANAGER.THEME, () => {
    if (isDirty) setChangedElsewhere(true)
  })

  const logoUrl = picked?.url
  useEffect(() => () => {
    if (logoUrl) URL.revokeObjectURL(logoUrl)
  }, [logoUrl])

  useEffect(() => {
    left.current = false
    return () => {
      left.current = true
    }
  }, [])

  const change = (patch: Partial<Settings>) => {
    setStatus("idle")
    setEdit((current) => {
      const base = baseOf(current, useThemeStore.getState().theme)
      const changes: Partial<Settings> = { ...current.changes, ...patch }
      // A value that was only tried must not overwrite what somebody else saves.
      for (const key of Object.keys(changes) as (keyof Settings)[]) {
        if (isSame(changes[key], base[key])) delete changes[key]
      }
      if (
        base.characterMode === undefined &&
        patch.characterMode === resolveCharacterMode({ ...base, ...changes, characterMode: undefined })
      ) {
        delete changes.characterMode
      }
      return { ...current, changes }
    })
  }

  const setColor = (hex: string) => {
    setWish(hex)
    change({ colorPrimary: effectiveMainColor(hex).hex })
  }

  const forgetLogo = () => {
    latestLogo.current += 1
    setReadingLogo(false)
    setLogoError(undefined)
    setPicked(undefined)
  }

  const chooseLogo = async (file: File) => {
    const order = ++latestLogo.current
    setLogoError(undefined)
    setReadingLogo(true)
    const logo = await readLogo(file)
    if (order !== latestLogo.current) return
    setReadingLogo(false)
    if (typeof logo === "string") {
      setLogoError(`manager:design.${logo}`)
      return
    }
    const url = URL.createObjectURL(logo)
    setPicked({ file: logo, url })
    change({ logo: url })
  }

  const removeLogo = () => {
    forgetLogo()
    change({ logo: null })
  }

  const restoreOriginal = () => {
    forgetLogo()
    setStatus("idle")
    setEdit({ original: true, changes: {} })
  }

  const save = () => {
    const upload = picked && edit.changes.logo === picked.url ? picked : undefined
    // Names the uploaded logo as soon as the server has it.
    let sending = upload ? undefined : edit
    let taken: Promise<boolean> | undefined
    const succeed = async () => {
      // What the server confirms is saved, also where it differs from what was sent.
      if (await taken) setEdit((current) => current === sending ? UNCHANGED : current)
      setStatus("saved")
    }

    setStatus("saving")
    const requests: AckRequest[] = [{
      send: async ({ signal, fail }) => {
        const newest = await latestTheme()
        if (signal.aborted) return
        // Leaving has discarded what was not sent yet.
        if (left.current) fail("errors:connection.interrupted")
        else if (sending) {
          const theme = withEdit(newest, sending)
          socket.emit(EVENTS.MANAGER.SET_THEME, sending.original && theme.characterMode === undefined
            ? { ...theme, resetCharacterMode: true }
            : theme)
        }
        else fail("errors:theme.uploadFailed")
      },
      // The queue outlives the editor, so the store follows even after a tab change.
      replies: {
        [EVENTS.MANAGER.SET_THEME_SUCCESS]: (saved) => {
          taken = receiveTheme(saved)
          return true
        },
      },
      onLate: (late) => {
        if (!late) void succeed()
      },
    }]
    if (upload) requests.unshift({
      send: sendFile(upload.file, "errors:theme.uploadFailed", (dataUrl) =>
        socket.emit(EVENTS.MANAGER.UPLOAD_BACKGROUND, { slot: "logo", dataUrl }),
      ),
      replies: {
        [EVENTS.MANAGER.BACKGROUND_UPLOADED]: ({ slot, path }) => {
          if (slot !== "logo") return false
          sending = { ...edit, changes: { ...edit.changes, logo: path } }
          setEdit(sending)
          setPicked({ ...upload, path })
          return true
        },
      },
      timeoutMs: UPLOAD_TIMEOUT_MS,
    })

    enqueue(requests, ({ error: refusal }) => {
      if (refusal) {
        setError(refusal)
        setStatus("failed")
      } else void succeed()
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

  const saveState = status === "saving" ? "saving"
    : status === "failed" && isDirty ? "retry"
    : status === "saved" && !isDirty ? "saved"
    : "save"
  // Another tone, the original or a design from elsewhere ends the wish.
  const effective = effectiveMainColor(wish ?? draft.colorPrimary)
  const darkened = wish !== undefined && effective.darkened && effective.hex === draft.colorPrimary
  const pickedColor = darkened ? wish : draft.colorPrimary

  return {
    draft,
    isDirty,
    customized: isCustomized(draft),
    /** Whether the original takes more away than this page shows. Files of the Dev page stay. */
    losesMore: isCustomized({ ...draft, ...skeletonOf(DEFAULT_THEME) }),
    changedElsewhere,
    saveState,
    error,
    change,
    /** The colour as chosen, before it got darker. The colour field of the browser wants six digits. */
    pickedColor: pickedColor.replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3"),
    darkened,
    setColor,
    logoName: picked && [picked.url, picked.path].includes(draft.logo ?? "") ? picked.file.name : undefined,
    logoError,
    readingLogo,
    chooseLogo,
    removeLogo,
    restoreOriginal,
    save,
    leaveBlocker,
  } as const
}
