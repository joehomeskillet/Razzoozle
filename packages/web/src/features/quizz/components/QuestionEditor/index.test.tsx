// The real question canvas: what survives when the media card is taken away.
import { EVENTS } from "@razzoozle/common/constants"
import type { Question } from "@razzoozle/common/types/game"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import QuestionEditorAIAssist from "@razzoozle/web/features/quizz/components/QuestionEditorAIAssist"
import {
  button,
  choice,
  cleanup,
  click,
  editor,
  emitted,
  find,
  findAll,
  fire,
  focused,
  mountEditor,
  perform,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { adoptPendingEntry } from "@razzoozle/web/features/quizz/pendingEntry"
import { buildTypePatch } from "@razzoozle/web/features/quizz/questionTypeTransition"
import { QuizzEditorProvider } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import { act, type PropsWithChildren, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import QuestionEditor from "."

let alertOnOpenChange: ((_open: boolean) => void) | undefined
let alertOnCloseAutoFocus: ((_event: Event) => void) | undefined
vi.mock("@radix-ui/react-alert-dialog", () => ({
  Root: ({
    open,
    onOpenChange,
    children,
  }: PropsWithChildren<{ open: boolean; onOpenChange: (_open: boolean) => void }>) => {
    alertOnOpenChange = onOpenChange
    return open ? <div>{children}</div> : null
  },
  Portal: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Overlay: () => null,
  Content: ({
    children,
    onCloseAutoFocus,
  }: PropsWithChildren<{ onCloseAutoFocus?: (_event: Event) => void }>) => {
    alertOnCloseAutoFocus = onCloseAutoFocus
    return <div role="alertdialog">{children}</div>
  },
  Title: ({ children }: PropsWithChildren) => <h2>{children}</h2>,
  Description: ({ children }: PropsWithChildren) => <p>{children}</p>,
  Cancel: ({ children }: PropsWithChildren) => (
    <span onClick={() => alertOnOpenChange?.(false)}>{children}</span>
  ),
  Action: ({ children }: PropsWithChildren) => children,
}))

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
vi.mock("motion/react", () => ({
  motion: {
    div: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  },
  useReducedMotion: () => true,
}))
vi.mock(
  "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorConfig",
  () => ({ default: () => <QuestionEditorAIAssist /> }),
)
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div>{children}</div> : null,
}))

// The DOM shim has no layout to measure a picture in.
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

const PROMPT = "quizz:question.media.aiPromptPlaceholder"

const typeInto = (placeholder: string, value: string) =>
  perform(() =>
    find((p) => p.placeholder === placeholder).onChange({ target: { value } }),
  )
const openMedia = (source: string) => {
  click(find((p) => p.id === "media-picker-trigger"))
  click(button(source))
}
const openAi = () => openMedia("quizz:question.media.generateImage")
const chooseFile = async () => {
  openMedia("quizz:media.device")
  const file = new File(["x"], "igel.png", { type: "image/png" })
  await act(async () => {
    find((p) => p.type === "file").onChange({ target: { files: [file], value: file.name } })
  })
}

beforeEach(() => {
  setupDom()
  useManagerStore.setState({ config: { imageAiConfigured: true, textAiConfigured: true } as ManagerConfig })
})
afterEach(() => {
  cleanup()
  useManagerStore.setState({ config: null })
})

it("leaves the main landmark to the page around it", () => {
  const html = renderToStaticMarkup(
    <QuizzEditorProvider>
      <QuestionEditor />
    </QuizzEditorProvider>,
  )
  expect(html).toContain("quizz:canvas.questionText")
  expect(html).not.toContain("<main")
})

it("staggers only the opening slide and fades the next answer block immediately", () => {
  mountEditor(<QuestionEditor />, [choice("A"), choice("B")])
  const animated = (name: string) => findAll((p) => String(p.className).split(" ").includes(name))
  expect(animated("animate-console-enter")).toHaveLength(3)
  perform(() => editor.updateQuestion(0, buildTypePatch(editor.currentQuestion, "vokabelliste")))
  expect(animated("animate-answer-in")).toHaveLength(1)
  expect(animated("animate-console-enter")).toHaveLength(0)
})

