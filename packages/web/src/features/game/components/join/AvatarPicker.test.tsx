// Tests for AvatarPicker (AG-03: uploadHint, status replacement).
//
// NOTE: @testing-library/react is NOT a dependency and vitest runs in `node`
// (see packages/web/vitest.config.ts). Static markup is verified with
// `renderToStaticMarkup`, and the upload-error state transition drives the real
// AvatarPicker function through a minimal hook harness (no extra dependencies).

import { AVATAR_MAX_BYTES, AVATAR_MAX_CHARS, EVENTS } from "@razzoozle/common/constants"
import deGame from "@razzoozle/web/locales/de/game.json"
import type { ChangeEvent, ReactElement, ReactNode } from "react"
import { isValidElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

const hookHarness = vi.hoisted(() => ({
  active: false,
  cursor: 0,
  states: [] as unknown[],
  refs: [] as Array<{ current: unknown }>,
  reset() {
    this.cursor = 0
  },
  clear() {
    this.cursor = 0
    this.states = []
    this.refs = []
  },
}))

const mockSocketEmit = vi.hoisted(() => vi.fn())
const mockSetAvatar = vi.hoisted(() => vi.fn())
const mockPlayer = vi.hoisted(() => ({
  username: "Ada",
  avatar: "data:image/svg+xml;base64,AAA=" as string | undefined,
}))

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react")
  return {
    ...actual,
    useEffect: (...args: Parameters<typeof actual.useEffect>) => {
      if (!hookHarness.active) actual.useEffect(...args)
    },
    useState<T>(initial: T | (() => T)) {
      if (!hookHarness.active) {
        return actual.useState(initial)
      }
      const idx = hookHarness.cursor++
      if (!(idx in hookHarness.states)) {
        hookHarness.states[idx] =
          typeof initial === "function" ? (initial as () => T)() : initial
      }
      const setState = (next: T | ((prev: T) => T)) => {
        hookHarness.states[idx] =
          typeof next === "function"
            ? (next as (prev: T) => T)(hookHarness.states[idx] as T)
            : next
      }
      return [hookHarness.states[idx] as T, setState] as const
    },
    useRef<T>(initial: T) {
      if (!hookHarness.active) {
        return actual.useRef(initial)
      }
      const idx = hookHarness.cursor++
      if (!(idx in hookHarness.refs)) {
        hookHarness.refs[idx] = { current: initial }
      }
      return hookHarness.refs[idx] as { current: T }
    },
  }
})

const lookupDeGame = (key: string): string => {
  const path = key.replace(/^game:/, "").split(".")
  let current: unknown = deGame
  for (const segment of path) {
    if (current && typeof current === "object" && segment in current) {
      current = (current as Record<string, unknown>)[segment]
    } else {
      return key
    }
  }
  return typeof current === "string" ? current : key
}

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => lookupDeGame(key),
  }),
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({
    socket: { emit: mockSocketEmit },
  }),
}))

vi.mock("@razzoozle/web/features/theme/store", () => ({ useThemeStore: () => true }))

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: () => ({
    player: mockPlayer,
    setAvatar: mockSetAvatar,
  }),
}))

import AvatarPicker from "./AvatarPicker"

type ElementWithProps = ReactElement<Record<string, unknown>>

const findElement = (
  node: ReactNode,
  predicate: (el: ElementWithProps) => boolean,
): ElementWithProps | undefined => {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, predicate)
      if (found) return found
    }
    return undefined
  }
  if (!isValidElement(node)) {
    return undefined
  }
  const el = node as ElementWithProps
  if (predicate(el)) {
    return el
  }
  const children = el.props.children as ReactNode
  return findElement(children, predicate)
}

describe("AvatarPicker style of the shown avatar (G06)", () => {
  const photo = mockPlayer.avatar
  afterEach(() => {
    mockPlayer.avatar = photo
    hookHarness.active = false
    hookHarness.clear()
  })

  const pressedStyles = () =>
    [
      ...renderToStaticMarkup(<AvatarPicker />).matchAll(
        /aria-pressed="true"[^>]*>.*?<\/button>/gu,
      ),
    ].flatMap(([html]) =>
      Object.values(deGame.avatar.style).filter((label) =>
        html.includes(`>${label}<`),
      ),
    )

  it.each([
    ["the random avatar from joining", "dicebear:fun:x", [deGame.avatar.style.fun]],
    ["a photo", photo, []],
    ["initials", undefined, []],
    ["an unknown style", "dicebear:other:x", []],
  ])("marks the style of %s", (_name, avatar, pressed) => {
    mockPlayer.avatar = avatar
    expect(pressedStyles()).toEqual(pressed)
  })

  it("re-rolls within the shown style, also when it changes after opening", () => {
    mockSocketEmit.mockClear()
    hookHarness.clear()
    hookHarness.active = true
    for (const style of ["fun", "people"]) {
      mockPlayer.avatar = `dicebear:${style}:x`
      hookHarness.reset()
      const roll = findElement(
        AvatarPicker(),
        (el) => el.props.children === deGame.avatar.reroll,
      )?.props.onClick as () => void
      roll()
      expect(mockSocketEmit).toHaveBeenLastCalledWith(EVENTS.PLAYER.SET_AVATAR, {
        avatar: expect.stringMatching(new RegExp(`^dicebear:${style}:.+$`, "u")),
      })
    }
  })
})

