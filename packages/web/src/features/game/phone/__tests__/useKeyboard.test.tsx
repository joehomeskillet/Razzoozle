import { cleanup, perform, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, expect, it } from "vitest"
import { useKeyboard } from "../useKeyboard"

let keyboard: ReturnType<typeof useKeyboard>
function Probe() {
  keyboard = useKeyboard()
  return null
}

afterEach(cleanup)

it("keyboard_opens_at_120_pixels_of_covered_height", () => {
  setupDom()
  const visualViewport = Object.assign(new EventTarget(), { height: 725 })
  Object.assign(window, { innerHeight: 844, visualViewport })
  render(<Probe />)
  expect(keyboard).toEqual({ open: false, height: 725 })
  visualViewport.height = 724
  perform(() => { visualViewport.dispatchEvent(new Event("resize")) })
  expect(keyboard).toEqual({ open: true, height: 724 })
  visualViewport.height = 844
  perform(() => { visualViewport.dispatchEvent(new Event("resize")) })
  expect(keyboard).toEqual({ open: false, height: 844 })
})

it("keyboard_opens_when_it_shrinks_the_window_too", () => {
  // Chrome before 108 on Android takes the keyboard off innerHeight as well.
  setupDom()
  const visualViewport = Object.assign(new EventTarget(), { height: 844 })
  Object.assign(window, { innerWidth: 390, innerHeight: 844, visualViewport })
  const resize = (height: number, focused?: string, width = 390) => {
    Object.assign(document, { activeElement: focused ? { tagName: focused } : null })
    Object.assign(window, { innerWidth: width, innerHeight: height })
    visualViewport.height = height
    perform(() => { visualViewport.dispatchEvent(new Event("resize")) })
  }
  render(<Probe />)
  resize(544, "INPUT")
  expect(keyboard).toEqual({ open: true, height: 544 })
  // The next board takes over while the keyboard is still open.
  render(<Probe key="next" />)
  expect(keyboard).toEqual({ open: true, height: 544 })
  // The back button closes the keyboard and keeps the focus.
  resize(844, "INPUT")
  expect(keyboard).toEqual({ open: false, height: 844 })
  // The address bar, a turned phone and a smaller window without a field are no keyboard.
  resize(788, "TEXTAREA")
  expect(keyboard.open).toBe(false)
  resize(390, "INPUT", 844)
  expect(keyboard.open).toBe(false)
  resize(844)
  resize(500)
  expect(keyboard.open).toBe(false)
})

it("keyboard_falls_back_to_window_height", () => {
  setupDom()
  Object.assign(window, { innerHeight: 640 })
  render(<Probe />)
  expect(keyboard).toEqual({ open: false, height: 640 })
})

it("pinch zoom keeps the board at its layout height without a keyboard", () => {
  setupDom()
  const visualViewport = Object.assign(new EventTarget(), { height: 844, scale: 1 })
  Object.assign(window, { innerHeight: 844, visualViewport })
  render(<Probe />)
  Object.assign(visualViewport, { scale: 2, height: 422 })
  perform(() => { visualViewport.dispatchEvent(new Event("resize")) })
  expect(keyboard).toEqual({ open: false, height: 844 })
})
