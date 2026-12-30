import {
  avataaars,
  botttsNeutral,
  funEmoji,
  thumbs,
} from "@dicebear/collection/async"
import { createAvatar } from "@dicebear/core"
import { createHash } from "node:crypto"
import { beforeEach, expect, it, vi } from "vitest"
import { AVATAR_STYLES } from "./avatarStyles"
import { generateAvatar } from "./dicebear"

vi.mock("@dicebear/collection/async", { spy: true })

vi.mock("@dicebear/core", async () => {
  const actual = await vi.importActual<typeof import("@dicebear/core")>(
    "@dicebear/core",
  )
  return {
    ...actual,
    createAvatar: vi.fn(actual.createAvatar),
  }
})

// Allowed parts from plan A5. Order is the plan's order; "all except" keeps
// the DiceBear 9.4.2 schema order with the named parts removed.
const allowedParts = {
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
} as const

// Hashes of the friendly data URIs for seed "x3:team-12" with DiceBear 9.4.2.
const cases = [
  [
    "bottts",
    botttsNeutral,
    "294e1461c4d3db9ab203c364f4f1c11389791acf44fc5d546550e8205e30a1b0",
  ],
  [
    "thumbs",
    thumbs,
    "ef532beebf3ed14957a1e21c4630f2eb2ff288cb93e5c5a7a3d2c5c74bae4b91",
  ],
  [
    "fun",
    funEmoji,
    "a010798ce28b3845f1a31e771aa0c13f37a6a0109718c2bbf4045f72cab64025",
  ],
  [
    "people",
    avataaars,
    "ba2dd08be15d3b98b6d3ec3588f1dfeb6f5641ea9f55356cdbb7d1472170235a",
  ],
] as const

beforeEach(() => vi.clearAllMocks())

it.each(cases)(
  "loads only %s and preserves its generated avatar",
  async (style, selected, digest) => {
    const uri = await generateAvatar(style, "x3:team-12")
    expect(createHash("sha256").update(uri).digest("hex")).toBe(digest)

    for (const [, load] of cases) {
      expect(load).toHaveBeenCalledTimes(load === selected ? 1 : 0)
    }
  },
)

it("200 Startwerte je Stil liefern nur erlaubte Teile", async () => {
  expect(AVATAR_STYLES).toEqual(Object.keys(allowedParts))

  for (const style of AVATAR_STYLES) {
    for (let start = 0; start < 200; start += 1) {
      const seed = String(start)
      await generateAvatar(style, seed)
      const passed = vi.mocked(createAvatar).mock.calls.at(-1)?.[1]
      expect(passed).toEqual({ seed, ...allowedParts[style] })
    }
  }

  const digests: Record<string, string> = {}
  for (const [style] of cases) {
    const uri = await generateAvatar(style, "x3:team-12")
    digests[style] = createHash("sha256").update(uri).digest("hex")
  }
  expect(digests).toEqual(
    Object.fromEntries(cases.map(([style, , digest]) => [style, digest])),
  )
})
