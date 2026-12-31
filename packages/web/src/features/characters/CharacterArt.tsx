import { type ReactNode, type Ref, useState } from "react"

interface Props {
  src: string
  /** Width divided by height, stated next to the drawings that are not square. */
  ratio?: number
  className?: string
  loading?: "eager" | "lazy"
  ref?: Ref<HTMLImageElement>
  /** Takes the place of a drawing that cannot be loaded. */
  fallback?: ReactNode
}

/** A drawing of Raz and Zoo. Decoration only: the text next to it says what matters. */
export function CharacterArt({ src, ratio = 1, className, loading, ref, fallback }: Props) {
  const [failed, setFailed] = useState<string>()
  if (failed === src) return fallback

  return (
    <img
      src={src}
      alt=""
      decoding="async"
      loading={loading}
      className={className}
      style={{ aspectRatio: ratio }}
      ref={ref}
      onError={() => setFailed(src)}
    />
  )
}
