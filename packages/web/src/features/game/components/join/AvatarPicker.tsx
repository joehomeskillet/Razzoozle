import {
  AVATAR_MAX_BYTES,
  AVATAR_MAX_CHARS,
  EVENTS,
} from "@razzoozle/common/constants"
import Avatar from "@razzoozle/web/components/Avatar"
import Button from "@razzoozle/web/components/Button"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { AVATAR_STYLES } from "@razzoozle/web/features/game/utils/dicebear"
import type { AvatarStyle } from "@razzoozle/web/features/game/utils/dicebear"
import clsx from "clsx"
import { Bot, Smile, ThumbsUp, UserRound } from "lucide-react"
import type { ReactNode } from "react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

// Compact style-bar icons (visual emphasis; labels stay in i18n for a11y).
const STYLE_ICONS: Record<AvatarStyle, ReactNode> = {
  bottts: <Bot className="size-5" aria-hidden="true" />,
  thumbs: <ThumbsUp className="size-5" aria-hidden="true" />,
  fun: <Smile className="size-5" aria-hidden="true" />,
  people: <UserRound className="size-5" aria-hidden="true" />,
}

// Preview must read clearly above the compact style bar (design: ≥128px).
const PREVIEW_SIZE = 144

const PHOTO_SIZE = 192
// A detailed photo can exceed AVATAR_MAX_CHARS at the first quality.
const PHOTO_QUALITIES = [0.85, 0.7, 0.5, 0.3]

