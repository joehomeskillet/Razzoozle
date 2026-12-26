import type { Question } from "@razzoozle/common/types/game"
import type { QuestionWithId } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import {
  cleanup,
  editor,
  find,
  hasText,
  mountEditor,
  perform,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import quizzDe from "@razzoozle/web/locales/de/quizz.json"
import { createInstance, type i18n as I18n } from "i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import QuestionEditorDropPin from "./QuestionEditorDropPin"
import QuestionPreview from "../QuestionPreview"

vi.mock("@razzoozle/web/components/AlertDialog", () => ({ default: () => null }))
vi.mock(
  "@razzoozle/web/features/game/components/answers/imageContain",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useObjectContainBox: () => ({
      content: { x: 0, y: 0, width: 1000, height: 1000 },
      frame: { width: 1000, height: 1000 },
      ready: true,
      measure: () => {},
    }),
  }),
)

const zone = { x: 0.2, y: 0.3, w: 0.4, h: 0.5 }
const question = (extra: Partial<Question> = {}): Question => ({
  type: "drop-pin",
  question: "Wo?",
  media: { type: "image", url: "/media/karte.webp" },
  hotspotSpace: "image",
  cooldown: 5,
  time: 20,
  hotspots: [zone],
  ...extra,
})

const german = async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["quizz"],
    resources: { de: { quizz: quizzDe } },
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  })
  return i18n
}

const percent = (key: string) =>
  find((props) => props["data-testid"] === `droppin-percent-${key}-0`).children

describe("Bildzone auf Deutsch", () => {
  let i18n: I18n

  beforeEach(async () => {
    setupDom()
    i18n = await german()
    mountEditor(
      <I18nextProvider i18n={i18n}>
        <QuestionEditorDropPin />
      </I18nextProvider>,
      [question()],
    )
  })

  afterEach(cleanup)

  it("beschriftet die Felder und zeigt Prozent, gespeichert bleibt 0 bis 1", () => {
    expect(hasText("Links")).toBe(true)
    expect(hasText("Oben")).toBe(true)
    expect(hasText("Breite")).toBe(true)
    expect(hasText("Höhe")).toBe(true)
    expect(percent("x")).toBe("20\u00a0%")
    expect(percent("y")).toBe("30\u00a0%")
    expect(percent("w")).toBe("40\u00a0%")
    expect(percent("h")).toBe("50\u00a0%")

    const readX = () => find((props) => props["data-testid"] === "droppin-x-0")
    expect(readX().value).toBe("20")
    expect(readX().min).toBe(0)
    expect(readX().max).toBe(60)
    perform(() => readX().onChange({ target: { value: "25" } }))

    const stored = editor.currentQuestion.hotspots?.[0]
    expect(readX().value).toBe("25")
    expect(stored).toEqual({ ...zone, x: 0.25 })
    expect(stored?.x).toBeGreaterThanOrEqual(0)
    expect(stored?.x).toBeLessThanOrEqual(1)
    expect(percent("x")).toBe("25\u00a0%")
  })
})

describe("Abgelehnte Bildzone", () => {
  const tight = { x: 0.2, y: 0.3, w: 0.25, h: 0.5 }

  beforeEach(async () => {
    setupDom()
    const i18n = await german()
    mountEditor(
      <I18nextProvider i18n={i18n}>
        <QuestionEditorDropPin />
      </I18nextProvider>,
      [question({ hotspots: [tight] })],
    )
  })

  afterEach(cleanup)

  it("zeigt bei maximal 75 Prozent den wirksamen Zonenwert statt 90", () => {
    const readX = () => find((props) => props["data-testid"] === "droppin-x-0")
    expect(readX().value).toBe("20")
    expect(readX().min).toBe(0)
    expect(readX().max).toBe(75)
    perform(() => readX().onChange({ target: { value: "90" } }))

    expect(readX().value).toBe("90")
    expect(editor.currentQuestion.hotspots?.[0]).toEqual(tight)
    expect(hasText("0 bis 75")).toBe(true)
    expect(percent("x")).toBe("20\u00a0%")
  })
})

describe("Vorschau Zone", () => {
  const preview = async (count: number) => {
    const i18n = await german()
    const hotspots = Array.from({ length: count }, () => ({
      x: 0.1,
      y: 0.1,
      w: 0.2,
      h: 0.2,
    }))
    const current = {
      id: "q1",
      question: "Wo?",
      cooldown: 5,
      time: 20,
      type: "drop-pin",
      media: { url: "https://example.test/bild.webp", type: "image" },
      hotspotSpace: "image",
      hotspots,
    } as QuestionWithId
    return renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <QuestionPreview question={current} />
      </I18nextProvider>,
    )
  }

  it("nennt eine Zone und mehrere Zonen", async () => {
    const one = await preview(1)
    const many = await preview(2)
    expect(one).toContain(">1 Zone<")
    expect(many).toContain(">2 Zonen<")
  })
})
