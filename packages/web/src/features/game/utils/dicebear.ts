// DiceBear-backed avatar generation for the lobby. A small curated set of styles
// is exposed; each (style, seed) pair deterministically renders the same SVG, so
// a player can re-roll the seed until they like the result and the chosen
// data-URI is stored in Player.avatar (which already accepts any string).
//
import {
  avataaars,
  botttsNeutral,
  funEmoji,
  thumbs,
} from "@dicebear/collection/async"

export const AVATAR_STYLES = ["bottts", "thumbs", "fun", "people"] as const

export type AvatarStyle = (typeof AVATAR_STYLES)[number]

// The collection's async entry point lets the bundler retain only these loaders.
const loadStyle = {
  bottts: botttsNeutral,
  thumbs,
  fun: funEmoji,
  people: avataaars,
}

export async function generateAvatar(
  style: AvatarStyle,
  seed: string,
): Promise<string> {
  if (!Object.hasOwn(loadStyle, style)) throw new Error("Unknown avatar style")

  const [{ createAvatar }, collection] = await Promise.all([
    import("@dicebear/core"),
    loadStyle[style](),
  ])
  // Each collection style has its own incompatible Options generic; we only pass
  // the shared `seed` option, so widen to the createAvatar arg type via unknown.
  return createAvatar(
    collection as Parameters<typeof createAvatar>[0],
    { seed },
  ).toDataUri()
}
