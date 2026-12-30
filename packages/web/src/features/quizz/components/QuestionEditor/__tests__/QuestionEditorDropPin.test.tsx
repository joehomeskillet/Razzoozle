import type { Question } from "@razzoozle/common/types/game"
import {
  byLabel,
  cleanup,
  click,
  editor,
  find,
  findAll,
  hasText,
  mountEditor,
  perform,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import QuestionEditorDropPin from "../QuestionEditorDropPin"
import QuestionEditorMedia from "../QuestionEditorMedia"

vi.mock(
  "react-i18next",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).i18nMock,
)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).socketContextMock,
)
// The DOM shim has no layout, so a portrait picture in a wide frame is given.
// Real touch input is covered by e2e/drop-pin-editor.spec.ts.
vi.mock(
  "@razzoozle/web/features/game/components/answers/imageContain",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useObjectContainBox: () => ({
      content: { x: 400, y: 0, width: 200, height: 500 },
      frame: { width: 1000, height: 500 },
      ready: true,
      measure: () => {},
    }),
  }),
)
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({ open, description, onConfirm, onOpenChange }: {
    open: boolean
    description: string
    onConfirm: () => void
    onOpenChange: (_open: boolean) => void
  }) =>
    open ? (
      <div role="alertdialog" aria-description={description}>
        <button aria-label="cancel" onClick={() => onOpenChange(false)} />
        <button
          aria-label="confirm"
          onClick={() => {
            onConfirm()
            onOpenChange(false)
          }}
        />
      </div>
    ) : null,
}))

const zone = { x: 0.2, y: 0.2, w: 0.2, h: 0.2 }
const question = (extra: Partial<Question>): Question => ({
  type: "drop-pin",
  question: "Wo?",
  media: { type: "image", url: "/media/karte.webp" },
  hotspotSpace: "image",
  cooldown: 5,
  time: 20,
  ...extra,
})
const field = (key: string) => find((p) => p["data-testid"] === `droppin-${key}-0`)
// The fields show percent. Typing "80" stores 0.8.
const type = (key: string, value: string) =>
  perform(() => field(key).onChange({ target: { value } }))

beforeEach(setupDom)
afterEach(cleanup)

describe("drop-pin number fields", () => {
  it("keeps a cleared field empty until it is left and never stores the gap", () => {
    mountEditor(<QuestionEditorDropPin />, [question({ hotspots: [zone] })])

    type("x", "")
    expect(field("x").value).toBe("")
    expect(editor.currentQuestion.hotspots).toEqual([zone])

    perform(() => field("x").onBlur())
    expect(field("x").value).toBe("20")
  })

  it("refuses a value that would leave the picture and names the range", () => {
    mountEditor(<QuestionEditorDropPin />, [question({ hotspots: [zone] })])

    type("x", "95")
    expect(field("x").value).toBe("95")
    expect(field("x")["aria-invalid"]).toBe(true)
    expect(findAll((p) => p.role === "alert")).toHaveLength(1)
    expect(editor.currentQuestion.hotspots).toEqual([zone])

    type("x", "80")
    expect(field("x")["aria-invalid"]).toBeUndefined()
    expect(findAll((p) => p.role === "alert")).toHaveLength(0)
    expect(editor.currentQuestion.hotspots?.[0]?.x).toBe(0.8)
  })

  it("shows the first zone only when it is part of the question", () => {
    mountEditor(<QuestionEditorDropPin />, [question({})])
    expect(editor.currentQuestion.hotspots).toBeUndefined()
    expect(findAll((p) => p["data-testid"] === "drop-pin-zone-0")).toHaveLength(0)
    expect(findAll((p) => p["data-testid"] === "droppin-x-0")).toHaveLength(0)

    perform(() => find((p) => p["data-testid"] === "droppin-add-zone").onClick())
    expect(editor.currentQuestion.hotspots).toEqual([
      { x: 0.25, y: 0.25, w: 0.25, h: 0.25 },
    ])
    expect(field("x").value).toBe("25")
  })
})

