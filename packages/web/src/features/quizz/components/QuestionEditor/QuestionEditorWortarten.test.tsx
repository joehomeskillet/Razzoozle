import { createInstance } from "i18next"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import quizzDe from "@razzoozle/web/locales/de/quizz.json"

import {
  button,
  choice,
  cleanup,
  click,
  editor,
  find,
  findAll,
  mountEditor,
  perform,
  setupDom,
} from "../__tests__/editorHarness"
import QuestionEditorWortarten from "./QuestionEditorWortarten"

const question = choice("Bestimme die Wortarten", [], {
  type: "wortarten",
  sentence: "Rennt Paul?",
  tokens: ["Rennt", "Paul"],
  posSet: ["Verb", "Nomen"],
  solutions: [0, 1],
  disabledTokens: [1],
})

const mount = async (current = question) => {
  const i18n = createInstance()
  await i18n.init({ lng: "de", resources: { de: { quizz: quizzDe } } })
  mountEditor(
    <I18nextProvider i18n={i18n}>
      <QuestionEditorWortarten />
    </I18nextProvider>,
    [current],
  )
}

const changeSentence = (value: string) => {
  const field = find((props) => typeof props.rows === "number")
  perform(() => field.onChange({ target: { value } }))
}

beforeEach(setupDom)
afterEach(cleanup)

const selectOptions = (select: { children?: unknown[] }) =>
  (select.children ?? []).flat() as Array<{ props: { value: number; children: string } }>

it.each(["Nomen", "Eigenname"])("keeps the saved POS labels on mount (%s)", async (label) => {
  await mount({ ...question, posSet: ["Verb", label] })

  const { posSet, solutions } = editor.currentQuestion
  expect(solutions?.map((index) => posSet?.[index])).toEqual(["Verb", label])
  const select = find((props) => props["data-testid"] === "wortarten-editor-pos-1")
  const selected = selectOptions(select).find((option) => option.props.value === select.value)
  expect(selected?.props.children).toBe(label)
  expect(editor.isDirty).toBe(false)
  expect(findAll((props) => props.role === "status")).toHaveLength(0)
})

it("updates the sentence and its word list in one edit", async () => {
  await mount()

  changeSentence("Rennt heute Paul?")

  expect(editor.currentQuestion).toMatchObject({
    sentence: "Rennt heute Paul?",
    tokens: ["Rennt", "heute", "Paul"],
    posSet: ["Verb", "Nomen"],
    solutions: [0, -1, 1],
    disabledTokens: [2],
  })
  const insertedSelect = find((props) => props["data-testid"] === "wortarten-editor-pos-1")
  expect(insertedSelect.value).toBe(-1)
  expect(
    selectOptions(insertedSelect).find((option) => option.props.value === -1)?.props.children,
  ).toBe(quizzDe.wortarten.selectLabel)
  expect(editor.isDirty).toBe(true)
})

it("reactivates the remaining words after deleting the last active word", async () => {
  await mount()

  changeSentence("Paul?")

  expect(editor.currentQuestion).toMatchObject({
    sentence: "Paul?",
    tokens: ["Paul"],
    solutions: [1],
    disabledTokens: [],
  })
  expect(find((props) => props["data-testid"] === "wortarten-editor-pos-0").disabled).toBe(false)
})

it("gives each last-word warning its full three seconds", async () => {
  await mount()
  vi.useFakeTimers()
  try {
    const reject = () => click(find((props) => props["data-testid"] === "wortarten-editor-disable-0"))
    const advance = (ms: number) => perform(() => vi.advanceTimersByTime(ms))
    reject()
    advance(2900)
    reject()
    advance(100)
    expect(findAll((props) => props.role === "alert")).toHaveLength(1)
    advance(2900)
    expect(findAll((props) => props.role === "alert")).toHaveLength(0)
  } finally {
    vi.useRealTimers()
  }
})