// Scale to fit PHOTO_SIZE. JPEG because Safari cannot encode WebP; it has no
// transparency, hence the white ground.
const shrinkPhoto = async (file: File): Promise<string> => {
  const url = URL.createObjectURL(file)

  try {
    const image = new Image()
    image.src = url
    await image.decode()

    // An SVG file can come without a size of its own.
    const width = image.naturalWidth || PHOTO_SIZE
    const height = image.naturalHeight || PHOTO_SIZE
    const scale = Math.min(1, PHOTO_SIZE / Math.max(width, height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext("2d")!
    context.fillStyle = "white"
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)

    for (const quality of PHOTO_QUALITIES) {
      const uri = canvas.toDataURL("image/jpeg", quality)

      if (uri.length <= AVATAR_MAX_CHARS) {
        return uri
      }
    }

    throw new Error("Photo exceeds AVATAR_MAX_CHARS at every quality")
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Fresh seed for a DiceBear re-roll. Prefers a UUID; falls back to a
// username/time/counter combo where crypto.randomUUID is unavailable.
const makeSeed = (username: string, counter: number): string => {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID()
  }

  return `${username}-${Date.now()}-${counter}`
}

// Lobby avatar picker: generate a DiceBear avatar (pick a style + re-roll a
// seed) or upload an image (scaled down to a small JPEG data-URL). The selection
// is persisted to the player store and broadcast to the server via
// PLAYER.SET_AVATAR so the host roster / leaderboard / podium can render it.
//
// The big preview reads the avatar DIRECTLY from the player store (`selected =
// player?.avatar`) rather than keeping a private copy. The store is the single
// client-side source of truth: choose() writes it synchronously, and Wait.tsx's
// UPDATE_LEADERBOARD reconciler re-syncs it to the server's authoritative roster
// value when they drift. Deriving the preview from the store (instead of a local
// useState seeded once at mount) means the preview self-heals with that
// reconciliation, so preview === store === lobby roster at all times.
const AvatarPicker = () => {
  const { socket } = useSocket()
  const { player, setAvatar } = usePlayerStore()
  const username = player?.username ?? ""
  // Single source of truth — the stored avatar (auto-assigned on join, updated
  // by choose() / the lobby reconciler). No private copy to drift from it.
  const selected = player?.avatar
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  // The shown avatar names its style. Initials and photos have none: nothing is
  // marked then, and a re-roll uses the last chosen style.
  const shownStyle = AVATAR_STYLES.find((value) =>
    selected?.startsWith(`dicebear:${value}:`),
  )
  const [lastStyle, setLastStyle] = useState<AvatarStyle>(
    shownStyle ?? AVATAR_STYLES[0]!,
  )
  const [seed, setSeed] = useState<string>(() => makeSeed(username, 0))
  // Upload outcomes stay beside the control and are announced by its live region.
  const [status, setStatus] = useState<
    { tone: "error" | "success"; message: string } | undefined
  >(undefined)
  const rollCount = useRef(0)
  const uploadSequence = useRef(0)
  const { t } = useTranslation()

  useEffect(() => () => { uploadSequence.current += 1 }, [])

  // Apply an avatar: persist it (the store is the single source of truth — the
  // preview reads straight from it) and broadcast to the server so the lobby
  // updates live. This deliberately does NOT close the picker — the player keeps
  // tweaking (style / re-roll / upload) until they explicitly tap "Fertig"
  // (the action row in Wait.tsx).
  const choose = (value: string) => {
    setAvatar(value)
    // Typed socket maps SET_AVATAR payload to `unknown`; server validates.
    socket.emit(EVENTS.PLAYER.SET_AVATAR, { avatar: value })
  }

  const reroll = () => {
    supersedeUpload()
    rollCount.current += 1
    const nextSeed = makeSeed(username, rollCount.current)
    setSeed(nextSeed)
    choose(`dicebear:${shownStyle ?? lastStyle}:${nextSeed}`)
  }

  const handleStyleChange = (nextStyle: AvatarStyle) => {
    supersedeUpload()
    setLastStyle(nextStyle)
    choose(`dicebear:${nextStyle}:${seed}`)
  }

  const supersedeUpload = () => {
    uploadSequence.current += 1
    setUploading(false)
    setStatus(undefined)
  }

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // Reset the input so picking the same file again re-fires onChange.
    event.target.value = ""

    if (!file) {
      return
    }

    supersedeUpload()
    const sequence = uploadSequence.current
    if (file.size > AVATAR_MAX_BYTES) {
      const message = t("game:avatar.tooLarge")
      setStatus({ tone: "error", message })

      return
    }

    setUploading(true)

    try {
      const photo = await shrinkPhoto(file)
      if (uploadSequence.current !== sequence) return
      choose(photo)
      const message = t("game:avatar.uploaded")
      setStatus({ tone: "success", message })
    } catch {
      if (uploadSequence.current === sequence) {
        setStatus({ tone: "error", message: t("game:avatar.uploadFailed") })
      }
    } finally {
      if (uploadSequence.current === sequence) setUploading(false)
    }
  }

  return (
    <div className="flex w-full flex-col items-center gap-3 sm:gap-5">
      <p className="text-lg font-bold text-[var(--ink)]">
        {t("game:avatar.title")}
      </p>

      {/* Large preview → compact style segment → central re-roll. The card around
          the whole choice is in Wait.tsx. */}
      <div className="flex w-full flex-col items-center gap-3 sm:gap-4">
        <button
          type="button"
          aria-label={t("game:avatar.previewSelected")}
          aria-pressed={true}
          disabled={!selected}
          onClick={() => selected && choose(selected)}
          className={clsx(
            // A shadow, because Safari before 16.4 draws outlines without round corners.
            "rounded-full ring-3 ring-[var(--color-primary)] ring-offset-2 ring-offset-[var(--surface)] transition",
            "focus-visible:outline-2 focus-visible:outline-offset-7 focus-visible:outline-[var(--color-primary)]",
          )}
        >
          <Avatar src={selected} name={username} size={PREVIEW_SIZE} />
        </button>

        <div
          role="group"
          aria-label={t("game:avatar.styleLabel")}
          className="grid w-full grid-cols-4 gap-1.5"
        >
          {AVATAR_STYLES.map((value) => {
            const active = shownStyle === value

            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => handleStyleChange(value)}
                className={clsx(
                  "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1.5 text-[0.65rem] font-semibold leading-tight transition-colors",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
                  active
                    ? "button-primary border-primary bg-brand-primary text-primary-contrast-text"
                    : "border-[var(--border-hairline)] bg-[var(--surface-2)] text-[var(--ink-muted)] hover:bg-[var(--surface-3)]",
                )}
              >
                {STYLE_ICONS[value]}
                <span className="max-w-full truncate px-0.5">
                  {t(`game:avatar.style.${value}`)}
                </span>
              </button>
            )
          })}
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={reroll}
          className="h-auto min-h-11 w-full max-w-xs"
        >
          {t("game:avatar.reroll")}
        </Button>
      </div>

      {/* Native file input: hidden, browser-owned, no color flash; trigger is tertiary */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        onChange={handleFile}
      />

      <div className="flex flex-col items-center gap-1 text-center text-sm font-semibold text-ink-medium">
        <p id="avatar-upload-hint">{t("game:avatar.uploadHint")}</p>
        <button
          type="button"
          disabled={uploading}
          aria-describedby="avatar-upload-hint"
          onClick={() => fileInputRef.current?.click()}
          className="min-h-11 underline-offset-2 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          {uploading ? t("game:avatar.uploading") : t("game:avatar.upload")}
        </button>
        {/* The role drives politeness, so no explicit aria-live is needed. */}
        <p
          role={status?.tone === "error" ? "alert" : "status"}
          className={clsx("empty:hidden", status?.tone === "error" && "text-status-offline-text")}
        >
          {status?.message}
        </p>
      </div>
    </div>
  )
}

export default AvatarPicker
