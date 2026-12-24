import { EVENTS } from "@razzoozle/common/constants"
import type { ClientToServerEvents } from "@razzoozle/common/types/game/socket"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"

const CONFIG_SAVE_TIMEOUT_MS = 10_000

type GameConfigPatch = Parameters<
  ClientToServerEvents[typeof EVENTS.MANAGER.SET_GAME_CONFIG]
>[0]

interface UseOptimisticConfigToggleOptions<K extends keyof GameConfigPatch> {
  value: NonNullable<GameConfigPatch[K]>
  /** Local state setter for the persisted value (e.g. a `useState` setter). */
  setValue: (next: NonNullable<GameConfigPatch[K]>) => void
  /** Key this toggle patches in the `manager:setGameConfig` payload. */
  patchKey: K
  /** Success toast text for the value just committed. */
  toastMessage: (next: NonNullable<GameConfigPatch[K]>) => string
  /** Optional mirror updated on commit and rollback. */
  sideEffect?: (next: NonNullable<GameConfigPatch[K]>) => void
}

/**
 * Shared optimistic-update plumbing for the `ConfigGameMode` toggles: sets
 * local state immediately and waits for the server config to confirm the patch.
 */
export const useOptimisticConfigToggle = <K extends keyof GameConfigPatch>({
  value,
  setValue,
  patchKey,
  toastMessage,
  sideEffect,
}: UseOptimisticConfigToggleOptions<K>) => {
  const { socket } = useSocket()
  const [saving, setSaving] = useState(false)
  type Value = NonNullable<GameConfigPatch[K]>
  const pending = useRef<{
    next: Value
    previous: Value
    timeout: ReturnType<typeof setTimeout>
  } | null>(null)

  useEffect(() => {
    return () => {
      if (pending.current) clearTimeout(pending.current.timeout)
    }
  }, [])

  const finish = (confirmed: boolean) => {
    const save = pending.current
    if (!save) return

    clearTimeout(save.timeout)
    pending.current = null
    setSaving(false)
    if (confirmed) {
      toast.success(toastMessage(save.next))
    } else {
      setValue(save.previous)
      sideEffect?.(save.previous)
    }
  }

  useEvent(EVENTS.MANAGER.CONFIG, (config) => {
    const save = pending.current
    const persisted = config[patchKey]
    if (!save || persisted === undefined) return

    save.previous = persisted
    if (persisted === save.next) finish(true)
  })

  useEvent(EVENTS.MANAGER.ERROR_MESSAGE, (message) => {
    // The server reports save failures without a setting key.
    if (message === "errors:manager.saveFailed") finish(false)
  })

  const commit = (next: Value) => {
    if (pending.current || next === value) return

    pending.current = {
      next,
      previous: value,
      timeout: setTimeout(() => finish(false), CONFIG_SAVE_TIMEOUT_MS),
    }
    setValue(next)
    setSaving(true)
    sideEffect?.(next)

    // Emit a partial patch; server merges it into the persisted GameConfig.
    socket.emit(EVENTS.MANAGER.SET_GAME_CONFIG, {
      [patchKey]: next,
    } as GameConfigPatch)
  }

  return { saving, commit }
}
