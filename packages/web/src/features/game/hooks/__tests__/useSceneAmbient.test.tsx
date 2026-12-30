/**
 * useSceneAmbient — proves the hook builds a looped, low-volume
 * HTMLAudioElement, honours `useSoundStore.muted`, tears down on unmount,
 * and recovers from browser autoplay blocking on the next user gesture.
 *
 * Same node-env + minimal DOM shim as
 * ExperienceCanvasErrorBoundary.test.tsx / GardenBattleCanvasHost.test.tsx
 * (vitest.config.ts has no jsdom layered on yet).
 */

import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useSceneAmbient } from "../useSceneAmbient"

// --- Mutable mock for useSoundStore -----------------------------------------
// The real store is `create<SoundStore>(...)` (zustand). We mock the hook
// surface (`useSoundStore(selector)`) so tests can flip `muted` from
// outside the component and observe re-renders.
type StoreShape = { muted: boolean; toggle: () => void }
let storeState: StoreShape = { muted: false, toggle: () => {} }

vi.mock("@razzoozle/web/features/game/stores/sound", () => ({
  useSoundStore: Object.assign((selector: (s: StoreShape) => unknown) => selector(storeState), {
    getState: () => storeState,
  }),
}))

// --- Minimal HTMLAudioElement + Audio ctor mock ------------------------------
type PlayMode = "resolve" | "reject"

interface MockAudio {
  url: string
  loop: boolean
  volume: number
  preload: string
  currentTime: number
  paused: boolean
  src: string
  play: ReturnType<typeof vi.fn>
  pause: ReturnType<typeof vi.fn>
  load: ReturnType<typeof vi.fn>
  addEventListener: ReturnType<typeof vi.fn>
  removeEventListener: ReturnType<typeof vi.fn>
}

let lastAudio: MockAudio | null = null
const allAudios: MockAudio[] = []
let playMode: PlayMode = "resolve"

