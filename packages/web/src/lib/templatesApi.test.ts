import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  createQuizFromTemplate,
  createTemplate,
  formatTemplateApiError,
  TemplateApiError,
  updateTemplate,
} from "./templatesApi"

const here = dirname(fileURLToPath(import.meta.url))
const deErrors = JSON.parse(
  readFileSync(join(here, "../locales/de/errors.json"), "utf8"),
) as { quizz: Record<string, string> }

const translateDe = (key: string): string => {
  if (key.startsWith("errors:quizz.")) {
    const subKey = key.slice("errors:quizz.".length)
    return deErrors.quizz[subKey] ?? key
  }
  return key
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("templatesApi error key preservation and localization", () => {
  it("preserves backend errors:quizz.* key on createQuizFromTemplate and translates via caller", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => "errors:quizz.sliderStepPositive",
      }),
    )

    let caught: unknown
    try {
      await createQuizFromTemplate("tpl-bad")
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(TemplateApiError)
    expect((caught as TemplateApiError).key).toBe("errors:quizz.sliderStepPositive")
    expect(
      formatTemplateApiError(caught, translateDe, "manager:templates.loadError"),
    ).toBe(deErrors.quizz.sliderStepPositive)
  })

  it("preserves backend errors:quizz.* key on createTemplate and updateTemplate", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        text: async () => "errors:quizz.sliderStepPositive",
      }),
    )

    await expect(
      createTemplate({
        name: "Bad",
        category: "math",
        description: "",
        tags: [],
        questions: [],
      }),
    ).rejects.toMatchObject({ key: "errors:quizz.sliderStepPositive" })

    await expect(
      updateTemplate("tpl-bad", {
        name: "Bad",
        category: "math",
        description: "",
        tags: [],
        questions: [],
      }),
    ).rejects.toMatchObject({ key: "errors:quizz.sliderStepPositive" })
  })
})
