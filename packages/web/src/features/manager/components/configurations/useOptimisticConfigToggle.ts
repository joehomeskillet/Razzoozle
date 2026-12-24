import { EVENTS } from "@razzoozle/common/constants"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import type { ClientToServerEvents } from "@razzoozle/common/types/game/socket"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useCallback, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import {
  settleConfigToggle,
  type TogglePending,
} from "./configToggleAck"

const CONFIG_ACK_MS = 8000

type GameConfigPatch = Parameters<
  ClientToServerEvents[typeof EVENTS.MANAGER.SET_GAME_CONFIG]
>[0]

interface UseOptimisticConfigToggleOptions<K extends keyof GameConfigPatch> {
  /** Current persisted value, used to roll back a failed save. */
  value: NonNullable<GameConfigPatch[K]>
  /** Local state setter for the persisted value (e.g. a `useState` setter). */
  setValue: (next: NonNullable<GameConfigPatch[K]>) => void
  /** Key this toggle patches in the `manager:setGameConfig` payload. */
  patchKey: K
  /** Success toast text for the value just committed. */
  toastMessage: (next: NonNullable<GameConfigPatch[K]>) => string
  /** Optional extra effect run before the socket emit (e.g. a localStorage mirror). */
  sideEffect?: (next: NonNullable<GameConfigPatch[K]>) => void
}

/**
 * Optimistic toggle for `manager:setGameConfig`. The success toast waits for
 * the `manager:config` echo. `manager:errorMessage` or a timeout rolls the
 * value back. The server has no per-field ack.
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
  const [saving, setSaving] = useState(false)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRef = useRef<TogglePending<NonNullable<GameConfigPatch[K]>> | null>(
    null,
  )
  const valueRef = useRef(value)
  const patchKeyRef = useRef(patchKey)
  const toastMessageRef = useRef(toastMessage)
  const sideEffectRef = useRef(sideEffect)
  const tRef = useRef(t)

  if (!pendingRef.current) {
    valueRef.current = value
  }
  patchKeyRef.current = patchKey
  toastMessageRef.current = toastMessage
  sideEffectRef.current = sideEffect
  tRef.current = t

  const clearTimer = () => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }
  }

  const revert = useCallback((message: string) => {
    const pending = pendingRef.current
    if (!pending) return
    pendingRef.current = null
    clearTimer()
    setSaving(false)
    valueRef.current = pending.previous
    setValue(pending.previous)
    sideEffectRef.current?.(pending.previous)
    toast.error(tRef.current(message))
  }, [setValue])

  const armTimer = useCallback(() => {
    clearTimer()
    timeoutRef.current = setTimeout(() => {
      revert("errors:manager.saveFailed")
    }, CONFIG_ACK_MS)
  }, [revert])

  useEffect(() => {
    return () => {
      clearTimer()
    }
  }, [])

  useEvent(
    EVENTS.MANAGER.CONFIG,
    useCallback(
      (data: ManagerConfig) => {
        const pending = pendingRef.current
        const key = patchKeyRef.current as keyof ManagerConfig
        const settlement = settleConfigToggle(pending, {
          type: "config",
          value: data[key],
        })
        if (settlement !== "saved" || !pending) return
        pendingRef.current = null
        clearTimer()
        setSaving(false)
        toast.success(toastMessageRef.current(pending.next))
      },
      [],
    ),
  )

  useEvent(
    EVENTS.MANAGER.ERROR_MESSAGE,
    useCallback(
      (message: string) => {
        if (!pendingRef.current) return
        revert(message)
      },
      [revert],
    ),
  )

  const commit = (next: NonNullable<GameConfigPatch[K]>) => {
    // A second click before the echo must roll back to the last confirmed value,
    // not to the optimistic one already sitting in `value`.
    const previous = pendingRef.current?.previous ?? valueRef.current
    pendingRef.current = { next, previous }
    setValue(next)
    setSaving(true)
    sideEffect?.(next)

    socket.emit(EVENTS.MANAGER.SET_GAME_CONFIG, {
      [patchKey]: next,
    } as GameConfigPatch)

    armTimer()
  }

  return { saving, commit }
}