it("keeps Paul's assignment while typing and deleting a word before it", async () => {
  await mount()

  const word = "heute "
  const edit = (inserted: string) => {
    changeSentence(`Rennt ${inserted}Paul?`)
    expect(editor.currentQuestion.tokens).toEqual(
      inserted === word ? ["Rennt", "heute", "Paul"] : ["Rennt", `${inserted}Paul?`],
    )
  }

  for (let length = 1; length <= word.length; length++) edit(word.slice(0, length))
  expect(editor.currentQuestion).toMatchObject({ solutions: [0, -1, 1], disabledTokens: [2] })

  // Start the deletion from the updated list, as when returning to the field later.
  perform(() => find((props) => typeof props.rows === "number").onBlur())
  for (let length = word.length - 1; length > 0; length--) edit(word.slice(0, length))
  changeSentence("Rennt Paul?")
  expect(editor.currentQuestion).toMatchObject({
    tokens: ["Rennt", "Paul"],
    solutions: [0, 1],
    disabledTokens: [1],
  })
  expect(editor.isDirty).toBe(false)
})

it("can pick a standard POS missing from the saved set without reindexing other words", async () => {
  await mount({ ...question, posSet: ["Verb", "Eigenname"] })
  changeSentence("Rennt Paul")

  const select = find((props) => props["data-testid"] === "wortarten-editor-pos-0")
  const noun = selectOptions(select).find((option) => option.props.children === "Nomen")!
  expect(noun.props.value).toBeGreaterThan(1)
  perform(() => select.onChange({ target: { value: String(noun.props.value) } }))
  changeSentence("Rennt Paul!")

  click(find((props) => props["data-testid"] === "wortarten-editor-disable-1"))
  changeSentence("Rennt Paul!!")

  const { disabledTokens, posSet, solutions } = editor.currentQuestion
  expect(solutions?.map((index) => posSet?.[index])).toEqual(["Nomen", "Eigenname"])
  expect(disabledTokens).toEqual([])
  expect(editor.isDirty).toBe(true)
})

it("asks for the word class again when a saved unused word is switched on", async () => {
  // Saving stores 0 for unused words.
  await mount({ ...question, solutions: [0, 0], disabledTokens: [1] })

  click(find((props) => props["data-testid"] === "wortarten-editor-disable-1"))

  expect(editor.currentQuestion).toMatchObject({ solutions: [0, -1], disabledTokens: [] })
})

it("keeps the first word class when a word is switched off and on again", async () => {
  await mount({ ...question, posSet: ["Nomen", "Verb"], solutions: [1, 0], disabledTokens: [] })

  click(find((props) => props["data-testid"] === "wortarten-editor-disable-1"))
  click(find((props) => props["data-testid"] === "wortarten-editor-disable-1"))

  expect(editor.currentQuestion).toMatchObject({ solutions: [1, 0], disabledTokens: [] })
  expect(editor.isDirty).toBe(false)
})

it("shows no word class for a saved unused word", async () => {
  await mount({ ...question, solutions: [0, 0], disabledTokens: [1] })

  expect(find((props) => props["data-testid"] === "wortarten-editor-pos-1").value).toBe(-1)
  expect(editor.isDirty).toBe(false)
})

it("shows stale words without changing them until the user rebuilds the list", async () => {
  await mount({ ...question, sentence: "Anna singt" })

  expect(find((props) => props.role === "status").children).toBe(
    "Die Wortliste passt nicht mehr zum Satz.",
  )
  expect(editor.currentQuestion).toMatchObject({
    tokens: question.tokens,
    posSet: question.posSet,
    solutions: question.solutions,
    disabledTokens: question.disabledTokens,
  })
  expect(editor.isDirty).toBe(false)

  click(button("Wortliste neu bilden"))

  expect(editor.currentQuestion).toMatchObject({
    tokens: ["Anna", "singt"],
    solutions: [-1, -1],
    disabledTokens: [],
  })
  expect(findAll((props) => props.role === "status")).toHaveLength(0)
  expect(editor.isDirty).toBe(true)
})

it("keeps other words unassigned (-1) when tagging one word", async () => {
  await mount({
    ...question,
    sentence: "Die kleine Katze",
    tokens: ["Die", "kleine", "Katze"],
    posSet: ["Nomen", "Verb", "Artikel"],
    solutions: [-1, -1, -1],
    disabledTokens: [],
  })

  const select = find((props) => props["data-testid"] === "wortarten-editor-pos-2")
  perform(() => select.onChange({ target: { value: "0" } }))

  expect(editor.currentQuestion.solutions).toEqual([-1, -1, 0])
})
