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
import type { Style } from "@dicebear/core"
import type { AvatarStyle } from "./avatarStyles"

// The collection's async entry point lets the bundler retain only these loaders.
const loadStyle = {
  bottts: botttsNeutral,
  thumbs,
  fun: funEmoji,
  people: avataaars,
}

type PartLists = {
  mouth?: string[]
  eyes?: string[]
  eyebrows?: string[]
  clothingGraphic?: string[]
}

// Narrow part lists so a stored `dicebear:<style>:<seed>` stays valid while the
// face drops the unfriendly variants. Order follows the plan; "all except"
// keeps the DiceBear 9.4.2 schema order with those names removed.
const friendlyParts: Record<AvatarStyle, PartLists> = {
  bottts: {
    mouth: [
      "diagram",
      "grill01",
      "grill02",
      "grill03",
      "smile01",
      "smile02",
      "square01",
    ],
    eyes: [
      "bulging",
      "eva",
      "frame1",
      "frame2",
      "happy",
      "hearts",
      "robocop",
      "round",
      "roundFrame01",
      "roundFrame02",
      "sensor",
      "shade01",
    ],
  },
  thumbs: {
    mouth: ["variant1", "variant2", "variant3", "variant4"],
  },
  fun: {
    mouth: [
      "lilSmile",
      "cute",
      "shy",
      "wideSmile",
      "smileTeeth",
      "smileLol",
      "tongueOut",
    ],
    eyes: [
      "cute",
      "plain",
      "wink",
      "wink2",
      "glasses",
      "closed",
      "closed2",
      "love",
      "stars",
      "shades",
    ],
  },
  people: {
    mouth: ["default", "smile", "tongue", "twinkle"],
    eyes: [
      "default",
      "happy",
      "hearts",
      "side",
      "squint",
      "surprised",
      "wink",
      "winkWacky",
    ],
    eyebrows: [
      "default",
      "defaultNatural",
      "flatNatural",
      "raisedExcited",
      "raisedExcitedNatural",
      "upDown",
      "upDownNatural",
    ],
    clothingGraphic: [
      "bat",
      "bear",
      "cumbia",
      "deer",
      "diamond",
      "hola",
      "pizza",
    ],
  },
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
  // Each collection style has its own Options generic. The part lists are the
  // same shape, so one widened style type carries them.
  return createAvatar(collection as Style<PartLists>, {
    seed,
    ...friendlyParts[style],
  }).toDataUri()
}
