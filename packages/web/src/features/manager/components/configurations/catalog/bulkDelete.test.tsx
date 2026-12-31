import { EVENTS } from "@razzoozle/common/constants"
import {
  button, choice, cleanup, click, emit, emitted, find, findAll, fire, hasText, perform, render,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ComponentProps, ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import ConfigMedia from "../ConfigMedia/ConfigMedia"
import ConfigSelectQuizz from "../ConfigSelectQuizz"
// The node DOM has no layout, focus traversal or portal host. managerBounds exercises these in Chromium.
vi.mock("../../console/workspace/WorkspaceSplit", () => ({
  WorkspaceSplit: ({ children, detail }: { children: () => ReactNode; detail: ReactNode }) => <>{children()}{detail}</>,
}))
vi.mock("../../console/workspace/WorkspaceList", () => ({
  WorkspaceList: ({ children }: { children: ReactNode }) => children,
}))

vi.mock("../play/StartSheet", () => ({ StartSheet: () => null }))
vi.mock("../play/OptionsDialog", () => ({ OptionsDialog: () => null }))
import ConfigCatalog from "./ConfigCatalog"
import { setupCatalogDom } from "./catalogTestDom"

vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }))
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock)
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock)
vi.mock("@razzoozle/web/features/game/stores/manager", () => ({ useManagerStore: Object.assign(() => false, { subscribe: vi.fn() }) }))
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
  useRouter: () => ({ subscribe: vi.fn() }),
  useSearch: () => ({}),
}))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => {
  const quizz = ["one", "two"].map((id) => ({ id, subject: `Quiz ${id}` }))
  return { useConfig: () => ({ quizz }) }
})
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({ default: () => null }))
vi.mock("../../templates/TemplatePickerDialog", () => ({ default: () => null }))
vi.mock("../../templates/TemplateMetaDialog", () => ({ default: () => null }))
vi.mock("../labels/useLabelManager", () => ({ useLabelManager: () => ({ labels: [] }) }))
vi.mock("@razzoozle/web/components/ui", () => ({ ActionFooterCompact: () => null }))
vi.mock("./CatalogQuestionModal", () => ({ CatalogQuestionModal: () => null }))
vi.mock("../ConfigMedia/MediaInfoDialog", () => ({ default: () => null, formatSize: () => "" }))

// The Node DOM has no portal or focus trap. Keep the actual Radix Root and
// Action so a click also runs Radix's default close behaviour.
vi.mock("@radix-ui/react-alert-dialog", async (importOriginal) => {
  const radix = await importOriginal<typeof import("@radix-ui/react-alert-dialog")>()
  const inline = ({ children }: { children: ReactNode }) => children
  return {
    ...radix,
    Root: (props: ComponentProps<typeof radix.Root>) => props.open ? <radix.Root {...props} /> : null,
    Portal: inline, Content: inline, Overlay: () => null, Cancel: radix.Action,
  }
})

const { CATALOG, MEDIA } = EVENTS
const entries = ["one", "two"].map((id) => ({ id, question: choice(id), tags: [] }))
const items = ["one", "two"].map((id) => ({ id, filename: id, category: "upload", type: "image" }))
const boxes = () => findAll((p) => p.role === "checkbox")
const selectQuestions = () => click(button("manager:catalog.select"))
// The button of the dialog. The one in the SelectionBar carries a title.
const deleteButtons = () => findAll((p) => p.onClick && !p.title && p.children?.props?.children === "manager:bulk.deleteSelected")
const confirm = () => click(deleteButtons()[0], new Event("click", { cancelable: true }))
// The page has a «cancel» as well: it leaves the selection mode.
const dismiss = () => click(findAll((p) => p.onClick && p.children?.props?.children === "common:cancel")[0])
const acknowledge = (event: string, reply: unknown) =>
  perform(() => emit.mock.calls.filter(([name]) => name === event).at(-1)?.[2](null, reply))

beforeEach(setupCatalogDom)
afterEach(cleanup)