describe("AvatarPicker (AG-03)", () => {
  it("stores and sends a short DiceBear reference when re-rolling", () => {
    mockSetAvatar.mockClear()
    mockSocketEmit.mockClear()
    hookHarness.clear()
    hookHarness.active = true

    try {
      const roll = findElement(
        AvatarPicker(),
        (el) => el.props.children === deGame.avatar.reroll,
      )?.props.onClick as (() => void) | undefined
      expect(roll).toBeDefined()
      roll!()

      expect(mockSetAvatar).toHaveBeenCalledWith(
        expect.stringMatching(/^dicebear:bottts:.+$/u),
      )
      expect(mockSocketEmit).toHaveBeenCalledWith(EVENTS.PLAYER.SET_AVATAR, {
        avatar: mockSetAvatar.mock.calls[0]?.[0],
      })
    } finally {
      hookHarness.active = false
      hookHarness.clear()
    }
  })

  it("shows uploadHint initially inside the reserved status line", () => {
    const html = renderToStaticMarkup(<AvatarPicker />)

    expect(html).toContain(deGame.avatar.uploadHint)
    expect(html).toMatch(/<p[^>]*role="status"[^>]*>/)
    expect(html).toContain("text-center")
  })

  it("keeps the visibility hint alongside an error for files over AVATAR_MAX_BYTES", () => {
    hookHarness.clear()
    hookHarness.active = true

    try {
      const render = () => {
        hookHarness.reset()
        return AvatarPicker()
      }

      const initialTree = render()
      const hint = findElement(
        initialTree,
        (el) => el.type === "p" && el.props.id === "avatar-upload-hint",
      )
      expect(hint?.props.children).toBe(deGame.avatar.uploadHint)

      const fileInput = findElement(
        initialTree,
        (el) => el.type === "input" && el.props.type === "file",
      )
      expect(fileInput).toBeTruthy()

      const onChange = fileInput!.props.onChange as (
        e: ChangeEvent<HTMLInputElement>,
      ) => void
      onChange({
        target: {
          files: [{ size: AVATAR_MAX_BYTES + 1 } as File],
          value: "too-big.png",
        },
      } as unknown as ChangeEvent<HTMLInputElement>)

      const updatedTree = render()
      const errorStatus = findElement(
        updatedTree,
        (el) => el.type === "p" && el.props.role === "alert",
      )
      expect(errorStatus?.props.children).toBe(deGame.avatar.tooLarge)
      expect(findElement(updatedTree, (el) => el.props.id === "avatar-upload-hint")?.props.children)
        .toBe(deGame.avatar.uploadHint)
    } finally {
      hookHarness.active = false
      hookHarness.clear()
    }
  })

  // Encoder results in the order of the calls; the first one that fits is sent.
  const tooLarge = "x".repeat(AVATAR_MAX_CHARS + 1)
  const small = "data:image/jpeg;base64,AAAA"

  it.each<[string, string[], string | undefined, boolean?]>([
    ["sends a small JPEG", [small], small],
    ["compresses a detailed photo further", [tooLarge, small], small],
    ["reports a photo that never fits", [tooLarge], undefined],
    ["keeps a newer avatar even after decoding", [small], undefined, true],
  ])("scales a chosen photo to 192 px and %s", async (_name, encoded, sent, superseded = false) => {
    mockSocketEmit.mockClear()
    hookHarness.clear()
    hookHarness.active = true

    const context = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() }
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => context,
      toDataURL: vi.fn((_type: string, _quality: number) => {
        const call = canvas.toDataURL.mock.calls.length - 1
        return encoded[Math.min(call, encoded.length - 1)]!
      }),
    }
    const revokeObjectURL = vi.fn()
    vi.stubGlobal("document", { createElement: () => canvas })
    vi.stubGlobal("URL", { createObjectURL: () => "blob:photo", revokeObjectURL })
    vi.stubGlobal(
      "Image",
      class {
        src = ""
        naturalWidth = 4000
        naturalHeight = 3000
        decode = () => Promise.resolve()
      },
    )

    try {
      const fileInput = findElement(
        AvatarPicker(),
        (el) => el.type === "input" && el.props.type === "file",
      )
      const onChange = fileInput!.props.onChange as (
        e: ChangeEvent<HTMLInputElement>,
      ) => Promise<void>
      const loading = onChange({
        target: { files: [{ size: 3_000_000 } as File], value: "photo.jpg" },
      } as unknown as ChangeEvent<HTMLInputElement>)
      if (superseded) {
        hookHarness.reset()
        const reroll = findElement(AvatarPicker(), (el) =>
          el.props.children === deGame.avatar.reroll && typeof el.props.onClick === "function",
        )!
        ;(reroll.props.onClick as () => void)()
        await loading
        expect(mockSocketEmit).toHaveBeenCalledExactlyOnceWith(EVENTS.PLAYER.SET_AVATAR, {
          avatar: expect.stringMatching(/^dicebear:/),
        })
        expect(revokeObjectURL).toHaveBeenCalledWith("blob:photo")
        return
      }
      await loading
      hookHarness.reset()
      const status = findElement(
        AvatarPicker(),
        (el) => el.type === "p" && el.props.role === (sent ? "status" : "alert"),
      )
      expect(status?.props.children).toBe(sent ? deGame.avatar.uploaded : deGame.avatar.uploadFailed)

      expect([canvas.width, canvas.height]).toEqual([192, 144])
      expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 192, 144)
      const qualities = canvas.toDataURL.mock.calls.map(([type, quality]) => {
        expect(type).toBe("image/jpeg")
        return quality
      })
      expect(qualities).toEqual([...new Set(qualities)].sort((a, b) => b - a))
      if (sent) {
        expect(mockSocketEmit).toHaveBeenCalledExactlyOnceWith("player:setAvatar", {
          avatar: sent,
        })
      } else {
        expect(mockSocketEmit).not.toHaveBeenCalled()
      }
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:photo")
    } finally {
      vi.unstubAllGlobals()
      hookHarness.active = false
      hookHarness.clear()
    }
  })
})
