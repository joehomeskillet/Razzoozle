import type { AvatarStyle } from "@razzoozle/web/features/game/utils/avatarStyles"
import clsx from "clsx"
import { useEffect, useMemo, useState } from "react"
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
  const [resolvedSrc, setResolvedSrc] = useState<string | undefined>(undefined)
  const isIdentity = useMemo(
    () => typeof src === "string" && src.startsWith(DICEBEAR_PREFIX),
    [src],
  )

  useEffect(() => {
    setErrored(false)
  }, [src])

  useEffect(() => {
    setResolvedSrc(undefined)

    if (!isIdentity || typeof src !== "string") {
      return
    }

    let active = true
    const [, style, ...seedParts] = src.split(":")
    const seed = seedParts.join(":")

    import("@razzoozle/web/features/game/utils/dicebear")
      .then(({ generateAvatar }) => generateAvatar(style as AvatarStyle, seed))
      .then((uri) => {
        if (active) {
          setResolvedSrc(uri)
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

  const imageSrc = isIdentity ? resolvedSrc : src
  const showImage = Boolean(imageSrc) && !errored

  return (
    <div
      // In rem, so that it grows with the type on a 4K beamer. `size` is in px at
      // the usual root size.
      style={{ width: `${size / 16}rem`, height: `${size / 16}rem`, fontSize: `${size / 40}rem` }}
      className={twMerge(
        clsx(
          "flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold text-answer-text select-none",
          showImage ? "bg-surface-3" : PALETTE[hashName(name) % PALETTE.length],
          className,
        ),
      )}
    >
      {showImage ? (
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