it("keeps the catalog dialog open until all selected questions are confirmed", () => {
  render(<ConfigCatalog />)
  fire(CATALOG.DATA, entries)
  selectQuestions()
  perform(() => find((p) => p.id === "catalog-select-all").onChange())
  click(button("manager:bulk.deleteSelected"))
  confirm()
  expect(emitted(CATALOG.DELETE)).toEqual([{ id: "one" }])
  expect(deleteButtons()[0]?.disabled).toBe(true)
  fire(CATALOG.DATA, [entries[1]], "one")
  fire(CATALOG.ERROR, "errors:catalog.deleteFailed", "two")
  expect(boxes()[0]["aria-checked"]).toBe(true)
  expect(deleteButtons()[0]?.disabled).toBe(false)
  confirm()
  expect(emitted(CATALOG.DELETE)).toEqual([{ id: "one" }, { id: "two" }, { id: "two" }])
  fire(CATALOG.DATA, [], "two")
  expect(deleteButtons()).toHaveLength(0)
})

it("keeps questions selected that a search hides, and names all before deleting", () => {
  render(<ConfigCatalog />)
  fire(CATALOG.DATA, entries)
  selectQuestions()
  perform(() => find((p) => p.id === "catalog-select-all").onChange())
  const search = (value: string) =>
    perform(() => find((p) => p.id === "catalog-search").onChange({ target: { value } }))
  search("no such question")
  expect(hasText("manager:bulk.selected 2")).toBe(true)
  expect(hasText("manager:bulk.hiddenSelected 2")).toBe(true)

  click(button("manager:bulk.deleteSelected"))
  expect(hasText("manager:catalog.bulkDeleteConfirm 2")).toBe(true)
  expect(hasText("two")).toBe(true)
  confirm()
  fire(CATALOG.DATA, [entries[1]], "one")
  expect(hasText("manager:bulk.selected 1")).toBe(true)
  fire(CATALOG.DATA, [], "two")
  expect(emitted(CATALOG.DELETE)).toEqual([{ id: "one" }, { id: "two" }])
  expect(hasText("manager:bulk.selected 0")).toBe(true)
})

it("keeps quizzes selected that a search hides, and names all before deleting", () => {
  render(<ConfigSelectQuizz />)
  click(find(p => p["data-testid"] === "quiz-select"))
  perform(() => find((p) => p.id === "quizz-select-all").onChange())
  perform(() => find((p) => p.id === "play-quizz-search").onChange({ target: { value: "one" } }))
  expect(hasText("manager:bulk.selected 2")).toBe(true)

  click(button("manager:bulk.deleteSelected"))
  expect(hasText("manager:quizz.bulkDeleteConfirm 2")).toBe(true)
  expect(hasText("Quiz two")).toBe(true)
  confirm()
  fire(EVENTS.QUIZZ.DELETE_SUCCESS, { id: "one" })
  expect(emitted(EVENTS.QUIZZ.DELETE)).toEqual(["one", "two"])
  fire(EVENTS.QUIZZ.ERROR, "errors:quizz.notFound")
  expect(hasText("manager:bulk.selected 1")).toBe(true)
  expect(hasText("manager:bulk.hiddenSelected 1")).toBe(true)
})

it("clears the selection on scope change and ignores the previous list", () => {
  render(<ConfigCatalog />)
  fire(CATALOG.DATA, entries)
  selectQuestions()
  perform(() => find((p) => p.id === "catalog-select-all").onChange())
  click(button("manager:catalog.scope.own"))
  fire(CATALOG.DATA, entries, null, "all")
  expect(hasText("manager:bulk.selected")).toBe(false)
  expect(hasText("common:loading")).toBe(true)
  fire(CATALOG.DATA, [entries[0]], null, "own")
  expect(hasText("one")).toBe(true)
  expect(hasText("two")).toBe(false)
})

