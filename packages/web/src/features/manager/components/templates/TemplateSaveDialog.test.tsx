import type { Question } from "@razzoozle/common/types/game"
import type { DialogPanelProps } from "@razzoozle/web/components/manager/DialogPanel"
import {
  createDomDocument,
  flushAct,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { createInstance, type ResourceKey } from "i18next"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { TemplateApiError } from "@razzoozle/web/lib/templatesApi"
import { TemplateSaveDialog } from "./TemplateSaveDialog"

const api = vi.hoisted(() => ({
  listTemplates: vi.fn(),
  getTemplate: vi.fn(),
  createTemplate: vi.fn(),
  updateTemplate: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}))

let lastDialogProps: Partial<DialogPanelProps> | null = null

vi.mock("@razzoozle/web/lib/templatesApi", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@razzoozle/web/lib/templatesApi")>()
  return {
    ...actual,
    listTemplates: api.listTemplates,
    getTemplate: api.getTemplate,
    createTemplate: api.createTemplate,
    updateTemplate: api.updateTemplate,
  }
})

vi.mock("react-hot-toast", () => ({
  default: {
    success: api.toastSuccess,
    error: api.toastError,
  },
}))

vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: (props: DialogPanelProps) => {
    lastDialogProps = props
    if (!props.open) return null
    return (
      <div role="dialog" aria-labelledby={props.titleId}>
        <h2 id={props.titleId}>{props.title}</h2>
        {props.children}
        {props.footer}
      </div>
    )
  },
}))

const localeFiles = import.meta.glob<ResourceKey>(
  "../../../../locales/*/{common,manager,errors}.json",
  { eager: true, import: "default" },
)

const buildI18n = async (lng = "de") => {
  const i18n = createInstance()
  const namespaces = ["common", "manager", "errors"]
  await i18n.init({
    lng,
    fallbackLng: false,
    ns: namespaces,
    resources: {
      [lng]: Object.fromEntries(
        namespaces.map((ns) => [
          ns,
          localeFiles[`../../../../locales/${lng}/${ns}.json`],
        ]),
      ),
    },
    interpolation: { escapeValue: false },
  })
  return i18n
}

const sampleQuestions: Question[] = [
  {
    type: "choice",
    question: "Welcher Fluss fliesst durch Bern?",
    answers: ["Aare", "Limmat"],
    solutions: [0],
    cooldown: 5,
    time: 20,
  },
  {
    type: "boolean",
    question: "Bern ist die Bundesstadt.",
    answers: ["Wahr", "Falsch"],
    solutions: [0],
    cooldown: 5,
    time: 15,
  },
]

const alpen = {
  id: "tpl-alpen",
  name: "Alpen",
  category: "custom",
  description: "",
  tags: [],
  questionCount: 1,
  canUse: true,
}

let root: Root
let container: DomElement

const descendants = (node: DomElement): DomElement[] =>
  node.children
    .filter(
      (child): child is DomElement =>
        !!child && typeof child === "object" && "tagName" in child,
    )
    .flatMap((child) => [child, ...descendants(child)])

const textOf = (node: unknown): string => {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (!node || typeof node !== "object") return ""
  const el = node as {
    nodeValue?: string
    textContent?: string
    children?: unknown[]
  }
  if (typeof el.nodeValue === "string") return el.nodeValue
  if (el.children?.length) return el.children.map(textOf).join("")
  return typeof el.textContent === "string" ? el.textContent : ""
}

const propsOf = (element: DomElement) => {
  const key = Object.keys(element).find((k) => k.startsWith("__reactProps$"))
  return Reflect.get(element, key!)
}

const findButton = (label: string) =>
  descendants(container).find(
    (node) => node.tagName === "BUTTON" && textOf(node).includes(label),
  )

const submitForm = async () => {
  const form = descendants(container).find((node) => node.tagName === "FORM")!
  await flushAct(() => propsOf(form).onSubmit({ preventDefault: vi.fn() }))
}