it("keeps a running image generation while the question is a word list", () => {
  mountEditor(<QuestionEditor />, [choice("A")])
  openAi()
  typeInto(PROMPT, "Igel")
  click(button("quizz:question.media.generate"))

  perform(() =>
    editor.updateQuestion(0, buildTypePatch(editor.currentQuestion, "vokabelliste")),
  )
  expect(findAll((p) => p.placeholder === PROMPT)).toEqual([])
  fire(EVENTS.MANAGER.IMAGE_GENERATED, { url: "/media/igel.webp" })

  expect(editor.currentQuestion.media).toEqual({
    type: "image",
    url: "/media/igel.webp",
  })
})

describe("media requested before the word list becomes questions", () => {
  const replyToManagerUpload = () => {
    const uploads = emitted(EVENTS.MEDIA.UPLOAD)
    expect(uploads).toHaveLength(1)
    const { filename } = uploads[0] as { filename: string }
    const savedFilename = `${filename.slice(0, -4)}-9ce1f56a.webp`
    const url = `/media/questions/${savedFilename}`

    fire(EVENTS.MEDIA.UPLOAD_SUCCESS)
    expect(emitted(EVENTS.MEDIA.LIST)).toHaveLength(1)
    fire(EVENTS.MEDIA.DATA, [{ filename: savedFilename, url, category: "questions", type: "image" }])

    return url
  }

  const requests = {
    "generated image": {
      start: () => {
        openAi()
        typeInto(PROMPT, "Igel")
        click(button("quizz:question.media.generate"))
      },
      answer: () => {
        const url = "/media/igel.webp"
        fire(EVENTS.MANAGER.IMAGE_GENERATED, { url })
        return url
      },
    },
    upload: {
      start: () => {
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
        return chooseFile()
      },
      answer: replyToManagerUpload,
    },
  }

  it.each([
    { kind: "generated image", arrives: "before" },
    { kind: "generated image", arrives: "after" },
    { kind: "upload", arrives: "before" },
    { kind: "upload", arrives: "after" },
  ] as const)("keeps the $kind that arrives $arrives the replacement", async ({ kind, arrives }) => {
    const { start, answer } = requests[kind]
    mountEditor(<QuestionEditor />, [choice("A"), choice("B")])
    await start()
    perform(() =>
      editor.updateQuestion(0, buildTypePatch(editor.currentQuestion, "vokabelliste")),
    )
    typeInto("quizz:vokabel.wordPlaceholder", "Igel")
    typeInto("quizz:vokabel.translationPlaceholder", "hérisson")
    click(button("quizz:vokabel.addRow"))
    perform(() =>
      findAll((p) => p.placeholder === "quizz:vokabel.wordPlaceholder")[1].onChange({
        target: { value: "Hund" },
      }),
    )
    perform(() =>
      findAll((p) => p.placeholder === "quizz:vokabel.translationPlaceholder")[1].onChange({
        target: { value: "chien" },
      }),
    )

    const earlyUrl = arrives === "before" ? answer() : undefined
    click(button("quizz:vokabel.createQuestions"))
    const url = earlyUrl ?? answer()

    expect(editor.questions.map((q) => [q.question, q.media?.url])).toEqual([
      ["Igel", url],
      ["Hund", undefined],
      ["B", undefined],
    ])
    expect(new Set(editor.questions.map((q) => q.id)).size).toBe(3)
  })

  it("sends a file that is still being read during the replacement", async () => {
    let read = () => {}
    vi.stubGlobal(
      "FileReader",
      class {
        result = "data:image/png;base64,AA=="
        onload = () => {}
        readAsDataURL() {
          read = () => this.onload()
        }
      },
    )
    mountEditor(<QuestionEditor />, [choice("A")])
    await chooseFile()
    perform(() =>
      editor.updateQuestion(0, buildTypePatch(editor.currentQuestion, "vokabelliste")),
    )
    typeInto("quizz:vokabel.wordPlaceholder", "Igel")
    typeInto("quizz:vokabel.translationPlaceholder", "hérisson")
    click(button("quizz:vokabel.createQuestions"))
    expect(emitted(EVENTS.MEDIA.UPLOAD)).toEqual([])
    perform(() => read())
    const url = replyToManagerUpload()

    expect(editor.currentQuestion.media?.url).toBe(url)
  })
})

