import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, it, vi } from "vitest"
import { createDomDocument } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { __clearCache__ } from "@razzoozle/web/features/experience-kit/feedback/experienceFeedbackService"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { useAudioUnlock } from "./useAudioUnlock"

afterEach(() => {
  __clearCache__()
  vi.unstubAllGlobals()
})

it("a tap while sound is off leaves the unlock for a tap after switching to normal", async () => {
  const load = vi.fn()
  vi.stubGlobal(
    "Audio",
    class {
      load = load
      addEventListener = vi.fn()
    },
  )
  // Real event targets, so that a listener registered once is really gone after one tap.
  const events = new EventTarget()
  const doc = createDomDocument()
  Object.assign(doc.defaultView, {
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const soundMode = (mode: "off" | "normal") =>
    useThemeStore.getState().setTheme({ ...useThemeStore.getState().theme, soundMode: mode })
  soundMode("off")

  function Screen() {
    useAudioUnlock()
    return null
  }
  const root = createRoot(doc.createElement("div") as unknown as HTMLElement)
  await act(async () => root.render(<Screen />))

  events.dispatchEvent(new Event("pointerdown"))
  expect(load).not.toHaveBeenCalled()

  soundMode("normal")
  events.dispatchEvent(new Event("pointerdown"))
  expect(load).toHaveBeenCalled()

  // Unlocked once: further taps load nothing again.
  const loads = load.mock.calls.length
  events.dispatchEvent(new Event("keydown"))
  expect(load).toHaveBeenCalledTimes(loads)
  await act(async () => root.unmount())
})
