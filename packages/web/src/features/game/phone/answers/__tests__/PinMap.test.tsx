import {
  cleanup,
  find,
  findAll,
  hasText,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import deGame from "@razzoozle/web/locales/de/game.json"
import { createInstance } from "i18next"
import { useState } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { PinPoint } from "../../../components/answers/HotspotImage"
import type { PinSpace } from "../../../components/answers/imageContain"
import type { PhoneQuestion } from "../types"
import { PhoneQuestionBoard } from "../../PhoneQuestionBoard"
import { PinMap, zoomViewport, zoomWindow } from "../PinMap"

const i18n = createInstance()
void i18n.init({
  lng: "de",
  initAsync: false,
  interpolation: { escapeValue: false },
  resources: { de: { game: deGame } },
})

let pin: PinPoint | null
let frameBox = { left: 0, top: 0, width: 1000, height: 500 }
let stageBox: typeof frameBox | null = null
let picture = { naturalWidth: 200, naturalHeight: 500 }
let imageNodes = 0
let focusVisible = false
const focused: string[] = []
const submit = vi.fn()

function Probe({
  start = null,
  locked = false,
  hotspotSpace = "image",
  imageUrl = "/media/karte.webp",
  prefix = "",
  questionStartAtServerMs,
  questionText = "Wo liegt Bern?",
  withContext = false,
}: {
  start?: PinPoint | null
  locked?: boolean
  hotspotSpace?: PinSpace
  imageUrl?: string
  prefix?: "" | "solo-"
  questionStartAtServerMs?: number
  questionText?: string
  withContext?: boolean
}) {
  const [value, setValue] = useState<PinPoint | null>(start)
  pin = value
  const question: PhoneQuestion = {
    question: questionText,
    type: "drop-pin",
    media: { type: "image", url: imageUrl },
    hotspotSpace,
    questionStartAtServerMs,
  }
  const map = (
    <PinMap
      question={question}
      value={value}
      onChange={(next) => setValue(next as PinPoint | null)}
      onSubmit={submit}
      locked={locked}
      prefix={prefix}
    />
  )
  return (
    <I18nextProvider i18n={i18n}>
      {withContext ? (
        <PhoneQuestionBoard question={question} clock={null}>{map}</PhoneQuestionBoard>
      ) : (
        map
      )}
    </I18nextProvider>
  )
}

const byTestId = (id: string) => find((p) => p["data-testid"] === id)
const maybeTestId = (id: string) => findAll((p) => p["data-testid"] === id)
const area = () => byTestId("hotspot-image")
const image = () => find((p) => p.alt === "")
const press = (key: string, modifiers: object = {}) => {
  const preventDefault = vi.fn()
  perform(() => area().onKeyDown({ key, preventDefault, ...modifiers }))
  return preventDefault
}

const containsNode = (root: unknown, target: unknown): boolean => {
  if (!root || !target || typeof root !== "object") return false
  if (root === target) return true
  const children = (root as { children?: unknown[] }).children ?? []
  return children.some((child) => containsNode(child, target))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance"] })
  setupDom()
  // The board asks the root for its scene to size the landscape.
  Object.assign(document, { documentElement: document.createElement("html") })
  submit.mockClear()
  focused.length = 0
  frameBox = { left: 0, top: 0, width: 1000, height: 500 }
  stageBox = null
  picture = { naturalWidth: 200, naturalHeight: 500 }
  imageNodes = 0
  focusVisible = false
  const create = document.createElement.bind(document)
  document.createElement = ((tag: string) => {
    if (tag === "img") imageNodes += 1
    const el = create(tag) as unknown as Record<string, unknown>
    return Object.assign(el, {
      getBoundingClientRect: () =>
        (el as { getAttribute: (k: string) => string | null }).getAttribute("data-testid") === "hotspot-stage" && stageBox
          ? stageBox
          : frameBox,
      querySelector: (sel: string) => (sel === "img" ? picture : null),
      matches: (sel: string) => sel === ":focus-visible" && focusVisible,
      contains: (node: unknown) => containsNode(el, node),
      focus: () => focused.push(String((el as { getAttribute: (k: string) => string | null }).getAttribute("data-testid") ?? "")),
    })
  }) as typeof document.createElement
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("PinMap", () => {
  it("first_tap_zooms_second_tap_refines", () => {
    // 1. Image space: square 400x400 inside 1000x500 -> content = { x: 250, y: 0, width: 500, height: 500 }
    frameBox = { left: 0, top: 0, width: 1000, height: 500 }
    picture = { naturalWidth: 400, naturalHeight: 400 }
    render(<Probe hotspotSpace="image" />)

    // Outside PhoneQuestionBoard context, only PinMap's own controls appear.
    expect(hasText("Wo liegt Bern?")).toBe(false)
    expect(hasText("Tippe auf die Karte. Dann wird sie grösser.")).toBe(true)
    expect(hasText("Noch kein Pin")).toBe(true)
    expect(byTestId("hotspot-submit").disabled).toBe(true)

    // First tap at image norm (0.30, 0.40) -> clientX = 250 + 0.30 * 500 = 400, clientY = 0.40 * 500 = 200
    perform(() => area().onClick({ clientX: 400, clientY: 200 }))
    expect(pin).toEqual({ x: 0.3, y: 0.4 })
    expect(byTestId("hotspot-submit").disabled).toBe(false)
    expect(hasText("Tippe auf die Karte. Dann wird sie grösser.")).toBe(false)
    expect(hasText("Tippe auf die Karte, um den Pin zu verschieben.")).toBe(true)
    expect(hasText("Ganze Karte")).toBe(true)

    const stage = byTestId("hotspot-stage")
    expect(stage.style.transform).toBe("translate(-625px, -250px) scale(2.5)")

    // Second tap in the zoomed map: aim for (0.304, 0.402) in image space ->
    // clientX = -625 + (250 + 0.304 * 500) * 2.5 = 380, clientY = -250 + (0.402 * 500) * 2.5 = 252.5
    vi.advanceTimersByTime(300)
    perform(() => area().onClick({ clientX: 380, clientY: 252.5 }))
    expect(Math.abs(pin!.x - 0.304)).toBeLessThanOrEqual(0.005)
    expect(Math.abs(pin!.y - 0.402)).toBeLessThanOrEqual(0.005)

    // "Ganze Karte" zooms back out while keeping the refined pin
    perform(() => byTestId("hotspot-wholeMap").onClick())
    expect(byTestId("hotspot-stage").style.transform).toBe("translate(0px, 0px) scale(1)")
    expect(Math.abs(pin!.x - 0.304)).toBeLessThanOrEqual(0.005)
    expect(byTestId("hotspot-submit").disabled).toBe(false)

    perform(() => byTestId("hotspot-submit").onClick())
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit.mock.calls[0][0].x).toBeCloseTo(0.304, 3)

    // 2. Legacy "frame" space on a 4:3 map in a 4:3 phone box:
    // Image point (0.30, 0.50) must yield x = 0.125 + 0.30 * 0.75 = 0.35 in 16:9 frame space.
    submit.mockClear()
    frameBox = { left: 0, top: 0, width: 400, height: 300 }
    picture = { naturalWidth: 400, naturalHeight: 300 }
    render(<Probe hotspotSpace="frame" imageUrl="/media/frame-4x3.webp" />)
    perform(() => area().onClick({ clientX: 120, clientY: 150 }))
    expect(pin!.x).toBeCloseTo(0.35, 5)
    expect(pin!.y).toBeCloseTo(0.5, 5)
    // Stored 16:9 hotspot around x = 0.35 hits cleanly.
    const storedZone = { x: 0.33, y: 0.48, w: 0.04, h: 0.04 }
    expect(pin!.x).toBeGreaterThanOrEqual(storedZone.x)
    expect(pin!.x).toBeLessThanOrEqual(storedZone.x + storedZone.w)
    expect(pin!.y).toBeGreaterThanOrEqual(storedZone.y)
    expect(pin!.y).toBeLessThanOrEqual(storedZone.y + storedZone.h)

    // Zoomed 2.5x on 4:3 map inside 400x300 box: anchor = (120, 150), rawTx = 200 - 300 = -100, rawTy = 150 - 375 = -225
    expect(byTestId("hotspot-stage").style.transform).toBe("translate(-100px, -225px) scale(2.5)")
    // Second tap aiming at 16:9 frame (0.353, 0.502):
    // image u = (0.353 - 0.125) / 0.75 = 0.304 -> unzoomed x = 121.6 -> zoomed clientX = -100 + 121.6 * 2.5 = 204
    // zoomed clientY = -225 + (0.502 * 300) * 2.5 = 151.5
    vi.advanceTimersByTime(300)
    perform(() => area().onClick({ clientX: 204, clientY: 151.5 }))
    expect(Math.abs(pin!.x - 0.353)).toBeLessThanOrEqual(0.005)
    expect(Math.abs(pin!.y - 0.502)).toBeLessThanOrEqual(0.005)

    // 3. Same 4:3 map in a tall portrait box (390x500): image tap still yields 0.35, letterbox tap is ignored.
    frameBox = { left: 0, top: 0, width: 390, height: 500 }
    render(<Probe key="portrait" hotspotSpace="frame" imageUrl="/media/frame-4x3-portrait.webp" />)
    perform(() => area().onClick({ clientX: 117, clientY: 20 }))
    expect(pin).toBeNull()
    perform(() => area().onClick({ clientX: 117, clientY: 250 }))
    expect(pin!.x).toBeCloseTo(0.35, 5)
    expect(pin!.y).toBeCloseTo(0.5, 5)

    // 4. Edge clamping keeps all four corners covered with no blank border
    const topLeft = zoomViewport("frame", { x: 0, y: 0, width: 400, height: 300 }, { width: 400, height: 300 }, { x: 0.14, y: 0.02 })
    expect(topLeft).toEqual({ scale: 2.5, tx: 0, ty: 0 })
    const bottomRight = zoomViewport("frame", { x: 0, y: 0, width: 400, height: 300 }, { width: 400, height: 300 }, { x: 0.86, y: 0.98 })
    expect(bottomRight).toEqual({ scale: 2.5, tx: -600, ty: -450 })
  })

  it("keeps_legacy_coordinates_without_zoom_for_letterbox_tap_and_zooms_edge_hits", () => {
    // 100x500 map in a 390x320 frame -> content = { x: 163, y: 0, width: 64, height: 320 }
    // legacy 16:9 frame spans width 320*16/9 = 568.888... from x = -89.444...
    frameBox = { left: 0, top: 0, width: 390, height: 320 }
    picture = { naturalWidth: 100, naturalHeight: 500 }
    render(<Probe hotspotSpace="frame" imageUrl="/media/narrow-100x500.webp" />)

    // Tap inside left letterbox at (10, 160): legacy coordinates preserved, submit enabled, NO zoom.
    perform(() => area().onClick({ clientX: 10, clientY: 160 }))
    expect(pin).not.toBeNull()
    const legacyWidth = (320 * 16) / 9
    const legacyLeft = 163 + (64 - legacyWidth) / 2
    expect(pin!.x).toBeCloseTo((10 - legacyLeft) / legacyWidth, 5)
    expect(pin!.y).toBeCloseTo(0.5, 5)
    expect(byTestId("hotspot-submit").disabled).toBe(false)
    expect(byTestId("hotspot-stage").style.transform).toBe("translate(0px, 0px) scale(1)")
    expect(hasText("Ganze Karte")).toBe(false)

    // Calling zoomViewport directly with that off-image letterbox point never pushes the picture out of frame.
    const content = { x: 163, y: 0, width: 64, height: 320 }
    const directView = zoomViewport("frame", content, { width: 390, height: 320 }, pin!)
    expect(directView).toEqual({ scale: 1, tx: 0, ty: 0 })
    expect(directView.tx + content.x * directView.scale).toBeLessThan(390)

    // Edge tap 1px outside the left image border (clientX = 162) stays unzoomed with legacy coords.
    vi.advanceTimersByTime(300)
    perform(() => area().onClick({ clientX: 162, clientY: 160 }))
    expect(pin!.x).toBeCloseTo((162 - legacyLeft) / legacyWidth, 5)
    expect(byTestId("hotspot-stage").style.transform).toBe("translate(0px, 0px) scale(1)")
    expect(hasText("Ganze Karte")).toBe(false)

    // Edge tap right on the left image border (clientX = 163) starts 2.5x zoom inside win [115, 275].
    vi.advanceTimersByTime(300)
    perform(() => area().onClick({ clientX: 163, clientY: 160 }))
    expect(pin!.x).toBeCloseTo((163 - legacyLeft) / legacyWidth, 5)
    expect(hasText("Ganze Karte")).toBe(true)
    const stageTransform = byTestId("hotspot-stage").style.transform
    expect(stageTransform).toContain("scale(2.5)")
    const match = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(stageTransform)
    expect(match).not.toBeNull()
    const tx = Number(match![1])
    // Scaled image [tx + 163*2.5, tx + 227*2.5] must cover zoom window [115, 275] completely.
    expect(tx + 163 * 2.5).toBeCloseTo(115, 5)
    expect(tx + 227 * 2.5).toBeCloseTo(275, 5)

    // Tapping in the clipped-out left margin (10, 160) while zoomed does not move the pin outside win.
    const zoomedPin = pin
    vi.advanceTimersByTime(300)
    perform(() => area().onClick({ clientX: 10, clientY: 160 }))
    expect(pin).toEqual(zoomedPin)

    // Edge tap right on the right image border (clientX = 227) also zooms cleanly.
    render(<Probe key="right-edge" hotspotSpace="frame" imageUrl="/media/narrow-100x500-r.webp" />)
    perform(() => area().onClick({ clientX: 227, clientY: 160 }))
    expect(pin!.x).toBeCloseTo((227 - legacyLeft) / legacyWidth, 5)
    expect(hasText("Ganze Karte")).toBe(true)
    expect(byTestId("hotspot-stage").style.transform).toContain("scale(2.5)")
  })

  it("uses_inward_marker_at_flush_edges_and_keeps_stored_pin", () => {
    // 200x500 image in 1000x500 frame -> flush at top (y=0) and bottom (y=500).
    frameBox = { left: 0, top: 0, width: 1000, height: 500 }
    picture = { naturalWidth: 200, naturalHeight: 500 }
    render(<Probe start={{ x: 0.5, y: 0.02 }} hotspotSpace="image" imageUrl="/media/flush-top.webp" />)

    press("ArrowUp")
    press("ArrowUp")
    expect(pin).toEqual({ x: 0.5, y: 0 })

    const topPin = byTestId("hotspot-pin")
    expect(topPin["data-pin-edge"]).toBe("top")
    expect(topPin.style.top).toBe(0)
    expect(topPin.style.transform).toBe("translate(-50%,0)")
    perform(() => byTestId("hotspot-submit").onClick())
    expect(submit).toHaveBeenCalledWith({ x: 0.5, y: 0 })

    // 400x300 image in 400x300 frame -> flush on all four sides.
    frameBox = { left: 0, top: 0, width: 400, height: 300 }
    picture = { naturalWidth: 400, naturalHeight: 300 }
    render(<Probe key="left" start={{ x: 0.01, y: 0.5 }} hotspotSpace="image" imageUrl="/media/flush-all.webp" />)
    press("ArrowLeft")
    expect(pin).toEqual({ x: 0, y: 0.5 })
    expect(byTestId("hotspot-pin")["data-pin-edge"]).toBe("left")
    expect(byTestId("hotspot-pin").style.transform).toBe("translate(0,-50%)")

    render(<Probe key="right" start={{ x: 0.99, y: 0.5 }} hotspotSpace="image" imageUrl="/media/flush-all-r.webp" />)
    press("ArrowRight")
    expect(pin).toEqual({ x: 1, y: 0.5 })
    expect(byTestId("hotspot-pin")["data-pin-edge"]).toBe("right")
    expect(byTestId("hotspot-pin").style.transform).toBe("translate(-100%,-50%)")

    render(<Probe key="tl" start={{ x: 0, y: 0 }} hotspotSpace="image" imageUrl="/media/flush-all-tl.webp" />)
    expect(byTestId("hotspot-pin")["data-pin-edge"]).toBe("top-left")
    expect(byTestId("hotspot-pin").style.transform).toBe("translate(0,0)")

    render(<Probe key="tr" start={{ x: 1, y: 0 }} hotspotSpace="image" imageUrl="/media/flush-all-tr.webp" />)
    expect(byTestId("hotspot-pin")["data-pin-edge"]).toBe("top-right")
    expect(byTestId("hotspot-pin").style.transform).toBe("translate(-100%,0)")

    render(<Probe key="bottom" start={{ x: 0.5, y: 1 }} hotspotSpace="image" imageUrl="/media/flush-all-b.webp" />)
    expect(byTestId("hotspot-pin")["data-pin-edge"]).toBe("none")
    expect(byTestId("hotspot-pin").style.transform).toBe("translate(-50%,-100%)")
  })

  it("fits the zoom window to narrow 200x500 maps in both image and frame spaces", () => {
    const narrowContent = { x: 400, y: 0, width: 200, height: 500 }
    const wideFrame = { width: 1000, height: 500 }

    for (const space of ["image", "frame"] as const) {
      // A point near the left edge of the 200x500 map (u = 0.05 in image, or x = 0.39875 in 16:9 frame)
      const center = space === "image" ? { x: 0.05, y: 0.4 } : { x: 0.3875 + 0.05 * 0.225, y: 0.4 }
      const win = zoomWindow(space, narrowContent, wideFrame, center)
      const view = zoomViewport(space, narrowContent, wideFrame, center)

      expect(win).toEqual({ x: 250, y: 0, width: 500, height: 500 })
      // Scaled image (200 * 2.5 = 500) must span [win.x, win.x + win.width] with zero blank margins inside win.
      const scaledLeft = view.tx + narrowContent.x * view.scale
      const scaledRight = view.tx + (narrowContent.x + narrowContent.width) * view.scale
      expect(scaledLeft).toBeCloseTo(win.x, 5)
      expect(scaledRight).toBeCloseTo(win.x + win.width, 5)
      expect(view.ty + narrowContent.y * view.scale).toBeLessThanOrEqual(win.y)
      expect(view.ty + (narrowContent.y + narrowContent.height) * view.scale).toBeGreaterThanOrEqual(win.y + win.height)
    }
  })

  it("uses the live transformed stage box when a second tap arrives mid-transition", () => {
    frameBox = { left: 0, top: 0, width: 1000, height: 500 }
    picture = { naturalWidth: 400, naturalHeight: 400 }
    render(<Probe hotspotSpace="image" />)

    // First tap at (0.30, 0.40) -> target zoom is 2.5x, but mid-animation browser reports 1.75x at tx=-300, ty=-125.
    perform(() => area().onClick({ clientX: 400, clientY: 200 }))
    vi.stubGlobal("getComputedStyle", () => ({ transform: "matrix(1.75, 0, 0, 1.75, -300, -125)" }))
    stageBox = { left: -300, top: -125, width: 1750, height: 875 }

    // Aim for image (0.304, 0.402) inside the currently painted 1.75x stage:
    // content in stage = { x: 437.5, width: 875, height: 875 } -> clientX = -300 + 437.5 + 0.304 * 875 = 403.5
    // clientY = -125 + 0.402 * 875 = 226.75
    vi.advanceTimersByTime(300)
    perform(() => area().onClick({ clientX: 403.5, clientY: 226.75 }))
    expect(Math.abs(pin!.x - 0.304)).toBeLessThanOrEqual(0.005)
    expect(Math.abs(pin!.y - 0.402)).toBeLessThanOrEqual(0.005)
  })

  it.each(["pointer", "click"])("ignores a second %s tap after placing or refining a zoomed pin", (kind) => {
    picture = { naturalWidth: 1000, naturalHeight: 500 }
    render(<Probe hotspotSpace="image" />)

    const tap = (clientX = 300) => {
      const event = { clientX, clientY: 200, pointerId: 1, target: {} }
      if (kind === "pointer") {
        perform(() => area().onPointerDown(event))
        perform(() => area().onPointerUp(event))
      }
      perform(() => area().onClick(event))
    }
    tap()
    const first = pin
    expect(first).toEqual({ x: 0.3, y: 0.4 })
    vi.advanceTimersByTime(299)
    tap()
    expect(pin).toEqual(first)
    vi.advanceTimersByTime(1)
    tap()
    expect(pin).not.toEqual(first)
    const refined = pin
    vi.advanceTimersByTime(299)
    tap(310)
    expect(pin).toEqual(refined)
    vi.advanceTimersByTime(1)
    tap(310)
    expect(pin).not.toEqual(refined)
  })

  it("ignores the second tap at the edge of a letterboxed map", () => {
    render(<Probe hotspotSpace="frame" />)
    perform(() => area().onClick({ clientX: 399, clientY: 250 }))
    const edgePin = pin
    expect(edgePin).not.toBeNull()
    expect(hasText("Ganze Karte")).toBe(false)

    vi.advanceTimersByTime(299)
    perform(() => area().onClick({ clientX: 401, clientY: 250 }))
    expect(pin).toEqual(edgePin)
    expect(hasText("Ganze Karte")).toBe(false)

    vi.advanceTimersByTime(1)
    perform(() => area().onClick({ clientX: 401, clientY: 250 }))
    expect(pin).not.toEqual(edgePin)
    expect(hasText("Ganze Karte")).toBe(true)
  })

  it("keeps tracking the pointer that started the zoom", () => {
    picture = { naturalWidth: 1000, naturalHeight: 500 }
    render(<Probe hotspotSpace="image" />)
    const event = { clientX: 300, clientY: 200, pointerId: 1, target: {} }
    perform(() => area().onPointerDown(event))
    perform(() => area().onPointerMove({ ...event, clientX: 360 }))
    expect(pin).toEqual({ x: 0.36, y: 0.4 })
    perform(() => area().onPointerUp(event))

    vi.advanceTimersByTime(300)
    perform(() => area().onPointerDown(event))
    const zoomedPin = pin
    perform(() => area().onPointerMove({ ...event, clientX: 360 }))
    expect(pin).not.toEqual(zoomedPin)
    perform(() => area().onPointerUp(event))
  })

  it("first pointerdown tap + immediate synthetic click keeps pin at tapped spot", () => {
    frameBox = { left: 0, top: 0, width: 1000, height: 500 }
    picture = { naturalWidth: 1000, naturalHeight: 500 }
    render(<Probe hotspotSpace="image" />)
    perform(() => {
      area().onPointerDown({ clientX: 300, clientY: 200, pointerId: 1, target: {} })
      area().onPointerUp({ clientX: 300, clientY: 200, pointerId: 1, target: {} })
      area().onClick({ clientX: 300, clientY: 200 })
    })
    expect(pin).toEqual({ x: 0.3, y: 0.4 })
  })

  it("arrow_keys_move_the_pin", () => {
    frameBox = { left: 0, top: 0, width: 1000, height: 500 }
    picture = { naturalWidth: 200, naturalHeight: 500 }
    render(<Probe hotspotSpace="image" />)

    for (const id of ["moveLeft", "moveUp", "moveDown", "moveRight", "fineSteps"]) {
      expect(maybeTestId(`hotspot-${id}`)).toHaveLength(0)
    }

    // Pointer tap must NOT reveal keyboard controls
    perform(() => {
      area().onPointerDown({ clientX: 500, clientY: 250, pointerId: 1, target: {} })
      area().onFocus({ target: area().ref.current, currentTarget: area().ref.current })
      area().onPointerUp({ clientX: 500, clientY: 250, pointerId: 1, target: {} })
    })
    expect(maybeTestId("hotspot-moveLeft")).toHaveLength(0)

    // Keyboard focus reveals all four arrows and "Kleine Schritte"
    focusVisible = true
    perform(() => area().onFocus({ target: area().ref.current, currentTarget: area().ref.current }))
    for (const id of ["moveLeft", "moveUp", "moveDown", "moveRight", "fineSteps"]) {
      expect(maybeTestId(`hotspot-${id}`)).toHaveLength(1)
    }
    expect(hasText("Kleine Schritte")).toBe(true)

    // Arrow keys move by 0.01 (or 0.05 with Shift); start at (0.5, 0.5) when unset
    render(<Probe key="arrow" hotspotSpace="image" imageUrl="/media/arrow.webp" />)
    focusVisible = true
    perform(() => area().onFocus({ target: area().ref.current, currentTarget: area().ref.current }))
    expect(press("ArrowRight")).toHaveBeenCalled()
    expect(pin).toEqual({ x: 0.5, y: 0.5 })
    press("ArrowRight")
    press("ArrowUp")
    expect(pin).toEqual({ x: 0.51, y: 0.49 })
    press("ArrowLeft", { shiftKey: true })
    press("ArrowDown", { shiftKey: true })
    expect(pin).toEqual({ x: 0.46, y: 0.54 })

    perform(() => {
      const wrapper = find((p) => p["data-testid"] === "hotspot-controls-scope")
      wrapper.onBlur({ relatedTarget: null })
    })
    expect(maybeTestId("hotspot-moveLeft")).toHaveLength(0)
  })

  it("broken_image_offers_reload", () => {
    picture = { naturalWidth: 0, naturalHeight: 0 }
    render(<Probe hotspotSpace="image" />)
    expect(findAll((p) => p.role === "alert")).toHaveLength(0)

    perform(() => image().onError())
    expect(findAll((p) => p.role === "alert")).toHaveLength(1)
    expect(hasText("Das Bild konnte nicht geladen werden.")).toBe(true)
    expect(hasText("Bild erneut laden")).toBe(true)
    press("ArrowLeft")
    expect(byTestId("hotspot-submit").disabled).toBe(true)
    expect(imageNodes).toBe(1)

    perform(() => byTestId("hotspot-reload").onClick())
    expect(imageNodes).toBe(2)
    expect(image().src).toBe("/media/karte.webp")
    expect(findAll((p) => p.role === "alert")).toHaveLength(0)
    expect(focused).toContain("hotspot-image")

    picture = { naturalWidth: 200, naturalHeight: 500 }
    perform(() => image().onLoad())
    press("ArrowLeft")
    expect(pin).toEqual({ x: 0.5, y: 0.5 })
    expect(byTestId("hotspot-submit").disabled).toBe(false)
  })

  it("keeps zoom on reconnect of the same question and resets on a new question", () => {
    frameBox = { left: 0, top: 0, width: 1000, height: 500 }
    picture = { naturalWidth: 400, naturalHeight: 400 }
    render(<Probe hotspotSpace="image" questionStartAtServerMs={1000} questionText="Wo liegt Bern?" />)
    perform(() => area().onClick({ clientX: 400, clientY: 200 }))
    expect(hasText("Ganze Karte")).toBe(true)

    // Re-deliver same question as a new object -> stays zoomed
    render(<Probe hotspotSpace="image" questionStartAtServerMs={1000} questionText="Wo liegt Bern?" start={pin} />)
    expect(hasText("Ganze Karte")).toBe(true)

    // New question on the same map image -> resets zoom
    render(<Probe hotspotSpace="image" questionStartAtServerMs={2000} questionText="Wo liegt Zürich?" start={null} />)
    expect(hasText("Ganze Karte")).toBe(false)
  })
})