describe("drop-pin step by step", () => {
  const picked = () => findAll((p) => p["data-testid"] === "droppin-add-zone")

  it("without_a_picture_choosing_one_is_the_only_button", () => {
    mountEditor(<QuestionEditorDropPin media={<QuestionEditorMedia />} />, [question({ media: undefined })])

    expect(hasText("dropPin.chooseFirst")).toBe(true)
    expect(hasText("dropPin.draw")).toBe(false)
    const buttons = findAll((p) => !!p.onClick)
    expect(buttons.map((p) => p["data-testid"])).toEqual(["media-upload"])
    expect(hasText("quizz:dropPin.choose")).toBe(true)
  })

  it.each(["video", "audio"] as const)("a %s question starts like one without a medium and keeps it", (type) => {
    const media = { type, url: "/media/alt.mp4" }
    mountEditor(<QuestionEditorDropPin media={<QuestionEditorMedia />} />, [question({ media })])

    expect(findAll((p) => !!p.onClick).map((p) => p["data-testid"])).toEqual(["media-upload"])
    expect(findAll((p) => p.src === media.url)).toEqual([])
    expect(hasText("quizz:dropPin.choose")).toBe(true)
    expect(editor.currentQuestion.media).toEqual(media)
  })

  it("offers numbers first and another area only after the first", () => {
    mountEditor(<QuestionEditorDropPin />, [question({})])

    expect(hasText("dropPin.draw")).toBe(true)
    expect(hasText("dropPin.addZone")).toBe(false)
    expect(hasText("dropPin.byNumbers")).toBe(true)
    click(picked()[0]!)

    expect(editor.currentQuestion.hotspots).toHaveLength(1)
    expect(hasText("dropPin.area 1")).toBe(true)
    expect(hasText("dropPin.byNumbers")).toBe(true)
    expect(hasText("dropPin.addZone")).toBe(true)
  })
})

describe("drop-pin keyboard draft", () => {
  const press = (key: string) =>
    perform(() =>
      find((p) => p["data-testid"] === "drop-pin-zone-0").onKeyDown({
        key,
        preventDefault: () => {},
      }),
    )

  it("is not stored by other actions and can still be discarded", () => {
    mountEditor(<QuestionEditorDropPin />, [question({ hotspots: [zone] })])

    press("ArrowRight")
    expect(field("x").value).toBe("21")
    click(find((p) => p["data-testid"] === "droppin-add-zone"))
    expect(editor.currentQuestion.hotspots).toHaveLength(2)
    expect(editor.currentQuestion.hotspots?.[0]).toEqual(zone)
    expect(field("x").value).toBe("21")

    type("h", "30")
    expect(editor.currentQuestion.hotspots?.[0]).toEqual({ ...zone, h: 0.3 })

    press("Escape")
    expect(field("x").value).toBe("20")
    expect(editor.currentQuestion.hotspots?.[0]).toEqual({ ...zone, h: 0.3 })
  })

  it("is stored with Enter", () => {
    mountEditor(<QuestionEditorDropPin />, [question({ hotspots: [zone] })])

    press("ArrowRight")
    press("Enter")
    expect(editor.currentQuestion.hotspots).toEqual([{ ...zone, x: 0.21 }])
  })
})

