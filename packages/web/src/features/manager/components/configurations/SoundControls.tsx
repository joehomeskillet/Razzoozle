import {
  EVENTS,
  SOUND_DEFAULTS,
  SOUND_SLOTS,
  type SoundSlot,
} from "@razzoozle/common/constants"
import type { Theme } from "@razzoozle/common/types/theme"
import Button from "@razzoozle/web/components/Button"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { SectionCard } from "@razzoozle/web/features/manager/components/console"
import { LoaderCircle, Music, Play, RotateCcw, Upload } from "lucide-react"
import { useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { sendFile, UPLOAD_TIMEOUT_MS, useAckQueue } from "./useAckQueue"

// Match the server's audio hard cap (saveSoundFile caps audio at 4 MB) so we
// reject oversized files client-side before pushing megabytes over the socket.
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024

// Accept the three audio container types the player code plays back.
const ACCEPT_AUDIO = "audio/mpeg,audio/wav,audio/ogg"

export interface SoundControlsProps {
  /** The live theme draft; `draft.sounds[slot]` is the per-slot override. */
  draft: Theme
  /** Immutably set a single slot's override (assetRef or null to reset). */
  onSlotChange: (_slot: SoundSlot, _value: string | null) => void
}

/**
 * Per-slot sound upload/test/reset list for the Design tab. Each of the 16
 * SOUND_SLOTS renders a row with: a human label, a default/custom state badge,
 * an upload control (File → dataURL → MANAGER.UPLOAD_SOUND), a test-play button
 * (plays the resolved url) and a reset button (clears the override → default).
 *
 * Bound to `draft.sounds` via the parent's draft-update path, so saving rides
 * the unchanged MANAGER.SET_THEME flow — no new save event. The server's
 * MANAGER.SOUND_UPLOADED ack updates the draft with the served assetRef (mirror
 * of how the background upload result feeds back into the draft).
 */
const SoundControls = ({ draft, onSlotChange }: SoundControlsProps) => {
  const { socket } = useSocket()
  const { t } = useTranslation()
  // Shared with the theme save: THEME_ERROR does not say which one it refuses.
  const { enqueue } = useAckQueue(EVENTS.MANAGER.THEME_ERROR)
  // The single slot whose upload is currently in flight (one at a time).
  const [pendingSlot, setPendingSlot] = useState<SoundSlot | null>(null)
  // Slot-scoped upload error, surfaced inline next to the slot's controls.
  const [slotErrors, setSlotErrors] = useState<
    Partial<Record<SoundSlot, string>>
  >({})
  // A single shared <audio> so a new test-play stops the previous one.
  const audioRef = useRef<HTMLAudioElement | null>(null)
  // Map of slot to file input ref for triggering upload dialogs
  const fileInputRefs = useRef<Partial<Record<SoundSlot, HTMLInputElement | null>>>({})

  const setSlotError = (slot: SoundSlot, message: string | null) =>
    setSlotErrors((prev) => {
      if (message) {
        return { ...prev, [slot]: message }
      }

      // Drop the slot's error without a dynamic `delete`.
      return Object.fromEntries(
        Object.entries(prev).filter(([key]) => key !== slot),
      ) as Partial<Record<SoundSlot, string>>
    })

  // File → dataURL → MANAGER.UPLOAD_SOUND { slot, dataUrl } (mirror of the
  // background handleUpload). A defensive size guard precedes the read.
  const handleUpload =
    (slot: SoundSlot) => (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      // Allow re-selecting the same file after an error.
      e.target.value = ""

      if (!file) {
        return
      }

      if (file.size > MAX_UPLOAD_BYTES) {
        setSlotError(slot, t("errors:theme.audioTooLarge"))

        return
      }

      setSlotError(slot, null)
      setPendingSlot(slot)

      let assetRef: string | null = null
      enqueue(
        [
          {
            send: sendFile(file, "errors:theme.audioUploadFailed", (dataUrl) =>
              socket.emit(EVENTS.MANAGER.UPLOAD_SOUND, { slot, dataUrl }),
            ),
            replies: {
              [EVENTS.MANAGER.SOUND_UPLOADED]: (uploaded) => {
                if (uploaded.slot !== slot) return false
                assetRef = uploaded.assetRef
                return true
              },
            },
            timeoutMs: UPLOAD_TIMEOUT_MS,
          },
        ],
        ({ error }) => {
          setPendingSlot((current) => (current === slot ? null : current))
          setSlotError(slot, error && t(error))
          if (error) return
          // The served file replaces the slot's override in the draft.
          onSlotChange(slot, assetRef)
          toast.success(t("manager:theme.sounds.toast.uploaded"))
        },
      )
    }

  // Test-play the resolved url (override or bundled default). Reuses one Audio
  // element so a second click stops the first.
  const handleTest = (slot: SoundSlot) => () => {
    const url = draft.sounds[slot] ?? SOUND_DEFAULTS[slot]

    if (audioRef.current) {
      audioRef.current.pause()
    }

    const audio = new Audio(url)
    audioRef.current = audio
    void audio.play().catch(() => {
      if (audioRef.current === audio) {
        setSlotError(slot, t("errors:theme.audioPlaybackFailed"))
      }
    })
  }

  return (
    <SectionCard
      icon={<Music className="size-5" />}
      title={t("manager:theme.sounds.title")}
      description={t("manager:theme.sounds.description")}
    >
      <ul className="flex flex-col gap-2">
        {SOUND_SLOTS.map((slot) => {
          const override = draft.sounds[slot]
          const uploading = pendingSlot === slot
          const error = slotErrors[slot]

          return (
            <li
              key={slot}
              className="flex flex-col gap-2 rounded-[var(--radius-theme)] bg-[var(--surface-2)] p-3 outline-1 -outline-offset-1 outline-[var(--border-hairline)] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[var(--ink-muted)]">
                  {t(`manager:theme.sounds.slots.${slot}`)}
                </p>
                <p className="text-xs font-medium text-[var(--ink-subtle)]">
                  {override
                    ? t("manager:theme.sounds.custom")
                    : t("manager:theme.sounds.default")}
                </p>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-11 sm:min-h-0"
                  type="button"
                  onClick={handleTest(slot)}
                  aria-label={t("manager:theme.sounds.test")}
                  title={t("manager:theme.sounds.test")}
                >
                  <Play className="size-4" aria-hidden />
                  {t("manager:theme.sounds.test")}
                </Button>

                <Button
                  variant="primary"
                  size="md"
                  type="button"
                  onClick={() => fileInputRefs.current[slot]?.click()}
                  disabled={uploading}
                >
                  {uploading ? (
                    <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
                  ) : (
                    <Upload className="size-4" aria-hidden />
                  )}
                  {t("manager:theme.sounds.upload")}
                </Button>

                <input
                  ref={(el) => {
                    if (el) fileInputRefs.current[slot] = el
                  }}
                  type="file"
                  accept={ACCEPT_AUDIO}
                  className="sr-only"
                  disabled={uploading}
                  aria-label={`${t("manager:theme.sounds.upload")} — ${t(
                    `manager:theme.sounds.slots.${slot}`,
                  )}`}
                  onChange={handleUpload(slot)}
                />

                {override && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-h-11 sm:min-h-0"
                    type="button"
                    onClick={() => onSlotChange(slot, null)}
                    aria-label={t("manager:theme.sounds.reset")}
                    title={t("manager:theme.sounds.reset")}
                  >
                    <RotateCcw className="size-4" aria-hidden />
                    {t("manager:theme.sounds.reset")}
                  </Button>
                )}
              </div>

              {error && (
                <p
                  className="w-full text-sm font-semibold text-[var(--state-wrong)]"
                  role="alert"
                >
                  {error}
                </p>
              )}
            </li>
          )
        })}
      </ul>
    </SectionCard>
  )
}

export default SoundControls
