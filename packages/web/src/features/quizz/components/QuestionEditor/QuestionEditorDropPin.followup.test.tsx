import {
  objectContainRect,
  pinBoxToFrame,
} from "@razzoozle/web/features/game/components/answers/imageContain"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { handleAtPoint, resizeHandlePx } from "./dropPinGeometry"
import QuestionEditorDropPin, { imageSpacePatch } from "./QuestionEditorDropPin"

const editor = vi.hoisted(() => ({
  ready: true,
  question: {} as {
    type?: string
    question?: string
    cooldown?: number
    time?: number
    media?: { url: string }
    hotspots?: { x: number; y: number; w: number; h: number }[]
    hotspotSpace?: "image" | "frame"
  },
}))

vi.mock("lucide-react", () => ({
  Minus: () => null,
  Plus: () => null,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
  }),
}))

vi.mock("@razzoozle/web/features/quizz/contexts/quizz-editor-context", () => ({
  useQuizzEditor: () => ({
    currentQuestion: editor.question,
    currentIndex: 0,
    updateQuestion: vi.fn(),
  }),
}))

vi.mock("@razzoozle/web/features/game/components/answers/imageContain", async () => {
  const actual = await vi.importActual<
    typeof import("@razzoozle/web/features/game/components/answers/imageContain")
  >("@razzoozle/web/features/game/components/answers/imageContain")
  return {
    ...actual,
    useObjectContainBox: () => ({
      content: { x: 0, y: 0, width: 1000, height: 1000 },
      frame: { width: 1000, height: 1000 },
      ready: editor.ready,
      measure: () => undefined,
    }),
  }
})

const narrow = { x: 0, y: 0, w: 0.022, h: 0.08 }
const frame = { width: 1000, height: 1000 }
const content = { x: 0, y: 0, width: 1000, height: 1000 }

describe("drop-pin editor follow-up", () => {
  beforeEach(() => {
    editor.ready = true
    editor.question = {
      type: "drop-pin",
      question: "Wo?",
      cooldown: 5,
      time: 20,
      media: { url: "https://example.test/portrait.jpg" },
      hotspots: [narrow],
    }
  })

  it("sizes the visible grips so the centre of a narrow zone stays a move target", () => {
    const html = renderToStaticMarkup(<QuestionEditorDropPin />)
    const box = pinBoxToFrame("frame", content, frame, narrow)
    expect(html).toContain(`data-hit-size="${resizeHandlePx(box.width, box.height)}"`)
    expect(html).toContain('data-testid="drop-pin-zone-0-resize-nw"')
    expect(html).not.toContain("size-6")
    expect(handleAtPoint(22, 80, 11, 40)).toBe("move")
  })

  it("offers an image-space switch only for a legacy zone", () => {
    const legacy = renderToStaticMarkup(<QuestionEditorDropPin />)
    expect(legacy).toContain('data-testid="drop-pin-use-image-space"')

    editor.question = { ...editor.question, hotspotSpace: "image" }
    const image = renderToStaticMarkup(<QuestionEditorDropPin />)
    expect(image).not.toContain("drop-pin-use-image-space")

    editor.ready = false
    editor.question = { ...editor.question, hotspotSpace: undefined }
    const waiting = renderToStaticMarkup(<QuestionEditorDropPin />)
    expect(waiting).not.toContain("drop-pin-use-image-space")
  })

  it("converts a portrait zone and drops a letterbox zone", () => {
    const picture = objectContainRect(1000, 500, 100, 200)
    const wide = { width: 1000, height: 500 }
    const covering = {
      x: picture.x / wide.width,
      y: picture.y / wide.height,
      w: picture.width / wide.width,
      h: picture.height / wide.height,
    }
    expect(
      imageSpacePatch(
        [covering, { x: 0.05, y: 0.4, w: 0.1, h: 0.2 }],
        picture,
        wide,
      ),
    ).toEqual({
      hotspotSpace: "image",
      hotspots: [{ x: 0, y: 0, w: 1, h: 1 }],
    })
  })
})
