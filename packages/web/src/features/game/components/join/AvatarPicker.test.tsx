// Tests for AvatarPicker (AG-03: uploadHint, status replacement, sticky answer-actions).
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
    const html = renderToStaticMarkup(<AvatarPicker onDone={vi.fn()} />)

    expect(html).toContain(deGame.avatar.uploadHint)
    expect(html).toMatch(/<p[^>]*role="status"[^>]*>/)
    expect(html).toContain("text-center")
  })

  it("wraps the done button in a sticky opaque answer-actions bar", () => {
    const html = renderToStaticMarkup(<AvatarPicker onDone={vi.fn()} />)

    const match = /<div[^>]*data-testid="answer-actions"[^>]*>/.exec(html)
    expect(match).toBeTruthy()
    expect(match![0]).toContain("sticky")
    expect(match![0]).toContain("bottom-0")
    expect(match![0]).toContain("bg-color-field-cream")
    expect(html).toContain(deGame.avatar.done)
  })

  it("omits answer-actions when onDone is not provided", () => {
    const html = renderToStaticMarkup(<AvatarPicker />)

    expect(html).not.toContain('data-testid="answer-actions"')
  })

  it("replaces uploadHint with the error status message when file exceeds AVATAR_MAX_BYTES", () => {
    mockToastError.mockClear()
    hookHarness.clear()
    hookHarness.active = true

    try {
      const render = () => {
        hookHarness.reset()
        return AvatarPicker({ onDone: vi.fn() })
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
})
