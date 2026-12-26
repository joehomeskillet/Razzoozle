// Which question gets the media: late replies, half-typed URLs, deleted slides.
import { EVENTS } from "@razzoozle/common/constants"
import {
  button,
  choice,
  cleanup,
  click,
  connection,
  editor,
  emitted,
  find,
  findAll,
  fire,
  focused,
  hasText,
  mountEditor,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { QuizzEditorProvider } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import QuestionEditorMedia from "./QuestionEditorMedia"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock("react-hot-toast", () => ({ default: toast }))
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
vi.mock("@razzoozle/web/features/quizz/components/MediaPickerModal", () => ({
  default: () => null,
}))

const { MANAGER } = EVENTS
const GENERATE = "quizz:question.media.generate"
const MORE = "quizz:question.media.more"
const input = (placeholder: string) =>
  find((p) => p.placeholder === placeholder)
const type = (placeholder: string, value: string) => {
  if (!findAll((p) => p.placeholder === placeholder).length) click(button(MORE))
  perform(() => input(placeholder).onChange({ target: { value } }))
}
const typePrompt = (value: string) =>
  type("quizz:question.media.aiPromptPlaceholder", value)
const typeUrl = (value: string) =>
  type("quizz:question.mediaUrlPlaceholder", value)
const media = () => editor.questions.map((q) => q.media?.url)

beforeEach(setupDom)
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("generated and uploaded images", () => {
  it("reach the question they were requested for", () => {
    mountEditor(<QuestionEditorMedia />, [
      choice("A"),
      choice("B", ["a", "b"], {
        media: { type: "image", url: "/media/b.webp" },
      }),
    ])
    typePrompt("Igel")
    click(button(GENERATE))

    perform(() => editor.setCurrentIndex(1))
    fire(MANAGER.IMAGE_GENERATED, { url: "/media/igel.webp" })

    expect(media()).toEqual(["/media/igel.webp", "/media/b.webp"])
  })

  it("block a second request on another question until the reply", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A"), choice("B")])
    typePrompt("Igel")
    click(button(GENERATE))

    perform(() => editor.setCurrentIndex(1))
    typePrompt("Fuchs")
    expect(button(GENERATE).disabled).toBe(true)
    click(button(GENERATE))
    expect(emitted(MANAGER.GENERATE_IMAGE)).toEqual([{ prompt: "Igel" }])

    fire(MANAGER.IMAGE_GENERATED, { url: "/media/igel.webp" })
    // The prompt being typed for B survives the reply for A.
    expect(input("quizz:question.media.aiPromptPlaceholder").value).toBe(
      "Fuchs",
    )
    click(button(GENERATE))
    expect(emitted(MANAGER.GENERATE_IMAGE)).toHaveLength(2)
  })

  it("are dropped with a notice when the question was deleted", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A"), choice("B")])
    typePrompt("Igel")
    click(button(GENERATE))

    perform(() => editor.removeQuestion(0))
    fire(MANAGER.IMAGE_GENERATED, { url: "/media/igel.webp" })

    expect(media()).toEqual([undefined])
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "quizz:question.media.targetGone",
    )
  })

  const chooseImage = () => {
    vi.stubGlobal(
      "FileReader",
      class {
        result = "data:image/png;base64,AA=="
        onload = () => {}
        readAsDataURL() {
          this.onload()
        }
      },
    )
    perform(() =>
      find((p) => p.type === "file").onChange({
        target: { files: [{ name: "a.png", size: 10 }], value: "a.png" },
      }),
    )
  }

  it("uploads manager images to the library and applies the matching asset to the original question", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A"), choice("B")])
    chooseImage()

    const uploads = emitted(EVENTS.MEDIA.UPLOAD)
    expect(uploads).toEqual([
      expect.objectContaining({
        category: "questions",
        dataUrl: "data:image/png;base64,AA==",
      }),
    ])
    expect(emitted(MANAGER.SUBMIT_UPLOAD_IMAGE)).toEqual([])
    const { filename } = uploads[0] as { filename: string }
    const savedFilename = `${filename.slice(0, -4)}-9ce1f56a.webp`
    const url = `/media/questions/${savedFilename}`

    perform(() => editor.setCurrentIndex(1))
    fire(EVENTS.MEDIA.UPLOAD_SUCCESS)
    expect(emitted(EVENTS.MEDIA.LIST)).toHaveLength(1)
    const other = {
      filename: "a-20da061b.webp",
      url: "/media/questions/a-20da061b.webp",
      category: "questions",
      type: "image",
    }
    fire(EVENTS.MEDIA.DATA, [other])
    expect(media()).toEqual([undefined, undefined])

    fire(EVENTS.MEDIA.DATA, [other, { ...other, filename: savedFilename, url }])

    expect(media()).toEqual([url, undefined])
  })

  it("applies a stored upload although the library cannot be read", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    chooseImage()
    const [{ filename }] = emitted(EVENTS.MEDIA.UPLOAD) as { filename: string }[]
    const url = `/media/questions/${filename.slice(0, -4)}-9ce1f56a.webp`

    // The confirmation of another upload and a failed list change nothing.
    fire(EVENTS.MEDIA.UPLOAD_SUCCESS, { url: "/media/generated/b-1.webp" })
    fire(EVENTS.MEDIA.ERROR, "errors:media.loadFailed")
    expect(media()).toEqual([undefined])

    fire(EVENTS.MEDIA.UPLOAD_SUCCESS, { url })
    fire(EVENTS.MEDIA.ERROR, "errors:media.loadFailed")
    expect(media()).toEqual([url])
    expect(emitted(EVENTS.MEDIA.LIST)).toEqual([])
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("releases a manager upload when its asset does not arrive", () => {
    vi.useFakeTimers()
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    chooseImage()
    fire(EVENTS.MEDIA.UPLOAD_SUCCESS)
    fire(EVENTS.MEDIA.DATA, [])

    perform(() => vi.runOnlyPendingTimers())

    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.timeout")
    chooseImage()
    expect(emitted(EVENTS.MEDIA.UPLOAD)).toHaveLength(2)
  })

  it("keeps the public submission upload path", () => {
    render(
      <QuizzEditorProvider isManager={false}>
        <QuestionEditorMedia />
      </QuizzEditorProvider>,
    )
    chooseImage()

    expect(emitted(MANAGER.SUBMIT_UPLOAD_IMAGE)).toEqual([
      { filename: "a.png", dataUrl: "data:image/png;base64,AA==" },
    ])
    expect(emitted(EVENTS.MEDIA.UPLOAD)).toEqual([])
  })

  it("can be requested again after the connection dropped", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    typePrompt("Igel")
    click(button(GENERATE))

    connection.isConnected = false
    perform(() => editor.setSubject("x"))
    connection.isConnected = true
    perform(() => editor.setSubject("y"))
    click(button(GENERATE))

    expect(emitted(MANAGER.GENERATE_IMAGE)).toHaveLength(2)
  })

  it("does not overwrite manually added media when a late AI image or upload arrives", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    typePrompt("Igel")
    click(button(GENERATE))

    // User manually sets an image URL before the AI image arrives.
    typeUrl("https://example.org/manual.png")
    click(button("quizz:question.media.image"))
    expect(editor.currentQuestion.media).toEqual({
      type: "image",
      url: "https://example.org/manual.png",
    })

    fire(MANAGER.IMAGE_GENERATED, { url: "/media/igel.webp" })

    expect(editor.currentQuestion.media).toEqual({
      type: "image",
      url: "https://example.org/manual.png",
    })
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "quizz:question.media.targetChanged",
    )

    // Subsequent upload that gets replaced manually before completion is also rejected.
    toast.error.mockClear()
    chooseImage()
    const uploads = emitted(EVENTS.MEDIA.UPLOAD)
    const { filename } = uploads[0] as { filename: string }
    const savedFilename = `${filename.slice(0, -4)}-11112222.webp`
    const url = `/media/questions/${savedFilename}`

    click(button("quizz:question.media.removeImage"))
    fire(EVENTS.MEDIA.UPLOAD_SUCCESS)
    fire(EVENTS.MEDIA.DATA, [
      { filename: savedFilename, url, category: "questions", type: "image" },
    ])

    expect(editor.currentQuestion.media).toBeUndefined()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "quizz:question.media.targetChanged",
    )
  })
})

