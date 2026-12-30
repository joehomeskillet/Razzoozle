import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createDomDocument, flushAct } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"

// The clip cache lives as long as the page, so every test loads a fresh module.
let useSfx: typeof import("./useSfx").useSfx
let useSoundStore: typeof import("../stores/sound").useSoundStore
let useThemeStore: typeof import("../../theme/store").useThemeStore
let doc: ReturnType<typeof createDomDocument>
let root: Root | null = null
let state: "running" | "suspended"
let resume: () => void

const started = vi.fn()
const stopped = vi.fn()
const suspend = vi.fn(async () => {
  state = "suspended"
})
const decode = vi.fn(async (data: { url: string }) => data)
const fetchClip = vi.fn(async (url: string) => ({ ok: true, status: 200, arrayBuffer: async () => ({ url }) }))
const contexts = vi.fn()

class FakeAudioContext {
  destination = {}
  constructor() {
    contexts()
  }
  get state() {
    return state
  }
  suspend = suspend
  resume = () =>
    new Promise<void>((resolve) => {
      resume = () => {
        state = "running"
        resolve()
      }
    })
  decodeAudioData = decode
  createGain = () => ({ gain: { value: 1 }, connect: (target: unknown) => target })
  createBufferSource = () => {
    const source = {
      buffer: null as { url: string } | null,
      volume: 0,
      connect: (gain: { gain: { value: number } }) => {
        source.volume = gain.gain.value
        return gain
      },
      start: () => started(source.buffer?.url, source.volume),
      stop: stopped,
    }
    return source
  }
}

let play: () => void

function Screen({ volume = 0.1 }: { volume?: number }) {
  play = useSfx("/sounds/pop.mp3", volume)
  return null
}

const show = (volume?: number) =>
  flushAct(() => {
    root = createRoot(doc.createElement("div") as unknown as HTMLElement)
    root.render(<Screen volume={volume} />)
  })

const leave = () => act(() => root?.unmount())

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  state = "running"
  doc = createDomDocument()
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
  vi.stubGlobal("AudioContext", FakeAudioContext)
  vi.stubGlobal("fetch", fetchClip)
  ;({ useSfx } = await import("./useSfx"))
  ;({ useSoundStore } = await import("../stores/sound"))
  ;({ useThemeStore } = await import("../../theme/store"))
})

afterEach(() => {
  leave()
  root = null
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it("decodes a clip once for ten questions and still plays it on each of them", async () => {
  for (let question = 0; question < 10; question += 1) {
    await show()
    play()
    leave()
  }

  expect(contexts).toHaveBeenCalledTimes(1)
  expect(fetchClip).toHaveBeenCalledTimes(1)
  expect(decode).toHaveBeenCalledTimes(1)
  expect(started.mock.calls).toEqual(Array(10).fill(["/sounds/pop.mp3", 0.1]))
})

it("quiet plays a 0.5 effect at 0.15 and the speaker button still mutes it", async () => {
  useThemeStore.getState().initializeTheme({ ...useThemeStore.getState().theme, soundMode: "quiet" })
  await show(0.5)
  play()
  expect(started).toHaveBeenCalledExactlyOnceWith("/sounds/pop.mp3", 0.15)
  await flushAct(() => useSoundStore.setState({ muted: true }))
  play()
  expect(started).toHaveBeenCalledOnce()
})

it("off does not load, unlock or play an effect", async () => {
  useThemeStore.getState().initializeTheme({ ...useThemeStore.getState().theme, soundMode: "off" })
  const { unlockSfx } = await import("./useSfx")
  await show()
  await unlockSfx()
  play()
  expect(contexts).not.toHaveBeenCalled()
  expect(fetchClip).not.toHaveBeenCalled()
  expect(started).not.toHaveBeenCalled()
})

it("plays a sound once when it was asked for several times before it had loaded", async () => {
  root = createRoot(doc.createElement("div") as unknown as HTMLElement)
  act(() => root?.render(<Screen />))
  play()
  play()
  expect(started).not.toHaveBeenCalled()

  await flushAct()
  expect(started).toHaveBeenCalledTimes(1)
})

it("loads nothing while muted and stays silent about it after unmuting", async () => {
  useSoundStore.setState({ muted: true })
  await show()
  play()
  expect(contexts).not.toHaveBeenCalled()
  expect(fetchClip).not.toHaveBeenCalled()

  await flushAct(() => useSoundStore.setState({ muted: false }))
  expect(fetchClip).toHaveBeenCalledTimes(1)
  expect(started).not.toHaveBeenCalled()

  play()
  expect(started).toHaveBeenCalledTimes(1)
})

it("tries a clip that failed to load again on the next screen", async () => {
  fetchClip.mockResolvedValueOnce({ ok: false, status: 503, arrayBuffer: async () => ({ url: "" }) })
  await show()
  leave()
  await show()
  play()

  expect(fetchClip).toHaveBeenCalledTimes(2)
  expect(started).toHaveBeenCalledTimes(1)
})

it("plays right after the unlocking tap, but drops sounds that waited too long for it", async () => {
  state = "suspended"
  await show()
  vi.useFakeTimers()

  play()
  vi.advanceTimersByTime(5000)
  resume()
  await vi.advanceTimersByTimeAsync(0)
  expect(started).not.toHaveBeenCalled()

  state = "suspended"
  play()
  vi.advanceTimersByTime(50)
  resume()
  await vi.advanceTimersByTimeAsync(0)
  expect(started).toHaveBeenCalledTimes(1)
})

it.each(["touchend", "click"])("unlocks the shared context on %s before the result mounts", async (event) => {
  const { useAudioUnlock } = await import("../hooks/useAudioUnlock")
  const { preloadFirstCorrectSound } = await import("./firstCorrectSound")
  state = "suspended"
  useSoundStore.setState({ muted: event === "click" })
  function Wrapper() {
    useAudioUnlock()
    return null
  }
  root = createRoot(doc.createElement("div") as unknown as HTMLElement)
  act(() => root?.render(<Wrapper />))
  preloadFirstCorrectSound()
  useSoundStore.setState({ muted: false })
  const gesture = vi.mocked(doc.addEventListener).mock.calls.find(([name]) => name === event)
  expect(gesture).toBeDefined()
  gesture![1]()
  resume()
  leave()
  await show()
  expect(started).not.toHaveBeenCalled()
  play()
  expect(contexts).toHaveBeenCalledOnce()
  expect(started).toHaveBeenCalledExactlyOnceWith("/sounds/pop.mp3", 0.1)
})

it("stops a playing clip on hide and does not replay it on return", async () => {
  await show()
  play()
  const change = vi.mocked(doc.addEventListener).mock.calls.find(([name]) => name === "visibilitychange")
  doc.visibilityState = "hidden"
  change?.[1]()
  expect(stopped).toHaveBeenCalledOnce()
  play()
  doc.visibilityState = "visible"
  change?.[1]()
  expect(started).toHaveBeenCalledOnce()
})

it("drops a pending resume when the result unmounts", async () => {
  state = "suspended"
  await show()
  play()
  leave()
  resume()
  await flushAct()
  expect(started).not.toHaveBeenCalled()
})

it("lets the audio hardware sleep when nothing plays any more", async () => {
  await show()
  vi.useFakeTimers()
  play()
  vi.advanceTimersByTime(29_000)
  play()
  vi.advanceTimersByTime(29_000)
  expect(suspend).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1000)
  expect(suspend).toHaveBeenCalledTimes(1)
})