describe("drop-pin pointer drag", () => {
  // The picture covers 400 to 600 by 0 to 500, the zone 440 to 480 by 100 to 200.
  const part = (id: string) => find((p) => p["data-testid"] === `drop-pin-${id}`)
  const event = (clientX: number, clientY: number) => ({
    clientX,
    clientY,
    pointerId: 1,
    preventDefault: () => {},
    stopPropagation: () => {},
  })
  const down = (id: string, x: number, y: number) =>
    perform(() => part(id).onPointerDown(event(x, y)))
  const move = (x: number, y: number) =>
    perform(() => part("canvas").onPointerMove(event(x, y)))
  const up = (x: number, y: number) =>
    perform(() => part("canvas").onPointerUp(event(x, y)))
  const press = (key: string) =>
    perform(() => part("zone-0").onKeyDown({ key, preventDefault: () => {} }))

  it("blocks native selection when drawing a zone on the picture", () => {
    const create = document.createElement.bind(document)
    vi.spyOn(document, "createElement").mockImplementation((tag) => {
      const element = create(tag)
      if (tag === "div") {
        element.querySelector = vi.fn().mockReturnValue({ naturalWidth: 200, naturalHeight: 500 })
        element.getBoundingClientRect = vi.fn().mockReturnValue({ left: 0, top: 0, width: 1000, height: 500 })
      }
      return element
    })
    mountEditor(<QuestionEditorDropPin />, [question({})])
    const preventDefault = vi.fn()
    perform(() => part("canvas").onPointerDown({ ...event(450, 100), preventDefault }))
    move(500, 200)
    up(500, 200)
    expect(editor.currentQuestion.hotspots).toEqual([{ x: 0.25, y: 0.2, w: 0.25, h: 0.2 }])
    expect(preventDefault).toHaveBeenCalledOnce()
  })

  it("stores only the drag and keeps the keyboard draft open for Escape", () => {
    mountEditor(<QuestionEditorDropPin />, [question({ hotspots: [zone] })])

    press("ArrowRight")
    down("zone-0-resize-s", 460, 200)
    move(460, 250)
    up(460, 250)
    expect(editor.currentQuestion.hotspots).toEqual([{ ...zone, h: 0.3 }])
    expect(field("x").value).toBe("21")

    press("Escape")
    expect(field("x").value).toBe("20")
    expect(field("h").value).toBe("30")
    expect(editor.currentQuestion.hotspots).toEqual([{ ...zone, h: 0.3 }])
  })

  it("does not store a keyboard draft with a drag of the first added zone", () => {
    mountEditor(<QuestionEditorDropPin />, [question({})])
    perform(() => find((p) => p["data-testid"] === "droppin-add-zone").onClick())

    press("ArrowRight")
    down("zone-0-resize-s", 475, 250)
    move(475, 300)
    up(475, 300)
    expect(editor.currentQuestion.hotspots).toEqual([
      { x: 0.25, y: 0.25, w: 0.25, h: 0.35 },
    ])
  })

  it.each([
    ["zone-0-move", 460, 150],
    ["zone-0-resize-e", 480, 150],
  ])("drops a drag of %s that ends beside the picture", (id, x, y) => {
    mountEditor(<QuestionEditorDropPin />, [question({ hotspots: [zone] })])

    down(id, x, y)
    move(x + 20, y)
    expect(field(id.endsWith("move") ? "x" : "w").value).toBe("30")
    move(700, y)
    expect([field("x").value, field("w").value]).toEqual(["20", "20"])
    up(700, y)
    expect(editor.currentQuestion.hotspots).toEqual([zone])

    // Also when the last move was still on the picture.
    down(id, x, y)
    move(x + 20, y)
    up(700, y)
    expect(editor.currentQuestion.hotspots).toEqual([zone])

    // Back on the picture the drag counts again.
    down(id, x, y)
    move(700, y)
    move(x + 20, y)
    up(x + 20, y)
    expect(editor.currentQuestion.hotspots).not.toEqual([zone])
  })
})

describe("switch to picture coordinates", () => {
  const onPicture = { x: 0.4, y: 0.2, w: 0.1, h: 0.2 }
  const inMargin = { x: 0.05, y: 0.2, w: 0.1, h: 0.2 }
  const start = (hotspots: Question["hotspots"]) => {
    mountEditor(<QuestionEditorDropPin />, [question({ hotspotSpace: undefined, hotspots })])
    click(find((p) => p["data-testid"] === "drop-pin-use-image-space"))
  }
  const converted = [{ x: 0, y: 0.2, w: 0.5, h: 0.2 }]

  it("names the zones it would delete and waits for the confirmation", () => {
    start([inMargin, onPicture])
    const dialog = find((p) => p.role === "alertdialog")
    expect(dialog["aria-description"]).toContain("dropPin.zoneLabel 1")
    expect(dialog["aria-description"]).not.toContain("dropPin.zoneLabel 2")
    expect(editor.currentQuestion.hotspots).toEqual([inMargin, onPicture])

    click(byLabel("cancel"))
    expect(findAll((p) => p.role === "alertdialog")).toHaveLength(0)
    expect(editor.currentQuestion.hotspots).toEqual([inMargin, onPicture])
    expect(editor.currentQuestion.hotspotSpace).toBeUndefined()

    click(find((p) => p["data-testid"] === "drop-pin-use-image-space"))
    click(byLabel("confirm"))
    expect(editor.currentQuestion.hotspots).toEqual(converted)
    expect(editor.currentQuestion.hotspotSpace).toBe("image")
  })

  it("switches at once when every zone lies on the picture", () => {
    start([onPicture])
    expect(findAll((p) => p.role === "alertdialog")).toHaveLength(0)
    expect(editor.currentQuestion.hotspots).toEqual(converted)
  })
})
