import { act } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { SOUND_DEFAULTS } from "@razzoozle/common/constants"
import { mount, resetHarness } from "@razzoozle/web/features/manager/components/configurations/testHarness"
import Podium from "./Podium"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock("@razzoozle/web/experiences/shared/celebration/ConfettiAdapter", () => ({
  dispatchCelebration: vi.fn(),
}))

const DOWNLOAD_MS = 1500
const started: { url: string; at: number }[] = []

class FakeAudioContext {
  state = "running"
  destination = {}
  suspend = async () => {}
  resume = async () => {}
  decodeAudioData = async (data: object) => data
  createGain = () => ({ gain: { value: 1 }, connect: (target: unknown) => target })
  createBufferSource = () => {
    const source = {
      buffer: null as { url: string } | null,
      connect: (node: unknown) => node,
      start: () => started.push({ url: source.buffer!.url, at: Date.now() }),
      stop: () => {},
    }
    return source
  }
}

const player = (username: string, points: number) => ({
  id: username, clientId: username, connected: true, username, points, streak: 0,
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal("AudioContext", FakeAudioContext)
  vi.stubGlobal("fetch", async (url: string) => {
    await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_MS))
    return { ok: true, status: 200, arrayBuffer: async () => ({ url }) }
  })
})

afterEach(async () => {
  await resetHarness()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it("plays every cue on its step although the downloads are slow", async () => {
  const begin = Date.now()
  await mount(
    <Podium data={{ subject: "Quiz", top: [player("Ada", 3), player("Bob", 2), player("Cleo", 1)] }} />,
  )
  for (let passed = 0; passed < 10_000; passed += 100) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
  }

  expect(started.map(({ url }) => url)).toEqual([
    SOUND_DEFAULTS.podiumThree,
    SOUND_DEFAULTS.podiumSecond,
    SOUND_DEFAULTS.podiumSnearRoll,
    SOUND_DEFAULTS.podiumFirst,
  ])
  started.forEach(({ at }, index) => {
    expect(at - begin - (index + 1) * 2000).toBeLessThan(DOWNLOAD_MS / 3)
  })
})
