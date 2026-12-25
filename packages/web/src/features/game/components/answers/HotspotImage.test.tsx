import {
  cleanup,
  find,
  findAll,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { HotspotImage, type PinPoint } from "./HotspotImage"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { x?: number; y?: number }) =>
      opts?.x === undefined ? key : `${key} ${opts.x}/${opts.y}`,
  }),
}))
// The DOM shim has no layout, so a measured picture is given.
vi.mock("./imageContain", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useObjectContainBox: () => ({
    content: { x: 400, y: 0, width: 200, height: 500 },
    frame: { width: 1000, height: 500 },
    ready: true,
    measure: () => {},
  }),
}))

let pin: PinPoint | null
const submit = vi.fn()

const Question = ({ start = null, disabled = false }: {
  start?: PinPoint | null
  disabled?: boolean
}) => {
  const [value, setValue] = useState(start)
  pin = value
  return (
    <HotspotImage
      value={value}
      onChange={setValue}
      onSubmit={submit}
      disabled={disabled}
      imageUrl="/media/karte.webp"
      coordSpace="image"
    />
  )
}

const byTestId = (id: string) => find((p) => p["data-testid"] === id)
const area = () => byTestId("hotspot-image")
const press = (key: string, modifiers: object = {}) => {
  const preventDefault = vi.fn()
  perform(() => area().onKeyDown({ key, preventDefault, ...modifiers }))
  return preventDefault
}

beforeEach(() => {
  setupDom()
  submit.mockClear()
})
afterEach(cleanup)

describe("HotspotImage keyboard", () => {
  it("is a focusable, labelled widget with a key hint", () => {
    render(<Question />)

    expect(area().tabIndex).toBe(0)
    expect(area().role).toBe("application")
    expect(area()["aria-label"]).toBe("game:dropPin.prompt")
    expect(find((p) => p.id === area()["aria-describedby"]).children).toBe(
      "game:dropPin.keyboardHint",
    )
  })

  it("places the pin in the centre, moves it, and unlocks submit", () => {
    render(<Question />)
    expect(byTestId("hotspot-submit").disabled).toBe(true)

    expect(press("ArrowRight")).toHaveBeenCalled()
    expect(pin).toEqual({ x: 0.5, y: 0.5 })
    expect(byTestId("hotspot-submit").disabled).toBe(false)

    press("ArrowRight")
    press("ArrowUp")
    expect(pin).toEqual({ x: 0.51, y: 0.49 })

    press("ArrowLeft", { shiftKey: true })
    press("ArrowDown", { shiftKey: true })
    expect(pin).toEqual({ x: 0.46, y: 0.54 })
    expect(find((p) => p["aria-live"] === "polite").children).toBe(
      "game:dropPin.pinPosition 46/54",
    )
  })

  it("stops at the picture edge", () => {
    render(<Question start={{ x: 0.98, y: 0.02 }} />)

    press("ArrowRight", { shiftKey: true })
    press("ArrowUp", { shiftKey: true })
    expect(pin).toEqual({ x: 1, y: 0 })
  })

  it("leaves other keys and browser shortcuts alone", () => {
    render(<Question />)

    expect(press("Tab")).not.toHaveBeenCalled()
    expect(press("ArrowLeft", { altKey: true })).not.toHaveBeenCalled()
    expect(pin).toBeNull()
  })

  it("is locked after submitting", () => {
    render(<Question start={{ x: 0.2, y: 0.2 }} disabled />)

    press("ArrowRight")
    expect(pin).toEqual({ x: 0.2, y: 0.2 })
    expect(area().tabIndex).toBe(-1)
  })
})

describe("HotspotImage switch access", () => {
  const activate = (id: string) => {
    expect(byTestId(id).disabled).toBe(false)
    perform(() => byTestId(id).onClick())
  }

  it("places, moves and submits the pin with buttons alone", () => {
    render(<Question />)
    expect(byTestId("hotspot-submit").disabled).toBe(true)
    expect(byTestId("hotspot-moveLeft")["aria-label"]).toBe(
      "game:dropPin.moveLeft",
    )

    activate("hotspot-moveLeft")
    expect(pin).toEqual({ x: 0.5, y: 0.5 })

    activate("hotspot-moveLeft")
    activate("hotspot-moveUp")
    expect(pin).toEqual({ x: 0.45, y: 0.45 })

    activate("hotspot-fineSteps")
    expect(byTestId("hotspot-fineSteps")["aria-pressed"]).toBe(true)
    activate("hotspot-moveRight")
    activate("hotspot-moveDown")
    expect(pin).toEqual({ x: 0.46, y: 0.46 })

    activate("hotspot-submit")
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it("locks the buttons after submitting", () => {
    render(<Question start={{ x: 0.2, y: 0.2 }} disabled />)

    for (const id of ["moveLeft", "moveUp", "moveDown", "moveRight", "fineSteps"])
      expect(byTestId(`hotspot-${id}`).disabled).toBe(true)
  })
})

describe("HotspotImage pointer", () => {
  it("stops dragging when the browser cancels the gesture", () => {
    render(<Question start={{ x: 0.2, y: 0.2 }} />)
    // The event target is only asked for its box and its picture.
    const box = { left: 0, top: 0, width: 1000, height: 500 }
    const at = (clientX: number, clientY: number) => ({
      clientX,
      clientY,
      pointerId: 1,
      target: {},
    })
    const frame = area().ref.current
    frame.getBoundingClientRect = () => box
    frame.querySelector = () => ({ naturalWidth: 200, naturalHeight: 500 })

    perform(() => area().onPointerDown(at(500, 250)))
    perform(() => area().onPointerMove(at(520, 250)))
    expect(pin).toEqual({ x: 0.6, y: 0.5 })

    perform(() => area().onPointerCancel(at(520, 250)))
    perform(() => area().onPointerMove(at(580, 250)))
    expect(pin).toEqual({ x: 0.6, y: 0.5 })
    expect(findAll((p) => p["data-testid"] === "hotspot-pin")).toHaveLength(1)
  })
})