it.each([
  [GENERATE, GENERATE],
  ["quizz:question.media.enhanceButton", "quizz:question.media.enhancing"],
])("shows a running AI request (%s) again after a look at another slide", (start, running) => {
  mountEditor(<QuestionEditorMedia />, [choice("A"), choice("B")])
  const isOpen = () => findAll((p) => p["aria-expanded"] === true).length === 1
  typePrompt("Igel")
  click(button(start))

  perform(() => editor.setCurrentIndex(1))
  expect(isOpen()).toBe(false)
  perform(() => editor.setCurrentIndex(0))

  expect(isOpen()).toBe(true)
  expect(button(running).disabled).toBe(true)
})

it("only shows an improvement for the input it was requested for", () => {
  mountEditor(<QuestionEditorMedia />, [choice("A")])
  const enhance = () => click(button("quizz:question.media.enhanceButton"))
  const preview = () => findAll((p) => p.children === "quizz:question.media.enhancedLabel")

  typePrompt("Igel")
  enhance()
  fire(MANAGER.PROMPT_ENHANCED, { prompt: "Ein Igel im Wald" })
  expect(preview()).toHaveLength(1)
  typePrompt("Fuchs")
  expect(preview()).toHaveLength(0)

  enhance()
  typePrompt("Dachs")
  typePrompt("Fuchs")
  fire(MANAGER.PROMPT_ENHANCED, { prompt: "Ein Fuchs im Wald" })
  expect(preview()).toHaveLength(0)
})