it.each(["before", "after"])(
  "does not offer an AI text that arrives %s the word list replaced its question",
  (arrives) => {
    const TOPIC = "manager:ai.generate.topicPlaceholder"
    const answer = () =>
      fire(EVENTS.AI.QUESTION_GENERATED, {
        question: { type: "type-answer", question: "KI", acceptedAnswers: ["x"], cooldown: 5, time: 20 },
      })
    mountEditor(<QuestionEditor />, [
      { type: "type-answer", question: "A", acceptedAnswers: ["a"], cooldown: 5, time: 20 },
    ])
    click(button("manager:ai.generate.title"))
    typeInto(TOPIC, "Tiere")
    click(button("manager:ai.generate.requestQuestion"))
    if (arrives === "before") answer()
    perform(() =>
      editor.updateQuestion(0, buildTypePatch(editor.currentQuestion, "vokabelliste")),
    )
    typeInto("quizz:vokabel.wordPlaceholder", "Igel")
    typeInto("quizz:vokabel.translationPlaceholder", "hérisson")
    click(button("quizz:vokabel.createQuestions"))
    if (arrives === "after") answer()

    expect(findAll((p) => p.placeholder === TOPIC)).toHaveLength(1)
    expect(findAll((p) => p.children === "manager:ai.generate.preview.replaceQuestion")).toEqual([])
    expect(editor.currentQuestion).toMatchObject({ question: "Igel", acceptedAnswers: ["hérisson"] })
  },
)

it("picture_step_focuses_the_canvas_after_the_upload", async () => {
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
  mountEditor(<QuestionEditor />, [
    { type: "drop-pin", question: "Wo?", hotspotSpace: "image", time: 20, cooldown: 5 },
  ])
  expect(findAll((p) => p["data-testid"] === "question-media-card")).toEqual([])
  expect(findAll((p) => p["data-testid"] === "drop-pin-canvas")).toEqual([])

  await chooseFile()
  const { filename } = emitted(EVENTS.MEDIA.UPLOAD)[0] as { filename: string }
  fire(EVENTS.MEDIA.UPLOAD_SUCCESS, { url: `/media/questions/${filename.slice(0, -4)}-9ce1f56a.webp` })

  expect(findAll((p) => p["data-testid"] === "drop-pin-canvas")).toHaveLength(1)
  expect(focused).toContain("drop-pin-canvas")
  expect(button("quizz:dropPin.change")).toBeTruthy()
})

const applySuggestion = (suggestion: object) => {
  click(button("manager:ai.generate.title"))
  typeInto("manager:ai.generate.topicPlaceholder", "Tiere")
  click(button("manager:ai.generate.requestQuestion"))
  fire(EVENTS.AI.QUESTION_GENERATED, { question: { question: "KI", type: editor.currentQuestion.type, ...suggestion } })
  click(button("manager:ai.generate.preview.replaceQuestion"))
}
const removeLast = (label: string) =>
  click(findAll((p) => String(p["aria-label"]).startsWith(label)).at(-1)!, { detail: 1 })
const undoOffers = () => findAll((p) => p.children === "quizz:editor.undo").length
const pair = (label: string) => ({ label, options: ["x", "y"], correctIndex: 0 })
const slot = (option: string) => ({ options: [option, "y"], correctIndex: 0 })
const items = (...labels: string[]) => ({
  items: labels.map((label) => ({ id: label, label })), correctOrder: labels,
})
const ANSWER = "quizz:typeAnswer.removeAcceptedAnswer"

