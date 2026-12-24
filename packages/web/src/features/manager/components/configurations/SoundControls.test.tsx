import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { EVENTS, SOUND_SLOTS } from "@razzoozle/common/constants"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import Button from "@razzoozle/web/components/Button"
import {
  Children,
  isValidElement,
  type ChangeEvent,
  type ComponentProps,
  type ElementType,
  type MouseEvent,
  type ReactNode,
} from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import SoundControls from "./SoundControls"

interface RenderState {
  values: unknown[]
  index: number
}

const i18n = vi.hoisted(() => {
  const dictionaries: { manager: unknown; errors: unknown } = {
    manager: {},
    errors: {},
  }

  const lookup = (root: unknown, path: string): string => {
    let current = root
    for (const part of path.split(".")) {
      if (typeof current !== "object" || current === null || !(part in current)) {
        return ""
      }
      current = (current as Record<string, unknown>)[part]
    }
    return typeof current === "string" ? current : ""
  }

  const translate = (key: string): string => {
    const colon = key.indexOf(":")
    const namespace = colon === -1 ? "manager" : key.slice(0, colon)
    const path = colon === -1 ? key : key.slice(colon + 1)
    const root = namespace === "errors" ? dictionaries.errors : dictionaries.manager
    return lookup(root, path) || key
  }

  return { dictionaries, translate }
})

const mocks = vi.hoisted(() => ({
  state: undefined as RenderState | undefined,
  handlers: new Map<string, (message: string) => void>(),
}))

function loadLocale(file: string): unknown {
  return JSON.parse(
    readFileSync(
      fileURLToPath(new URL(`../../../../locales/de/${file}`, import.meta.url)),
      "utf8",
    ),
  )
}

i18n.dictionaries.manager = loadLocale("manager.json")
i18n.dictionaries.errors = loadLocale("errors.json")

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>()
  return {
    ...react,
    useState<T>(initial: T | (() => T)) {
      const state = mocks.state
      if (!state) return react.useState(initial)
      const index = state.index++
      if (!(index in state.values)) {
        state.values[index] =
          typeof initial === "function" ? (initial as () => T)() : initial
      }
      return [
        state.values[index],
        (next: T | ((previous: T) => T)) => {
          const current = state.values[index] as T
          state.values[index] =
            typeof next === "function"
              ? (next as (previous: T) => T)(current)
              : next
        },
      ]
    },
  }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => i18n.translate(key) }),
}))

vi.mock("react-hot-toast", () => ({
  default: { success: () => undefined, error: () => undefined },
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: vi.fn() } }),
  useEvent: (event: string, callback: (message: string) => void) => {
    mocks.handlers.set(event, callback)
  },
}))

function renderComponent(state: RenderState, component: () => ReactNode) {
  let tree: ReactNode
  function Probe() {
    state.index = 0
    mocks.state = state
    try {
      tree = component()
    } finally {
      mocks.state = undefined
    }
    return null
  }
  renderToStaticMarkup(<Probe />)
  return tree
}

function renderSounds() {
  const state: RenderState = { values: [], index: 0 }
  const render = () =>
    renderComponent(state, () =>
      SoundControls({ draft: DEFAULT_THEME, onSlotChange: () => undefined }),
    )
  return { render }
}

function findAll<T extends ElementType>(
  tree: ReactNode,
  type: T,
): ComponentProps<T>[] {
  const found: ComponentProps<T>[] = []
  for (const child of Children.toArray(tree)) {
    if (!isValidElement<{ children?: ReactNode }>(child)) continue
    if (child.type === type) found.push(child.props as ComponentProps<T>)
    found.push(...findAll(child.props.children, type))
  }
  return found
}

function collectText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(collectText).join("\n")
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return collectText(node.props.children)
  }
  return ""
}

