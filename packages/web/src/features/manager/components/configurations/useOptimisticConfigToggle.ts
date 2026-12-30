import { EVENTS } from "@razzoozle/common/constants"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import type { ClientToServerEvents } from "@razzoozle/common/types/game/socket"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useRef } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { useAckQueue } from "./useAckQueue"

type GameConfigPatch = Parameters<
  ClientToServerEvents[typeof EVENTS.MANAGER.SET_GAME_CONFIG]
>[0]

export const isGameConfigSaveError = (message: string) =>
  message === "errors:manager.saveFailed" ||
  message === "errors:manager.gameConfigAdminRequired"

interface UseOptimisticConfigToggleOptions<K extends keyof GameConfigPatch> {
  /** Current value, restored when the save fails. */
  value: NonNullable<GameConfigPatch[K]>
  /** Local state setter for the persisted value (e.g. a `useState` setter). */
  setValue: (next: NonNullable<GameConfigPatch[K]>) => void
  /** Key this toggle patches in the `manager:setGameConfig` payload. */
  patchKey: K
  /** Success toast text for the value just committed. */
  toastMessage: (next: NonNullable<GameConfigPatch[K]>) => string
  /** Hears false when a save starts and true when the server confirmed it. */
  onSaved?: (saved: boolean) => void
  /** Optional mirror updated on commit and rollback. */
  sideEffect?: (next: NonNullable<GameConfigPatch[K]>) => void
}

/**
 * Optimistic toggle for `manager:setGameConfig`. The server confirms with a
 * `manager:config` echo that carries the new value. An error, a timeout or a
 * disconnect puts the previous value back. Toggles save one after the other,
 * because `manager:errorMessage` does not say which of them failed.
 */
export const useOptimisticConfigToggle = <K extends keyof GameConfigPatch>({
  value,
  setValue,
  patchKey,
  toastMessage,
  sideEffect,
  onSaved,
}: UseOptimisticConfigToggleOptions<K>) => {
  const { socket } = useSocket()
  const { t } = useTranslation()
  const { busy: saving, enqueue } = useAckQueue(EVENTS.MANAGER.ERROR_MESSAGE)
  type Value = NonNullable<GameConfigPatch[K]>
  const rollback = useRef<{ value: Value } | null>(null)

  useEvent(EVENTS.MANAGER.CONFIG, (config) => {
    const persisted = config[patchKey]
    if (rollback.current && persisted !== undefined) {
      rollback.current.value = persisted
    }
  })

  const commit = (next: Value) => {
    if (rollback.current || next === value) return
    const previous = { value }
    rollback.current = previous

    const show = (shown: Value) => {
      setValue(shown)
      sideEffect?.(shown)
    }

    show(next)
    onSaved?.(false)
    enqueue(
      [
        {
          send: () =>
            socket.emit(EVENTS.MANAGER.SET_GAME_CONFIG, {
              [patchKey]: next,
            } as GameConfigPatch),
          replies: {
            [EVENTS.MANAGER.ERROR_MESSAGE]: (message) =>
              isGameConfigSaveError(message) ? message : null,
            [EVENTS.MANAGER.CONFIG]: (config) =>
              config[patchKey as keyof ManagerConfig] === next,
          },
        },
      ],
      ({ error }) => {
        rollback.current = null
        if (error) {
          show(previous.value)
          toast.error(t(error))
        } else {
          onSaved?.(true)
          toast.success(toastMessage(next))
        }
      },
    )
  }

  return { saving, commit }
}