function MockAudioCtor(this: unknown, url: string): MockAudio {
  const audio: MockAudio = {
    url,
    loop: false,
    volume: 1,
    preload: "",
    currentTime: 0,
    paused: true,
    src: url,
    play: vi.fn(() => {
      if (playMode === "reject") {
        return Promise.reject(new Error("autoplay-blocked"))
      }
      audio.paused = false
      return Promise.resolve()
    }),
    pause: vi.fn(() => {
      audio.paused = true
    }),
    load: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  lastAudio = audio
  allAudios.push(audio)
  return audio
}

const MockAudioStatic = vi.fn(MockAudioCtor)

// --- Minimal DOM shim (createRoot needs `window`, `document`, …) -----------
type DomElement = {
  nodeType: number
  nodeName: string
  tagName: string
  parentNode: DomElement | null
  ownerDocument: DomDocument
  children: unknown[]
  className: string
  style: { setProperty: () => void; getPropertyValue: () => string }
  appendChild: (child: unknown) => unknown
  removeChild: (child: unknown) => unknown
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
  setAttribute: (name: string, value: string) => void
  getAttribute: (name: string) => string | null
  removeAttribute: (name: string) => void
  hasAttribute: (name: string) => boolean
  remove: () => void
}

type DomDocument = {
  visibilityState: string
  activeElement: DomElement | null
  body: DomElement
  defaultView: DomWindow
  createElement: (tag: string) => DomElement
  addEventListener: (event: string, listener: () => void) => void
  removeEventListener: (event: string, listener: () => void) => void
}

type DomWindow = {
  document: DomDocument
  HTMLIFrameElement: new () => object
  addEventListener: ReturnType<typeof vi.fn>
  removeEventListener: ReturnType<typeof vi.fn>
}

function createDomElement(tag: string, ownerDocument: DomDocument): DomElement {
  const children: unknown[] = []
  const attributes = new Map<string, string>()
  const element: DomElement = {
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    tagName: tag.toUpperCase(),
    parentNode: null,
    ownerDocument,
    children,
    className: "",
    style: { setProperty: () => {}, getPropertyValue: () => "" },
    appendChild(child: unknown) {
      if (
        child &&
        typeof child === "object" &&
        "parentNode" in child &&
        typeof (child as DomElement).parentNode !== "undefined"
      ) {
        ;(child as DomElement).parentNode = element
      }
      children.push(child)
      return child
    },
    removeChild(child: unknown) {
      const index = children.indexOf(child)
      if (index >= 0) {
        children.splice(index, 1)
        if (child && typeof child === "object" && "parentNode" in child) {
          ;(child as DomElement).parentNode = null
        }
      }
      return child
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setAttribute(name: string, value: string) {
      attributes.set(name, value)
    },
    getAttribute(name: string) {
      return attributes.get(name) ?? null
    },
    removeAttribute(name: string) {
      attributes.delete(name)
    },
    hasAttribute(name: string) {
      return attributes.has(name)
    },
    remove() {
      const parent = element.parentNode as DomElement | null
      parent?.removeChild(element)
    },
  }
  return element
}

function installDomShim() {
  const win: DomWindow = {
    document: null as unknown as DomDocument,
    HTMLIFrameElement: class HTMLIFrameElement {
      readonly tagName = "IFRAME"
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  const doc: DomDocument = {
    visibilityState: "visible",
    activeElement: null,
    body: null as unknown as DomElement,
    defaultView: win,
    createElement: (tag: string) => createDomElement(tag, doc),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  win.document = doc
  doc.body = createDomElement("body", doc)
  vi.stubGlobal("window", win)
  vi.stubGlobal("document", doc)
  vi.stubGlobal("Audio", MockAudioStatic)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  return win
}

// --- Test harness: a minimal component that just calls the hook ----------
function Harness({ src }: { src: string }) {
  useSceneAmbient(src)
  return null
}

describe("useSceneAmbient", () => {
  beforeEach(() => {
    storeState = { muted: false, toggle: () => {} }
    lastAudio = null
    allAudios.length = 0
    playMode = "resolve"
    MockAudioStatic.mockClear()
    installDomShim()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("mounts: creates a looped HTMLAudioElement with volume 0.25 and tries to play", () => {
    const win = (globalThis as unknown as { window: DomWindow }).window
    const container = win.document.createElement("div")
    win.document.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)

    act(() => {
      root.render(<Harness src="/sounds/ambient/garden-ambient.mp3" />)
    })

    expect(MockAudioStatic).toHaveBeenCalledTimes(1)
    expect(MockAudioStatic).toHaveBeenCalledWith("/sounds/ambient/garden-ambient.mp3")
    expect(lastAudio).not.toBeNull()
    expect(lastAudio?.loop).toBe(true)
    expect(lastAudio?.volume).toBe(0.25)
    expect(lastAudio?.preload).toBe("auto")
    expect(lastAudio?.play).toHaveBeenCalledTimes(1)

    act(() => {
      root.unmount()
    })
  })

  it("unmount: pauses the element and releases src", () => {
    const win = (globalThis as unknown as { window: DomWindow }).window
    const container = win.document.createElement("div")
    win.document.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)

    act(() => {
      root.render(<Harness src="/sounds/ambient/deepsea-ambient.mp3" />)
    })

    const audio = lastAudio!
    expect(audio.play).toHaveBeenCalledTimes(1)

    act(() => {
      root.unmount()
    })

    expect(audio.pause).toHaveBeenCalledTimes(1)
    // src release + load() — see hook cleanup comment.
    expect(audio.src).toBe("")
    expect(audio.load).toHaveBeenCalledTimes(1)
  })

  it("muted at mount: skips the initial play() (no network round-trip wasted)", () => {
    storeState = { muted: true, toggle: () => {} }
    const win = (globalThis as unknown as { window: DomWindow }).window
    const container = win.document.createElement("div")
    win.document.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)

    act(() => {
      root.render(<Harness src="/sounds/ambient/pyramid-ambient.mp3" />)
    })

    // Element is still built (loop/volume configured) — only playback is gated.
    expect(MockAudioStatic).toHaveBeenCalledTimes(1)
    expect(lastAudio?.loop).toBe(true)
    expect(lastAudio?.volume).toBe(0.25)
    // play() not called: the mute effect short-circuited.
    expect(lastAudio?.play).not.toHaveBeenCalled()
    // pause() WAS called once: the mute effect's `if (muted) audio.pause()`
    // branch runs at mount too, mirroring the unmuted→muted toggle.
    expect(lastAudio?.pause).toHaveBeenCalledTimes(1)

    act(() => {
      root.unmount()
    })
  })

  it("mute toggle: pauses when muted flips true, resumes when muted flips false", () => {
    const win = (globalThis as unknown as { window: DomWindow }).window
    const container = win.document.createElement("div")
    win.document.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)

    act(() => {
      root.render(<Harness src="/sounds/ambient/garden-ambient.mp3" />)
    })

    const audio = lastAudio!
    expect(audio.play).toHaveBeenCalledTimes(1)
    expect(audio.pause).not.toHaveBeenCalled()

    // Flip to muted: should pause.
    act(() => {
      storeState = { ...storeState, muted: true }
      root.render(<Harness src="/sounds/ambient/garden-ambient.mp3" />)
    })
    expect(audio.pause).toHaveBeenCalledTimes(1)
    // No second play() while muted.
    expect(audio.play).toHaveBeenCalledTimes(1)

    // Flip back to unmuted: should resume.
    act(() => {
      storeState = { ...storeState, muted: false }
      root.render(<Harness src="/sounds/ambient/garden-ambient.mp3" />)
    })
    expect(audio.play).toHaveBeenCalledTimes(2)

    act(() => {
      root.unmount()
    })
  })

  it("autoplay-blocked: arms a pointerdown/keydown listener and retries play() on next gesture", async () => {
    playMode = "reject"
    const win = (globalThis as unknown as { window: DomWindow }).window
    const container = win.document.createElement("div")
    win.document.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)

    act(() => {
      root.render(<Harness src="/sounds/ambient/garden-ambient.mp3" />)
    })

    // Let the .catch fire and the listener arm.
    await act(async () => {
      await Promise.resolve()
    })

    const audio = lastAudio!
    expect(audio.play).toHaveBeenCalledTimes(1)

    // The hook should have attached a one-shot pointerdown + keydown
    // listener on window. { once: true } means the listener auto-removes
    // after firing — we only need to assert the listener was registered.
    expect(win.addEventListener).toHaveBeenCalledWith(
      "pointerdown",
      expect.any(Function),
      expect.objectContaining({ once: true }),
    )
    expect(win.addEventListener).toHaveBeenCalledWith(
      "keydown",
      expect.any(Function),
      expect.objectContaining({ once: true }),
    )

    // Flip the global audio mock into resolve mode, then simulate a
    // pointerdown so the listener fires its retry play().
    playMode = "resolve"
    const pointerHandler = (
      win.addEventListener.mock.calls.find(
        (c) => c[0] === "pointerdown",
      ) as unknown as [string, () => void, object]
    )?.[1]
    expect(typeof pointerHandler).toBe("function")

    act(() => {
      pointerHandler()
    })

    // The retry play() was called exactly one more time.
    expect(audio.play).toHaveBeenCalledTimes(2)

    // Cleanup should have removed both listeners — but { once: true }
    // means the listener already self-removed; removeEventListener on a
    // fired listener is a no-op. We at least assert the hook CALLED
    // removeEventListener for both event names.
    expect(win.removeEventListener).toHaveBeenCalledWith(
      "pointerdown",
      expect.any(Function),
    )
    expect(win.removeEventListener).toHaveBeenCalledWith(
      "keydown",
      expect.any(Function),
    )

    act(() => {
      root.unmount()
    })
  })

  it("src change: tears down the old element and builds a fresh one", () => {
    const win = (globalThis as unknown as { window: DomWindow }).window
    const container = win.document.createElement("div")
    win.document.body.appendChild(container)
    const root = createRoot(container as unknown as HTMLElement)

    act(() => {
      root.render(<Harness src="/sounds/ambient/garden-ambient.mp3" />)
    })
    const firstAudio = lastAudio!

    act(() => {
      root.render(<Harness src="/sounds/ambient/pyramid-ambient.mp3" />)
    })

    expect(firstAudio.pause).toHaveBeenCalledTimes(1)
    expect(firstAudio.src).toBe("")
    expect(MockAudioStatic).toHaveBeenCalledTimes(2)
    expect(MockAudioStatic).toHaveBeenNthCalledWith(
      2,
      "/sounds/ambient/pyramid-ambient.mp3",
    )

    act(() => {
      root.unmount()
    })
  })
})
