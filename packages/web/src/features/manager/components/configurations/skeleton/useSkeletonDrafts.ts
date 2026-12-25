import { EVENTS } from "@razzoozle/common/constants"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const MAX_ASSET_BYTES = 512 * 1024

/** The stored file, or null if it cannot be loaded. */
const loadAsset = async (path: string) => {
  try {
    const res = await fetch(path, { cache: "no-store" })
    return res.ok ? await res.text() : null
  } catch {
    // Network failure — keep the editor as it is.
    return null
  }
}

/** Editor text, prefilled from the served file while that one is switched on. */
function useAssetDraft(path: string, enabled: boolean) {
  const [draft, setDraft] = useState("")
  // Typed text wins over a stored file that arrives later.
  const edited = useRef(false)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    void loadAsset(path).then((text) => {
      if (text !== null && !cancelled && !edited.current) setDraft(text)
    })

    return () => {
      cancelled = true
    }
  }, [path, enabled])

  const edit = (value: string) => {
    edited.current = true
    setDraft(value)
  }
  const clear = () => {
    edited.current = false
    setDraft("")
  }

  return { draft, edit, clear }
}

export function useSkeletonDrafts() {
  const { socket } = useSocket()
  const { t } = useTranslation()
  const { theme } = useThemeStore()

  const css = useAssetDraft("/theme/skeleton.css", theme.customCssEnabled)
  const js = useAssetDraft("/theme/skeleton.js", theme.customJsEnabled)
  const [savingKind, setSavingKind] = useState<"css" | "js" | null>(null)
  const savingKindRef = useRef<"css" | "js" | null>(null)
  const [resetting, setResetting] = useState(false)
  const resettingRef = useRef(false)

  useEvent(EVENTS.MANAGER.SET_SKELETON_ASSET_SUCCESS, ({ kind }) => {
    savingKindRef.current = null
    setSavingKind(null)
    toast.success(
      kind === "css"
        ? t("manager:skeleton.toast.cssSaved")
        : t("manager:skeleton.toast.jsSaved"),
    )
  })

  useEvent(EVENTS.MANAGER.RESET_SKELETON_SUCCESS, () => {
    resettingRef.current = false
    setResetting(false)
    css.clear()
    js.clear()
    toast.success(t("manager:skeleton.toast.reset"))
  })

  useEvent(EVENTS.MANAGER.THEME_ERROR, (message) => {
    if (!savingKindRef.current && !resettingRef.current) return

    resettingRef.current = false
    setResetting(false)
    if (savingKindRef.current) {
      savingKindRef.current = null
      setSavingKind(null)
    }
    toast.error(t(message))
  })

  const save = (kind: "css" | "js") => {
    const text = kind === "css" ? css.draft : js.draft
    const byteLen = new TextEncoder().encode(text).byteLength

    if (byteLen > MAX_ASSET_BYTES) {
      toast.error(
        t("manager:skeleton.toast.tooLarge", {
          kind: kind.toUpperCase(),
          maxKb: 512,
        }),
      )
      return
    }

    savingKindRef.current = kind
    setSavingKind(kind)

    socket?.emit(EVENTS.MANAGER.SET_SKELETON_ASSET, {
      kind,
      content: text,
    })
  }

  const reset = () => {
    resettingRef.current = true
    setResetting(true)
    socket?.emit(EVENTS.MANAGER.RESET_SKELETON)
  }

  return {
    cssDraft: css.draft,
    setCssDraft: css.edit,
    jsDraft: js.draft,
    setJsDraft: js.edit,
    savingKind,
    resetting,
    save,
    reset,
  }
}
