import type { Question } from "@razzoozle/common/types/game"
import {
  byLabel,
  cleanup,
  click,
  editor,
  find,
  findAll,
  mountEditor,
  perform,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import QuestionEditorDropPin from "../QuestionEditorDropPin"

vi.mock(
  "react-i18next",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).i18nMock,
)
// The DOM shim has no layout, so a portrait picture in a wide frame is given.
// Pointer and touch input is covered by e2e/drop-pin-editor.spec.ts.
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
    expect(field("x").value).toBe(0.2)
  })

  it("refuses a value that would leave the picture and names the range", () => {
    mountEditor(<QuestionEditorDropPin />, [question({ hotspots: [zone] })])

    type("x", "0.95")
    expect(field("x").value).toBe("0.95")
    expect(field("x")["aria-invalid"]).toBe(true)
    expect(findAll((p) => p.role === "alert")).toHaveLength(1)
    expect(editor.currentQuestion.hotspots).toEqual([zone])

    type("x", "0.8")
    expect(field("x")["aria-invalid"]).toBeUndefined()
    expect(findAll((p) => p.role === "alert")).toHaveLength(0)
    expect(editor.currentQuestion.hotspots?.[0]?.x).toBe(0.8)
  })

  it("stores the placeholder only after an explicit entry", () => {
    mountEditor(<QuestionEditorDropPin />, [question({})])
    expect(editor.currentQuestion.hotspots).toBeUndefined()

    type("x", "0.1")
    expect(editor.currentQuestion.hotspots).toEqual([
      { x: 0.1, y: 0.25, w: 0.25, h: 0.25 },
    ])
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
    expect(field("x").value).toBe(0.21)
    click(find((p) => p["data-testid"] === "droppin-add-zone"))
    expect(editor.currentQuestion.hotspots).toHaveLength(2)
    expect(editor.currentQuestion.hotspots?.[0]).toEqual(zone)
    expect(field("x").value).toBe(0.21)

    type("h", "0.3")
    expect(editor.currentQuestion.hotspots?.[0]).toEqual({ ...zone, h: 0.3 })

    press("Escape")
    expect(field("x").value).toBe(0.2)
    expect(editor.currentQuestion.hotspots?.[0]).toEqual({ ...zone, h: 0.3 })
  })

  it("is stored with Enter", () => {
    mountEditor(<QuestionEditorDropPin />, [question({ hotspots: [zone] })])

    press("ArrowRight")
    press("Enter")
    expect(editor.currentQuestion.hotspots).toEqual([{ ...zone, x: 0.21 }])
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
