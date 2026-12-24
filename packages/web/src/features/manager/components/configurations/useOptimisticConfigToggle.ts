import { EVENTS } from "@razzoozle/common/constants"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import type { ClientToServerEvents } from "@razzoozle/common/types/game/socket"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { useAckQueue } from "./useAckQueue"

type GameConfigPatch = Parameters<
  ClientToServerEvents[typeof EVENTS.MANAGER.SET_GAME_CONFIG]
>[0]

interface UseOptimisticConfigToggleOptions<K extends keyof GameConfigPatch> {
  /** Current value, restored when the save fails. */
  value: NonNullable<GameConfigPatch[K]>
  /** Local state setter for the persisted value (e.g. a `useState` setter). */
  setValue: (next: NonNullable<GameConfigPatch[K]>) => void
  /** Key this toggle patches in the `manager:setGameConfig` payload. */
  patchKey: K
  /** Success toast text for the value just committed. */
  toastMessage: (next: NonNullable<GameConfigPatch[K]>) => string
  /** Optional extra effect run with every value shown (e.g. a localStorage mirror). */
  sideEffect?: (next: NonNullable<GameConfigPatch[K]>) => void
}

/**
 * Optimistic toggle for `manager:setGameConfig`. The server confirms with a
 * `manager:config` echo that carries the new value. An error, a timeout or a
 * disconnect puts the previous value back.
 */
export const useOptimisticConfigToggle = <K extends keyof GameConfigPatch>({
  value,
  setValue,
  patchKey,
  toastMessage,
  sideEffect,
}: UseOptimisticConfigToggleOptions<K>) => {
  const { socket } = useSocket()
  const { t } = useTranslation()
  const { busy: saving, enqueue, resolve, reject } =
    useAckQueue<NonNullable<GameConfigPatch[K]>>()

  useEvent(EVENTS.MANAGER.CONFIG, (config) => {
    resolve((next) => config[patchKey as keyof ManagerConfig] === next)
  })
  useEvent(EVENTS.MANAGER.ERROR_MESSAGE, (message) => {
    reject(message)
  })

  const commit = (next: NonNullable<GameConfigPatch[K]>) => {
    if (saving) return

    const show = (shown: NonNullable<GameConfigPatch[K]>) => {
      setValue(shown)
      sideEffect?.(shown)
    }

    show(next)
    enqueue(
      [
        {
          key: next,
          send: () =>
            socket.emit(EVENTS.MANAGER.SET_GAME_CONFIG, {
              [patchKey]: next,
            } as GameConfigPatch),
        },
      ],
      ({ error }) => {
        if (error) {
          show(value)
          toast.error(t(error))
        } else {
          toast.success(toastMessage(next))
        }
      },
    )
  }

  return { saving, commit }
}
