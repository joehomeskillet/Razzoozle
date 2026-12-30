import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createDomDocument, flushAct } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"

// The element lives as long as the page, so every test loads a fresh module.
let useAnswersMusic: typeof import("../useAnswersMusic").useAnswersMusic
let useSoundStore: typeof import("../../stores/sound").useSoundStore
let useThemeStore: typeof import("../../../theme/store").useThemeStore
let doc: ReturnType<typeof createDomDocument>
let root: Root | null = null

let audios: FakeAudio[] = []
let fixedMediaVolume = false

class FakeAudio {
  loop = false
  volume = 1
  currentTime = 0
  paused = true
  url: string
  abort: (() => void) | null = null
  constructor(url: string) {
    this.url = url
    if (fixedMediaVolume) Object.defineProperty(this, "volume", { get: () => 1, set: () => {} })
    audios.push(this)
  }
  play() {
    this.paused = false
    // Like a browser: the promise is open until playback starts, and pause() rejects it.
    return new Promise<void>((_resolve, reject) => {
      this.abort = () => reject(new DOMException("interrupted", "AbortError"))
    })
  }
  pause() {
    this.paused = true
    this.abort?.()
  }
}

function Question({ enabled = true }: { enabled?: boolean }) {
  useAnswersMusic(enabled)
  return null
}

const show = (enabled = true) =>
  flushAct(() => {
    root = createRoot(doc.createElement("div") as unknown as HTMLElement)
    root.render(<Question enabled={enabled} />)
  })

const leave = () => flushAct(() => act(() => root?.unmount()))

beforeEach(async () => {
  vi.resetModules()
  audios = []
  fixedMediaVolume = false
  doc = createDomDocument()
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
  vi.stubGlobal("Audio", FakeAudio)
  ;({ useAnswersMusic } = await import("../useAnswersMusic"))
  ;({ useSoundStore } = await import("../../stores/sound"))
  ;({ useThemeStore } = await import("../../../theme/store"))
})

afterEach(async () => {
  await leave()
  root = null
  vi.unstubAllGlobals()
})

it("loops one quiet element for ten questions and rewinds it in between", async () => {
  for (let question = 0; question < 10; question += 1) {
    await show()
    expect(audios[0]).toMatchObject({ loop: true, volume: 0.2, currentTime: 0, paused: false })
    audios[0]!.currentTime = 12
    await leave()
    expect(audios[0]).toMatchObject({ paused: true, currentTime: 0 })
  }

  expect(audios.map(({ url }) => url)).toEqual(["/sounds/answersMusic.mp3"])
})

it("creates no element while muted, and follows the mute button", async () => {
  useSoundStore.setState({ muted: true })
  await show()
  expect(audios).toEqual([])

  await flushAct(() => useSoundStore.setState({ muted: false }))
  expect(audios).toHaveLength(1)
  expect(audios[0]!.paused).toBe(false)

  await flushAct(() => useSoundStore.setState({ muted: true }))
  expect(audios[0]!.paused).toBe(true)
})

it("creates no element for a question that brings its own clip", async () => {
  await show(false)
  expect(audios).toEqual([])
})

it("uses Web Audio gain for a browser with fixed media volume and pauses in off mode", async () => {
  const gain = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }
  const createMediaElementSource = vi.fn(() => ({ connect: () => gain, disconnect: vi.fn() }))
  fixedMediaVolume = true
  vi.stubGlobal("AudioContext", function MockAudioContext() {
    return { state: "running", destination: {}, createMediaElementSource, createGain: () => gain }
  })

  const saved = useThemeStore.getState().theme
  useThemeStore.getState().setTheme({ ...saved, soundMode: "quiet" })
  await show()
  expect(audios[0]!.paused).toBe(false)
  expect(createMediaElementSource).toHaveBeenCalledExactlyOnceWith(audios[0])
  expect(gain.gain.value).toBe(0.06)
  await flushAct(() => useThemeStore.getState().setTheme({ ...saved, soundMode: "off" }))
  expect(audios[0]!.paused).toBe(true)
})

it("does not start on a tap after the question has gone before playback began", async () => {
  await show()
  await leave()

  expect(audios[0]!.paused).toBe(true)
  expect(doc.defaultView.addEventListener).not.toHaveBeenCalledWith(
    "pointerdown", expect.anything(), expect.anything(),
  )
})
