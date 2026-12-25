import {
  avataaars,
  botttsNeutral,
  funEmoji,
  thumbs,
} from "@dicebear/collection/async"
import { createHash } from "node:crypto"
import { beforeEach, expect, it, vi } from "vitest"
import { generateAvatar } from "./dicebear"

vi.mock("@dicebear/collection/async", { spy: true })

// Hashes of the original data URIs with DiceBear 9.4.2.
const cases = [
  [
    "bottts",
    botttsNeutral,
    "ba7a00cc174d728e49bf8fdbefe96d47730d164a678a0b639a31bcfedf6569c2",
  ],
  [
    "thumbs",
    thumbs,
    "b93e51c249fbeddccb46383d67356bd9d2ace2790006b46231288f33fb33df4b",
  ],
  [
    "fun",
    funEmoji,
    "4e3e4b3bc6286b79d1e26277a249cf0b3ec53a791c5861e6132e793889272204",
  ],
  [
    "people",
    avataaars,
    "ce6d65836d1f3e03fb6f9f1a8330cf93ed6edc9a67a5f3c9f807d9be457fae4d",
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
