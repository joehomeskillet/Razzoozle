import {
  AVATAR_MAX_BYTES,
  AVATAR_MAX_CHARS,
  EVENTS,
} from "@razzoozle/common/constants"
import Avatar from "@razzoozle/web/components/Avatar"
import Button from "@razzoozle/web/components/Button"
import { costumes, parseFigureAvatar, randomFigureAvatar } from "@razzoozle/web/features/characters/avatarId"
import { resolveCharacters } from "@razzoozle/web/features/characters/useCharacters"
import { Board } from "@razzoozle/web/features/game/phone/Board"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { AVATAR_STYLES, type AvatarStyle } from "@razzoozle/web/features/game/utils/avatarStyles"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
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

function dealFigures(page: number, selected?: string) {
  const saved = parseFigureAvatar(selected)
  const figures = (["raz", "zoo"] as const).flatMap(figure =>
    costumes[figure].slice(page * 4, page * 4 + 4).map(costume => ({
      face: saved?.costume === costume ? selected! : randomFigureAvatar(figure, costume),
      label: `game:avatar.figures.${figure}.${costume}` as const,
    })),
  )
  return { page, figures }
}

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
const AvatarPicker = ({
  board = false,
  onDone,
}: {
  /** Phone board 44. The lobby keeps this component's original layout. */
  board?: boolean
  /** Closes the phone board. The lobby draws its own Fertig. */
  onDone?: () => void
} = {}) => {
  const { socket } = useSocket()
  const { player, setAvatar } = usePlayerStore()
  const username = player?.username ?? ""
  // Single source of truth — the stored avatar (auto-assigned on join, updated
  // by choose() / the lobby reconciler). No private copy to drift from it.
  const selected = player?.avatar
  const showFigures = useThemeStore(({ theme }) => resolveCharacters(theme, "lobby", "phone") !== "off")
  const preview = parseFigureAvatar(selected)
  const selectedPage = preview
    ? Math.floor(costumes[preview.figure].findIndex(key => key === preview.costume) / 4)
    : -1
  const [{ page, figures }, setDeal] = useState(() => dealFigures(Math.max(0, selectedPage), selected))
  // Reopening and a reconnect both show the page of the stored choice.
  useEffect(() => {
    if (board && selectedPage >= 0) {
      setDeal(current => current.figures.some(item => item.face === selected)
        ? current : dealFigures(selectedPage, selected))
    }
  }, [board, selected, selectedPage])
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

  if (board) {
    // Another deal changes the offers and picks nothing.
    const faces = showFigures
      ? figures.map(({ face, label }) => ({ face, label: t(label) }))
      : Array.from({ length: 8 }, (_, index) => ({
        face: `dicebear:${AVATAR_STYLES[index % AVATAR_STYLES.length]}:${seed}-${index}`,
        label: t("game:phone.avatar.face", { number: index + 1 }),
      }))
    const deal = () => {
      supersedeUpload()
      if (showFigures) {
        setDeal(dealFigures((page + 1) % (costumes.raz.length / 4), selected))
        return
      }
      rollCount.current += 1
      setSeed(makeSeed(username, rollCount.current))
    }

    return (
      <Board
        tone="scene"
        edge={50}
        landscape={false}
        above={
          <>
            <h1 className="phone-word">{t("game:avatar.title")}</h1>
            <div className="flex justify-center">
              {preview && <span className="sr-only">{t("game:avatar.previewSelected")} {t(`game:avatar.figures.${preview.figure}.${preview.costume}`)}</span>}
              {/* A low window keeps both rows of faces in view with a smaller preview. */}
              <Avatar src={selected} name={username} size={160} className="[@media(max-height:479px)]:size-16!" />
            </div>
          </>
        }
        below={
          <div
            role="group"
            aria-label={t("game:avatar.choose")}
            className="phone-bleed grid auto-rows-fr grid-cols-4 gap-0.5 bg-ink pt-0.5"
          >
            {faces.map(({ face, label }) => (
              <button
                key={face}
                type="button"
                data-face={face}
                aria-label={label}
                aria-pressed={selected === face}
                onClick={() => {
                  supersedeUpload()
                  choose(face)
                }}
                className={clsx(
                  "flex min-h-16 items-center justify-center bg-surface p-1",
                  selected === face && "inset-ring-4 inset-ring-primary",
                )}
              >
                <Avatar src={face} name={username} size={64} />
              </button>
            ))}
          </div>
        }
        bar={
          <>
            <button type="button" className="phone-button px-1 underline underline-offset-4" onClick={deal}>
              {t("game:phone.avatar.other")}
            </button>
            <button
              type="button"
              className="phone-button px-1 underline underline-offset-4 disabled:opacity-60"
              disabled={uploading}
              aria-describedby="phone-avatar-upload-hint"
              onClick={() => fileInputRef.current?.click()}
            >
              {t("game:phone.avatar.photo")}
            </button>
            {onDone && (
              // Closing the board now would drop the photo.
              <Button type="button" variant="stage" className="phone-button" disabled={uploading} onClick={onDone}>
                {t("game:avatar.done")}
              </Button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              tabIndex={-1}
              onChange={handleFile}
            />
            <p id="phone-avatar-upload-hint" className="sr-only">{t("game:avatar.uploadHint")}</p>
            <p
              role={status?.tone === "error" ? "alert" : "status"}
              className={clsx("basis-full empty:hidden", status?.tone === "error" && "text-status-offline-text")}
            >
              {uploading ? t("game:avatar.uploading") : status?.message}
            </p>
          </>
        }
      />
    )
  }

  return (
    <div className="flex w-full flex-col items-center gap-3 sm:gap-5">
      <p className="text-lg font-bold text-field-ink">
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
            "rounded-full ring-3 ring-primary ring-offset-2 ring-offset-surface transition",
            "focus-visible:outline-2 focus-visible:outline-offset-7 focus-visible:outline-brand-primary",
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
                  "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg border px-0.5 py-1.5 text-xs font-semibold transition-colors",
                  active
                    ? "button-primary border-primary bg-brand-primary text-primary-contrast-text"
                    : "border-hairline bg-surface-2 text-ink-muted hover:bg-surface-3",
                )}
              >
                {STYLE_ICONS[value]}
                <span className="max-w-full text-center wrap-anywhere hyphens-auto">
                  {t(`game:avatar.style.${value}`)}
                </span>
              </button>
            )
          })}
        </div>

        <Button
          variant="stage"
          onClick={reroll}
          className="w-full max-w-xs"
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
          className="min-h-11 rounded-lg underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-60"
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
