import type { SoloQuestion } from "@razzoozle/common/types/game"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { PhoneQuestion } from "../../phone/states/PhoneQuestion"
import { loadAnswerField } from "../../phone/answers/PhoneAnswers"
import { PhoneSoloQuestion } from "../../phone/solo/PhoneSoloQuestion"

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useEvent: vi.fn(),
  useSocket: () => ({ socket: { emit: vi.fn() } }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "de" } }),
}))

const slider = {
  question: "How much?",
  type: "slider" as const,
  min: 0,
  max: 0.5,
  time: 20,
}

/** Attributes of the rendered range input. */
const rangeInput = (markup: string) => {
  const tag = (/<input[^>]*type="range"[^>]*>/.exec(markup))?.[0] ?? ""
  const attribute = (name: string) =>
    Number((new RegExp(` ${name}="([^"]*)"`).exec(tag))?.[1])

  return {
    min: attribute("min"),
    max: attribute("max"),
    step: attribute("step"),
    value: attribute("value"),
  }
}

describe("slider without a step", () => {
  beforeAll(async () => {
    await loadAnswerField("slider")
  })

  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    ["live", () => <PhoneQuestion data={{ ...slider, totalPlayer: 1 }} />],
    [
      "solo",
      () => (
        <PhoneSoloQuestion
          quizzId="quiz"
          question={{ ...slider, cooldown: 0 } as SoloQuestion}
          footer={null}
        />
      ),
    ],
  ])("can reach the target 0.5 in a range up to 0.5 (%s)", (_mode, element) => {
    const input = rangeInput(renderToStaticMarkup(element()))

    expect(input).toEqual({ min: 0, max: 0.5, step: 0.01, value: 0.25 })
  })
})