it("shows and selects only the chosen area when the complete list arrives late", () => {
  render(<ConfigCatalog />)
  fire(CATALOG.DATA, entries, null, "all")
  click(button("manager:catalog.scope.own"))
  fire(CATALOG.DATA, [entries[0]], null, "own")
  fire(CATALOG.DATA, entries, null, "all")
  selectQuestions()
  expect(findAll((p) => String(p["data-testid"]).startsWith("catalog-checkbox-"))).toHaveLength(1)

  perform(() => find((p) => p.id === "catalog-select-all").onChange())
  click(button("manager:bulk.deleteSelected"))
  confirm()
  expect(emitted(CATALOG.DELETE)).toEqual([{ id: "one" }])
  // The answer to a deletion takes the row away, whatever area it lists.
  fire(CATALOG.DATA, [entries[1]], "one", "all")
  expect(findAll((p) => String(p["data-testid"]).startsWith("catalog-checkbox-"))).toHaveLength(0)
})

it("drops a selected question once the complete list no longer has it", () => {
  render(<ConfigCatalog />)
  fire(CATALOG.DATA, entries)
  selectQuestions()
  perform(() => find((p) => p.id === "catalog-select-all").onChange())
  fire(CATALOG.DATA, [entries[0]])
  expect(hasText("manager:bulk.selected 1")).toBe(true)
})

it("keeps the media dialog open and retries only the refused picture", () => {
  render(<ConfigMedia />)
  acknowledge(MEDIA.LIST, items)
  click(button("manager:media.select"))
  click(boxes()[0])
  click(boxes()[1])
  click(button("manager:bulk.deleteSelected"))
  confirm()
  expect(emitted(MEDIA.DELETE)).toEqual([{ id: "one" }])
  expect(deleteButtons()[0]?.disabled).toBe(true)
  acknowledge(MEDIA.DELETE, true)
  acknowledge(MEDIA.DELETE, "errors:media.saveFailed")
  acknowledge(MEDIA.LIST, [items[1]])
  expect(boxes().map((p) => p["aria-checked"])).toEqual([true])
  expect(deleteButtons()[0]?.disabled).toBe(false)
  confirm()
  expect(emitted(MEDIA.DELETE)).toEqual([{ id: "one" }, { id: "two" }, { id: "two" }])
  acknowledge(MEDIA.DELETE, true)
  expect(deleteButtons()).toHaveLength(0)
})

it("preserves questions selected after dismissing a pending deletion", () => {
  render(<ConfigCatalog />)
  fire(CATALOG.DATA, entries)
  selectQuestions()
  click(boxes()[0])
  click(button("manager:bulk.deleteSelected"))
  confirm()
  dismiss()
  click(boxes()[1])
  fire(CATALOG.DATA, [entries[1]], "one")
  expect(boxes()[0]["aria-checked"]).toBe(true)
})

it("M09 counts filtered media and restricted uses without disclosing titles", () => {
  render(<ConfigMedia />)
  const usage = [{ kind: "restricted", quizTitle: "Private" }, { quizTitle: "Visible" }]
  acknowledge(MEDIA.LIST, [{ ...items[0], usage }, items[1], { ...items[1], id: "other", canDelete: false }])
  expect(boxes()).toHaveLength(0)
  click(button("manager:media.select"))
  click(boxes()[0])
  perform(() => find((p) => p.id === "media-search").onChange({ target: { value: "two" } }))
  perform(() => find((p) => p.id === "media-select-all").onChange())
  expect(hasText("manager:bulk.hiddenSelected 1")).toBe(true)
  click(button("manager:bulk.deleteSelected"))
  expect(hasText("manager:media.usage.deleteWarning 2")).toBe(true)
  expect(hasText("Private")).toBe(false)
  confirm()
  acknowledge(MEDIA.DELETE, true)
  acknowledge(MEDIA.DELETE, true)
  expect(emitted(MEDIA.DELETE)).toEqual([{ id: "one" }, { id: "two" }])
})

it("preserves pictures selected after dismissing a pending deletion", () => {
  render(<ConfigMedia />)
  acknowledge(MEDIA.LIST, items)
  click(button("manager:media.select"))
  click(boxes()[0])
  click(button("manager:bulk.deleteSelected"))
  confirm()
  dismiss()
  click(boxes()[1])
  acknowledge(MEDIA.DELETE, true)
  expect(boxes().map((p) => p["aria-checked"])).toEqual([true])
})
