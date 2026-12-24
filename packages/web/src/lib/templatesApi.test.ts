import i18next from "i18next"
import { afterEach, describe, expect, it, vi } from "vitest"
import deErrors from "../locales/de/errors.json"
import deManager from "../locales/de/manager.json"
import {
  createQuizFromTemplate,
  createTemplate,
  formatTemplateApiError,
  TemplateApiError,
  updateTemplate,
} from "./templatesApi"

const i18n = i18next.createInstance()
await i18n.init({
  lng: "de",
  resources: { de: { errors: deErrors, manager: deManager } },
})
const translateDe = (keys: string[]): string => i18n.t(keys)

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

  it.each([
    ["plain API text", 404, "Template not found"],
    ["an empty body", 401, ""],
    ["a key without translation", 400, "errors:quizz.doesNotExist"],
  ])("shows the localized fallback for %s", async (_name, status, body) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status, text: async () => body }),
    )

    const caught = await createQuizFromTemplate("tpl-bad").catch(
      (err: unknown) => err,
    )
    expect(
      formatTemplateApiError(caught, translateDe, "manager:templates.loadError"),
    ).toBe(deManager.templates.loadError)
  })
})
