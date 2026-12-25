import type { Question } from "@razzoozle/common/types/game"
import {
  cleanup,
  editor,
  find,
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
// The DOM shim has no layout; the zone on the picture is covered by
// e2e/drop-pin-editor.spec.ts.
vi.mock(
  "@razzoozle/web/features/game/components/answers/imageContain",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useObjectContainBox: () => ({
      content: { x: 0, y: 0, width: 0, height: 0 },
      frame: { width: 0, height: 0 },
      ready: false,
      measure: () => {},
    }),
  }),
)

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

  it("shows the clamped value once the field is left", () => {
    mountEditor(<QuestionEditorDropPin />, [question({ hotspots: [zone] })])

    type("x", "0.95")
    expect(field("x").value).toBe("0.95")
    perform(() => field("x").onBlur())
    expect(field("x").value).toBe(0.8)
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
