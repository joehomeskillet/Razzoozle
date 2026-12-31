import { CharacterArt } from "@razzoozle/web/features/characters/CharacterArt"
import type { AvatarStyle } from "@razzoozle/web/features/game/utils/avatarStyles"
import clsx from "clsx"
import { useEffect, useState } from "react"
import { twMerge } from "@razzoozle/web/utils/twMerge"

interface Props {
  src?: string
  name: string
  size?: number
  className?: string
}

// Deterministic fallback palette so a given name always renders the same colour
// across roster / leaderboard / podium (no flicker between mounts).
const PALETTE = [
  "bg-label-red-bg",
  "bg-label-yellow-bg",
  "bg-label-green-bg",
  "bg-label-blue-bg",
  "bg-label-purple-bg",
  "bg-label-pink-bg",
] as const

const DICEBEAR_PREFIX = "dicebear:"

const hashName = (value: string): number => {
  let hash = 0

  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0
  }

  return Math.abs(hash)
}

const getInitials = (value: string): string => {
  const words = value.trim().split(/[\s\-_]+/u).filter(Boolean)

  if (words.length === 0) {
    return "?"
  }

  if (words.length === 1) {
    return Array.from(words[0]).slice(0, 2).join("").toUpperCase()
  }

  const last = words.at(-1)!
  if (/^\d{1,2}$/u.test(last)) {
    return last
  }

  return (
    (Array.from(words[0])[0] ?? "") + (Array.from(last)[0] ?? "")
  ).toUpperCase()
}

// Round avatar: shows the chosen image (generic-set URL or uploaded data-URL)
// and falls back to deterministic-coloured initials when there is no src or the
// image fails to load. Pure presentation — no socket/store coupling.
const Avatar = ({ src, name, size = 40, className }: Props) => {
  const [errored, setErrored] = useState(false)
  const [resolved, setResolved] = useState<{ id: string; url: string; figure: boolean }>()
  const isIdentity = typeof src === "string" && src.startsWith(DICEBEAR_PREFIX)

  useEffect(() => {
    setErrored(false)
    setResolved(undefined)

    if (!isIdentity) {
      return
    }

    let active = true
    const [, style, ...seedParts] = src.split(":")
    const seed = seedParts.join(":")

    // The class list also uses Avatar on the PIN route. Only a figure needs the registry.
    const figure = style === "raz" || style === "zoo"
    const image = figure
      ? import("@razzoozle/web/features/characters/figureAvatar")
          .then(({ figureAvatarUrl }) => figureAvatarUrl(src))
      : import("@razzoozle/web/features/game/utils/dicebear")
          .then(({ generateAvatar }) => generateAvatar(style as AvatarStyle, seed))

    image
      .then((url) => {
        if (active && url) {
          setResolved({ id: src, url, figure })
        }
      })
      .catch(() => {
        if (active) {
          setErrored(true)
        }
      })

    return () => {
      active = false
    }
  }, [src, isIdentity])

  const current = resolved?.id === src ? resolved : undefined
  const imageSrc = isIdentity ? current?.url : src
  const showImage = imageSrc && !errored

  return (
    <div
      data-avatar=""
      // In rem, so that it grows with the type on a 4K beamer. `size` is in px at
      // the usual root size.
      style={{ width: `${size / 16}rem`, height: `${size / 16}rem`, fontSize: `${size / 40}rem` }}
      className={twMerge(
        clsx(
          "flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold text-answer-text select-none",
          showImage && !current?.figure ? "bg-surface-3" : PALETTE[hashName(name) % PALETTE.length],
          className,
        ),
      )}
    >
      {current?.figure ? (
        <CharacterArt src={current.url} className="size-full bg-surface" fallback={getInitials(name)} />
      ) : showImage ? (
        <img
          src={imageSrc}
          alt={name}
          className="h-full w-full object-cover"
          onError={() => setErrored(true)}
        />
      ) : (
        getInitials(name)
      )}
    </div>
  )
}

export default Avatar