describe("SoundControls copy and audio errors", () => {
  it("renders a translated label for every sound slot", () => {
    const text = collectText(renderSounds().render())

    for (const slot of SOUND_SLOTS) {
      const key = `manager:theme.sounds.slots.${slot}`
      const label = i18n.translate(key)
      expect(label).not.toBe(key)
      expect(text).toContain(label)
    }
  })

  it("reports an oversized audio file with the audio size error", () => {
    const view = renderSounds()
    const input = findAll(view.render(), "input")[0]
    if (!input?.onChange) throw new Error("missing file input")

    input.onChange({
      target: {
        files: [{ size: 4 * 1024 * 1024 + 1 }],
        value: "too-big.mp3",
      },
    } as unknown as ChangeEvent<HTMLInputElement>)

    const text = collectText(view.render())
    expect(text).toContain(i18n.translate("errors:theme.audioTooLarge"))
    expect(text).not.toContain(i18n.translate("errors:theme.imageTooLarge"))
  })

  it("reports a failed preview with the playback error", async () => {
    vi.stubGlobal(
      "Audio",
      class {
        pause(): void {}
        play(): Promise<void> {
          return Promise.reject(new Error("blocked"))
        }
      },
    )

    const view = renderSounds()
    const testLabel = i18n.translate("manager:theme.sounds.test")
    const button = findAll(view.render(), Button).find((props) =>
      collectText(props.children).includes(testLabel),
    )
    if (!button?.onClick) throw new Error("missing test button")
    button.onClick({} as MouseEvent<HTMLButtonElement>)
    await Promise.resolve()

    const text = collectText(view.render())
    const playback = i18n.translate("errors:theme.audioPlaybackFailed")
    expect(playback).not.toBe("errors:theme.audioPlaybackFailed")
    expect(text).toContain(playback)
    expect(text).not.toContain(i18n.translate("errors:theme.uploadFailed"))
  })

  it("reports a failed audio read with the audio upload error", () => {
    class FakeReader {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      readAsDataURL(): void {
        this.onerror?.()
      }
    }

    const previous = globalThis.FileReader
    globalThis.FileReader = FakeReader as unknown as typeof FileReader
    try {
      const view = renderSounds()
      const input = findAll(view.render(), "input")[0]
      if (!input?.onChange) throw new Error("missing file input")
      input.onChange({
        target: { files: [{ size: 1024 }], value: "clip.mp3" },
      } as unknown as ChangeEvent<HTMLInputElement>)

      const text = collectText(view.render())
      const message = i18n.translate("errors:theme.audioUploadFailed")
      expect(message).not.toBe("errors:theme.audioUploadFailed")
      expect(text).toContain(message)
      expect(text).not.toContain(i18n.translate("errors:theme.uploadFailed"))
    } finally {
      globalThis.FileReader = previous
    }
  })

  it("shows the server audio upload error when a valid file cannot be stored", () => {
    class FakeReader {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      readAsDataURL(): void {}
    }

    const previous = globalThis.FileReader
    globalThis.FileReader = FakeReader as unknown as typeof FileReader
    try {
      const view = renderSounds()
      const input = findAll(view.render(), "input")[0]
      if (!input?.onChange) throw new Error("missing file input")
      input.onChange({
        target: { files: [{ size: 1024 }], value: "clip.mp3" },
      } as unknown as ChangeEvent<HTMLInputElement>)

      // Re-render so the THEME_ERROR listener closes over the pending slot.
      view.render()
      const onThemeError = mocks.handlers.get(EVENTS.MANAGER.THEME_ERROR)
      if (!onThemeError) throw new Error("missing theme error listener")
      onThemeError("errors:theme.audioUploadFailed")

      const text = collectText(view.render())
      const audio = i18n.translate("errors:theme.audioUploadFailed")
      const image = i18n.translate("errors:theme.uploadFailed")
      expect(audio).not.toBe("errors:theme.audioUploadFailed")
      expect(text).toContain(audio)
      expect(text).not.toContain(image)
    } finally {
      globalThis.FileReader = previous
    }
  })
})
