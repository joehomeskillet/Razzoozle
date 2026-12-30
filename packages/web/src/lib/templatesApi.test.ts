import i18next from "i18next"
import { afterEach, describe, expect, it, vi } from "vitest"
import deErrors from "../locales/de/errors.json"
import deManager from "../locales/de/manager.json"
import {
  createQuizFromTemplate,
  createTemplate,
  formatTemplateApiError,
  getTemplate,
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
  it("sends the loaded revision on save and uses the new revision for the next save", async () => {
    const body = { name: "Quiz", category: "math", description: "", tags: [], questions: [] }
    const reply = (tag: string) => new Response(JSON.stringify(body), { headers: { ETag: tag } })
    const fetch = vi.fn()
      .mockResolvedValueOnce(reply('"first"'))
      .mockResolvedValueOnce(reply('"second"'))
      .mockResolvedValueOnce(new Response("errors:quizz.conflict", { status: 409 }))
    vi.stubGlobal("fetch", fetch)

    await expect(getTemplate("tpl-versioned")).resolves.toMatchObject({ etag: '"first"' })
    await expect(updateTemplate("tpl-versioned", body)).resolves.toMatchObject({ etag: '"second"' })
    expect(new Headers(fetch.mock.calls[1][1].headers).get("If-Match")).toBe('"first"')
    await expect(updateTemplate("tpl-versioned", body)).rejects.toMatchObject({ key: "errors:quizz.conflict" })
    expect(new Headers(fetch.mock.calls[2][1].headers).get("If-Match")).toBe('"second"')
  })

  it("rejects a draft with no original ETag even after a fresh template load", async () => {
    const body = { name: "Quiz", category: "math", description: "", tags: [], questions: [] }
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { headers: { ETag: '"fresh"' } }))
    vi.stubGlobal("fetch", fetch)
    await getTemplate("tpl-legacy-draft")
    await expect(updateTemplate("tpl-legacy-draft", body, null)).rejects.toMatchObject({ key: "errors:quizz.conflict" })
    expect(fetch).toHaveBeenCalledOnce()
  })

  it("overwrites without a condition only when asked to, and goes on from the new version", async () => {
    const body = { name: "Quiz", category: "math", description: "", tags: [], questions: [] }
    const answer = (etag: string) => new Response(JSON.stringify(body), { headers: { ETag: etag } })
    const fetch = vi.fn().mockResolvedValueOnce(answer('"first"')).mockResolvedValueOnce(answer('"mine"')).mockResolvedValueOnce(answer('"next"'))
    vi.stubGlobal("fetch", fetch)
    await getTemplate("tpl-overwritten")
    await updateTemplate("tpl-overwritten", body, "")
    expect(new Headers(fetch.mock.calls[1][1].headers).has("If-Match")).toBe(false)
    await updateTemplate("tpl-overwritten", body)
    expect(new Headers(fetch.mock.calls[2][1].headers).get("If-Match")).toBe('"mine"')
  })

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
