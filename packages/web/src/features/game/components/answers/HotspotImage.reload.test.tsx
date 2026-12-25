import {
  cleanup,
  find,
  findAll,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useState } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { HotspotImage, type PinPoint } from "./HotspotImage"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const Question = ({ imageUrl }: { imageUrl: string }) => {
  const [value, setValue] = useState<PinPoint | null>(null)
  return (
    <HotspotImage
      value={value}
      onChange={setValue}
      onSubmit={() => {}}
      disabled={false}
      imageUrl={imageUrl}
      coordSpace="image"
    />
  )
}

const byTestId = (id: string) => find((p) => p["data-testid"] === id)
const image = () => find((p) => p.alt === "")
const alerts = () => findAll((p) => p.role === "alert")
const pressArrow = () =>
  perform(() =>
    byTestId("hotspot-image").onKeyDown({ key: "ArrowLeft", preventDefault: () => {} }),
  )

const picture = { naturalWidth: 0, naturalHeight: 0 }
const focus = vi.fn()
// A browser only asks for a failed address again when it gets a new <img>.
let imageNodes = 0

beforeEach(() => {
  setupDom()
  // The DOM shim has no layout, no pictures and no focus.
  const create = document.createElement.bind(document)
  imageNodes = 0
  document.createElement = ((tag: string) => {
    if (tag === "img") imageNodes += 1
    return Object.assign(create(tag), {
      getBoundingClientRect: () => ({ width: 1000, height: 500 }),
      querySelector: () => picture,
      focus,
    })
  }) as typeof document.createElement
  Object.assign(picture, { naturalWidth: 0, naturalHeight: 0 })
  render(<Question imageUrl="/media/karte.webp" />)
})
afterEach(cleanup)

it("offers a reload when the picture fails, then lets the pin be placed", () => {
  expect(alerts()).toHaveLength(0)

  perform(() => image().onError())
  expect(alerts()).toHaveLength(1)
  pressArrow()
  expect(byTestId("hotspot-submit").disabled).toBe(true)
  expect(imageNodes).toBe(1)

  perform(() => byTestId("hotspot-reload").onClick())
  expect(imageNodes).toBe(2)
  expect(image().src).toBe("/media/karte.webp")
  expect(alerts()).toHaveLength(0)
  expect(focus).toHaveBeenCalledTimes(1)

  Object.assign(picture, { naturalWidth: 200, naturalHeight: 500 })
  perform(() => image().onLoad())
  pressArrow()
  expect(byTestId("hotspot-pin").style).toEqual({ left: 500, top: 250 })
  expect(byTestId("hotspot-submit").disabled).toBe(false)
})

it("reports a second failure and drops the error with the next picture", () => {
  perform(() => image().onError())
  perform(() => byTestId("hotspot-reload").onClick())
  perform(() => image().onError())
  expect(alerts()).toHaveLength(1)

  render(<Question imageUrl="/media/haus.webp" />)
  expect(alerts()).toHaveLength(0)
})
