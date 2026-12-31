import { CharacterArt } from "@razzoozle/web/features/characters/CharacterArt"
import { worldArt, worldRatio } from "@razzoozle/web/features/characters/art/world"

export interface CoverImageProps {
  /** Resolved image URL, including locally imported cover drawings. */
  src?: string
  /** World to show when the URL is absent or the image fails. */
  motif?: keyof typeof worldArt
}

/** Decorative only. Supply meaningful descriptions separately. */
export function CoverImage({ src, motif }: CoverImageProps) {
  const image = { ratio: worldRatio, loading: "lazy", className: "w-full object-cover" } as const
  const fallback = motif && <CharacterArt src={worldArt[motif]} {...image} />
  return (
    <span className="block aspect-video w-full overflow-hidden rounded-sm bg-surface-3">
      {src ? <CharacterArt src={src} {...image} fallback={fallback} /> : fallback}
    </span>
  )
}
