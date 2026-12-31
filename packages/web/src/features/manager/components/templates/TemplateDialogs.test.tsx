import {
  createDomDocument,
  flushAct,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { paint } from "@razzoozle/web/__tests__/legacyPaint"
import { createInstance, type ResourceKey, type TFunction } from "i18next"
import { act, useEffect, type PropsWithChildren, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import TemplateMetaDialog from "./TemplateMetaDialog"
import TemplatePickerDialog from "./TemplatePickerDialog"

const api = vi.hoisted(() => ({
  createTemplate: vi.fn(),
  createQuizFromTemplate: vi.fn(),
  formatTemplateApiError: (_error: unknown, _t: unknown, key: string) => key,
  listTemplates: vi.fn(),
  navigate: vi.fn(),
  role: "admin" as "admin" | "user",
}))
let translate: ((key: string, ns: string, options?: object) => string) | undefined
const translateIn = (ns: string) =>
  (key: string, options?: object) => translate?.(key, ns, options) ?? key
const tCommon = translateIn("common")
const tManager = translateIn("manager")
vi.mock("react-i18next", () => ({
  useTranslation: (ns = "common") => ({
    t: ns === "manager" ? tManager : tCommon,
  }),
}))
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => api.navigate }))
vi.mock("@razzoozle/web/lib/templatesApi", () => api)
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: function MockDialogPanel({ open, children, footer, onOpenAutoFocus }: PropsWithChildren<{
    open: boolean
    footer?: ReactNode
    onOpenAutoFocus?: (event: { preventDefault: () => void }) => void
  }>) {
    useEffect(() => {
      if (open) onOpenAutoFocus?.({ preventDefault: vi.fn() })
    }, [open, onOpenAutoFocus])
    return open ? <>{children}{footer}</> : null
  },
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({ open, title, description }: { open: boolean; title: string; description: string }) => open ? (
    <div role="alertdialog"><h2>{title}</h2><p id="confirm">{description}</p></div>
  ) : null,
}))
vi.mock("@razzoozle/web/components/manager/OverflowMenu", () => ({
  default: ({ actions }: { actions: { key: string; onClick: () => void }[] }) =>
    actions.map(({ key, onClick }) => <button key={key} data-testid={key} onClick={onClick} />),
}))
vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: (pick: (state: { role: string }) => unknown) => pick({ role: api.role }),
}))

const template = { id: "draft", name: "Draft", category: "math", description: "", tags: [], questionCount: 0 }
let root: Root
let container: DomElement

const descendants = (node: DomElement): DomElement[] => node.children
  .filter((child): child is DomElement => !!child && typeof child === "object" && "tagName" in child)
  .flatMap((child) => [child, ...descendants(child)])

const propsOf = (element: DomElement) => {
  const key = Object.keys(element).find((key) => key.startsWith("__reactProps"))
  return Reflect.get(element, key!)
}

