// Tests for AvatarPicker (AG-03: uploadHint, status replacement).
//
// NOTE: @testing-library/react is NOT a dependency and vitest runs in `node`
// (see packages/web/vitest.config.ts). Static markup is verified with
// `renderToStaticMarkup`, and the upload-error state transition drives the real
// AvatarPicker function through a minimal hook harness (no extra dependencies).

import { AVATAR_MAX_BYTES } from "@razzoozle/common/constants"
import deGame from "@razzoozle/web/locales/de/game.json"
import type { ChangeEvent, ReactElement, ReactNode } from "react"
import { isValidElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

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

const mockToastError = vi.hoisted(() => vi.fn())
const mockToastSuccess = vi.hoisted(() => vi.fn())
const mockSocketEmit = vi.hoisted(() => vi.fn())
const mockSetAvatar = vi.hoisted(() => vi.fn())

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react")
  return {
    ...actual,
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

vi.mock("react-hot-toast", () => ({
  default: {
    error: mockToastError,
    success: mockToastSuccess,
  },
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({
    socket: { emit: mockSocketEmit },
  }),
}))

vi.mock("@razzoozle/web/features/game/stores/player", () => ({
  usePlayerStore: () => ({
    player: { username: "Ada", avatar: "data:image/svg+xml;base64,AAA=" },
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

describe("AvatarPicker (AG-03)", () => {
  it("shows uploadHint initially inside the reserved status line", () => {
    const html = renderToStaticMarkup(<AvatarPicker />)

    expect(html).toContain(deGame.avatar.uploadHint)
    expect(html).toMatch(/<p[^>]*role="status"[^>]*>/)
    expect(html).toContain("text-center")
  })

  it("replaces uploadHint with the error status message when file exceeds AVATAR_MAX_BYTES", () => {
    mockToastError.mockClear()
    hookHarness.clear()
    hookHarness.active = true

    try {
      const render = () => {
        hookHarness.reset()
        return AvatarPicker()
      }

      const initialTree = render()
      const initialStatus = findElement(
        initialTree,
        (el) => el.type === "p" && el.props.role === "status",
      )
      expect(initialStatus?.props.children).toBe(deGame.avatar.uploadHint)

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

      expect(mockToastError).toHaveBeenCalledWith(deGame.avatar.tooLarge)

      const updatedTree = render()
      const errorStatus = findElement(
        updatedTree,
        (el) => el.type === "p" && el.props.role === "alert",
      )
      expect(errorStatus?.props.children).toBe(deGame.avatar.tooLarge)
      expect(errorStatus?.props.children).not.toBe(deGame.avatar.uploadHint)
    } finally {
      hookHarness.active = false
      hookHarness.clear()
    }
  })

  it("scales a chosen photo to 192 px and sends it as a small JPEG", async () => {
    mockSocketEmit.mockClear()
    mockToastSuccess.mockClear()
    hookHarness.clear()
    hookHarness.active = true

    const small = "data:image/jpeg;base64,AAAA"
    const context = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() }
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => context,
      toDataURL: vi.fn(() => small),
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
      ) => void
      onChange({
        target: { files: [{ size: 3_000_000 } as File], value: "photo.jpg" },
      } as unknown as ChangeEvent<HTMLInputElement>)
      await vi.waitFor(() => expect(mockToastSuccess).toHaveBeenCalled())

      expect([canvas.width, canvas.height]).toEqual([192, 144])
      expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 192, 144)
      expect(canvas.toDataURL).toHaveBeenCalledWith("image/jpeg", expect.any(Number))
      expect(mockSocketEmit).toHaveBeenCalledExactlyOnceWith("player:setAvatar", {
        avatar: small,
      })
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:photo")
    } finally {
      vi.unstubAllGlobals()
      hookHarness.active = false
      hookHarness.clear()
    }
  })
})