// With the same number of entries as before, the old offer would bring the removed one into the new question.
it.each([
  ["type-answer", ANSWER, { acceptedAnswers: ["a", "b", "c"] }, { acceptedAnswers: ["d", "e"] }],
  ["sentence-builder", "quizz:sentenceBuilder.removeChunk", { chunks: ["Ich", "gehe", "heim"] }, { chunks: ["Hund", "bellt"] }],
  ["sequencing", "quizz:sequencing.removeItem", items("a", "b", "c"), items("d", "e")],
  ["fill-blank", "quizz:fillBlank.removeOption", { segments: ["1", "2", "3"], slots: [slot("a"), slot("b")] }, { segments: ["4", "5"], slots: [slot("d")] }],
  ["matching", "quizz:matching.removeItem", { leftItems: [pair("a"), pair("b"), pair("c")] }, { leftItems: [pair("d"), pair("e")] }],
] as const)("an AI suggestion for %s ends the offer to bring a removed entry back", (type, label, current, suggestion) => {
  mountEditor(<QuestionEditor />, [
    { question: "Q", type, time: 20, cooldown: 5, ...current } as unknown as Question,
  ])
  removeLast(label)
  expect(undoOffers()).toBe(1)

  applySuggestion(suggestion)
  expect(undoOffers()).toBe(0)
  expect(adoptPendingEntry(editor.currentQuestion).question).toMatchObject(suggestion)
})

it("shows the suggested sentence, and a chunk removed from it stays away", () => {
  const sentence = () => find((p) => p["data-testid"] === "sentence-builder-sentence")
  mountEditor(<QuestionEditor />, [{ question: "Q", type: "sentence-builder", chunks: ["Ich", "bin", "da"], time: 20, cooldown: 5 }])
  perform(() => sentence().onChange({ target: { value: "Ich gehe heim" } }))
  applySuggestion({ chunks: ["Der", "Hund", "bellt"] })
  expect(sentence().value).toBe("Der Hund bellt")

  removeLast("quizz:sentenceBuilder.removeChunk")
  expect(adoptPendingEntry(editor.currentQuestion).question.chunks).toEqual(["Der", "Hund"])
})

it("asks via AlertDialog before discarding typed question text when creating questions from a vocabulary list", () => {
  mountEditor(<QuestionEditor />, [choice("A")])
  perform(() =>
    editor.updateQuestion(0, buildTypePatch(editor.currentQuestion, "vokabelliste")),
  )
  typeInto("quizz:question.placeholder", "Tiernamen")
  typeInto("quizz:vokabel.wordPlaceholder", "Igel")
  typeInto("quizz:vokabel.translationPlaceholder", "hérisson")

  click(button("quizz:vokabel.createQuestions"))

  // Dialog is open and replacement has not happened yet.
  expect(findAll((p) => p.role === "alertdialog")).toHaveLength(1)
  expect(editor.currentQuestion.type as string).toBe("vokabelliste")
  expect(editor.currentQuestion.question).toBe("Tiernamen")

  // Cancelling keeps the vocabulary list and typed question text.
  click(button("common:cancel"))
  expect(findAll((p) => p.role === "alertdialog")).toEqual([])
  expect(editor.currentQuestion.type as string).toBe("vokabelliste")
  expect(editor.currentQuestion.question).toBe("Tiernamen")

  // Confirming replaces the list with the individual type-answer questions.
  click(button("quizz:vokabel.createQuestions"))
  click(button("quizz:vokabel.replaceConfirmButton"))
  expect(findAll((p) => p.role === "alertdialog")).toEqual([])
  expect(editor.questions.map((q) => [q.type, q.question, q.acceptedAnswers])).toEqual([
    ["type-answer", "Igel", ["hérisson"]],
  ])
})

it("returns focus to the create button after the vocabulary confirm dialog is cancelled", () => {
  mountEditor(<QuestionEditor />, [choice("A")])
  perform(() =>
    editor.updateQuestion(0, buildTypePatch(editor.currentQuestion, "vokabelliste")),
  )
  typeInto("quizz:question.placeholder", "Tiernamen")
  typeInto("quizz:vokabel.wordPlaceholder", "Igel")
  typeInto("quizz:vokabel.translationPlaceholder", "hérisson")
  const createButtonId = button("quizz:vokabel.createQuestions").id as string

  click(button("quizz:vokabel.createQuestions"))
  click(button("common:cancel"))
  // Radix calls this when the dialog closes, by Cancel or by Escape alike.
  const preventDefault = vi.fn()
  const event = { preventDefault } as unknown as Event
  perform(() => alertOnCloseAutoFocus?.(event))

  expect(createButtonId).toBeTruthy()
  expect(preventDefault).toHaveBeenCalled()
  expect(focused).toEqual([createButtonId])
})