beforeEach(() => {
  translate = undefined
  vi.clearAllMocks()
  api.role = "admin"
  const doc = createDomDocument()
  const createElement = doc.createElement
  Object.assign(doc, {
    createElement: (tag: string) => {
      const element = Object.assign(createElement(tag), {
        focus: vi.fn(() => {
          doc.activeElement = element
        }),
        select: vi.fn(function selectAll(this: { value?: string; selectionStart?: number; selectionEnd?: number }) {
          this.selectionStart = 0
          this.selectionEnd = (this.value ?? "").length
        }),
        insertBefore: (child: DomElement, next: DomElement) => {
          child.parentNode = element
          element.children.splice(element.children.indexOf(next), 0, child)
        },
      })
      if (tag === "select") Object.defineProperty(element, "options", { get: () => element.children })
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

it("saves a new template as a draft and opens its editor", async () => {
  api.createTemplate.mockResolvedValue({ ...template, questions: [], questionCount: 0 })
  const close = vi.fn()
  await flushAct(() => root.render(<TemplateMetaDialog open onOpenChange={close} onSaved={vi.fn()} />))

  const input = descendants(container).find((node) => node.getAttribute("id") === "template-name")!
  const form = descendants(container).find((node) => node.getAttribute("data-testid") === "template-meta-form")!
  act(() => propsOf(input).onChange({ target: { value: "Draft" } }))
  await flushAct(() => propsOf(form).onSubmit({ preventDefault: vi.fn() }))

  expect(api.createTemplate).toHaveBeenCalledWith(expect.objectContaining({ name: "Draft", questions: [] }))
  expect(close).toHaveBeenCalledWith(false)
  expect(api.navigate).toHaveBeenCalledWith({
    to: "/manager/template/$templateId", params: { templateId: "draft" },
  })
})

it("shows a readable server error on phones without color-mix()", async () => {
  api.createTemplate.mockRejectedValue(new Error("offline"))
  await flushAct(() => root.render(<TemplateMetaDialog open onOpenChange={vi.fn()} onSaved={vi.fn()} />))
  const find = (test: (node: DomElement) => boolean) => descendants(container).find(test)!
  act(() => propsOf(find((node) => node.getAttribute("id") === "template-name")).onChange({ target: { value: "Draft" } }))
  await flushAct(() =>
    propsOf(find((node) => node.getAttribute("data-testid") === "template-meta-form")).onSubmit({ preventDefault: vi.fn() }),
  )

  const error = propsOf(find((node) => node.tagName === "DIV" && propsOf(node).children === "templates.saveError"))
  const { color, "background-color": background, "border-color": border } = await paint(error.className)
  expect(color).toBeTruthy()
  expect(background).toBeTruthy()
  expect(background).not.toBe(color)
  expect(border).toBe(color)
})

it("fills the dialog and files a template without a choice under its own category", async () => {
  api.createTemplate.mockResolvedValue(template)
  await flushAct(() => root.render(<TemplateMetaDialog open onOpenChange={vi.fn()} onSaved={vi.fn()} />))
  const byId = (id: string) => propsOf(descendants(container).find((node) => node.getAttribute("id") === `template-${id}`)!)
  for (const id of ["name", "category", "description", "tags"]) expect(byId(id).className.split(" ")).toContain("w-full")
  // On a wide screen a select never fills the dialog (design.md, Select-Breiten).
  expect(byId("category").className.split(" ").filter((name: string) => name.startsWith("sm:w-"))).toEqual(["sm:w-72"])

  const options = descendants(container).filter((node) => node.tagName === "OPTION").map(propsOf)
  expect(options.find(({ value }) => value === byId("category").value).children).toBe("manager:templates.categoryCustom")
  act(() => byId("name").onChange({ target: { value: "Draft" } }))
  const form = descendants(container).find((node) => node.getAttribute("data-testid") === "template-meta-form")!
  await flushAct(() => propsOf(form).onSubmit({ preventDefault: vi.fn() }))
  expect(api.createTemplate).toHaveBeenCalledWith(expect.objectContaining({ category: "custom" }))
})

it("names the template that would be deleted", async () => {
  translate = (key, _ns, options) => [key, (options as { name?: string })?.name].filter(Boolean).join(" ")
  api.listTemplates.mockResolvedValue([template, { ...template, id: "igel", name: "Igel" }])
  await flushAct(() => root.render(<TemplatePickerDialog open onOpenChange={vi.fn()} onRename={vi.fn()} onCreate={vi.fn()} />))
  act(() => propsOf(descendants(container).find((node) => node.getAttribute("data-testid") === "template-delete-igel")!).onClick())
  expect(propsOf(descendants(container).find((node) => node.getAttribute("id") === "confirm")!).children).toBe("manager:quizz.deleteConfirm Igel")
})

it("focuses the missing name on first submit", async () => {
  await flushAct(() => root.render(<TemplateMetaDialog open onOpenChange={vi.fn()} onSaved={vi.fn()} />))
  const input = descendants(container).find((node) => node.getAttribute("id") === "template-name")!
  const form = descendants(container).find((node) => node.getAttribute("data-testid") === "template-meta-form")!
  const focus = Reflect.get(input, "focus")
  focus.mockClear()
  await flushAct(() => propsOf(form).onSubmit({ preventDefault: vi.fn() }))
  expect(focus).toHaveBeenCalledOnce()
  expect(propsOf(input)["aria-invalid"]).toBe(true)
})

const localeFiles = import.meta.glob<ResourceKey>("../../../../locales/*/{common,manager,errors,submit}.json", {
  eager: true,
  import: "default",
})

it.each(["de", "en", "es", "fr", "it", "zh"])("resolves the template dialogs' translations in %s", async (lng) => {
  const i18n = createInstance()
  const namespaces = ["common", "manager", "errors", "submit"]
  const resources = Object.fromEntries(namespaces.map((ns) => [
    ns, localeFiles[`../../../../locales/${lng}/${ns}.json`],
  ]))
  await i18n.init({ lng, ns: namespaces, resources: { [lng]: resources }, fallbackLng: false })
  const missing = new Set<string>()
  translate = (key, ns, options) => {
    if (!i18n.exists(key, { ns, ...options })) missing.add(key)
    return (i18n.t as TFunction)(key, { ns, ...options })
  }
  const callbacks = { onOpenChange: vi.fn(), onSaved: vi.fn() }
  await flushAct(() => root.render(<TemplateMetaDialog open {...callbacks} />))
  const form = descendants(container).find((node) => node.getAttribute("data-testid") === "template-meta-form")!
  await flushAct(() => propsOf(form).onSubmit({ preventDefault: vi.fn() }))
  await flushAct(() => root.render(<TemplateMetaDialog open {...callbacks} template={template} />))

  api.listTemplates.mockResolvedValue([{ ...template, questionCount: 2, canUse: true }])
  await flushAct(() => root.render(<TemplatePickerDialog open onOpenChange={vi.fn()} onRename={vi.fn()} onCreate={vi.fn()} />))
  const row = descendants(container).find((node) => node.getAttribute("data-testid") === "template-row-draft")!
  expect(descendants(row).some((node) => typeof propsOf(node)?.children === "string" &&
    propsOf(node).children.includes(i18n.t("manager:templates.categories.math")))).toBe(true)
  act(() => propsOf(descendants(row).find((node) => node.getAttribute("data-testid") === "template-delete-draft")!).onClick())
  const deletion = descendants(container).find((node) => node.getAttribute("role") === "alertdialog")!
  expect(propsOf(descendants(deletion).find((node) => node.tagName === "H2")!).children).toMatch(/[?？]$/u)
  // DialogPanel and AlertDialog are mocked at the portal boundary in this harness.
  for (const key of ["common:close", "common:cancel", "common:confirm"]) {
    expect(i18n.exists(key)).toBe(true)
  }
  expect([...missing]).toEqual([])
})

const bundledTemplates = Object.values(import.meta.glob<{ id: string; name: string; category: string }>(
  "../../../../../../../config/templates/tpl-*.json",
  { eager: true, import: "default" },
))
const categoryKeys: Record<string, string> = {
  custom: "manager:templates.categoryCustom",
  deutsch: "common:language.de",
  english: "common:language.en",
  geografie: "submit:category.geography",
  language: "manager:templates.categories.language",
  math: "manager:templates.categories.math",
}

it.each(["de", "en", "es", "fr", "it", "zh"])("names the category of every bundled template in %s", async (lng) => {
  expect(bundledTemplates.length).toBeGreaterThanOrEqual(8)
  const i18n = createInstance()
  const namespaces = ["common", "manager", "errors", "submit"]
  await i18n.init({
    lng, ns: namespaces, fallbackLng: false,
    resources: { [lng]: Object.fromEntries(namespaces.map((ns) => [ns, localeFiles[`../../../../locales/${lng}/${ns}.json`]])) },
  })
  translate = (key, ns, options) => (i18n.t as TFunction)(key, { ns, ...options })
  api.listTemplates.mockResolvedValue(bundledTemplates.map(({ id, name, category }) => ({
    ...template, id, name, category, questionCount: 2, canUse: true,
  })))
  await flushAct(() => root.render(<TemplatePickerDialog open onOpenChange={vi.fn()} onRename={vi.fn()} onCreate={vi.fn()} />))

  for (const { id, category } of bundledTemplates) {
    const key = categoryKeys[category]
    expect(i18n.exists(key), `${id}: ${category}`).toBe(true)
    const row = descendants(container).find((node) => node.getAttribute("data-testid") === `template-row-${id}`)!
    const texts = descendants(row).map((node) => propsOf(node)?.children)
    expect(texts).toContain(`${i18n.t(key)} · ${i18n.t("manager:templates.questionCount", { count: 2 })}`)
  }
})

it.each(["de", "en", "es", "fr", "it", "zh"])("keeps and names the category of every bundled template while renaming in %s", async (lng) => {
  const i18n = createInstance()
  const namespaces = ["common", "manager", "errors", "submit"]
  await i18n.init({
    lng, ns: namespaces, fallbackLng: false,
    resources: { [lng]: Object.fromEntries(namespaces.map((ns) => [ns, localeFiles[`../../../../locales/${lng}/${ns}.json`]])) },
  })
  translate = (key, ns, options) => (i18n.t as TFunction)(key, { ns, ...options })
  const rename = (category: string) => flushAct(() => root.render(
    <TemplateMetaDialog open onOpenChange={vi.fn()} onSaved={vi.fn()} template={{ ...template, id: category, category }} />,
  ))
  // A category from elsewhere has no translation.
  for (const category of [...new Set(bundledTemplates.map((entry) => entry.category)), "robotik"]) {
    await rename(category)
    const field = propsOf(descendants(container).find((node) => node.getAttribute("id") === "template-category")!)
    const options = descendants(container).filter((node) => node.tagName === "OPTION").map(propsOf)
    expect(field.value).toBe(category)
    expect(options.filter(({ value }) => value === category).map(({ children }) => children))
      .toEqual([categoryKeys[category] ? i18n.t(categoryKeys[category]) : category])
  }
})

it("finds a template by words from its name and its tags", async () => {
  api.listTemplates.mockResolvedValue([
    { ...template, id: "rome", name: "Römer in Helvetien", tags: ["Geschichte"] },
    { ...template, id: "igel", name: "Igel" },
  ])
  await flushAct(() => root.render(<TemplatePickerDialog open onOpenChange={vi.fn()} onRename={vi.fn()} onCreate={vi.fn()} />))
  const rows = () => descendants(container).flatMap((node) => node.getAttribute("data-testid")?.match(/^template-row-(.+)/)?.[1] ?? [])
  const search = (value: string) => act(() => propsOf(descendants(container).find((node) =>
    node.tagName === "INPUT" && propsOf(node).placeholder)!).onChange({ target: { value } }))
  search("geschichte romer")
  expect(rows()).toEqual(["rome"])
  search(" ")
  expect(rows()).toEqual(["rome", "igel"])
})

it("offers Edit for drafts and Use only for templates the server can turn into quizzes", async () => {
  api.listTemplates.mockResolvedValue([
    { ...template, questionCount: 0, canUse: false },
    { ...template, id: "invalid", questionCount: 1, canUse: false },
    { ...template, id: "ready", questionCount: 1, canUse: true },
  ])
  api.createQuizFromTemplate.mockResolvedValue({ id: "quiz-from-template" })
  await flushAct(() => root.render(<TemplatePickerDialog open onOpenChange={vi.fn()} onRename={vi.fn()} onCreate={vi.fn()} />))
  const rowAction = (id: string, action: string) => {
    const row = descendants(container).find((node) => node.getAttribute("data-testid") === `template-row-${id}`)!
    return descendants(row).find((node) => node.getAttribute("aria-label") === `manager:templates.${action}`)
  }

  expect(rowAction("draft", "use")).toBeUndefined()
  expect(rowAction("invalid", "use")).toBeUndefined()
  act(() => propsOf(rowAction("draft", "edit")!).onClick())
  expect(api.navigate).toHaveBeenCalledWith({
    to: "/manager/template/$templateId", params: { templateId: "draft" },
  })
  await flushAct(() => propsOf(rowAction("ready", "use")!).onClick())
  expect(api.createQuizFromTemplate).not.toHaveBeenCalled()
  const field = descendants(container).find((node) => node.getAttribute("id") === "template-quiz-title")!
  expect(propsOf(field).value).toBe("Draft")
  act(() => propsOf(field).onChange({ target: { value: "Named copy" } }))
  const form = descendants(container).find((node) => node.getAttribute("id") === "template-use-form")!
  await flushAct(() => {
    const event = { preventDefault: vi.fn() }
    propsOf(form).onSubmit(event)
    propsOf(form).onSubmit(event)
  })
  expect(api.createQuizFromTemplate).toHaveBeenCalledExactlyOnceWith("ready", "Named copy")
  expect(api.navigate).toHaveBeenLastCalledWith({
    to: "/manager/quizz/$quizzId", params: { quizzId: "quiz-from-template" },
  })
})

it("names a single category on the row and hides the category filters", async () => {
  api.listTemplates.mockResolvedValue([{ ...template, category: "custom", questionCount: 1, canUse: true }])
  await flushAct(() => root.render(<TemplatePickerDialog open onOpenChange={vi.fn()} onRename={vi.fn()} onCreate={vi.fn()} />))
  const texts = descendants(container).flatMap((node) => [propsOf(node)?.children].flat())
  expect(texts).not.toContain("manager:templates.allCategories")
  expect(texts).toContain("manager:templates.categoryCustom · manager:templates.questionCount")
})

it("filters templates by category consistently and hides admin actions for teachers", async () => {
  api.role = "user"
  api.listTemplates.mockResolvedValue([
    { ...template, id: "m1", name: "Algebra", category: "custom", questionCount: 1, canUse: true },
    { ...template, id: "s1", name: "Bio", category: "science", questionCount: 1, canUse: true },
    { ...template, id: "d1", name: "Draft", category: "science", questionCount: 0, canUse: false },
  ])
  await flushAct(() => root.render(<TemplatePickerDialog open onOpenChange={vi.fn()} onRename={vi.fn()} onCreate={vi.fn()} />))

  const rows = () => descendants(container).filter((node) => node.getAttribute("data-testid")?.startsWith("template-row-"))
  const rowAction = (id: string, action: string) => {
    const row = descendants(container).find((node) => node.getAttribute("data-testid") === `template-row-${id}`)!
    return descendants(row).find((node) => node.getAttribute("aria-label") === `manager:templates.${action}`)
  }

  expect(rows().map((node) => node.getAttribute("data-testid"))).toEqual([
    "template-row-m1",
    "template-row-s1",
    "template-row-d1",
  ])
  expect(rowAction("m1", "use")).toBeDefined()
  expect(rowAction("d1", "edit")).toBeUndefined()
  expect(descendants(container).find((node) => node.getAttribute("data-testid") === "template-create-btn")).toBeUndefined()
  expect(descendants(container).some((node) =>
    node.tagName === "BUTTON" &&
    node.children.some((child) => (child as { nodeValue?: string }).nodeValue === "manager:templates.categoryCustom"),
  )).toBe(true)

  const sciencePill = descendants(container).find(
    (node) =>
      node.tagName === "BUTTON" &&
      node.children.some((child) => (child as { nodeValue?: string }).nodeValue === "manager:templates.categories.science"),
  )!
  act(() => propsOf(sciencePill).onClick())
  expect(rows().map((node) => node.getAttribute("data-testid"))).toEqual([
    "template-row-s1",
    "template-row-d1",
  ])
})

it("title_is_selected: selects the full quiz title when opening from a template and gives create secondary style", async () => {
  api.listTemplates.mockResolvedValue([
    { ...template, id: "places", name: "Places", questionCount: 2, canUse: true },
  ])
  await flushAct(() => root.render(<TemplatePickerDialog open onOpenChange={vi.fn()} onRename={vi.fn()} onCreate={vi.fn()} />))

  const createBtn = descendants(container).find((node) => node.getAttribute("data-testid") === "template-create-btn")!
  expect(propsOf(createBtn).className.split(/\s+/)).toContain("button-secondary")

  const useBtn = descendants(container).find((node) => node.getAttribute("aria-label") === "manager:templates.use")!
  await flushAct(() => propsOf(useBtn).onClick())

  const field = descendants(container).find((node) => node.getAttribute("id") === "template-quiz-title") as DomElement & {
    value?: string
    selectionStart?: number
    selectionEnd?: number
    focus: ReturnType<typeof vi.fn>
    select: ReturnType<typeof vi.fn>
  }
  expect(field.focus).toHaveBeenCalled()
  expect(field.select).toHaveBeenCalled()
  expect(field.selectionStart).toBe(0)
  expect(field.selectionEnd).toBe("Places".length)
})