describe("media URL", () => {
  it.each(["image", "video", "audio"] as const)("shows no URL field for an attached %s", (type) => {
    const media = { type, url: "https://example.org/media" }
    mountEditor(<QuestionEditorMedia />, [choice("A", ["a", "b"], { media })])

    expect(findAll((props) => props["data-testid"] === "media-url-input")).toEqual([])
    expect(editor.currentQuestion.media).toEqual(media)
  })

  it("is not part of the question before a type is chosen", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A")])

    typeUrl("https://example.org/a.mp3")
    expect(editor.currentQuestion.media).toBeUndefined()
    expect(editor.isDirty).toBe(true)

    click(button("quizz:question.media.audio"))
    expect(editor.currentQuestion.media).toEqual({
      type: "audio",
      url: "https://example.org/a.mp3",
    })
  })

  it("keeps a legacy medium while its URL field is being cleared", () => {
    mountEditor(<QuestionEditorMedia />, [
      choice("A", ["a", "b"], { media: { url: "https://example.org/a" } }),
    ])
    expect(input("quizz:question.mediaUrlPlaceholder").value).toBe(
      "https://example.org/a",
    )

    typeUrl("")

    expect(editor.currentQuestion.media).toEqual({ url: "https://example.org/a" })
    expect(input("quizz:question.mediaUrlPlaceholder").value).toBe("")

    click(button("quizz:question.media.removeMedia"))
    expect(editor.currentQuestion.media).toBeUndefined()
    expect(editor.currentQuestion.mediaUrlDraft).toBeUndefined()
  })

  it("does not carry the draft over to another question", () => {
    mountEditor(<QuestionEditorMedia />, [choice("A"), choice("B")])
    typeUrl("https://example.org/a.png")

    perform(() => editor.setCurrentIndex(1))
    click(button(MORE))

    expect(input("quizz:question.mediaUrlPlaceholder").value).toBe("")
    expect(
      findAll((p) => p.children === "quizz:question.media.chooseTypeHint"),
    ).toEqual([])
  })
})

it.each([
  "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "https://youtu.be/dQw4w9WgXcQ",
  "https://m.youtube.com/shorts/dQw4w9WgXcQ",
])("refuses the YouTube page %s and says why", (url) => {
  const REASON = "quizz:question.media.youtubeUnsupported"
  mountEditor(<QuestionEditorMedia />, [choice("A")])

  typeUrl(url)
  // The reason is there before any button is pressed, without an alarm.
  expect(find((p) => p.children === REASON).role).toBe("status")
  click(button("quizz:question.media.video"))

  expect(editor.currentQuestion.media).toBeUndefined()
  expect(find((p) => p.children === REASON).role).toBe("alert")
  expect(focused).toHaveLength(1)
})

it("only offers an image for the place in a picture", () => {
  mountEditor(<QuestionEditorMedia />, [choice("A", [], { type: "drop-pin" })])
  typeUrl("https://example.org/a.png")

  for (const type of ["video", "audio"]) expect(hasText(`quizz:question.media.${type}`)).toBe(false)
  click(button("quizz:question.media.image"))

  expect(editor.currentQuestion.media).toEqual({ type: "image", url: "https://example.org/a.png" })
  // The zones are drawn on the picture itself.
  expect(findAll((p) => p.src === "https://example.org/a.png")).toEqual([])
})

describe("broken media and rejected URL", () => {
  const image = (url: string) => ({ media: { type: "image" as const, url } })
  const alerts = () => findAll((p) => p.role === "alert")
  const shows = (url: string) => findAll((p) => p.src === url).length > 0

  it("replaces a medium that fails to load with a message until the URL changes", () => {
    mountEditor(<QuestionEditorMedia />, [
      choice("A", ["a", "b"], image("/media/gone.webp")),
    ])
    expect(alerts()).toEqual([])

    perform(() => find((p) => !!p.onErrorCapture).onErrorCapture())

    expect(alerts()).toHaveLength(1)
    expect(shows("/media/gone.webp")).toBe(false)
    // The way out stays.
    expect(button("quizz:question.media.removeImage")).toBeDefined()

    perform(() => editor.updateQuestion(0, image("/media/ok.webp")))

    expect(alerts()).toEqual([])
    expect(shows("/media/ok.webp")).toBe(true)
  })

  it("marks the URL field instead of asking to carry on", () => {
    const URL_FIELD = "quizz:question.mediaUrlPlaceholder"
    mountEditor(<QuestionEditorMedia />, [choice("A")])
    typeUrl("abc")

    click(button("quizz:question.media.image"))

    const field = input(URL_FIELD)
    expect(field["aria-invalid"]).toBe(true)
    expect(find((p) => p.id === field["aria-describedby"]).children).toBe(
      "errors:quizz.invalidMediaUrl",
    )
    expect(
      findAll((p) => p.children === "quizz:question.media.chooseTypeHint"),
    ).toEqual([])
    expect(toast.error).not.toHaveBeenCalled()
    expect(focused).toHaveLength(1)

    typeUrl("abcd")

    expect(input(URL_FIELD)["aria-invalid"]).toBeFalsy()
    expect(alerts()).toEqual([])
  })
})