const renderDialog = (
  i18n: Awaited<ReturnType<typeof buildI18n>>,
  onOpenChange: (open: boolean) => void = vi.fn(),
) =>
  flushAct(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <TemplateSaveDialog
          open
          onOpenChange={onOpenChange}
          name="Alpen"
          questions={[sampleQuestions[0]!]}
        />
      </I18nextProvider>,
    ),
  )

beforeEach(() => {
  vi.clearAllMocks()
  lastDialogProps = null
  const doc = createDomDocument()
  const createElement = doc.createElement
  Object.assign(doc, {
    createElement: (tag: string) => {
      const element = Object.assign(createElement(tag), {
        focus: vi.fn(),
        insertBefore: (child: DomElement, next: DomElement) => {
          child.parentNode = element
          element.children.splice(element.children.indexOf(next), 0, child)
        },
      })
      return element
    },
    createElementNS: (_namespace: string, tag: string) => createElement(tag),
    createTextNode: (value: string) => ({ nodeType: 3, nodeValue: value }),
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  container = doc.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
})

afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

describe("TemplateSaveDialog", () => {
  it.each([undefined, "rz:books"])("same_name_asks_first with cover %s", async (cover) => {
    const i18n = await buildI18n("de")
    const onOpenChange = vi.fn()
    const existingMeta = {
      id: "tpl-alpen",
      name: "schweiz und alpen",
      category: "geografie",
      description: "Berge und Flüsse",
      tags: ["CH", "Geografie"],
      questionCount: 5,
      canUse: true,
      revision: '"rev-1"',
    }
    api.listTemplates.mockResolvedValue([existingMeta])
    api.getTemplate.mockResolvedValue({ ...existingMeta, questions: [] })
    api.updateTemplate.mockResolvedValue({
      ...existingMeta,
      name: "Schweiz und Alpen",
      questions: sampleQuestions,
      questionCount: 2,
    })

    await flushAct(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <TemplateSaveDialog
            open
            onOpenChange={onOpenChange}
            name="Schweiz und Alpen"
            cover={cover}
            questions={sampleQuestions}
          />
        </I18nextProvider>,
      ),
    )

    expect(lastDialogProps?.size).toBe("s")
    expect(textOf(container)).toContain(
      "Die Vorlage übernimmt den aktuellen Stand mit 2 Fragen.",
    )

    await submitForm()

    expect(api.listTemplates).toHaveBeenCalledOnce()
    expect(api.createTemplate).not.toHaveBeenCalled()
    expect(api.updateTemplate).not.toHaveBeenCalled()
    expect(api.getTemplate).not.toHaveBeenCalled()

    const dialogText = textOf(container)
    expect(dialogText).toContain("Eine Vorlage mit diesem Namen gibt es schon.")
    const replaceBtn = findButton("Ersetzen")
    const secondBtn = findButton("Zweite Vorlage anlegen")
    expect(replaceBtn).toBeDefined()
    expect(secondBtn).toBeDefined()

    await flushAct(() => propsOf(replaceBtn!).onClick())

    expect(api.updateTemplate).toHaveBeenCalledExactlyOnceWith(
      "tpl-alpen",
      {
        name: "Schweiz und Alpen",
        category: "geografie",
        description: "Berge und Flüsse",
        tags: ["CH", "Geografie"],
        // Replacement must clear a previous cover when the quiz uses the suggestion.
        cover: cover ?? null,
        questions: sampleQuestions,
      },
      '"rev-1"',
    )
    expect(api.getTemplate).not.toHaveBeenCalled()
    expect(api.createTemplate).not.toHaveBeenCalled()
    expect(api.toastSuccess).toHaveBeenCalledWith("Vorlage gespeichert")
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("creates a second template when requested instead of replacing", async () => {
    const i18n = await buildI18n("de")
    const onOpenChange = vi.fn()
    api.listTemplates.mockResolvedValue([
      {
        id: "tpl-mathe",
        name: "MATHE",
        category: "math",
        description: "Brüche",
        tags: ["Klasse 6"],
        questionCount: 3,
        canUse: true,
      },
    ])
    api.createTemplate.mockResolvedValue({
      id: "tpl-mathe-2",
      name: "Mathe",
      category: "custom",
      description: "",
      tags: [],
      questionCount: 2,
      questions: sampleQuestions,
    })

    await flushAct(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <TemplateSaveDialog
            open
            onOpenChange={onOpenChange}
            name="Mathe"
            questions={sampleQuestions}
          />
        </I18nextProvider>,
      ),
    )

    await submitForm()
    expect(api.createTemplate).not.toHaveBeenCalled()

    const secondBtn = findButton("Zweite Vorlage anlegen")!
    await flushAct(() => propsOf(secondBtn).onClick())

    expect(api.createTemplate).toHaveBeenCalledExactlyOnceWith({
      name: "Mathe",
      category: "custom",
      description: "",
      tags: [],
      questions: sampleQuestions,
    })
    expect(api.updateTemplate).not.toHaveBeenCalled()
    expect(api.getTemplate).not.toHaveBeenCalled()
    expect(api.toastSuccess).toHaveBeenCalledWith("Vorlage gespeichert")
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("creates directly with trimmed name and passed questions when no duplicate exists", async () => {
    const i18n = await buildI18n("de")
    const onOpenChange = vi.fn()
    api.listTemplates.mockResolvedValue([
      {
        id: "tpl-other",
        name: "Chemie",
        category: "science",
        description: "",
        tags: [],
        questionCount: 1,
        canUse: true,
      },
    ])
    api.createTemplate.mockResolvedValue({
      id: "tpl-physik",
      name: "Physik",
      category: "custom",
      description: "",
      tags: [],
      questionCount: 2,
      questions: sampleQuestions,
    })

    await flushAct(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <TemplateSaveDialog
            open
            onOpenChange={onOpenChange}
            name="Alte Vorlage"
            questions={sampleQuestions}
          />
        </I18nextProvider>,
      ),
    )

    const input = descendants(container).find(
      (node) => node.tagName === "INPUT",
    )!
    act(() => propsOf(input).onChange({ target: { value: "  Physik  " } }))

    await submitForm()

    expect(api.createTemplate).toHaveBeenCalledExactlyOnceWith({
      name: "Physik",
      category: "custom",
      description: "",
      tags: [],
      questions: sampleQuestions,
    })
    expect(api.updateTemplate).not.toHaveBeenCalled()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("clears the duplicate warning when the user edits the name", async () => {
    const i18n = await buildI18n("de")
    api.listTemplates.mockResolvedValue([
      {
        id: "tpl-alpen",
        name: "Alpen",
        category: "custom",
        description: "",
        tags: [],
        questionCount: 1,
        canUse: true,
      },
    ])
    api.createTemplate.mockResolvedValue({
      id: "tpl-alpen-2",
      name: "Alpen 2",
      category: "custom",
      description: "",
      tags: [],
      questionCount: 2,
      questions: sampleQuestions,
    })

    await flushAct(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <TemplateSaveDialog
            open
            onOpenChange={vi.fn()}
            name="Alpen"
            questions={sampleQuestions}
          />
        </I18nextProvider>,
      ),
    )

    await submitForm()
    expect(textOf(container)).toContain(
      "Eine Vorlage mit diesem Namen gibt es schon.",
    )

    const input = descendants(container).find(
      (node) => node.tagName === "INPUT",
    )!
    act(() => propsOf(input).onChange({ target: { value: "Alpen 2" } }))

    expect(textOf(container)).not.toContain(
      "Eine Vorlage mit diesem Namen gibt es schon.",
    )
    expect(findButton("Ersetzen")).toBeUndefined()

    await submitForm()
    expect(api.createTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Alpen 2", questions: sampleQuestions }),
    )
  })

  it("validates empty name locally before calling templatesApi", async () => {
    const i18n = await buildI18n("de")
    await flushAct(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <TemplateSaveDialog
            open
            onOpenChange={vi.fn()}
            name="   "
            questions={sampleQuestions}
          />
        </I18nextProvider>,
      ),
    )

    await submitForm()

    expect(api.listTemplates).not.toHaveBeenCalled()
    expect(api.createTemplate).not.toHaveBeenCalled()
    expect(textOf(container)).toContain("Gib einen Namen ein.")
    const input = descendants(container).find(
      (node) => node.tagName === "INPUT",
    )!
    expect(propsOf(input)["aria-invalid"]).toBe(true)
  })

  it("keeps the dialog open and shows localized API errors", async () => {
    const i18n = await buildI18n("de")
    const onOpenChange = vi.fn()
    api.listTemplates.mockResolvedValue([
      {
        id: "tpl-alpen",
        name: "Alpen",
        category: "math",
        description: "Desc",
        tags: ["tag1"],
        questionCount: 1,
        canUse: true,
      },
    ])
    api.updateTemplate.mockRejectedValue(new Error("offline"))

    await flushAct(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <TemplateSaveDialog
            open
            onOpenChange={onOpenChange}
            name="Alpen"
            questions={sampleQuestions}
          />
        </I18nextProvider>,
      ),
    )

    await submitForm()
    await flushAct(() => propsOf(findButton("Ersetzen")!).onClick())

    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    const alert = descendants(container).find(
      (node) => node.getAttribute("role") === "alert",
    )
    expect(textOf(alert)).toContain("Vorlage konnte nicht gespeichert werden.")
  })

  it("ignores a double submit while checking templates", async () => {
    const i18n = await buildI18n("de")
    const onOpenChange = vi.fn()
    let resolveList: (value: unknown[]) => void = () => {}
    api.listTemplates.mockReturnValue(
      new Promise((resolve) => {
        resolveList = resolve
      }),
    )
    api.createTemplate.mockResolvedValue({
      id: "tpl-1",
      name: "Quiz",
      category: "custom",
      description: "",
      tags: [],
      questionCount: 1,
      questions: [sampleQuestions[0]],
    })

    await flushAct(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <TemplateSaveDialog
            open
            onOpenChange={onOpenChange}
            name="Quiz"
            questions={[sampleQuestions[0]]}
          />
        </I18nextProvider>,
      ),
    )

    const form = descendants(container).find((node) => node.tagName === "FORM")!
    act(() => {
      propsOf(form).onSubmit({ preventDefault: vi.fn() })
      propsOf(form).onSubmit({ preventDefault: vi.fn() })
    })

    expect(api.listTemplates).toHaveBeenCalledTimes(1)

    // Dialog ignores close requests while an operation is running.
    act(() => lastDialogProps?.onOpenChange?.(false))
    expect(onOpenChange).not.toHaveBeenCalled()

    await flushAct(async () => {
      resolveList([])
    })
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("resets name, error, and duplicate state when reopened", async () => {
    const i18n = await buildI18n("de")
    const onOpenChange = vi.fn()
    api.listTemplates.mockRejectedValueOnce(new Error("offline"))

    await flushAct(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <TemplateSaveDialog
            open
            onOpenChange={onOpenChange}
            name="Erstes Quiz"
            questions={sampleQuestions}
          />
        </I18nextProvider>,
      ),
    )

    await submitForm()
    expect(textOf(container)).toContain(
      "Vorlagen konnten nicht geladen werden.",
    )

    await flushAct(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <TemplateSaveDialog
            open={false}
            onOpenChange={onOpenChange}
            name="Erstes Quiz"
            questions={sampleQuestions}
          />
        </I18nextProvider>,
      ),
    )

    await flushAct(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <TemplateSaveDialog
            open
            onOpenChange={onOpenChange}
            name="Zweites Quiz"
            questions={[sampleQuestions[0]]}
          />
        </I18nextProvider>,
      ),
    )

    const input = descendants(container).find(
      (node) => node.tagName === "INPUT",
    )!
    expect(propsOf(input).value).toBe("Zweites Quiz")
    expect(textOf(container)).not.toContain(
      "Vorlagen konnten nicht geladen werden.",
    )
    expect(textOf(container)).toContain("1 Frage")
  })

  it("requires a choice when several templates share the name", async () => {
    const i18n = await buildI18n("de")
    api.listTemplates.mockResolvedValue([
      {
        ...alpen,
        id: "tpl-a",
        revision: '"rev-a"',
        updatedAt: Date.UTC(2026, 2, 3, 12),
      },
      {
        ...alpen,
        id: "tpl-b",
        name: "ALPEN",
        category: "math",
        revision: '"rev-b"',
        updatedAt: Date.UTC(2026, 10, 21, 12),
      },
    ])
    api.updateTemplate.mockResolvedValue({})
    await renderDialog(i18n)
    await submitForm()

    const radios = () =>
      descendants(container).filter(
        (node) => node.tagName === "INPUT" && propsOf(node).type === "radio",
      )
    expect(radios()).toHaveLength(2)
    expect(radios().map((node) => propsOf(node).checked)).toEqual([false, false])
    expect(textOf(container)).toContain("Welche Vorlage soll ersetzt werden?")
    expect(textOf(container)).toContain("3. März 2026")
    expect(textOf(container)).toContain("21. November 2026")
    expect(propsOf(findButton("Ersetzen")!).disabled).toBe(true)

    await flushAct(() => propsOf(findButton("Ersetzen")!).onClick())
    expect(api.updateTemplate).not.toHaveBeenCalled()

    act(() => propsOf(radios()[1]!).onChange())
    expect(propsOf(findButton("Ersetzen")!).disabled).toBe(false)
    await flushAct(() => propsOf(findButton("Ersetzen")!).onClick())

    expect(api.updateTemplate).toHaveBeenCalledExactlyOnceWith(
      "tpl-b",
      expect.objectContaining({ category: "math" }),
      '"rev-b"',
    )
  })

  it("asks again when the template changed after the duplicate check", async () => {
    const i18n = await buildI18n("de")
    const onOpenChange = vi.fn()
    api.listTemplates
      .mockResolvedValueOnce([{ ...alpen, revision: '"rev-1"' }])
      .mockResolvedValue([{ ...alpen, revision: '"rev-2"' }])
    api.updateTemplate
      .mockRejectedValueOnce(
        new TemplateApiError("errors:quizz.conflict", "errors:quizz.conflict"),
      )
      .mockResolvedValue({})
    await renderDialog(i18n, onOpenChange)
    await submitForm()
    await flushAct(() => propsOf(findButton("Ersetzen")!).onClick())

    expect(api.updateTemplate).toHaveBeenCalledTimes(1)
    expect(api.listTemplates).toHaveBeenCalledTimes(2)
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(textOf(container)).toContain("Die Vorlage wurde inzwischen geändert.")

    await flushAct(() => propsOf(findButton("Ersetzen")!).onClick())

    expect(api.updateTemplate).toHaveBeenLastCalledWith(
      "tpl-alpen",
      expect.anything(),
      '"rev-2"',
    )
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("does not move the replace target to another namesake after a conflict", async () => {
    const i18n = await buildI18n("de")
    api.listTemplates
      .mockResolvedValueOnce([{ ...alpen, revision: '"rev-1"' }])
      .mockResolvedValue([{ ...alpen, id: "tpl-other", revision: '"rev-9"' }])
    api.updateTemplate
      .mockRejectedValueOnce(
        new TemplateApiError("errors:quizz.conflict", "errors:quizz.conflict"),
      )
      .mockResolvedValue({})
    await renderDialog(i18n)
    await submitForm()
    await flushAct(() => propsOf(findButton("Ersetzen")!).onClick())

    expect(propsOf(findButton("Ersetzen")!).disabled).toBe(true)
    await flushAct(() => propsOf(findButton("Ersetzen")!).onClick())
    expect(api.updateTemplate).toHaveBeenCalledTimes(1)

    const radio = descendants(container).find(
      (node) => node.tagName === "INPUT" && propsOf(node).type === "radio",
    )!
    expect(propsOf(radio).checked).toBe(false)
    act(() => propsOf(radio).onChange())
    await flushAct(() => propsOf(findButton("Ersetzen")!).onClick())

    expect(api.updateTemplate).toHaveBeenLastCalledWith(
      "tpl-other",
      expect.anything(),
      '"rev-9"',
    )
  })

  it("drops the replace offer when the template was renamed meanwhile", async () => {
    const i18n = await buildI18n("de")
    api.listTemplates
      .mockResolvedValueOnce([{ ...alpen, revision: '"rev-1"' }])
      .mockResolvedValue([{ ...alpen, name: "Jura", revision: '"rev-2"' }])
    api.updateTemplate.mockRejectedValue(
      new TemplateApiError("errors:quizz.conflict", "errors:quizz.conflict"),
    )
    await renderDialog(i18n)
    await submitForm()
    await flushAct(() => propsOf(findButton("Ersetzen")!).onClick())

    expect(findButton("Ersetzen")).toBeUndefined()
    expect(textOf(container)).toContain("Die Vorlage wurde inzwischen geändert.")
  })

  it("hands DialogPanel the id that returns the focus to the trigger", async () => {
    await renderDialog(await buildI18n("de"))
    expect(lastDialogProps?.contentId).toBe("template-save-dialog")
  })

  it.each([
    ["de", "Vorlage erstellen", "Abbrechen", "Die Vorlage übernimmt den aktuellen Stand mit 1 Frage.", "Eine Vorlage mit diesem Namen gibt es schon.", "Ersetzen", "Zweite Vorlage anlegen", "Welche Vorlage soll ersetzt werden?"],
    ["en", "Create template", "Cancel", "The template takes the current version with 1 question.", "A template with this name already exists.", "Replace", "Create a second template", "Which template should be replaced?"],
    ["es", "Crear plantilla", "Cancelar", "La plantilla toma la versión actual con 1 pregunta.", "Ya existe una plantilla con este nombre.", "Reemplazar", "Crear una segunda plantilla", "¿Qué plantilla quieres reemplazar?"],
    ["fr", "Créer un modèle", "Annuler", "Le modèle reprend l’état actuel avec 1 question.", "Un modèle portant ce nom existe déjà.", "Remplacer", "Créer un deuxième modèle", "Quel modèle faut-il remplacer\u00a0?"],
    ["it", "Crea modello", "Annulla", "Il modello riprende lo stato attuale con 1 domanda.", "Esiste già un modello con questo nome.", "Sostituisci", "Crea un secondo modello", "Quale modello vuoi sostituire?"],
    ["zh", "创建模板", "取消", "模板将采用当前版本（1 道题目）。", "同名模板已存在。", "替换", "另建一个模板", "要替换哪个模板？"],
  ])(
    "renders every TemplateSaveDialog label in %s",
    async (lng, title, cancel, saveText, exists, replace, second, pick) => {
      const i18n = await buildI18n(lng)
      api.listTemplates.mockResolvedValue([alpen, { ...alpen, id: "tpl-2" }])
      await renderDialog(i18n)
      expect(textOf(findButton(title))).toBe(title)
      expect(textOf(container)).toContain(saveText)

      await submitForm()

      for (const text of [exists, pick]) {
        expect(textOf(container)).toContain(text)
      }
      for (const label of [cancel, replace, second]) {
        expect(textOf(findButton(label))).toBe(label)
      }
    },
  )
})
