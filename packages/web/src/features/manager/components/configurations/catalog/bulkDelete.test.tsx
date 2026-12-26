import { EVENTS } from "@razzoozle/common/constants"
import {
  button, choice, cleanup, click, emit, emitted, find, findAll, fire, perform, render, setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import type { ComponentProps, ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import ConfigMedia from "../ConfigMedia/ConfigMedia"
import ConfigCatalog from "./ConfigCatalog"

vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }))
vi.mock("react-i18next", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).i18nMock)
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")).socketContextMock)
vi.mock("@razzoozle/web/features/game/stores/manager", () => ({ useManagerStore: () => false }))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({ useConfig: () => ({}) }))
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
const questionBox = (id: string) => find((p) => p["data-testid"] === `catalog-checkbox-${id}`)
const deleteButtons = () => findAll((p) => p.onClick && p.children?.props?.children === "manager:bulk.deleteSelected")
const confirm = () => click(deleteButtons()[0], new Event("click", { cancelable: true }))
const acknowledge = (event: string, reply: unknown) =>
  perform(() => emit.mock.calls.filter(([name]) => name === event).at(-1)?.[2](null, reply))

beforeEach(setupDom)
afterEach(cleanup)

it("keeps the catalog dialog open until all selected questions are confirmed", () => {
  render(<ConfigCatalog />)
  fire(CATALOG.DATA, entries)
  perform(() => find((p) => p.id === "catalog-select-all").onChange())
  click(button("manager:bulk.deleteSelected"))
  confirm()
  expect(emitted(CATALOG.DELETE)).toEqual([{ id: "one" }])
  expect(deleteButtons()[0]?.disabled).toBe(true)
  fire(CATALOG.DATA, [entries[1]], "one")
  fire(CATALOG.ERROR, "errors:catalog.deleteFailed", "two")
  expect(questionBox("two").checked).toBe(true)
  expect(deleteButtons()[0]?.disabled).toBe(false)
  confirm()
  expect(emitted(CATALOG.DELETE)).toEqual([{ id: "one" }, { id: "two" }, { id: "two" }])
  fire(CATALOG.DATA, [], "two")
  expect(deleteButtons()).toHaveLength(0)
})

it("keeps the media dialog open and retries only the refused picture", () => {
  render(<ConfigMedia />)
  acknowledge(MEDIA.LIST, items)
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
  perform(() => questionBox("one").onChange())
  click(button("manager:bulk.deleteSelected"))
  confirm()
  click(button("common:cancel"))
  perform(() => questionBox("two").onChange())
  fire(CATALOG.DATA, [entries[1]], "one")
  expect(questionBox("two").checked).toBe(true)
})

it("preserves pictures selected after dismissing a pending deletion", () => {
  render(<ConfigMedia />)
  acknowledge(MEDIA.LIST, items)
  click(boxes()[0])
  click(button("manager:bulk.deleteSelected"))
  confirm()
  click(button("common:cancel"))
  click(boxes()[1])
  acknowledge(MEDIA.DELETE, true)
  expect(boxes().map((p) => p["aria-checked"])).toEqual([true])
})
